// Attaching a signature to a Mach-O.
//
// The manoeuvre follows the reference signer (`apple-codesign-quick`'s `macho.rs`), which matters
// because re-signing a distributed app has to fit into the room the previous signer left:
//
//   1. no `LC_CODE_SIGNATURE` at all — put the command in the header's padding (between the last
//      load command and the first section's data) and the signature after `__LINKEDIT`;
//   2. a signature that fits in the existing region — keep the region exactly as long as it is and
//      write into it, leaving zeros behind. The file does not change length;
//   3. a signature that needs more room — only when the region ends the file: grow `__LINKEDIT` and
//      re-extend the file.
//
// In every case `codeLimit` is where the signature starts, and it is what the page hashes cover. The
// circularity that looks like it should exist does not: the CodeDirectory hashes only the bytes
// before `codeLimit`, and the signature lives at and after it.
//
// Only thin Mach-Os are handled. The reference signer handles universal binaries by signing each
// slice and rebuilding the fat header; this does not.
import type { Bytes } from "../util"
import { LC_CODE_SIGNATURE, MachO, MachOError } from "./macho"
import { CS_MAGIC, embeddedSignatureLength } from "./signature"

/** The page size arm64 uses for segment alignment. */
export const SEGMENT_PAGE_SIZE = 0x4000

/** `linkedit_data_command` is `cmd, cmdsize, dataoff, datasize`. */
const LINKEDIT_DATA_COMMAND_SIZE = 16

/**
 * The alignment a newly allocated signature region starts at.
 *
 * The reference signer (`apple-codesign-quick`'s `allocate_code_signature`) aligns the offset to 16,
 * and writes the superblob with no padding of its own: the region is exactly as long as the blob
 * when it is created or grown, and keeps its old length when the new signature fits into it.
 */
export const CODE_SIGNATURE_ALIGNMENT = 16

export const SIGNATURE_ALIGNMENT = CODE_SIGNATURE_ALIGNMENT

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
 * Where a signature would go: the current one's offset, or the end of the file when there is none.
 *
 * The reference signer aligns that second case up from the end of `__LINKEDIT` to 16 bytes
 * (`allocate_code_signature`), which for the files it was written against is the same place as the
 * end of the file. Using the end of the file keeps the two in step: `__LINKEDIT` always finishes at
 * or before it, so the signature never lands on bytes something else owns.
 *
 * For an unsigned file this is also the `codeLimit` the CodeDirectory hashes to, which is what makes
 * a first signature possible at all — the page hashes must cover bytes that exist.
 */
export function codeSignatureOffset(macho: MachO): { offset: number, size: number, exists: boolean } {
  const existing = macho.codeSignature
  if (existing !== null) {
    return { offset: existing.dataOffset, size: existing.dataSize, exists: true }
  }
  if (macho.linkedit === null) throw new MachOError("no LC_CODE_SIGNATURE and no __LINKEDIT to append to")
  return { offset: macho.file.length, size: 0, exists: false }
}

/** Where `__LINKEDIT`'s data ends in the file. */
function linkeditFileEnd(macho: MachO): number {
  const linkedit = macho.linkedit
  if (linkedit === null) throw new MachOError("this Mach-O has no __LINKEDIT segment")
  return Number(linkedit.fileOffset + linkedit.fileSize)
}

/**
 * Installs an `LC_CODE_SIGNATURE` in the header's padding, for a binary that has none.
 *
 * The command goes after the last load command. The room for it ends where the first section's data
 * begins — the header and its commands sit inside the first segment, ahead of that section. The same
 * manoeuvre as the reference signer's `install_code_signature_command`, including its refusal when
 * that room is gone or not empty.
 *
 * Returns the command's offset in the file.
 */
function installCodeSignatureCommand(target: Uint8Array, macho: MachO): number {
  const headerSize = macho.header.is64 ? 32 : 28
  const commandOffset = macho.base + headerSize + macho.header.sizeOfCommands
  const commandEnd = commandOffset + LINKEDIT_DATA_COMMAND_SIZE
  const limit = macho.firstSectionOffset === null
    ? target.length
    : macho.base + macho.firstSectionOffset

  if (commandEnd > Math.min(limit, target.length)) {
    throw new MachOError(
      `attachSignature: no room for an LC_CODE_SIGNATURE — the load commands end at ${commandOffset}` +
      ` and the first section starts at ${limit}`,
    )
  }
  for (let i = commandOffset; i < commandEnd; i++) {
    if (target[i] !== 0) {
      throw new MachOError(
        `attachSignature: the padding where an LC_CODE_SIGNATURE would go is not empty (offset ${i})`,
      )
    }
  }

  patchU32le(target, commandOffset, LC_CODE_SIGNATURE)
  patchU32le(target, commandOffset + 4, LINKEDIT_DATA_COMMAND_SIZE)
  patchU32le(target, commandOffset + 8, 0)
  patchU32le(target, commandOffset + 12, 0)
  patchU32le(target, macho.base + 16, macho.header.nCommands + 1)
  patchU32le(target, macho.base + 20, macho.header.sizeOfCommands + LINKEDIT_DATA_COMMAND_SIZE)
  return commandOffset
}

/** Keeps `__LINKEDIT` covering the signature, which is what the kernel reads to find it. */
function patchLinkeditSize(target: Uint8Array, macho: MachO, signatureEnd: number): void {
  const linkedit = macho.linkedit
  if (linkedit === null) throw new MachOError("attachSignature: no __LINKEDIT segment")
  const fileOffset = Number(linkedit.fileOffset)
  if (signatureEnd < fileOffset) {
    throw new MachOError("attachSignature: the signature would start before __LINKEDIT")
  }
  const newFileSize = signatureEnd - fileOffset
  patchU64le(target, macho.base + linkedit.commandOffset + 48, BigInt(newFileSize))
  patchU64le(target, macho.base + linkedit.commandOffset + 32, BigInt(align(newFileSize, SEGMENT_PAGE_SIZE)))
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
  if (macho.linkedit === null) throw new MachOError("attachSignature: no __LINKEDIT segment")

  const existing = macho.codeSignature
  if (existing !== null && existing.dataOffset + existing.dataSize > file.length) {
    throw new MachOError("attachSignature: the existing signature runs past the end of the file")
  }

  let out: Uint8Array = new Uint8Array(file)
  let commandOffset = macho.commands.find(command => command.command === LC_CODE_SIGNATURE)?.offset
  let codeLimit: number
  let installedSize: number
  let resize: boolean

  if (commandOffset === undefined) {
    // Nothing signed this yet: the command goes into the header's padding and the signature at the
    // end of the file, which is where the reference signer puts the first one.
    commandOffset = installCodeSignatureCommand(out, macho)
    codeLimit = out.length
    installedSize = signature.length
    resize = true
  } else if (existing !== null && signature.length <= existing.dataSize) {
    // It fits in the region already there, whose length is then left exactly as it is: a shorter
    // signature just leaves zeros, rather than shortening the file. That is what the reference
    // signer does, and it is why re-signing a distribution-signed app works at all.
    codeLimit = existing.dataOffset
    installedSize = existing.dataSize
    resize = false
  } else {
    if (existing === null) {
      throw new MachOError("attachSignature: LC_CODE_SIGNATURE is there but has no payload")
    }
    if (existing.dataOffset + existing.dataSize !== file.length) {
      throw new MachOError(
        `attachSignature: the signature cannot grow — its region ends at ` +
        `${existing.dataOffset + existing.dataSize} and the file is ${file.length} bytes long`,
      )
    }
    codeLimit = existing.dataOffset
    installedSize = signature.length
    resize = true
  }

  if (resize) out = resizeForSignature(out, codeLimit, installedSize)
  patchU32le(out, commandOffset + 8, codeLimit)
  patchU32le(out, commandOffset + 12, installedSize)
  out.set(signature, codeLimit)
  out.fill(0, codeLimit + signature.length, codeLimit + installedSize)
  patchLinkeditSize(out, macho, codeLimit + installedSize)

  return {
    file: out,
    codeLimit,
    installedSize,
    previousFileSize: file.length,
    previousSignatureSize: existing?.dataSize ?? 0,
  }
}

/** Everything at and after `codeLimit` goes; the signature and its zeros take its place. */
function resizeForSignature(file: Uint8Array, codeLimit: number, size: number): Uint8Array {
  if (codeLimit > file.length) throw new MachOError("attachSignature: the signature would start past the end of the file")
  const out = new Uint8Array(codeLimit + size)
  out.set(file.subarray(0, codeLimit))
  return out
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
