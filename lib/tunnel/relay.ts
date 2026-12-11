import { holdPython, toHex, type Bytes } from "../util"
import { PlainPipe, SocketReader, connectSocket } from "./pipe"

const ACCEPT_TIMEOUT_S = 30
const LISTEN_ATTEMPTS = 3
const REACH_TIMEOUT_MS = 8000
const EXIT_GRACE_MS = 3000
const POLL_MS = 100
const READY = 0x01

export function relayScript(host: string, port: number, psk: Bytes, localPort: number): string {
  return `
import socket, ssl, select, sys
psk = bytes.fromhex("${toHex(psk)}")
context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
context.minimum_version = ssl.TLSVersion.TLSv1_2
context.maximum_version = ssl.TLSVersion.TLSv1_2
context.check_hostname = False
context.verify_mode = ssl.CERT_NONE
context.set_ciphers("PSK")
context.set_psk_client_callback(lambda hint: (None, psk))
server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
try:
    server.bind(("127.0.0.1", ${localPort}))
except OSError as error:
    print("bind failed:", error)
    sys.exit(2)
server.listen(1)
server.settimeout(${ACCEPT_TIMEOUT_S})
try:
    local, _ = server.accept()
except Exception as error:
    print("nobody connected:", error)
    sys.exit(4)
server.close()
local.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
try:
    raw = socket.create_connection((${JSON.stringify(host)}, ${port}), timeout=15)
    raw.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    tls = context.wrap_socket(raw)
    tls.settimeout(None)
except Exception as error:
    print("TLS-PSK handshake failed:", type(error).__name__, error)
    local.close()
    sys.exit(3)
local.sendall(bytes([${READY}]))
try:
    while True:
        ready = [tls] if tls.pending() else select.select([local, tls], [], [])[0]
        for end in ready:
            data = end.recv(262144)
            if not data:
                raise EOFError
            (local if end is tls else tls).sendall(data)
except Exception:
    pass
finally:
    local.close()
    tls.close()
`
}

export class RelayUnavailableError extends Error {}

export interface OpenSslRelay {
  pipe: PlainPipe
  exited: Promise<string>
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>(resolve => { setTimeout(() => resolve(), ms) })
}

function settleWithin<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let handle: number | null = null
  const timeout = new Promise<T>(resolve => { handle = setTimeout(() => resolve(fallback), ms) })
  return Promise.race([promise, timeout]).finally(() => {
    if (handle !== null) clearTimeout(handle)
  })
}

export function relayAvailable(): boolean {
  return typeof (globalThis as any).Python?.run === "function"
}

export async function startOpenSslRelay(host: string, port: number, psk: Bytes): Promise<OpenSslRelay> {
  if (!relayAvailable()) throw new RelayUnavailableError("relay: this run has no Python")
  const python: any = (globalThis as any).Python
  let reason = "relay: never listened"
  for (let attempt = 0; attempt < LISTEN_ATTEMPTS; attempt++) {
    const localPort = 40000 + Math.floor(Math.random() * 20000)
    let done = false
    const release = holdPython()
    const exited: Promise<string> = python.run(relayScript(host, port, psk, localPort)).then(
      (result: any) => { done = true; return String(result?.output ?? "").trim() },
      (error: unknown) => { done = true; return error instanceof Error ? error.message : String(error) },
    ).finally(release)

    let socket: any = null
    const started = Date.now()
    while (socket === null && !done && Date.now() - started < REACH_TIMEOUT_MS) {
      try {
        socket = await connectSocket("127.0.0.1", localPort, 1000)
      } catch {
        await sleep(POLL_MS)
      }
    }

    if (socket === null) {
      if (!done) throw new RelayUnavailableError("relay: Python did not start in time — another Python task may be holding its queue")
      reason = `relay: ${(await exited) || "exited before listening"}`
      if (reason.includes("bind failed")) continue
      throw new RelayUnavailableError(reason)
    }

    const reader = new SocketReader(socket)
    try {
      const first = await reader.exact(1)
      if (first[0] !== READY) throw new Error(`relay: unexpected first byte 0x${first[0].toString(16)}`)
      return { pipe: new PlainPipe(socket, reader), exited }
    } catch (error) {
      try { socket.destroy() } catch { }
      const output = await settleWithin(exited, EXIT_GRACE_MS, "")
      throw new Error(`relay: ${output || (error instanceof Error ? error.message : String(error))}`)
    }
  }
  throw new RelayUnavailableError(reason)
}
