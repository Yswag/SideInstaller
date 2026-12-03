// Getting a signed bundle onto the device: enumerate it, stream it into `/PublicStaging`, then ask
// `installation_proxy` to install it.
//
// The upload is deliberately file-at-a-time rather than "read the whole tree into memory and send
// it": a signed app is tens of megabytes, and the runtime's own byte reader returns an ArrayBuffer
// per call, so holding them all would be the one place this project could exhaust memory.
import { joinRemote } from "./afc"
import type { InstallationProxy } from "./installation"
import type { BundleUploader } from "./uploader"
import { stagingPath } from "./installation"

function fs(): any {
  const manager: any = (globalThis as any).FileManager
  if (manager === undefined) throw new Error("deploy: this build has no FileManager")
  return manager
}

export interface BundleContents {
  /** Files, relative paths, with their sizes. */
  files: Array<{ path: string, bytes: number }>
  /** Directories, relative paths. */
  directories: string[]
  totalBytes: number
}

/**
 * Walks a bundle and describes it without reading it.
 *
 * Sizes come from `statSync` so the progress total is known before anything is read.
 */
export function describeBundle(root: string): BundleContents {
  const manager = fs()
  const files: BundleContents["files"] = []
  const directories: string[] = []
  let totalBytes = 0

  const walk = (relative: string) => {
    const absolute = relative === "" ? root : `${root}/${relative}`
    const names = (manager.readDirectorySync(absolute) as string[]).slice().sort()
    for (const name of names) {
      if (name === "." || name === "..") continue
      const child = relative === "" ? name : `${relative}/${name}`
      const childAbsolute = `${root}/${child}`
      if (manager.isDirectorySync(childAbsolute)) {
        directories.push(child)
        walk(child)
        continue
      }
      const size = Number(manager.statSync(childAbsolute).size ?? 0)
      totalBytes += size
      files.push({ path: child, bytes: size })
    }
  }
  walk("")

  return { files, directories, totalBytes }
}

export interface DeployOptions {
  /**
   * The bundle's FILE NAME under `/PublicStaging`, extension included: `"SideStore.app"` stages to
   * `/PublicStaging/SideStore.app`. The extension is not added for you, because a nested bundle
   * can be a `.appex` or a `.framework` and guessing which would be wrong half the time.
   */
  bundleName: string
  onUpload?: (file: string, sent: number, total: number) => void
  onInstall?: (status: string, percent: number | null) => void
}

export interface DeployResult {
  stagingPath: string
  files: number
  bytes: number
}

/**
 * Uploads a signed bundle and installs it.
 *
 * `install` is only called after every byte has landed, because `installation_proxy` copies from
 * `/PublicStaging` itself: a partial tree would install a truncated app, and the device reports
 * that as an unhelpful "package could not be found".
 */
export async function deployBundle(
  appPath: string,
  uploader: BundleUploader,
  installer: InstallationProxy,
  options: DeployOptions,
): Promise<DeployResult> {
  const contents = describeBundle(appPath)
  const remote = stagingPath(options.bundleName)

  // The staging directory itself, before anything goes into it. `describeBundle` lists only what is
  // *inside* the bundle, and a nested `mkdir` does not create its parents, so without this line every
  // file is opened in a directory that does not exist. Upstream creates exactly this one, and nothing
  // else (isideload's `install.rs`, `ensure_public_staging` in idevice).
  //
  // An earlier run's tree is removed first rather than overwritten file by file: a half-uploaded
  // bundle left behind would be installed as a truncated app.
  if (await uploader.exists(remote)) await uploader.removeTree(remote)
  await uploader.makeDirectory(remote)

  const directories = contents.directories.slice().sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))
  for (const directory of directories) await uploader.makeDirectory(joinRemote(remote, directory))

  let uploaded = 0
  for (const file of contents.files) {
    const sent = await uploader.uploadFile(`${appPath}/${file.path}`, joinRemote(remote, file.path),
      bytes => options.onUpload?.(file.path, uploaded + bytes, contents.totalBytes))
    if (sent !== file.bytes) {
      throw new Error(`deploy: ${file.path} went up as ${sent} bytes, expected ${file.bytes}`)
    }
    uploaded += sent
    options.onUpload?.(file.path, uploaded, contents.totalBytes)
  }

  await installer.install(remote, {
    onProgress: progress => {
      options.onInstall?.(progress.status, progress.percent ?? null)
    },
  })

  return { stagingPath: remote, files: contents.files.length, bytes: uploaded }
}

function depth(path: string): number {
  return path.split("/").filter(part => part.length > 0).length
}
