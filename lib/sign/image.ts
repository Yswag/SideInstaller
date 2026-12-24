import { fileSize, patchFile, RandomAccessFile, yieldToRuntime, type Bytes } from "../util"
import { applySignaturePlan, signatureHeadLength, writeSignature, type SignaturePlan, type SignatureRegion } from "./attach"
import { loadCommandsEnd, MachO, MACHO_PREFIX_BYTES } from "./macho"
import { codeSlotHashes, codeSlotsFor, type CodeSlots } from "./writer"

const PIECE_BYTES = 8 * 1024 * 1024

export interface ThinImage {
  readonly macho: MachO
  codeSlots(plan: SignaturePlan): Promise<CodeSlots>
}

export class MemoryImage implements ThinImage {
  readonly macho: MachO
  private region: SignatureRegion | null = null

  constructor(private readonly file: Bytes) {
    this.macho = MachO.parse(file)
  }

  async codeSlots(plan: SignaturePlan): Promise<CodeSlots> {
    this.region = applySignaturePlan(this.file, plan)
    return codeSlotsFor(this.region.file, plan.codeLimit)
  }

  signed(signature: Bytes): Bytes {
    if (this.region === null) throw new Error("sign: the pages were never hashed")
    return writeSignature(this.region.file, signature, this.region)
  }
}

export class FileImage implements ThinImage {
  readonly macho: MachO

  constructor(private readonly path: string) {
    const length = fileSize(path)
    const file = new RandomAccessFile(path)
    try {
      const commandsEnd = loadCommandsEnd(file.read(0, Math.min(MACHO_PREFIX_BYTES, length)))
      this.macho = MachO.parseThin(file.read(0, signatureHeadLength(commandsEnd, length)), 0, length)
    } finally {
      file.close()
    }
  }

  async codeSlots(plan: SignaturePlan): Promise<CodeSlots> {
    const slots: CodeSlots = { sha1: [], sha256: [] }
    const file = new RandomAccessFile(this.path)
    try {
      for (let at = 0; at < plan.codeLimit; at += PIECE_BYTES) {
        const piece = new Uint8Array(Math.min(PIECE_BYTES, plan.codeLimit - at))
        const kept = Math.min(piece.length, plan.zeroFrom - at)
        if (kept > 0) piece.set(file.read(at, kept))
        if (at < plan.head.length) piece.set(plan.head.subarray(at, at + piece.length))
        for (const algorithm of ["sha1", "sha256"] as const) {
          for (const hash of codeSlotHashes(piece, algorithm, piece.length)) slots[algorithm].push(hash)
        }
        await yieldToRuntime()
      }
    } finally {
      file.close()
    }
    return slots
  }

  async write(plan: SignaturePlan, signature: Bytes): Promise<void> {
    const tail = new Uint8Array(plan.zeroTo - plan.zeroFrom)
    tail.set(signature, plan.codeLimit - plan.zeroFrom)
    await patchFile(this.path, [{ offset: 0, bytes: plan.head }, { offset: plan.zeroFrom, bytes: tail }], plan.length)
  }
}
