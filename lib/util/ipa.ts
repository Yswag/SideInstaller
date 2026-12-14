/**
 * IPA unpacking: an archive in, `Payload/<name>.app` out.
 *
 * Everything goes through the `FileManager` namespace — `existsSync`, `readDirectorySync`,
 * `removeSync`, `unzip`. There is no instance API here (`FileManager.iCloud()`, `joinPath`, `mkdir`,
 * `listDirectory` do not exist in this runtime), and the path helpers are properties, not calls.
 */
import { fromBase64 } from "./bytes"
import { rangesLength, type FileRange } from "./file"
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

const UNPACK_LIMITS = { entries: 1_000_000, bytes: 64 * 1024 * 1024 * 1024, ratio: 100_000 }

function archive(): any {
  const value: any = (globalThis as any).Archive
  if (value === undefined) throw new Error("ipas: this build has no Archive")
  return value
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
  const parent = workDir.slice(0, workDir.lastIndexOf("/"))
  if (parent !== "" && !manager.existsSync(parent)) manager.createDirectorySync(parent, true)

  await archive().extractZip({
    sourcePath: ipaPath,
    destinationPath: workDir,
    maxEntries: UNPACK_LIMITS.entries,
    maxEntryUncompressedBytes: UNPACK_LIMITS.bytes,
    maxUncompressedBytes: UNPACK_LIMITS.bytes,
    maxExpansionRatio: UNPACK_LIMITS.ratio,
  })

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

export type ArchiveRecord = [name: string, method: number, crc: number, compressed: number, size: number, offset: number]

export interface ArchiveHeadOptions {
  source: string
  bundleName: string
  kept: string[]
}

export interface ArchiveHead {
  ranges: FileRange[]
  records: ArchiveRecord[]
  bytes: number
}

export interface ArchiveTailOptions {
  appPath: string
  bundleName: string
  head: ArchiveHead
  fresh: string[] | null
  glue: string
}

export interface ArchiveTail {
  ranges: FileRange[]
  bytes: number
  written: number
  glue: string
}

export interface ArchivePlanOptions {
  source: string
  appPath: string
  bundleName: string
  kept: string[]
  glue: string
}

export interface ArchivePlan {
  ranges: FileRange[]
  bytes: number
  copied: number
  written: number
  glue: string
}

const HEAD_MARK = "@head "
const TAIL_MARK = "@tail "
const ZIP_LIMIT = 0xFFFFFFFF

function prefixOf(bundleName: string): string {
  return `Payload/${bundleName}/`
}

export function archiveHeadScript(options: ArchiveHeadOptions): string {
  return `import json, struct

SOURCE = ${JSON.stringify(options.source)}
PREFIX = ${JSON.stringify(prefixOf(options.bundleName))}
KEPT = set(json.loads(${JSON.stringify(JSON.stringify(options.kept))}))
LOCAL = b"PK\\x03\\x04"
CENTRAL = b"PK\\x01\\x02"
EOCD = b"PK\\x05\\x06"
LIMIT = ${ZIP_LIMIT}


def u16(buffer, at):
    return struct.unpack_from("<H", buffer, at)[0]


def read_directory(handle):
    handle.seek(0, 2)
    size = handle.tell()
    handle.seek(max(0, size - 65557))
    tail = handle.read()
    at = tail.rfind(EOCD)
    if at < 0:
        raise ValueError("no end of central directory")
    count = u16(tail, at + 10)
    length = struct.unpack_from("<I", tail, at + 12)[0]
    offset = struct.unpack_from("<I", tail, at + 16)[0]
    if count == 0xFFFF or length == LIMIT or offset == LIMIT:
        raise ValueError("zip64 archives are not handled")
    handle.seek(offset)
    directory = handle.read(length)
    entries = []
    at = 0
    for _ in range(count):
        if directory[at:at + 4] != CENTRAL:
            raise ValueError("malformed central directory")
        method = u16(directory, at + 10)
        crc, csize, usize = struct.unpack_from("<III", directory, at + 16)
        nlen = u16(directory, at + 28)
        elen = u16(directory, at + 30)
        clen = u16(directory, at + 32)
        local = struct.unpack_from("<I", directory, at + 42)[0]
        name = directory[at + 46:at + 46 + nlen].decode("utf-8")
        entries.append((name, method, crc, csize, usize, local))
        at += 46 + nlen + elen + clen
    return entries


parts = []
records = []
position = 0
with open(SOURCE, "rb") as source:
    for name, method, crc, csize, usize, local in read_directory(source):
        if name.endswith("/") or not name.startswith(PREFIX) or name[len(PREFIX):] not in KEPT:
            continue
        source.seek(local)
        header = source.read(30)
        if header[:4] != LOCAL:
            raise ValueError("no local header for " + name)
        span = 30 + u16(header, 26) + u16(header, 28) + csize
        records.append([name, method, crc, csize, usize, position])
        last = parts[-1] if parts else None
        if last is not None and last["offset"] + last["length"] == local:
            last["length"] += span
        else:
            parts.append({"path": SOURCE, "offset": local, "length": span})
        position += span

print(${JSON.stringify(HEAD_MARK)} + json.dumps({"ranges": parts, "records": records, "bytes": position}))
`
}

export function archiveTailScript(options: ArchiveTailOptions): string {
  return `import json, os, struct, zlib

GLUE = ${JSON.stringify(options.glue)}
APP = ${JSON.stringify(options.appPath)}
PREFIX = ${JSON.stringify(prefixOf(options.bundleName))}
RECORDS = json.loads(${JSON.stringify(JSON.stringify(options.head.records))})
FRESH = json.loads(${JSON.stringify(JSON.stringify(options.fresh))})
POSITION = ${options.head.bytes}
LOCAL = b"PK\\x03\\x04"
CENTRAL = b"PK\\x01\\x02"
EOCD = b"PK\\x05\\x06"
LIMIT = ${ZIP_LIMIT}

parts = []


def add(path, offset, length):
    if length == 0:
        return
    last = parts[-1] if parts else None
    if last is not None and last["path"] == path and last["offset"] + last["length"] == offset:
        last["length"] += length
    else:
        parts.append({"path": path, "offset": offset, "length": length})


records = [tuple(record) for record in RECORDS]
copied = set(record[0][len(PREFIX):] for record in records)
if FRESH is None:
    FRESH = []
    for root, _, files in os.walk(APP):
        for leaf in files:
            relative = os.path.relpath(os.path.join(root, leaf), APP).replace(os.sep, "/")
            if relative not in copied:
                FRESH.append(relative)
position = POSITION
with open(GLUE, "wb") as glue:
    for relative in sorted(FRESH):
        if relative in copied:
            raise ValueError(relative + " is both copied and written")
        full = os.path.join(APP, relative)
        size = os.path.getsize(full)
        crc = 0
        with open(full, "rb") as handle:
            for chunk in iter(lambda: handle.read(16 << 20), b""):
                crc = zlib.crc32(chunk, crc)
        crc &= LIMIT
        encoded = (PREFIX + relative).encode("utf-8")
        head = LOCAL + struct.pack("<HHHHHIIIHH", 20, 0, 0, 0, 0x21, crc, size, size, len(encoded), 0) + encoded
        add(GLUE, glue.tell(), len(head))
        glue.write(head)
        add(full, 0, size)
        records.append((PREFIX + relative, 0, crc, size, size, position))
        position += len(head) + size

    if position > LIMIT:
        raise ValueError("the archive would need zip64")
    directory_start = position
    tail = glue.tell()
    for name, method, crc, csize, usize, offset in records:
        encoded = name.encode("utf-8")
        glue.write(CENTRAL + struct.pack(
            "<HHHHHHIIIHHHHHII", 20, 20, 0, method, 0, 0x21, crc, csize, usize,
            len(encoded), 0, 0, 0, 0, 0o100644 << 16, offset,
        ))
        glue.write(encoded)
    directory_size = glue.tell() - tail
    glue.write(EOCD + struct.pack(
        "<HHHHIIH", 0, 0, len(records), len(records), directory_size, directory_start, 0,
    ))
    add(GLUE, tail, glue.tell() - tail)
    position += glue.tell() - tail

print(${JSON.stringify(TAIL_MARK)} + json.dumps({
    "ranges": parts,
    "bytes": position,
    "written": len(FRESH),
}))
`
}

function markedJson(output: string, mark: string): any {
  const line = output.split("\n").reverse().find(candidate => candidate.startsWith(mark))
  if (line === undefined) return null
  try {
    return JSON.parse(line.slice(mark.length))
  } catch {
    return null
  }
}

export function parseArchiveHeadOutput(output: string): ArchiveHead | null {
  const parsed = markedJson(output, HEAD_MARK)
  if (!Array.isArray(parsed?.ranges) || !Array.isArray(parsed?.records) || typeof parsed?.bytes !== "number") return null
  const ranges: FileRange[] = parsed.ranges
  if (rangesLength(ranges) !== parsed.bytes) return null
  return { ranges, records: parsed.records, bytes: parsed.bytes }
}

export function parseArchiveTailOutput(output: string, head: ArchiveHead, glue: string): ArchiveTail | null {
  const parsed = markedJson(output, TAIL_MARK)
  if (!Array.isArray(parsed?.ranges) || typeof parsed?.bytes !== "number") return null
  const ranges: FileRange[] = parsed.ranges
  if (head.bytes + rangesLength(ranges) !== parsed.bytes) return null
  return { ranges, bytes: parsed.bytes, written: Number(parsed.written ?? 0), glue }
}

function defaultRunner(): PythonRunner | null {
  return pythonHosted() || typeof (globalThis as any).Python?.run === "function" ? runPython : null
}

export function archivePlanningAvailable(): boolean {
  return defaultRunner() !== null && !(pythonHeld() && !pythonHosted())
}

async function runPlanning<T>(
  what: string, script: string, parse: (output: string) => T | null, run: PythonRunner | null,
): Promise<T> {
  if (run === null || (pythonHeld() && !pythonHosted())) {
    throw new Error(`ipa: planning the archive's ${what} needs Python, which this run does not have free`)
  }
  const result = await run(script)
  const parsed = result.exitCode === 0 ? parse(result.output) : null
  if (parsed === null) {
    const reason = result.cancelled === true ? "cancelled" : result.timedOut === true ? "timed out" : `exit ${result.exitCode}`
    throw new Error(`ipa: planning the archive's ${what} failed (${reason}): ${result.output.trim().slice(-400)}`)
  }
  return parsed
}

export function planIpaHead(options: ArchiveHeadOptions, run: PythonRunner | null = defaultRunner()): Promise<ArchiveHead> {
  return runPlanning("head", archiveHeadScript(options), parseArchiveHeadOutput, run)
}

export function planIpaTail(options: ArchiveTailOptions, run: PythonRunner | null = defaultRunner()): Promise<ArchiveTail> {
  return runPlanning("tail", archiveTailScript(options), output => parseArchiveTailOutput(output, options.head, options.glue), run)
}

export async function planIpa(options: ArchivePlanOptions, run: PythonRunner | null = defaultRunner()): Promise<ArchivePlan> {
  const head = await planIpaHead({ source: options.source, bundleName: options.bundleName, kept: options.kept }, run)
  const tail = await planIpaTail({ appPath: options.appPath, bundleName: options.bundleName, head, fresh: null, glue: options.glue }, run)
  return {
    ranges: [...head.ranges, ...tail.ranges],
    bytes: tail.bytes,
    copied: head.records.length,
    written: tail.written,
    glue: options.glue,
  }
}

