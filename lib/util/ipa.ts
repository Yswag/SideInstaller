/**
 * IPA unpacking: an archive in, `Payload/<name>.app` out.
 *
 * Everything goes through the `FileManager` namespace — `existsSync`, `readDirectorySync`,
 * `removeSync`, `unzip`. There is no instance API here (`FileManager.iCloud()`, `joinPath`, `mkdir`,
 * `listDirectory` do not exist in this runtime), and the path helpers are properties, not calls.
 */
import { fromBase64 } from "./bytes"
import { asDict, parsePlist, str, type PlistDict } from "./plist"
import { pythonHeld, pythonHosted, runPython, type PythonRunner } from "./python"

export interface IpaManifest {
  identifier: string | null
  version: string | null
  name: string | null
  guestIdentifier: string | null
}

export const SIDE_STORE_GUEST_INFO = "Frameworks/SideStoreApp.framework/Info.plist"

export function manifestFromPlists(info: PlistDict, guest: PlistDict | null): IpaManifest {
  return {
    identifier: str(info, "CFBundleIdentifier") ?? null,
    version: str(info, "CFBundleShortVersionString") ?? null,
    name: str(info, "CFBundleDisplayName") ?? str(info, "CFBundleName") ?? null,
    guestIdentifier: guest === null ? null : str(guest, "CFBundleIdentifier") ?? null,
  }
}

export function readUnpackedManifest(appPath: string): IpaManifest {
  const manager = fm()
  const read = (path: string): PlistDict => {
    const raw = manager.readAsBytesSync(path)
    return asDict(parsePlist(raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer)))
  }
  const guestPath = `${appPath}/${SIDE_STORE_GUEST_INFO}`
  return manifestFromPlists(read(`${appPath}/Info.plist`), manager.existsSync(guestPath) ? read(guestPath) : null)
}

const MANIFEST_MARK = "@manifest "

export function ipaManifestScript(ipaPath: string): string {
  return [
    "import base64, json, re, zipfile",
    "APP_INFO = re.compile(r\"^Payload/[^/]+\\.app/Info\\.plist$\")",
    "result = {}",
    "try:",
    `    with zipfile.ZipFile(${JSON.stringify(ipaPath)}) as archive:`,
    "        names = archive.namelist()",
    "        info = next(name for name in names if APP_INFO.match(name))",
    "        result[\"info\"] = base64.b64encode(archive.read(info)).decode()",
    `        guest = info[:-len("Info.plist")] + ${JSON.stringify(SIDE_STORE_GUEST_INFO)}`,
    "        if guest in names:",
    "            result[\"guest\"] = base64.b64encode(archive.read(guest)).decode()",
    "except Exception as problem:",
    "    result[\"error\"] = str(problem)",
    `print(${JSON.stringify(MANIFEST_MARK)} + json.dumps(result))`,
  ].join("\n")
}

function plistFromBase64(encoded: unknown): PlistDict | null {
  if (typeof encoded !== "string") return null
  return asDict(parsePlist(fromBase64(encoded)))
}

export function parseIpaManifestOutput(output: string): IpaManifest | null {
  const line = output.split("\n").reverse().find(candidate => candidate.startsWith(MANIFEST_MARK))
  if (line === undefined) return null
  try {
    const parsed = JSON.parse(line.slice(MANIFEST_MARK.length))
    const info = plistFromBase64(parsed?.info)
    if (info === null) return null
    return manifestFromPlists(info, plistFromBase64(parsed?.guest))
  } catch {
    return null
  }
}

export async function readIpaManifest(
  ipaPath: string, run: PythonRunner | null = pythonHosted() || typeof (globalThis as any).Python?.run === "function" ? runPython : null,
): Promise<IpaManifest | null> {
  if (run === null || (pythonHeld() && !pythonHosted())) return null
  try {
    const result = await run(ipaManifestScript(ipaPath))
    return result.exitCode === 0 ? parseIpaManifestOutput(result.output) : null
  } catch {
    return null
  }
}

export interface UnpackedIpa {
  /** The `.app` bundle directory, `Payload/<name>.app` inside `workDir`. */
  appPath: string
  /** The bundle's file name, extension included: `"SideStore.app"`. */
  bundleName: string
  /** The directory it was unpacked into. */
  workDir: string
}

function fm(): any {
  const manager: any = (globalThis as any).FileManager
  if (manager === undefined) throw new Error("ipas: this build has no FileManager")
  return manager
}

/** Everything this app writes under `tmp` lives here, so one sweep can reclaim all of it. */
export function temporaryRoot(): string {
  return `${fm().temporaryDirectory}/sideinstaller`
}

export function unpackDirectory(): string {
  return `${temporaryRoot()}/unpack`
}

export function archiveDirectory(): string {
  return `${temporaryRoot()}/ipa`
}

/** Where a downloaded archive lands. Same-named downloads replace each other. */
export function archivePath(name: string): string {
  const manager = fm()
  const directory = archiveDirectory()
  manager.createDirectorySync(directory, true)
  return `${directory}/${name.replace(/^\/+/, "")}`
}

/** A private copy of an archive the person picked, which the install step then owns. */
export function importedArchivePath(stamp: number): string {
  return archivePath(`import-${stamp}.ipa`)
}

/** Drops the unpacked bundle; the archive it came from is left alone for a retry. */
export function removeUnpackedDirectory(): void {
  const manager = fm()
  const directory = unpackDirectory()
  if (manager.existsSync(directory)) manager.removeSync(directory)
}

const LEGACY_NAMES = [
  "sideinstaller-install", "sideinstaller-describe-test", "sideinstaller-short-test",
  "sideinstaller-stager-test", "sideinstaller-uploader-test.bin",
]

function legacyTemporaryPaths(manager: any): string[] {
  const tmp = manager.temporaryDirectory
  return (manager.readDirectorySync(tmp) as string[])
    .filter(name => LEGACY_NAMES.includes(name) || /^sideinstaller-import-.+\.ipa$/.test(name))
    .map(name => `${tmp}/${name}`)
}

/**
 * Removes every temporary file this app owns, and reports how many it removed.
 *
 * Safe only while nothing is in flight: the archive an install is running on lives here too.
 */
export function sweepTemporary(): number {
  const manager = fm()
  const root = temporaryRoot()
  let removed = 0
  if (manager.existsSync(root)) {
    removed += (manager.readDirectorySync(root, true) as string[]).length
    manager.removeSync(root)
  }
  for (const path of legacyTemporaryPaths(manager)) {
    manager.removeSync(path)
    removed++
  }
  return removed
}

/** The `.app` directories directly under `Payload/`. A real IPA has exactly one. */
function appBundlesIn(manager: any, payloadDir: string): string[] {
  return (manager.readDirectorySync(payloadDir) as string[])
    .filter(name => name.endsWith(".app"))
    .filter(name => manager.isDirectorySync(`${payloadDir}/${name}`))
    .sort()
}

/**
 * Unpacks an IPA into `workDir` and returns the bundle inside it.
 *
 * The work directory is emptied first: contents left by an earlier run would shadow the archive,
 * and a stale `Payload/` reads exactly like this run's output. Whatever `workDir` holds is
 * disposable, so it is removed rather than added to.
 *
 * The archive is not validated beyond having a `Payload/` with one `.app` in it — this is a
 * `.ipa`, not a general-purpose unzipper.
 */
export async function unpackIpa(ipaPath: string, workDir: string): Promise<UnpackedIpa> {
  const manager = fm()

  if (!manager.existsSync(ipaPath)) {
    throw new Error(`unpackIpa: no archive at ${ipaPath}`)
  }
  if (manager.existsSync(workDir)) manager.removeSync(workDir)
  manager.createDirectorySync(workDir, true)

  await manager.unzip(ipaPath, workDir)

  const payloadDir = `${workDir}/Payload`
  if (!manager.existsSync(payloadDir)) {
    throw new Error(`unpackIpa: ${ipaPath} has no Payload directory`)
  }

  const bundles = appBundlesIn(manager, payloadDir)
  if (bundles.length === 0) {
    throw new Error(`unpackIpa: ${ipaPath} has no .app bundle in Payload/`)
  }
  if (bundles.length > 1) {
    // Not a decision to make here: an archive with two applications in it is not a build of one.
    throw new Error(`unpackIpa: ${ipaPath} has ${bundles.length} .app bundles in Payload/ — ${bundles.join(", ")}`)
  }

  return {
    appPath: `${payloadDir}/${bundles[0]}`,
    bundleName: bundles[0],
    workDir,
  }
}
