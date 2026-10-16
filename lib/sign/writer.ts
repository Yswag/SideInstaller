// Writing the blobs a signature is made of.
//
// `buildCodeDirectory` is written to reproduce a real signer's output byte for byte, and the test
// checks exactly that against a fixture taken from SideStore's IPA. The layout is measured, not
// remembered:
//
//   header (88 bytes for version 0x20400) | identifier + NUL | special slots | code slots
//
// with `hashOffset` pointing at the FIRST CODE SLOT, so the special slots sit before it and slot
// number N lives at `hashOffset - N * hashSize`.
import type { Bytes } from "../util/bytes"
import { concat, u32be, u64be } from "../util/bytes"
import { hashOf, type HashAlgorithm } from "../util/hash"
import { writeXml, type PlistDict } from "../util/plist"
import { CS_MAGIC, DEFAULT_PAGE_SIZE_LOG2 } from "./signature"
import { entitlementsBlob, derEntitlementsBlob, wrapBlob } from "./entitlements"

/** The version this project writes. 0x20400 adds the execSeg fields. */
export const CODE_DIRECTORY_VERSION = 0x20400

/** The fixed header size for that version, which is also where the identifier starts. */
export const CODE_DIRECTORY_HEADER_SIZE = 88

/** `__TEXT` bounds, which the CodeDirectory records as the executable segment. */
export interface ExecutableSegment {
  base: bigint
  limit: bigint
  /**
   * 0x11 for an executable (main binary or app extension), 0 for a dylib.
   *
   * Measured across all three kinds in a real IPA; 0x1 is CS_EXECSEG_MAIN_BINARY.
   */
  flags: bigint
}

/** The flag value a real signer uses for an executable. */
export const EXEC_SEG_FLAGS_EXECUTABLE = 0x11n
export const EXEC_SEG_FLAGS_LIBRARY = 0x0n

/** The hashType values this project emits, and the matching hashSize. */
export const HASH_TYPE_SHA1 = 1
export const HASH_TYPE_SHA256 = 2

/** SHA-1 needs hashType 3 when the CodeDirectory stores a truncated digest; not used here. */
export interface CodeDirectoryOptions {
  /** The bundle executable's name. Not the bundle id. */
  identifier: string
  hashType: number
  /** CS_FLAG bits. */
  flags: number
  /** Bytes covered by the page hashes: everything before the signature. */
  codeLimit: number
  pageSizeLog2?: number
  /**
   * Special slots keyed by SLOT NUMBER (1, 2, 5, 7). Each value must already be the hash of the
   * complete blob — `specialSlotHash` does that.
   */
  specialSlots: Map<number, Bytes>
  executableSegment: ExecutableSegment
  /** The page hashes, in order. */
  codeSlots: Bytes[]
  /** The number of special slots reserved, which must be at least the highest slot number. */
  specialSlotCount: number
  teamId?: string | null
}

/**
 * Builds a CodeDirectory.
 *
 * The result is intended to be byte-identical to what a real signer produces for the same inputs.
 */
export function buildCodeDirectory(options: CodeDirectoryOptions): Bytes {
  const hashSize = options.hashType === HASH_TYPE_SHA1 ? 20
    : options.hashType === HASH_TYPE_SHA256 ? 32
      : (() => { throw new Error(`codedirectory: unsupported hashType ${options.hashType}`) })()
  const pageSizeLog2 = options.pageSizeLog2 ?? DEFAULT_PAGE_SIZE_LOG2

  const identifierBytes = concat(new TextEncoder().encode(options.identifier), new Uint8Array([0]))
  const specialBytes = options.specialSlotCount * hashSize
  const headerSize = CODE_DIRECTORY_HEADER_SIZE
  const hashOffset = headerSize + identifierBytes.length + specialBytes
  const length = hashOffset + options.codeSlots.length * hashSize

  const header = new Uint8Array(headerSize)
  const put32 = (at: number, value: number) => {
    const bytes = u32be(value)
    header.set(bytes, at)
  }
  const put64 = (at: number, value: bigint) => {
    header.set(u64be(value), at)
  }

  put32(0x00, CS_MAGIC.codeDirectory)
  put32(0x04, length)
  put32(0x08, CODE_DIRECTORY_VERSION)
  put32(0x0c, options.flags)
  put32(0x10, hashOffset)
  put32(0x14, headerSize)
  put32(0x18, options.specialSlotCount)
  put32(0x1c, options.codeSlots.length)
  put32(0x20, options.codeLimit)
  header[0x24] = hashSize
  header[0x25] = options.hashType
  header[0x26] = 0 // platform
  header[0x27] = pageSizeLog2
  // 0x28 spare2, 0x2c scatterOffset, 0x30 teamOffset, 0x34 spare3, 0x38 codeLimit64 — all zero
  // unless a team id is present. The team id would be appended after the identifier, which is a
  // layout this project does not need (the profile carries the team).
  put64(0x40, options.executableSegment.base)
  put64(0x48, options.executableSegment.limit)
  put64(0x50, options.executableSegment.flags)

  // Special slots, in the order the hash array holds them: index -specialSlotCount first.
  const specials = new Uint8Array(specialBytes)
  for (let number = options.specialSlotCount; number >= 1; number--) {
    const hash = options.specialSlots.get(number)
    if (hash === undefined) continue // absent slots stay zero, which readers treat as "skip"
    if (hash.length !== hashSize) {
      throw new Error(
        `codedirectory: slot ${number} has a ${hash.length}-byte hash, expected ${hashSize}`,
      )
    }
    const at = (options.specialSlotCount - number) * hashSize
    specials.set(hash, at)
  }

  const codeSlots = new Uint8Array(options.codeSlots.length * hashSize)
  options.codeSlots.forEach((hash, index) => {
    if (hash.length !== hashSize) {
      throw new Error(`codedirectory: code slot ${index} has ${hash.length} bytes, expected ${hashSize}`)
    }
    codeSlots.set(hash, index * hashSize)
  })

  return concat(header, identifierBytes, specials, codeSlots)
}

/**
 * The page hashes for a Mach-O slice.
 *
 * The last page is short: it runs to `codeLimit`, not to a whole page boundary. Getting that
 * wrong changes only the final slot, which is exactly the kind of error that survives a casual
 * check.
 */
export function codeSlotHashes(
  file: Bytes,
  algorithm: HashAlgorithm,
  codeLimit: number,
  sliceBase = 0,
  pageSizeLog2 = DEFAULT_PAGE_SIZE_LOG2,
): Bytes[] {
  const page = 1 << pageSizeLog2
  const count = codeLimit === 0 ? 0 : Math.ceil(codeLimit / page)
  const slots: Bytes[] = []
  for (let i = 0; i < count; i++) {
    const start = sliceBase + i * page
    const end = Math.min(start + page, sliceBase + codeLimit)
    if (end > file.length) {
      throw new Error(
        `codedirectory: page ${i} needs bytes ${start}..${end} but the file is ${file.length} bytes`,
      )
    }
    slots.push(hashOf(algorithm, file.subarray(start, end)))
  }
  return slots
}

/**
 * The hash for a special slot.
 *
 * The rule is the whole blob — magic and length included. Hashing only the body is off by eight
 * bytes and fails silently, and this was confirmed numerically against a real signature.
 */
export function specialSlotHash(algorithm: HashAlgorithm, blob: Bytes): Bytes {
  return hashOf(algorithm, blob)
}

// MARK: - assembling the signature

export interface SignatureBlobsInput {
  identifier: string
  /** The XML entitlements dictionary. */
  entitlements: PlistDict
  /** The requirements blob, or null to omit it. */
  requirements: Bytes | null
  codeLimit: number
  executableSegment: ExecutableSegment
  /** Bytes that go in slot 0x10000. Null produces an ad-hoc signature. */
  cms: Bytes | null
  pageSizeLog2?: number
  flags: number
  sliceBase?: number
  /** The file the page hashes are taken from, signature excluded. */
  file: Bytes
  /**
   * The bundle's `Info.plist`, for slot 1, and `_CodeSignature/CodeResources`, for slot 3.
   *
   * Both are optional and both are what an Apple-signed bundle carries; the zsign-shaped artifact
   * in this project's fixture leaves them empty. Passing them is the more complete form.
   */
  infoPlist?: Bytes | null
  codeResources?: Bytes | null
}

export interface SignatureBlobsOutput {
  /** The complete CSMAGIC_EMBEDDED_SIGNATURE superblob. */
  superblob: Bytes
  /** The cdhash to expect, for logging and for comparing with a device's report. */
  cdhashSHA1: string
  cdhashSHA256: string
  /** The primary (SHA-1) CodeDirectory's bytes, which is what the CMS signs. */
  primaryCodeDirectory: Bytes
}

/**
 * Builds the whole superblob: a SHA-1 primary CodeDirectory, a SHA-256 alternate, requirements,
 * entitlements (XML and DER), optionally the Info.plist and the resource envelope, and optionally
 * the CMS.
 *
 * The two-code-directory layout is what the real IPA carries, so it is what gets written. The
 * SHA-1 one is first and is the one a CMS signs over.
 *
 * `nSpecialSlots` is the highest populated slot number, which is the rule the Apple-signed
 * framework in the IPA follows: it has an Info.plist, a requirement and a resource envelope, and
 * reports three special slots.
 */
export function buildSignatureBlobs(input: SignatureBlobsInput): SignatureBlobsOutput {
  const entitlementsXml = writeXml(input.entitlements)
  const xmlBlob = entitlementsBlob(entitlementsXml)
  const derBlob = derEntitlementsBlob(input.entitlements as Record<string, never>)

  const slotNumbers: number[] = []
  if (input.infoPlist != null) slotNumbers.push(1)
  if (input.requirements !== null) slotNumbers.push(2)
  if (input.codeResources != null) slotNumbers.push(3)
  slotNumbers.push(5, 7) // the entitlements are always present
  const slotCount = Math.max(...slotNumbers)

  const cdhashSHA1 = buildOne(HASH_TYPE_SHA1)
  const cdhashSHA256 = buildOne(HASH_TYPE_SHA256)

  function specialsFor(algorithm: HashAlgorithm): Map<number, Bytes> {
    const map = new Map<number, Bytes>()
    if (input.infoPlist != null) map.set(1, specialSlotHash(algorithm, input.infoPlist))
    if (input.requirements !== null) map.set(2, specialSlotHash(algorithm, input.requirements))
    if (input.codeResources != null) map.set(3, specialSlotHash(algorithm, input.codeResources))
    map.set(5, specialSlotHash(algorithm, xmlBlob))
    map.set(7, specialSlotHash(algorithm, derBlob))
    return map
  }

  function buildOne(hashType: number) {
    const algorithm: HashAlgorithm = hashType === HASH_TYPE_SHA1 ? "sha1" : "sha256"
    return buildCodeDirectory({
      identifier: input.identifier,
      hashType,
      flags: input.flags,
      codeLimit: input.codeLimit,
      pageSizeLog2: input.pageSizeLog2,
      specialSlots: specialsFor(algorithm),
      executableSegment: input.executableSegment,
      codeSlots: codeSlotHashes(
        input.file, algorithm, input.codeLimit, input.sliceBase ?? 0, input.pageSizeLog2,
      ),
      specialSlotCount: slotCount,
    })
  }

  const primary = cdhashSHA1
  const alternate = cdhashSHA256

  const blobs: Array<[number, Bytes]> = [
    [0, primary],
    [2, input.requirements ?? wrapBlob(CS_MAGIC.requirements, new Uint8Array(0))],
    [5, xmlBlob],
    [7, derBlob],
    [0x1000, alternate],
  ]
  if (input.cms !== null) blobs.push([0x10000, wrapBlob(CS_MAGIC.blobWrapper, input.cms)])

  // Offsets are from the start of the superblob, and the index comes first.
  const indexSize = 12 + blobs.length * 8
  let at = indexSize
  const placed = blobs.map(([type, bytes]) => {
    const offset = at
    at += bytes.length
    return { type, bytes, offset }
  })

  const header = new Uint8Array(indexSize)
  header.set(u32be(CS_MAGIC.embeddedSignature), 0)
  header.set(u32be(at), 4)
  header.set(u32be(blobs.length), 8)
  placed.forEach(({ type, offset }, index) => {
    header.set(u32be(type), 12 + index * 8)
    header.set(u32be(offset), 16 + index * 8)
  })

  return {
    superblob: concat(header, ...placed.map(entry => entry.bytes)),
    cdhashSHA1: hex(hashOf("sha1", primary)),
    cdhashSHA256: hex(hashOf("sha256", alternate)),
    primaryCodeDirectory: primary,
  }
}

function hex(bytes: Bytes): string {
  let out = ""
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0")
  return out
}
