import { concat, crc32, utf8, writeXml, type Bytes, type PlistDict } from "../util"
import { readInstallStatus, type InstallProgress } from "./installation"
import { PlistStream, rsdCheckin, type ByteStream } from "./stream"

export const CONDUIT_SERVICE = "com.apple.streaming_zip_conduit.shim.remote"
export const STANDARD_DIRECTORY_MODE = 0o040755
export const STANDARD_FILE_MODE = 0o100644
export const SYMLINK_MODE = 0o120755
export const METHOD_STORED = 0
export const METHOD_DEFLATED = 8

const LOCAL_FILE_SIGNATURE = 0x04034b50
const MAX_ENTRY = 0xffffffff
const END_MARKER = new Uint8Array([0x50, 0x4b, 0x01, 0x02])
const METADATA_DIRECTORY = "META-INF/"
const METADATA_PATH = "META-INF/com.apple.ZipMetadata.plist"

/** What a caller may watch while one record goes out. */
export interface RecordHooks {
  onBytes?: (sent: number) => void
  /** How long one write spent waiting for the transport to take it. */
  onWait?: (ms: number) => void
}

export interface ConduitRecord {
  name: string
  mode: number
  method: number
  crc: number
  compressedSize: number
  size: number
}

export function directoryRecord(name: string, mode: number = STANDARD_DIRECTORY_MODE): ConduitRecord {
  return { name: name.endsWith("/") ? name : `${name}/`, mode, method: METHOD_STORED, crc: 0, compressedSize: 0, size: 0 }
}

export function localFileHeader(record: ConduitRecord): Bytes {
  if (record.size > MAX_ENTRY || record.compressedSize > MAX_ENTRY) {
    throw new Error(`conduit: ${record.name} is larger than 4 GiB, which the stream cannot carry`)
  }
  const name = utf8(record.name)
  const standard = record.name.endsWith("/") ? STANDARD_DIRECTORY_MODE : STANDARD_FILE_MODE
  const extra = new Uint8Array(record.mode === standard ? 0 : 6)
  if (extra.length > 0) {
    const view = new DataView(extra.buffer)
    extra[0] = 0x53
    extra[1] = 0x5a
    view.setUint16(2, 2, true)
    view.setUint16(4, record.mode & 0xffff, true)
  }
  const header = new Uint8Array(30)
  const view = new DataView(header.buffer)
  view.setUint32(0, LOCAL_FILE_SIGNATURE, true)
  view.setUint16(4, 20, true)
  view.setUint16(6, 0, true)
  view.setUint16(8, record.method, true)
  view.setUint16(10, 0, true)
  view.setUint16(12, 0x21, true)
  view.setUint32(14, record.crc >>> 0, true)
  view.setUint32(18, record.compressedSize, true)
  view.setUint32(22, record.size, true)
  view.setUint16(26, name.length, true)
  view.setUint16(28, extra.length, true)
  return concat(header, name, extra)
}

export function zipMetadata(records: number, totalBytes: number): Bytes {
  return utf8(writeXml({
    RecordCount: records + 2,
    StandardDirectoryPerms: STANDARD_DIRECTORY_MODE,
    StandardFilePerms: STANDARD_FILE_MODE,
    TotalUncompressedBytes: totalBytes,
    Version: 2,
  }))
}

export function conduitSetup(stagingName: string): PlistDict {
  return {
    InstallOptionsDictionary: { PackageType: "Developer" },
    InstallTransferredDirectory: true,
    MediaSubdir: `PublicStaging/${stagingName}`,
    UserInitiatedTransfer: false,
  }
}

export function conduitFailure(reply: PlistDict): string | null {
  const error = reply.Error
  if (typeof error === "string" && error.length > 0) return error
  if (typeof error === "number") return String(error)
  return null
}

export class ConduitSession {
  private readonly plists: PlistStream
  private began = false

  private constructor(private readonly stream: ByteStream) {
    this.plists = new PlistStream(stream)
  }

  static async open(stream: ByteStream, label: string, stagingName: string): Promise<ConduitSession> {
    try {
      await rsdCheckin(stream, label)
      const session = new ConduitSession(stream)
      await session.plists.send(conduitSetup(stagingName))
      return session
    } catch (error) {
      await stream.close?.()
      throw error
    }
  }

  async begin(estimatedRecords: number, estimatedBytes: number): Promise<void> {
    if (this.began) return
    this.began = true
    const metadata = zipMetadata(estimatedRecords, estimatedBytes)
    await this.writeRecord(directoryRecord(METADATA_DIRECTORY), [])
    await this.writeRecord({
      name: METADATA_PATH, mode: STANDARD_FILE_MODE, method: METHOD_STORED,
      crc: crc32(metadata), compressedSize: metadata.length, size: metadata.length,
    }, [metadata])
  }

  async writeRecord(record: ConduitRecord, body: Iterable<Bytes>, hooks?: RecordHooks): Promise<void> {
    await this.stream.write(localFileHeader(record))
    let sent = 0
    for (const chunk of body) {
      const began = Date.now()
      await this.stream.write(chunk)
      hooks?.onWait?.(Date.now() - began)
      sent += chunk.length
      hooks?.onBytes?.(sent)
    }
    if (sent !== record.compressedSize) {
      throw new Error(`conduit: ${record.name} sent ${sent} bytes, its header promised ${record.compressedSize}`)
    }
  }

  async complete(onProgress?: (progress: InstallProgress) => void): Promise<void> {
    await this.stream.write(END_MARKER)
    let completed = false
    for (;;) {
      const reply = await this.plists.receive()
      if (reply === null) {
        if (completed) return
        throw new Error("streaming_zip_conduit: the device closed before reporting a result")
      }
      const failure = conduitFailure(reply)
      if (failure !== null) throw new Error(`streaming_zip_conduit: ${failure}`)
      const progress = reply.InstallProgressDict
      if (progress !== null && typeof progress === "object" && !Array.isArray(progress) && !(progress instanceof Uint8Array)) {
        const status = readInstallStatus(progress as PlistDict)
        onProgress?.({ percent: status.percent, status: status.status })
        if (status.error !== null) throw new Error(`streaming_zip_conduit: ${status.error}`)
        if (status.status === "Complete") completed = true
      }
      if (reply.Status === "DataComplete") return
    }
  }

  async close(): Promise<void> {
    await this.stream.close?.()
  }
}
