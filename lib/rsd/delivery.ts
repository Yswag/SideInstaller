import { BundleStager } from "./deploy"
import type { DeviceLink } from "./device"
import { InstallationProxy, type InstallProgress } from "./installation"
import { SERVICES } from "./stream"
import { openBundleUploader, type BundleUploader } from "./uploader"
import { fileSize } from "../util"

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

export interface ArchiveDeliveryOptions {
  /** What the file is called in `/PublicStaging`, extension included. */
  archiveName: string
  onUpload?: (sent: number, total: number) => void
  onInstall?: (progress: InstallProgress) => void
}

/**
 * Sends a signed bundle up as one archive and has the device install it.
 *
 * A bundle is a few hundred files and an AFC upload pays a round trip for each of them; an archive
 * is one file, and the transfer runs at the link's own speed instead of at the cost of creating
 * files. The device unpacks it into its own staging area, which it does for every IPA it installs.
 */
export async function deliverArchive(
  device: DeviceLink, localPath: string, options: ArchiveDeliveryOptions,
): Promise<DeliveredBundle> {
  const remote = `/PublicStaging/${options.archiveName}`
  const total = fileSize(localPath)
  const uploader = await openBundleUploader(device, "sideinstaller-archive")
  try {
    if (await uploader.exists(remote)) await uploader.removeTree(remote)
    const sent = await uploader.uploadFile(localPath, remote, bytes => options.onUpload?.(bytes, total))
    if (sent !== total) throw new Error(`delivery: ${localPath} went up as ${sent} of ${total} bytes`)
    options.onUpload?.(sent, total)
  } finally {
    // Released before the install: installd needs the file, not the connection that wrote it, and a
    // lent AFC session left open through a two-minute install is one more thing in the way.
    await uploader.close()
  }

  const installer = await InstallationProxy.connect(await device.open(SERVICES.installationProxy), "installer")
  try {
    await installer.install(remote, { onProgress: options.onInstall })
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
