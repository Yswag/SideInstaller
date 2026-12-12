import { CONDUIT_SERVICE } from "./conduit"
import { BundleStager } from "./deploy"
import type { DeviceLink } from "./device"
import { InstallationProxy, type InstallProgress } from "./installation"
import { StreamingInstaller, type StreamTiming } from "./stream-install"
import { SERVICES } from "./stream"
import { openBundleUploader, type BundleUploader } from "./uploader"

const UPLOAD_STREAMS = 3

export type DeliveryMethod = "afc" | "stream"

export interface DeliveryOptions {
  bundleName: string
  ipaPath: string
  onUpload?: (file: string, sent: number, total: number) => void
  onTiming?: (timing: StreamTiming) => void
}

export interface DeliveredBundle {
  files: number
  bytes: number
  restarted: boolean
}

export interface BundleDelivery {
  readonly method: DeliveryMethod
  stage(include: (relative: string) => boolean): void
  finish(onInstall?: (progress: InstallProgress) => void): Promise<DeliveredBundle>
  close(): Promise<void>
}

export function streamingAvailable(device: DeviceLink): boolean {
  return device.handshake.services.has(CONDUIT_SERVICE)
}

export async function openDelivery(
  device: DeviceLink, wanted: DeliveryMethod, appPath: string, options: DeliveryOptions,
): Promise<BundleDelivery> {
  if (wanted === "stream" && streamingAvailable(device)) return openStreamDelivery(device, appPath, options)
  return openAfcDelivery(device, appPath, options)
}

async function openStreamDelivery(device: DeviceLink, appPath: string, options: DeliveryOptions): Promise<BundleDelivery> {
  const installer = await StreamingInstaller.open(appPath, () => device.open(CONDUIT_SERVICE), {
    bundleName: options.bundleName,
    ipaPath: options.ipaPath,
    label: "sideinstaller-stream",
    onUpload: options.onUpload,
    onTiming: options.onTiming,
  })
  return {
    method: "stream",
    stage: include => installer.stage(include),
    finish: async onInstall => {
      try {
        return await installer.finish(onInstall)
      } finally {
        await installer.close()
      }
    },
    close: () => installer.close(),
  }
}

async function openAfcDelivery(device: DeviceLink, appPath: string, options: DeliveryOptions): Promise<BundleDelivery> {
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
    method: "afc",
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
      return { files: staged.files, bytes: staged.bytes, restarted: false }
    },
    close,
  }
}
