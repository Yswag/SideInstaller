import type { AfcSession } from "../tunnel"
import type { LendOperation } from "../pyhost"
import { fileSize, rangesLength, readFileChunks, readFileRanges, temporaryRoot, writeFileRanges, type Bytes, type FileRange } from "../util"
import { AFC_MODE, AFC_OPCODE, AfcClient, AfcError } from "./afc"
import type { DeviceLink, NativeServiceSession } from "./device"
import { requireService } from "./rsd"
import { SERVICES, TunnelStream } from "./stream"

const LENT_PROGRESS_MS = 250

export interface BundleUploader {
  exists(remotePath: string): Promise<boolean>
  removeTree(remotePath: string): Promise<void>
  makeDirectory(remotePath: string): Promise<void>
  uploadFile(localPath: string, remotePath: string, onBytes: (sent: number) => void): Promise<number>
  uploadRanges(ranges: FileRange[], remotePath: string, onBytes: (sent: number) => void, options?: { append?: boolean }): Promise<number>
  readonly appends: boolean
  close(): Promise<void>
}

interface NativeAfc {
  stat(remotePath: string): Promise<{ st_ifmt?: string }>
  readDirectory(remotePath: string): Promise<string[]>
  remove(remotePath: string): Promise<void>
  makeDirectory(remotePath: string): Promise<void>
  upload(options: {
    localPath: string, remotePath: string, onProgress: (progress: { bytesTransferred: number }) => void,
  }): { result: Promise<{ bytesTransferred: number }> }
  close(): Promise<void>
}

export function afcUploader(client: AfcClient): BundleUploader {
  const write = async (chunks: Iterable<Bytes>, remotePath: string, onBytes: (sent: number) => void, append = false): Promise<number> => {
    const handle = await client.open(remotePath, append ? AFC_MODE.Append : AFC_MODE.WrOnly)
    let sent = 0
    try {
      for (const chunk of chunks) {
        try {
          await client.write(handle, chunk)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          throw new Error(`afc: writing ${remotePath} (${chunk.length} bytes at ${sent}) failed: ${message}`)
        }
        sent += chunk.length
        onBytes(sent)
      }
    } finally {
      await client.close(handle)
    }
    return sent
  }
  return {
    exists: remotePath => client.exists(remotePath),
    removeTree: remotePath => client.removePathAndContents(remotePath),
    makeDirectory: remotePath => client.makeDir(remotePath),
    uploadFile: (localPath, remotePath, onBytes) => write(readFileChunks(localPath), remotePath, onBytes),
    uploadRanges: (ranges, remotePath, onBytes, options) => write(readFileRanges(ranges), remotePath, onBytes, options?.append === true),
    appends: true,
    close: () => client.disconnect(),
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>(resolve => { setTimeout(() => resolve(), ms) })
}

function asAfcError(error: unknown, operation: number): unknown {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === "number" ? new AfcError(BigInt(code), operation) : error
}

async function asAfc(operation: number, work: Promise<unknown>): Promise<void> {
  try {
    await work
  } catch (error) {
    throw asAfcError(error, operation)
  }
}

export function lentAfcUploader(client: AfcClient, session: AfcSession): BundleUploader {
  const upload = async (operation: LendOperation & { kind: "upload" }, onBytes: (sent: number) => void): Promise<number> => {
    const size = operation.size
    let finished = false
    let reported = 0
    const running = session.operation(operation).finally(() => { finished = true })
    const settled = running.then(() => { }, () => { })
    const reporting = (async () => {
      while (!finished) {
        await Promise.race([sleep(LENT_PROGRESS_MS), settled])
        if (finished) break
        const bytes = Math.min(await session.progress().catch(() => reported), size)
        if (!finished && bytes > reported) {
          reported = bytes
          onBytes(bytes)
        }
      }
    })()
    try {
      const sent = (await running).bytes ?? 0
      onBytes(sent)
      return sent
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`afc: uploading ${operation.path} failed: ${message}`)
    } finally {
      await reporting
    }
  }
  return {
    exists: async remotePath => (await session.operation({ kind: "exists", path: remotePath })).exists === true,
    removeTree: async remotePath => {
      await asAfc(AFC_OPCODE.RemovePathAndContents, session.operation({ kind: "remove", path: remotePath }))
    },
    makeDirectory: async remotePath => {
      await asAfc(AFC_OPCODE.MakeDir, session.operation({ kind: "mkdir", path: remotePath }))
    },
    uploadFile: (localPath, remotePath, onBytes) =>
      upload({ kind: "upload", path: remotePath, local: localPath, size: fileSize(localPath) }, onBytes),
    uploadRanges: (ranges, remotePath, onBytes, options) =>
      upload({ kind: "upload", path: remotePath, parts: ranges, size: rangesLength(ranges), append: options?.append === true }, onBytes),
    appends: true,
    close: async () => {
      try {
        client.continueFrom(await session.end())
      } finally {
        await client.disconnect()
      }
    },
  }
}

export async function openBundleUploader(device: DeviceLink, label: string): Promise<BundleUploader> {
  if (device.hasNativeSession) return openNativeAfcUploader(device)
  const stream = await device.open(SERVICES.afc)
  const client = await AfcClient.connect(stream, label)
  if (device.lender !== undefined && stream instanceof TunnelStream) {
    try {
      return lentAfcUploader(client, await device.lender.lendAfc(stream.connection, client.packetNumber))
    } catch {
      return afcUploader(client)
    }
  }
  return afcUploader(client)
}

export async function openNativeAfcUploader(device: DeviceLink): Promise<BundleUploader> {
  const { port } = requireService(device.handshake, SERVICES.afc)
  const session = await device.nativeSession()
  const service = await session.openService({ port, serviceName: SERVICES.afc, label: "sideinstaller-upload" })
  try {
    return nativeAfcUploader(service, await service.connection.openAFC())
  } catch (error) {
    await service.close()
    throw error
  }
}

function nativeAfcUploader(service: NativeServiceSession, afc: NativeAfc): BundleUploader {
  const isDirectory = async (remotePath: string): Promise<boolean> =>
    (await afc.stat(remotePath)).st_ifmt === "S_IFDIR"

  const uploadFile = async (localPath: string, remotePath: string, onBytes: (sent: number) => void): Promise<number> => {
    const task = afc.upload({ localPath, remotePath, onProgress: progress => onBytes(progress.bytesTransferred) })
    return (await task.result).bytesTransferred
  }

  const removeTree = async (remotePath: string): Promise<void> => {
    if (await isDirectory(remotePath)) {
      for (const name of await afc.readDirectory(remotePath)) {
        if (name !== "." && name !== "..") await removeTree(`${remotePath}/${name}`)
      }
    }
    await afc.remove(remotePath)
  }

  return {
    exists: async remotePath => {
      try {
        await afc.stat(remotePath)
        return true
      } catch {
        return false
      }
    },
    removeTree,
    makeDirectory: remotePath => afc.makeDirectory(remotePath),
    uploadFile,
    appends: false,
    uploadRanges: async (ranges, remotePath, onBytes, options) => {
      if (options?.append === true) throw new Error("afc: the native connection cannot append to a file")
      const joined = `${temporaryRoot()}/joined-${Date.now()}.bin`
      try {
        writeFileRanges(ranges, joined)
        return await uploadFile(joined, remotePath, onBytes)
      } finally {
        const manager: any = (globalThis as any).FileManager
        if (manager.existsSync(joined)) manager.removeSync(joined)
      }
    },
    close: async () => {
      try {
        await afc.close()
      } finally {
        await service.close()
      }
    },
  }
}
