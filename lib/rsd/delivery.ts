import { BundleStager } from "./deploy"
import type { DeviceLink } from "./device"
import { InstallationProxy, type InstallProgress } from "./installation"
import { SERVICES } from "./stream"
import { openBundleUploader, type BundleUploader } from "./uploader"
import { rangesLength, type FileRange } from "../util"

const UPLOAD_STREAMS = 3

export interface DeliveryOptions {
  bundleName: string
  onUpload?: (file: string, sent: number, total: number) => void
}

export interface DeliveredBundle {
  files: number
  bytes: number
}

export interface BundleDelivery {
  stage(include: (relative: string) => boolean): void
  finish(onInstall?: (progress: InstallProgress) => void): Promise<DeliveredBundle>
  close(): Promise<void>
}

export async function openDelivery(device: DeviceLink, appPath: string, options: DeliveryOptions): Promise<BundleDelivery> {
  const uploaders: BundleUploader[] = []
  try {
    for (let stream = 0; stream < UPLOAD_STREAMS; stream++) {
      uploaders.push(await openBundleUploader(device, `sideinstaller-upload-${stream}`))
    }
  } catch (error) {
    for (const uploader of uploaders) {
      try { await uploader.close() } catch { }
    }
    throw error
  }
  const stager = await BundleStager.open(appPath, uploaders, { bundleName: options.bundleName, onUpload: options.onUpload })
  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    await stager.close()
  }
  return {
    stage: include => stager.stage(include),
    finish: async onInstall => {
      const staged = await stager.finish()
      await close()
      const installer = await InstallationProxy.connect(await device.open(SERVICES.installationProxy), "installer")
      try {
        await installer.install(staged.stagingPath, { onProgress: onInstall })
      } finally {
        await installer.disconnect()
      }
      return { files: staged.files, bytes: staged.bytes }
    },
    close,
  }
}

export interface ArchiveParts {
  head: FileRange[]
  tail: Promise<FileRange[]>
  expectedBytes: number
}

export interface ArchiveDeliveryOptions {
  /** What the file is called in `/PublicStaging`, extension included. */
  archiveName: string
  onUpload?: (sent: number, total: number) => void
  onInstall?: (progress: InstallProgress) => void
  onStage?: (stage: ArchiveStage) => void
}

/**
 * The moments between an archive going up and the device saying anything about it.
 *
 * `uploaded` ends the transfer, `released` is after the AFC connection is gone, `installRequested`
 * is after the install call was made, and `installStarted` is the device's first progress report —
 * which for a large archive can be a long silence after the bytes are on the device.
 */
export type ArchiveStage = "uploaded" | "released" | "installRequested" | "installStarted"

/**
 * Sends a signed bundle up as one archive and has the device install it.
 *
 * A bundle is a few hundred files and an AFC upload pays a round trip for each of them; an archive
 * is one file, and the transfer runs at the link's own speed instead of at the cost of creating
 * files. The device unpacks it into its own staging area, which it does for every IPA it installs.
 */
export async function deliverArchive(
  device: DeviceLink, parts: ArchiveParts, options: ArchiveDeliveryOptions,
): Promise<DeliveredBundle> {
  const remote = `/PublicStaging/${options.archiveName}`
  parts.tail.catch(() => { })
  let total = rangesLength(parts.head) + parts.expectedBytes
  const uploader = await openBundleUploader(device, "sideinstaller-archive")
  let complete = false
  let head: Promise<number> | null = null
  try {
    if (await uploader.exists(remote)) await uploader.removeTree(remote)
    let sent: number
    if (uploader.appends) {
      const headBytes = rangesLength(parts.head)
      head = uploader.uploadRanges(parts.head, remote, bytes => options.onUpload?.(bytes, total))
      head.catch(() => { })
      const tail = await parts.tail
      total = headBytes + rangesLength(tail)
      const headSent = await head
      if (headSent !== headBytes) throw new Error(`delivery: ${options.archiveName} went up as ${headSent} of ${headBytes} bytes before the signed part`)
      sent = headSent + await uploader.uploadRanges(tail, remote, bytes => options.onUpload?.(headSent + bytes, total), { append: true })
    } else {
      const ranges = [...parts.head, ...await parts.tail]
      total = rangesLength(ranges)
      sent = await uploader.uploadRanges(ranges, remote, bytes => options.onUpload?.(bytes, total))
    }
    if (sent !== total) throw new Error(`delivery: ${options.archiveName} went up as ${sent} of ${total} bytes`)
    options.onUpload?.(sent, total)
    options.onStage?.("uploaded")
    complete = true
  } finally {
    if (!complete) {
      try {
        if (head !== null) await head.catch(() => 0)
        if (await uploader.exists(remote)) await uploader.removeTree(remote)
      } catch { }
    }
    // Released before the install: installd needs the file, not the connection that wrote it, and a
    // lent AFC session left open through a two-minute install is one more thing in the way.
    await uploader.close()
    options.onStage?.("released")
  }

  const installer = await InstallationProxy.connect(await device.open(SERVICES.installationProxy), "installer")
  options.onStage?.("installRequested")
  let started = false
  try {
    await installer.install(remote, {
      onProgress: progress => {
        if (!started) {
          started = true
          options.onStage?.("installStarted")
        }
        options.onInstall?.(progress)
      },
    })
  } finally {
    await installer.disconnect()
  }

  // The device has copied what it needs; the archive in `PublicStaging` is a gigabyte of nothing.
  try {
    const cleanup = await openBundleUploader(device, "sideinstaller-archive-cleanup")
    try {
      if (await cleanup.exists(remote)) await cleanup.removeTree(remote)
    } finally {
      await cleanup.close()
    }
  } catch { }
  return { files: 1, bytes: total }
}
