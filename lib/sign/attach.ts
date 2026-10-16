// Attaching a signature to a Mach-O.
//
// The manoeuvre is small but leaves no room for guessing:
//
//   1. truncate the file where the old signature began — that offset becomes `codeLimit`, and it
//      is what the page hashes cover;
//   2. append the new superblob;
//   3. widen `LC_CODE_SIGNATURE.dataSize` to the new size, and move `dataOffset` if it moved;
//   4. grow `__LINKEDIT` so it still contains the signature, since the kernel reads the segment
//      to find it.
//
// The circularity that looks like it should exist does not: the CodeDirectory hashes only the
// bytes before `codeLimit`, and the signature lives at and after it.
//
// Only thin Mach-Os are handled. A universal binary would need every later slice's offsets moved,
// which nothing here does.
import type { Bytes } from "../util/bytes"
import { concat } from "../util/bytes"
import { LC_CODE_SIGNATURE, MachO, MachOError } from "./macho"
import { CS_MAGIC, embeddedSignatureLength } from "./signature"

/** The page size arm64 uses for segment alignment. */
export const SEGMENT_PAGE_SIZE = 0x4000

/**
 * The signature region is padded up to a multiple of this before being installed.
 *
 * Measured from two binaries in a real IPA: a 238970-byte superblob occupies 238976 bytes, and an
 * 8176-byte one occupies 8192 — both round up to a multiple of 32. (A third binary is
 * over-allocated from an earlier, larger signature, so it does not constrain the rule.)
 *
 * The padding is zeroes and is cosmetic: the kernel reads `dataSize`, and the superblob declares
 * its own length. It matters only for reproducing a real signer byte for byte.
 */
export const SIGNATURE_ALIGNMENT = 32

export interface AttachSignatureOptions {
  /** The whole Mach-O, signature included if it has one. */
  file: Bytes
  /** The complete CSMAGIC_EMBEDDED_SIGNATURE superblob. */
  signature: Bytes
}

export interface AttachSignatureResult {
  /** The new file: old content up to `codeLimit`, then the signature and its padding. */
  file: Bytes
  /** The offset the signature starts at, which is the value the CodeDirectory must have hashed. */
  codeLimit: number
  /** The padded size written into `LC_CODE_SIGNATURE.dataSize`. */
  installedSize: number
  /** How the file changed, for logging. */
  previousFileSize: number
  previousSignatureSize: number
}

/**
 * Where a signature would go: the current one's offset, or the end of `__LINKEDIT`'s data.
 *
 * For an unsigned file this is the end of the segment, but attaching to an unsigned file also
 * needs a new load command, which this does not do — see `attachSignature`.
 */
export function codeSignatureOffset(macho: MachO): { offset: number, size: number, exists: boolean } {
  const existing = macho.codeSignature
  if (existing !== null) {
    return { offset: existing.dataOffset, size: existing.dataSize, exists: true }
  }
  const linkedit = macho.linkedit
  if (linkedit === null) throw new MachOError("no LC_CODE_SIGNATURE and no __LINKEDIT to append to")
  return {
    offset: Number(linkedit.fileOffset + linkedit.fileSize),
    size: 0,
    exists: false,
  }
}

/**
 * Installs a signature, returning the new file.
 *
 * Throws for a universal binary, and for an unsigned one — both need work this function does not
 * do, and failing loudly beats producing a file that silently will not load.
 */
export function attachSignature(options: AttachSignatureOptions): AttachSignatureResult {
  const { file, signature } = options
  if (signature.length === 0) throw new MachOError("attachSignature: the signature is empty")

  const declared = embeddedSignatureLength(signature)
  if (declared !== signature.length) {
    throw new MachOError(
      `attachSignature: the superblob declares ${declared} bytes but ${signature.length} were given`,
    )
  }
  if (readU32be(signature, 0) !== CS_MAGIC.embeddedSignature) {
    throw new MachOError("attachSignature: the blob is not a CSMAGIC_EMBEDDED_SIGNATURE superblob")
  }

  const macho = MachO.parse(file)
  if (macho.base !== 0 || isFat(file)) {
    throw new MachOError(
      "attachSignature: universal binaries are not supported (later slices would need moving)",
    )
  }

  const location = codeSignatureOffset(macho)
  if (!location.exists) {
    throw new MachOError(
      "attachSignature: this binary has no LC_CODE_SIGNATURE; adding the load command is not " +
      "implemented, so sign a binary that already has one",
    )
  }
  if (location.offset + location.size > file.length) {
    throw new MachOError("attachSignature: the existing signature runs past the end of the file")
  }

  const codeLimit = location.offset
  const installedSize = align(signature.length, SIGNATURE_ALIGNMENT)
  if (installedSize < location.size) {
    throw new MachOError(
      `attachSignature: the padded signature is ${installedSize} bytes but the existing region ` +
      `is ${location.size}; this function only replaces a region in place`,
    )
  }
  const padding = new Uint8Array(installedSize - signature.length)

  // Only the bytes before the signature are kept, then the new one is appended.
  const kept = file.subarray(0, codeLimit)
  const withSignature = concat(kept, signature, padding)

  const linkedit = macho.linkedit
  if (linkedit === null) throw new MachOError("attachSignature: no __LINKEDIT segment")

  // Every patch happens on the copy, so a failure part-way leaves the input untouched.
  const out = new Uint8Array(withSignature)

  // LC_CODE_SIGNATURE: dataOffset then dataSize.
  const signatureCommand = macho.commands.find(command => command.command === LC_CODE_SIGNATURE)
  if (signatureCommand === undefined) throw new MachOError("attachSignature: no LC_CODE_SIGNATURE")
  patchU32le(out, signatureCommand.offset + 8, codeLimit)
  patchU32le(out, signatureCommand.offset + 12, installedSize)

  // __LINKEDIT: filesize must still cover the signature, and vmsize is rounded up to a page.
  const fileOffset = Number(linkedit.fileOffset)
  if (codeLimit < fileOffset) {
    throw new MachOError("attachSignature: the signature would start before __LINKEDIT")
  }
  const newFileSize = codeLimit - fileOffset + installedSize
  patchU64le(out, macho.base + linkedit.commandOffset + 48, BigInt(newFileSize))
  patchU64le(out, macho.base + linkedit.commandOffset + 32, BigInt(align(newFileSize, SEGMENT_PAGE_SIZE)))

  return {
    file: out,
    codeLimit,
    installedSize,
    previousFileSize: file.length,
    previousSignatureSize: location.size,
  }
}

function align(value: number, to: number): number {
  return Math.ceil(value / to) * to
}

function isFat(file: Bytes): boolean {
  return readU32be(file, 0) === 0xcafebabe || readU32be(file, 0) === 0xbebafeca
}

function patchU32le(target: Uint8Array, at: number, value: number): void {
  if (at + 4 > target.length) throw new MachOError(`patch at ${at} is past the end of the file`)
  target[at] = value & 0xff
  target[at + 1] = (value >>> 8) & 0xff
  target[at + 2] = (value >>> 16) & 0xff
  target[at + 3] = (value >>> 24) & 0xff
}

function patchU64le(target: Uint8Array, at: number, value: bigint): void {
  if (at + 8 > target.length) throw new MachOError(`patch at ${at} is past the end of the file`)
  let remaining = value
  for (let i = 0; i < 8; i++) {
    target[at + i] = Number(remaining & 0xffn)
    remaining >>= 8n
  }
}

function readU32be(bytes: Bytes, at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0
}
