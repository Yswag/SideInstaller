import { joinRemote } from "./afc"
import { stagingPath } from "./installation"
import type { BundleUploader } from "./uploader"

function fs(): any {
  const manager: any = (globalThis as any).FileManager
  if (manager === undefined) throw new Error("deploy: this build has no FileManager")
  return manager
}

export interface BundleFile {
  path: string
  bytes: number
  stamp: string
}

export interface BundleContents {
  files: BundleFile[]
  directories: string[]
  totalBytes: number
}

function stampOf(stat: any): string {
  return `${Number(stat.size ?? 0)}:${Number(stat.modificationDate ?? 0)}`
}

function isDirectoryEntry(manager: any, absolute: string, stat: any): boolean {
  if (stat.type === "NSFileTypeDirectory" || stat.type === "directory") return true
  if (stat.type === "NSFileTypeSymbolicLink" || stat.type === "link") return manager.isDirectorySync(absolute)
  return false
}

function compareSegments(a: string[], b: string[]): number {
  const shared = Math.min(a.length, b.length)
  for (let i = 0; i < shared; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  }
  return a.length - b.length
}

function walkInto(manager: any, root: string, relative: string, files: BundleFile[], directories: string[]): void {
  const absolute = relative === "" ? root : `${root}/${relative}`
  const names = (manager.readDirectorySync(absolute) as string[]).slice().sort()
  for (const name of names) {
    if (name === "." || name === "..") continue
    const child = relative === "" ? name : `${relative}/${name}`
    const stat = manager.statSync(`${root}/${child}`)
    if (isDirectoryEntry(manager, `${root}/${child}`, stat)) {
      directories.push(child)
      walkInto(manager, root, child, files, directories)
      continue
    }
    files.push({ path: child, bytes: Number(stat.size ?? 0), stamp: stampOf(stat) })
  }
}

export function describeBundle(root: string): BundleContents {
  const manager = fs()
  const entries = (manager.readDirectorySync(root, true) as string[])
    .map(entry => entry.split("/"))
    .filter(parts => parts.every(part => part !== "" && part !== "." && part !== ".."))
    .sort(compareSegments)
    .map(parts => parts.join("/"))
  const parents = new Set<string>()
  for (const entry of entries) {
    for (let at = entry.indexOf("/"); at !== -1; at = entry.indexOf("/", at + 1)) parents.add(entry.slice(0, at))
  }

  const files: BundleFile[] = []
  const directories: string[] = []
  for (const entry of entries) {
    if (parents.has(entry)) {
      directories.push(entry)
      continue
    }
    const stat = manager.statSync(`${root}/${entry}`)
    if (isDirectoryEntry(manager, `${root}/${entry}`, stat)) {
      directories.push(entry)
      walkInto(manager, root, entry, files, directories)
      continue
    }
    files.push({ path: entry, bytes: Number(stat.size ?? 0), stamp: stampOf(stat) })
  }

  return { files, directories, totalBytes: files.reduce((sum, file) => sum + file.bytes, 0) }
}

export interface StagerOptions {
  bundleName: string
  onUpload?: (file: string, sent: number, total: number) => void
}

export interface StagedBundle {
  stagingPath: string
  files: number
  bytes: number
}

interface Job {
  file: BundleFile
  replace: boolean
  strict: boolean
}

export class BundleStager {
  private readonly queue: Job[] = []
  private readonly idle: BundleUploader[]
  private readonly uploaded = new Map<string, string>()
  private readonly directories = new Map<string, Promise<void>>()
  private readonly inFlight = new Map<string, number>()
  private readonly waiters: Array<{ resolve: () => void, reject: (error: unknown) => void }> = []
  private failure: unknown = null
  private sentBytes = 0
  private plannedBytes: number
  private readonly initial: BundleContents

  private constructor(
    private readonly appPath: string,
    readonly stagingPath: string,
    private readonly uploaders: BundleUploader[],
    private readonly options: StagerOptions,
  ) {
    this.idle = uploaders.slice()
    this.initial = describeBundle(appPath)
    this.plannedBytes = this.initial.totalBytes
  }

  static async open(appPath: string, uploaders: BundleUploader[], options: StagerOptions): Promise<BundleStager> {
    if (uploaders.length === 0) throw new Error("deploy: no uploader to stage with")
    const remote = stagingPath(options.bundleName)
    const first = uploaders[0]
    if (await first.exists(remote)) await first.removeTree(remote)
    await first.makeDirectory(remote)
    const stager = new BundleStager(appPath, remote, uploaders, options)
    stager.directories.set("", Promise.resolve())
    return stager
  }

  stage(include: (relative: string) => boolean): void {
    for (const file of this.initial.files) {
      if (include(file.path)) this.enqueue({ file, replace: false, strict: false })
    }
  }

  async finish(): Promise<StagedBundle> {
    const final = describeBundle(this.appPath)
    this.plannedBytes = final.totalBytes
    for (const file of final.files) this.schedule(file)
    await this.drain()
    const present = new Set(final.files.map(file => file.path))

    for (const path of [...this.uploaded.keys()]) {
      if (present.has(path)) continue
      await removeIfPresent(this.uploaders[0], joinRemote(this.stagingPath, path))
      this.uploaded.delete(path)
    }
    for (const directory of final.directories) await this.ensureDirectory(this.uploaders[0], directory)
    for (const file of final.files) {
      const sent = this.uploaded.get(file.path)
      if (sent === file.stamp) continue
      this.enqueue({ file, replace: sent !== undefined, strict: true })
    }
    await this.drain()

    return { stagingPath: this.stagingPath, files: final.files.length, bytes: final.totalBytes }
  }

  async close(): Promise<void> {
    for (const uploader of this.uploaders) {
      try { await uploader.close() } catch { }
    }
  }

  private schedule(file: BundleFile): void {
    if (this.uploaded.get(file.path) === file.stamp || this.inFlight.has(file.path)) return
    const at = this.queue.findIndex(job => job.file.path === file.path)
    if (at !== -1) {
      if (this.queue[at].file.stamp === file.stamp) {
        this.queue[at].strict = true
        return
      }
      this.queue.splice(at, 1)
    }
    this.enqueue({ file, replace: this.uploaded.has(file.path), strict: true })
  }

  private enqueue(job: Job): void {
    const at = this.queue.findIndex(queued => queued.file.bytes < job.file.bytes)
    if (at === -1) this.queue.push(job)
    else this.queue.splice(at, 0, job)
    this.pump()
  }

  private pump(): void {
    while (this.failure === null && this.idle.length > 0 && this.queue.length > 0) {
      const uploader = this.idle.pop()!
      const job = this.queue.shift()!
      void this.run(uploader, job)
    }
    this.settle()
  }

  private async run(uploader: BundleUploader, job: Job): Promise<void> {
    const { file } = job
    const remote = joinRemote(this.stagingPath, file.path)
    this.inFlight.set(file.path, 0)
    try {
      await this.ensureDirectory(uploader, parentOf(file.path))
      if (job.replace) await removeIfPresent(uploader, remote)
      const sent = await uploader.uploadFile(`${this.appPath}/${file.path}`, remote, bytes => {
        this.inFlight.set(file.path, bytes)
        this.report(file.path)
      })
      if (sent !== file.bytes && job.strict) {
        throw new Error(`deploy: ${file.path} went up as ${sent} bytes, expected ${file.bytes}`)
      }
      this.uploaded.set(file.path, sent === file.bytes ? file.stamp : "")
      this.sentBytes += sent
    } catch (error) {
      if (job.strict) {
        if (this.failure === null) this.failure = error
      } else {
        this.uploaded.set(file.path, "")
      }
    } finally {
      this.inFlight.delete(file.path)
      this.idle.push(uploader)
      this.report(file.path)
      this.pump()
    }
  }

  private ensureDirectory(uploader: BundleUploader, relative: string): Promise<void> {
    const known = this.directories.get(relative)
    if (known !== undefined) return known
    const made = this.ensureDirectory(uploader, parentOf(relative))
      .then(() => uploader.makeDirectory(joinRemote(this.stagingPath, relative)))
    this.directories.set(relative, made)
    made.catch(() => this.directories.delete(relative))
    return made
  }

  private report(file: string): void {
    let sent = this.sentBytes
    for (const bytes of this.inFlight.values()) sent += bytes
    this.options.onUpload?.(file, Math.min(sent, this.plannedBytes), this.plannedBytes)
  }

  private drain(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject })
      this.settle()
    })
  }

  private settle(): void {
    const busy = this.idle.length < this.uploaders.length
    if (this.failure === null && (busy || this.queue.length > 0)) return
    const waiters = this.waiters.splice(0)
    for (const waiter of waiters) {
      if (this.failure !== null) waiter.reject(this.failure)
      else waiter.resolve()
    }
  }
}

async function removeIfPresent(uploader: BundleUploader, remote: string): Promise<void> {
  if (await uploader.exists(remote)) await uploader.removeTree(remote)
}

function parentOf(path: string): string {
  const at = path.lastIndexOf("/")
  return at === -1 ? "" : path.slice(0, at)
}
