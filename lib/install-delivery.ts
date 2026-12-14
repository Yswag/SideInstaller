import { deliverArchive, openDelivery, type ArchiveStage, type DeviceLink, type InstallProgress } from "./rsd"
import {
  ArchiveSource, ArchiveSourceUnsupportedError, DirectorySource, untouchedBySigning, type BundleSource,
} from "./sign"
import { planIpaHead, planIpaTail, readZipDirectory, unpackIpa } from "./util"

export type PreparedKind = "archive" | "tree"

export interface PreparedBundle {
  kind: PreparedKind
  appPath: string
  bundleName: string
  source: BundleSource
  pendingBytes: number
}

export interface DeliveryHandlers {
  sign(prepared: PreparedBundle): Promise<void>
  onUpload?(sent: number, total: number): void
  onInstall?(progress: InstallProgress): void
  onStage?(stage: ArchiveStage): void
}

export interface Delivered {
  files: number
  bytes: number
}

function manager(): any {
  return (globalThis as any).FileManager
}

export async function prepareBundle(ipaPath: string, workDir: string, kind: PreparedKind): Promise<PreparedBundle> {
  if (kind === "archive") {
    try {
      const archive = await ArchiveSource.open(ipaPath, workDir)
      return {
        kind, appPath: archive.appPath, bundleName: archive.bundleName, source: archive,
        pendingBytes: archive.stats.extractedBytes,
      }
    } catch (error) {
      if (!(error instanceof ArchiveSourceUnsupportedError)) throw error
    }
  }
  const unpacked = await unpackIpa(ipaPath, workDir)
  return {
    kind: "tree", appPath: unpacked.appPath, bundleName: unpacked.bundleName, source: new DirectorySource(),
    pendingBytes: 0,
  }
}

function filesUnder(root: string): string[] {
  const files = manager()
  const found: string[] = []
  const visit = (relative: string) => {
    const absolute = relative === "" ? root : `${root}/${relative}`
    for (const name of files.readDirectorySync(absolute) as string[]) {
      const child = relative === "" ? name : `${relative}/${name}`
      if (files.isDirectorySync(`${root}/${child}`)) visit(child)
      else found.push(child)
    }
  }
  visit("")
  return found
}

function replacedBySigning(path: string): boolean {
  return path.split("/").some(part => part === "_CodeSignature" || part === "CodeResources")
}

export async function deliverSigned(
  ipaPath: string, prepared: PreparedBundle, device: DeviceLink, glue: string, handlers: DeliveryHandlers,
): Promise<Delivered> {
  const prefix = `Payload/${prepared.bundleName}/`
  const entries = prepared.source instanceof ArchiveSource ? prepared.source.entries : readZipDirectory(ipaPath)
  const archived = entries
    .filter(entry => entry.type === "file" && entry.path.startsWith(prefix))
    .map(entry => entry.path.slice(prefix.length))
  const untouched = untouchedBySigning(prepared.appPath, prepared.source)
  const kept = archived.filter(untouched)
  const keptSet = new Set(kept)
  const head = planIpaHead({ source: ipaPath, bundleName: prepared.bundleName, kept, entries })

  let written = 0
  const tail = (async () => {
    await handlers.sign(prepared)
    const fresh = filesUnder(prepared.appPath).filter(path => !keptSet.has(path))
    const freshSet = new Set(fresh)
    const lost = archived.filter(path => !keptSet.has(path) && !freshSet.has(path) && !replacedBySigning(path))
    if (lost.length > 0) {
      throw new Error(`delivery: ${lost.length} of the archive's files are neither copied nor signed: ${lost.slice(0, 3).join(", ")}`)
    }
    const planned = await planIpaTail({ appPath: prepared.appPath, bundleName: prepared.bundleName, head, fresh, glue })
    written = planned.written
    return planned.ranges
  })()

  const delivered = await deliverArchive(device, { head: head.ranges, tail, expectedBytes: prepared.pendingBytes }, {
    archiveName: `${prepared.bundleName}.ipa`,
    ...(handlers.onUpload !== undefined ? { onUpload: handlers.onUpload } : {}),
    ...(handlers.onInstall !== undefined ? { onInstall: handlers.onInstall } : {}),
    ...(handlers.onStage !== undefined ? { onStage: handlers.onStage } : {}),
  })
  return { files: head.records.length + written, bytes: delivered.bytes }
}

export async function deliverAsFolder(
  device: DeviceLink,
  prepared: PreparedBundle,
  handlers: { onUpload?: (file: string, sent: number, total: number) => void, onInstall: (progress: InstallProgress) => void },
): Promise<Delivered> {
  const delivery = await openDelivery(device, prepared.appPath, {
    bundleName: prepared.bundleName,
    ...(handlers.onUpload !== undefined ? { onUpload: handlers.onUpload } : {}),
  })
  try {
    delivery.stage(() => true)
    return await delivery.finish(handlers.onInstall)
  } finally {
    await delivery.close()
  }
}
