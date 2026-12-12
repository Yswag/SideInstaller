import {
  crc32, crc32Files, readFileChunks, readFileRange, readZipIndex, utf8, zipDataOffset,
  type Bytes, type ZipIndexEntry,
} from "../util"
import {
  ConduitSession, METHOD_DEFLATED, METHOD_STORED, STANDARD_DIRECTORY_MODE, STANDARD_FILE_MODE, SYMLINK_MODE,
  directoryRecord, type ConduitRecord,
} from "./conduit"
import type { InstallProgress } from "./installation"
import type { ByteStream } from "./stream"

const READ_CHUNK = 4 * 1024 * 1024
const TYPE_MASK = 0o170000
const TYPE_FILE = 0o100000
const TYPE_DIRECTORY = 0o040000
const TYPE_LINK = 0o120000

export interface BundleNode {
  kind: "file" | "link" | "directory"
  bytes: number
  stamp: string
}

export interface StreamingOptions {
  bundleName: string
  ipaPath: string
  label?: string
  onUpload?: (file: string, sent: number, total: number) => void
  /** Where the upload's time went, for a probe that needs the breakdown. */
  onTiming?: (timing: StreamTiming) => void
}

/**
 * The upload, split into what was ours and what was the transport's.
 *
 * `waitMs` is time inside a write waiting for the tunnel to take the bytes; `localMs` is everything
 * between them — reading the IPA, building headers, and the scheduler hops in between.
 */
export interface StreamTiming {
  records: number
  wireBytes: number
  planMs: number
  uploadMs: number
  waitMs: number
  localMs: number
}

export interface StreamedBundle {
  files: number
  bytes: number
  restarted: boolean
}

interface Planned {
  record: ConduitRecord
  body: () => Iterable<Bytes>
}

function manager(): any {
  const value: any = (globalThis as any).FileManager
  if (value === undefined) throw new Error("stream-install: this build has no FileManager")
  return value
}

function kindOf(type: unknown): BundleNode["kind"] {
  if (type === "NSFileTypeDirectory" || type === "directory") return "directory"
  if (type === "NSFileTypeSymbolicLink" || type === "link") return "link"
  return "file"
}

export function snapshotBundle(root: string): Map<string, BundleNode> {
  const fm = manager()
  const entries = (fm.readDirectorySync(root, true) as string[])
    .filter(entry => entry.split("/").every(part => part !== "" && part !== "." && part !== ".."))
  const parents = new Set<string>()
  for (const entry of entries) {
    for (let at = entry.indexOf("/"); at !== -1; at = entry.indexOf("/", at + 1)) parents.add(entry.slice(0, at))
  }
  const nodes = new Map<string, BundleNode>()
  for (const entry of entries.sort()) {
    if (parents.has(entry)) {
      nodes.set(entry, { kind: "directory", bytes: 0, stamp: "" })
      continue
    }
    const stat = fm.statSync(`${root}/${entry}`)
    const kind = kindOf(stat.type)
    const bytes = kind === "directory" ? 0 : Number(stat.size ?? 0)
    nodes.set(entry, { kind, bytes, stamp: kind === "directory" ? "" : `${bytes}:${Number(stat.modificationDate ?? 0)}` })
  }
  return nodes
}

function parentOf(path: string): string {
  const at = path.lastIndexOf("/")
  return at === -1 ? "" : path.slice(0, at)
}

function indexOf(ipaPath: string): Map<string, ZipIndexEntry> {
  try {
    return readZipIndex(ipaPath)
  } catch {
    return new Map()
  }
}

export class StreamingInstaller {
  private readonly index: Map<string, ZipIndexEntry>
  private readonly prefix: string
  private readonly initial: Map<string, BundleNode>
  private readonly sentFiles = new Map<string, string>()
  private readonly sentDirectories = new Set<string>()
  private session: ConduitSession | null = null
  private chain: Promise<void> = Promise.resolve()
  private failure: unknown = null
  private sentBytes = 0
  private plannedBytes = 0
  private sessions = 0
  private waitMs = 0
  private uploadMs = 0
  private recordsSent = 0
  private readonly planMs: number

  private constructor(
    private readonly appPath: string,
    private readonly openStream: () => Promise<ByteStream>,
    private readonly options: StreamingOptions,
  ) {
    const began = Date.now()
    this.index = indexOf(options.ipaPath)
    this.prefix = `Payload/${options.bundleName}/`
    this.initial = snapshotBundle(appPath)
    this.planMs = Date.now() - began
    for (const [path, node] of this.initial) {
      if (node.kind !== "directory") this.plannedBytes += this.ipaEntry(path)?.compressedSize ?? node.bytes
    }
  }

  static async open(appPath: string, openStream: () => Promise<ByteStream>, options: StreamingOptions): Promise<StreamingInstaller> {
    const installer = new StreamingInstaller(appPath, openStream, options)
    await installer.startSession()
    return installer
  }

  stage(include: (relative: string) => boolean): void {
    for (const [path, node] of this.initial) {
      if (node.kind === "directory" || !include(path)) continue
      const planned = this.fromArchive(path, node)
      if (planned !== null) this.enqueue(() => this.send(path, node.stamp, planned))
    }
  }

  async finish(onInstall?: (progress: InstallProgress) => void): Promise<StreamedBundle> {
    await this.chain
    const final = snapshotBundle(this.appPath)
    let restarted = false
    const stale = [...this.sentFiles].some(([path, stamp]) => final.get(path)?.stamp !== stamp)
    if (this.failure !== null || stale) {
      restarted = true
      await this.startSession()
    }

    const pending = [...final].filter(([path, node]) => node.kind !== "directory" && !this.sentFiles.has(path))
    const fromDisk = pending.filter(([path, node]) =>
      node.kind === "file" && (node.stamp !== this.initial.get(path)?.stamp || this.fromArchive(path, node) === null))
    const crcs = await crc32Files(fromDisk.map(([path]) => `${this.appPath}/${path}`))

    const plans = pending.map(([path, node]) => {
      const unchanged = node.stamp === this.initial.get(path)?.stamp
      const planned = (unchanged ? this.fromArchive(path, node) : null) ?? this.fromDisk(path, node, crcs)
      return { path, node, planned }
    })
    this.plannedBytes = this.sentBytes + plans.reduce((sum, plan) => sum + plan.planned.record.compressedSize, 0)

    for (const [path, node] of final) {
      if (node.kind === "directory") await this.ensureDirectory(path)
    }
    for (const plan of plans) await this.send(plan.path, plan.node.stamp, plan.planned)

    await this.requireSession().complete(onInstall)
    let bytes = 0
    let files = 0
    for (const node of final.values()) {
      if (node.kind === "directory") continue
      files++
      bytes += node.bytes
    }
    return { files, bytes, restarted }
  }

  async close(): Promise<void> {
    const session = this.session
    this.session = null
    if (session !== null) {
      try { await session.close() } catch { }
    }
  }

  private async startSession(): Promise<void> {
    await this.close()
    this.sentFiles.clear()
    this.sentDirectories.clear()
    this.sentBytes = 0
    this.failure = null
    this.sessions++
    const label = this.options.label ?? "sideinstaller-stream"
    const staging = `sideinstaller-${Date.now()}-${this.sessions}.ipa`
    const session = await ConduitSession.open(await this.openStream(), label, staging)
    this.session = session
    let records = 2
    let bytes = 0
    for (const node of this.initial.values()) {
      records++
      bytes += node.bytes
    }
    await session.begin(records, bytes)
    await session.writeRecord(directoryRecord("Payload"), [])
    await session.writeRecord(directoryRecord(`Payload/${this.options.bundleName}`, this.directoryMode("")), [])
    this.sentDirectories.add("")
  }

  private requireSession(): ConduitSession {
    if (this.session === null) throw new Error("stream-install: the stream is closed")
    return this.session
  }

  private enqueue(task: () => Promise<void>): void {
    this.chain = this.chain.then(async () => {
      if (this.failure !== null) return
      try {
        await task()
      } catch (error) {
        this.failure = error
      }
    })
  }

  private async ensureDirectory(path: string): Promise<void> {
    if (this.sentDirectories.has(path)) return
    await this.ensureDirectory(parentOf(path))
    await this.requireSession().writeRecord(directoryRecord(this.prefix + path, this.directoryMode(path)), [])
    this.sentDirectories.add(path)
  }

  private async send(path: string, stamp: string, planned: Planned): Promise<void> {
    await this.ensureDirectory(parentOf(path))
    const before = this.sentBytes
    const began = Date.now()
    await this.requireSession().writeRecord(planned.record, planned.body(), {
      onBytes: sent => {
        this.sentBytes = before + sent
        this.options.onUpload?.(path, Math.min(this.sentBytes, this.plannedBytes), this.plannedBytes)
      },
      onWait: ms => { this.waitMs += ms },
    })
    this.uploadMs += Date.now() - began
    this.recordsSent++
    this.options.onTiming?.({
      records: this.recordsSent,
      wireBytes: this.sentBytes,
      planMs: this.planMs,
      uploadMs: this.uploadMs,
      waitMs: this.waitMs,
      localMs: this.uploadMs - this.waitMs,
    })
    this.sentBytes = before + planned.record.compressedSize
    this.sentFiles.set(path, stamp)
    this.options.onUpload?.(path, Math.min(this.sentBytes, this.plannedBytes), this.plannedBytes)
  }

  private ipaEntry(path: string): ZipIndexEntry | undefined {
    return this.index.get(this.prefix + path)
  }

  private directoryMode(path: string): number {
    const entry = this.index.get(path === "" ? this.prefix : `${this.prefix}${path}/`)
    return entry !== undefined && (entry.mode & TYPE_MASK) === TYPE_DIRECTORY ? entry.mode : STANDARD_DIRECTORY_MODE
  }

  private fromArchive(path: string, node: BundleNode): Planned | null {
    const entry = this.ipaEntry(path)
    if (entry === undefined || (entry.flags & 1) !== 0) return null
    const type = entry.mode & TYPE_MASK
    if (node.kind === "link" ? type !== TYPE_LINK : type === TYPE_LINK) return null
    if (node.kind === "file" && entry.size !== node.bytes) return null
    const mode = type === 0 ? STANDARD_FILE_MODE : entry.mode
    const name = this.prefix + path
    const ipaPath = this.options.ipaPath
    if (entry.method === METHOD_STORED || entry.method === METHOD_DEFLATED) {
      return {
        record: { name, mode, method: entry.method, crc: entry.crc, compressedSize: entry.compressedSize, size: entry.size },
        body: () => readFileRange(ipaPath, zipDataOffset(ipaPath, entry), entry.compressedSize, READ_CHUNK),
      }
    }
    if (node.kind !== "file") return null
    const disk = `${this.appPath}/${path}`
    return {
      record: { name, mode, method: METHOD_STORED, crc: entry.crc, compressedSize: entry.size, size: entry.size },
      body: () => readFileChunks(disk, READ_CHUNK),
    }
  }

  private fromDisk(path: string, node: BundleNode, crcs: Map<string, number>): Planned {
    const absolute = `${this.appPath}/${path}`
    const entry = this.ipaEntry(path)
    const name = this.prefix + path
    if (node.kind === "link") {
      const target = utf8(String(manager().destinationOfSymbolicLink(absolute)))
      const mode = entry !== undefined && (entry.mode & TYPE_MASK) === TYPE_LINK ? entry.mode : SYMLINK_MODE
      return {
        record: { name, mode, method: METHOD_STORED, crc: crc32(target), compressedSize: target.length, size: target.length },
        body: () => [target],
      }
    }
    const crc = crcs.get(absolute)
    if (crc === undefined) throw new Error(`stream-install: no checksum for ${path}`)
    const mode = entry !== undefined && (entry.mode & TYPE_MASK) === TYPE_FILE ? entry.mode : STANDARD_FILE_MODE
    return {
      record: { name, mode, method: METHOD_STORED, crc, compressedSize: node.bytes, size: node.bytes },
      body: () => readFileChunks(absolute, READ_CHUNK),
    }
  }
}
