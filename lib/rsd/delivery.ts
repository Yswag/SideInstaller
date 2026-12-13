import { BundleStager } from "./deploy"
import type { DeviceLink } from "./device"
import { InstallationProxy, type InstallProgress } from "./installation"
import { SERVICES } from "./stream"
import { openBundleUploader, type BundleUploader } from "./uploader"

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
