import type { Bytes } from "../util"
import { cdTunnelHandshake, type TunnelInfo } from "./cdtunnel"
import { connectSocket, type TunnelPipe } from "./pipe"
import { RelayUnavailableError, relayAvailable, startOpenSslRelay } from "./relay"
import { TunnelTcp, type TcpConnection, type TcpStats } from "./tcp"
import { TlsPskPipe } from "./tls"

export type TunnelEngine = "openssl" | "javascript"

export interface OpenTunnelOptions {
  host: string
  listenerPort: number
  preSharedKey: Bytes
  engine?: TunnelEngine | "auto"
  timeoutMs?: number
  onStep?: (message: string) => void
}

export interface Tunnel {
  readonly engine: TunnelEngine
  readonly info: TunnelInfo
  connect(port: number): Promise<TcpConnection>
  stats(): TcpStats
  close(): void
}

function within<T>(ms: number, label: string, work: Promise<T>): Promise<T> {
  let handle: number | null = null
  const timeout = new Promise<never>((_, reject) => {
    handle = setTimeout(() => reject(new Error(`tunnel: ${label} timed out after ${ms / 1000}s`)), ms)
  })
  return Promise.race([work, timeout]).finally(() => {
    if (handle !== null) clearTimeout(handle)
  })
}

async function javascriptPipe(options: OpenTunnelOptions, timeoutMs: number): Promise<TunnelPipe> {
  const socket = await connectSocket(options.host, options.listenerPort, timeoutMs)
  try {
    return await within(timeoutMs, "the TLS-PSK handshake", TlsPskPipe.handshake(socket, options.preSharedKey))
  } catch (error) {
    try { socket.destroy() } catch { }
    throw error
  }
}

async function openPipe(options: OpenTunnelOptions, timeoutMs: number): Promise<{ pipe: TunnelPipe, engine: TunnelEngine }> {
  const say = options.onStep ?? (() => {})
  const wanted = options.engine ?? "auto"
  if (wanted === "javascript" || (wanted === "auto" && !relayAvailable())) {
    return { pipe: await javascriptPipe(options, timeoutMs), engine: "javascript" }
  }
  try {
    const relay = await startOpenSslRelay(options.host, options.listenerPort, options.preSharedKey)
    return { pipe: relay.pipe, engine: "openssl" }
  } catch (error) {
    if (wanted === "openssl" || !(error instanceof RelayUnavailableError)) throw error
    say(`${error.message}; using the slower built-in TLS instead`)
    return { pipe: await javascriptPipe(options, timeoutMs), engine: "javascript" }
  }
}

export async function openTunnel(options: OpenTunnelOptions): Promise<Tunnel> {
  const timeoutMs = options.timeoutMs ?? 20_000
  const { pipe, engine } = await openPipe(options, timeoutMs)
  try {
    const { info, leftover } = await within(timeoutMs, "the CDTunnel handshake", cdTunnelHandshake(pipe))
    const stack = new TunnelTcp(pipe, info.clientAddress, info.serverAddress, { mtu: info.mtu, leftover })
    return {
      engine,
      info,
      connect: port => within(timeoutMs, `opening port ${port}`, stack.connect(port)),
      stats: () => stack.stats(),
      close: () => stack.destroy(),
    }
  } catch (error) {
    pipe.destroy()
    throw error
  }
}
