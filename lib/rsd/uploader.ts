import type { AfcSession } from "../tunnel"
import { fileSize, readFileChunks } from "../util"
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
  return {
    exists: remotePath => client.exists(remotePath),
    removeTree: remotePath => client.removePathAndContents(remotePath),
    makeDirectory: remotePath => client.makeDir(remotePath),
    uploadFile: async (localPath, remotePath, onBytes) => {
      const handle = await client.open(remotePath, AFC_MODE.WrOnly)
      let sent = 0
      try {
        for (const chunk of readFileChunks(localPath)) {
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
    },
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
  return {
    exists: async remotePath => (await session.operation({ kind: "exists", path: remotePath })).exists === true,
    removeTree: async remotePath => {
      await asAfc(AFC_OPCODE.RemovePathAndContents, session.operation({ kind: "remove", path: remotePath }))
    },
    makeDirectory: async remotePath => {
      await asAfc(AFC_OPCODE.MakeDir, session.operation({ kind: "mkdir", path: remotePath }))
    },
    uploadFile: async (localPath, remotePath, onBytes) => {
      const size = fileSize(localPath)
      let finished = false
      let reported = 0
      const upload = session.operation({ kind: "upload", path: remotePath, local: localPath, size })
        .finally(() => { finished = true })
      const settled = upload.then(() => { }, () => { })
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
        const sent = (await upload).bytes ?? 0
        onBytes(sent)
        return sent
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(`afc: uploading ${remotePath} failed: ${message}`)
      } finally {
        await reporting
      }
    },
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
    uploadFile: async (localPath, remotePath, onBytes) => {
      const task = afc.upload({ localPath, remotePath, onProgress: progress => onBytes(progress.bytesTransferred) })
      return (await task.result).bytesTransferred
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
