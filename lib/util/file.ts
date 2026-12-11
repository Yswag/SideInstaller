import type { Bytes } from "./bytes"
import { fromHex } from "./bytes"
import { sha1, sha256 } from "./hash"
import { pythonHeld } from "./python"
import { yieldToRuntime } from "./yield"

export const FILE_CHUNK_BYTES = 16 * 1024 * 1024
export const NATIVE_DIGEST_LIMIT = 256 * 1024 * 1024

export interface FileDigests {
  sha1: Bytes
  sha256: Bytes
}

function runtime(name: string): any {
  const value: any = (globalThis as any)[name]
  if (value === undefined) throw new Error(`file: this build has no ${name}`)
  return value
}

function dataBytes(data: any): Bytes {
  const raw: any = data.toUint8Array()
  return raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer)
}

export function fileSize(path: string): number {
  return Number(runtime("FileManager").statSync(path).size ?? 0)
}

export function* readFileChunks(path: string, chunkBytes: number = FILE_CHUNK_BYTES): Generator<Bytes> {
  const entity: any = runtime("FileEntity").openForReading(path)
  try {
    for (;;) {
      const data: any = entity.read(chunkBytes)
      if (data == null || data.length === 0) return
      yield dataBytes(data)
    }
  } finally {
    entity.close()
  }
}

export function digestBytes(bytes: Bytes): FileDigests {
  return { sha1: sha1(bytes), sha256: sha256(bytes) }
}

export async function digestFile(path: string): Promise<FileDigests> {
  if (fileSize(path) > NATIVE_DIGEST_LIMIT) {
    return pythonHeld() ? digestFileChunked(path) : digestFileStreaming(path)
  }
  const data: any = runtime("FileManager").readAsDataSync(path)
  const crypto: any = runtime("Crypto")
  return { sha1: dataBytes(crypto.sha1(data)), sha256: dataBytes(crypto.sha256(data)) }
}

export function streamingDigestScript(path: string): string {
  return [
    "import hashlib",
    "a = hashlib.sha1()",
    "b = hashlib.sha256()",
    `with open(${JSON.stringify(path)}, "rb") as f:`,
    `    for chunk in iter(lambda: f.read(${FILE_CHUNK_BYTES}), b""):`,
    "        a.update(chunk)",
    "        b.update(chunk)",
    "print(a.hexdigest(), b.hexdigest())",
  ].join("\n")
}

export function parseStreamingDigest(output: string): FileDigests | null {
  const match = /([0-9a-f]{40}) ([0-9a-f]{64})/.exec(output)
  if (match === null) return null
  return { sha1: fromHex(match[1]), sha256: fromHex(match[2]) }
}

export async function digestFileChunked(path: string): Promise<FileDigests> {
  const nodeCrypto: any = require("node:crypto")
  const a = nodeCrypto.createHash("sha1")
  const b = nodeCrypto.createHash("sha256")
  for (const chunk of readFileChunks(path, 1024 * 1024)) {
    a.update(chunk)
    b.update(chunk)
    await yieldToRuntime()
  }
  return { sha1: new Uint8Array(a.digest()), sha256: new Uint8Array(b.digest()) }
}

async function digestFileStreaming(path: string): Promise<FileDigests> {
  const result: ShellExecutionResult = await runtime("Python").run(streamingDigestScript(path))
  const digests = result.exitCode === 0 ? parseStreamingDigest(result.output) : null
  if (digests === null) {
    const reason = result.cancelled ? "cancelled" : result.timedOut ? "timed out" : `exit ${result.exitCode}`
    throw new Error(`file: hashing ${path} failed (${reason}): ${result.output.trim().slice(-400)}`)
  }
  return digests
}
