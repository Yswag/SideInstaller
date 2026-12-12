import { holdPython, setPythonRunner } from "../util"
import { hostSource } from "./host"

export interface RelayFields {
  host: string
  port: number
  psk: string
  tls?: "auto" | "python"
  checksum?: boolean
}

export interface RelayEndpoint {
  port: number
  checksumOffload: boolean
}

export interface PythonHost {
  exec(script: string): Promise<{ exitCode: number, output: string }>
  relay(fields: RelayFields): Promise<RelayEndpoint>
  reflector(fields: { port: number, privateKey: string, peerPublicKey: string }): Promise<number>
  stopReflector(port: number): Promise<boolean>
  keypair(): Promise<{ privateKey: string, publicKey: string }>
  stats(): Promise<{ handshakes: number, received: number, sent: number, problem: string | null } | null>
  ping(): Promise<void>
  close(): void
}

const START_ATTEMPTS = 3
const START_TIMEOUT_MS = 8000

let current: PythonHost | null = null
let release: (() => void) | null = null

function pythonPresent(): boolean {
  return typeof (globalThis as any).Python?.run === "function"
}

export function pythonHostRunning(): boolean {
  return current !== null
}

function connect(port: number, timeoutMs: number): Promise<any> {
  const net: any = require("node:net")
  const socket = net.createConnection({ host: "127.0.0.1", port, noDelay: true })
  return new Promise<any>((resolve, reject) => {
    const handle = setTimeout(() => {
      socket.destroy()
      reject(new Error(`host: connecting to 127.0.0.1:${port} timed out`))
    }, timeoutMs)
    socket.once("connect", () => {
      clearTimeout(handle)
      resolve(socket)
    })
    socket.once("error", (error: Error) => {
      clearTimeout(handle)
      reject(error)
    })
  })
}

class HostConnection implements PythonHost {
  private nextId = 1
  private buffered: Uint8Array = new Uint8Array(0)
  private readonly waiting = new Map<number, (message: any) => void>()

  constructor(private readonly socket: any, private readonly onClose: () => void) {
    socket.on("data", (data: Uint8Array) => this.receive(data))
    socket.on("close", () => this.__closed())
    socket.on("error", () => this.__closed())
  }

  private __closed(): void {
    for (const waiter of this.waiting.values()) waiter({ ok: false, error: "the host went away" })
    this.waiting.clear()
    this.onClose()
  }

  private receive(data: Uint8Array): void {
    const joined = new Uint8Array(this.buffered.length + data.length)
    joined.set(this.buffered)
    joined.set(data, this.buffered.length)
    this.buffered = joined
    for (;;) {
      const at = this.buffered.indexOf(10)
      if (at === -1) return
      const line = new TextDecoder().decode(this.buffered.subarray(0, at))
      this.buffered = this.buffered.subarray(at + 1)
      let message: any = null
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      const waiter = this.waiting.get(message?.id)
      if (waiter === undefined) continue
      this.waiting.delete(message.id)
      waiter(message)
    }
  }

  private call(payload: Record<string, unknown>, timeoutMs: number): Promise<any> {
    const id = this.nextId++
    return new Promise<any>((resolve, reject) => {
      const handle = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error(`host: no reply to ${String(payload.cmd)} in ${timeoutMs} ms`))
      }, timeoutMs)
      this.waiting.set(id, (message: any) => {
        clearTimeout(handle)
        resolve(message)
      })
      this.socket.write(JSON.stringify({ id, ...payload }) + "\n")
    })
  }

  async ping(): Promise<void> {
    const reply = await this.call({ cmd: "ping" }, 3000)
    if (reply?.ok !== true) throw new Error(`host: ping refused (${String(reply?.error)})`)
  }

  async exec(script: string): Promise<{ exitCode: number, output: string }> {
    const reply = await this.call({ cmd: "exec", script }, 600_000)
    if (reply?.ok !== true) throw new Error(`host: exec failed: ${String(reply?.error)}`)
    return { exitCode: Number(reply.exitCode ?? 1), output: String(reply.output ?? "") }
  }

  async relay(fields: RelayFields): Promise<RelayEndpoint> {
    const reply = await this.call({ cmd: "relay", fields }, 8000)
    if (reply?.ok !== true) throw new Error(String(reply?.error ?? "the host refused the relay"))
    return { port: Number(reply.port), checksumOffload: reply.checksumOffload === true }
  }

  async reflector(fields: { port: number, privateKey: string, peerPublicKey: string }): Promise<number> {
    const reply = await this.call({ cmd: "reflector", fields }, 8000)
    if (reply?.ok !== true) throw new Error(String(reply?.error ?? "the host refused the reflector"))
    return Number(reply.port)
  }

  async stopReflector(port: number): Promise<boolean> {
    const reply = await this.call({ cmd: "stopReflector", port }, 5000)
    if (reply?.ok !== true) throw new Error(String(reply?.error ?? "the host refused to stop the reflector"))
    return reply.stopped === true
  }

  async keypair(): Promise<{ privateKey: string, publicKey: string }> {
    const reply = await this.call({ cmd: "keypair" }, 5000)
    if (reply?.ok !== true) throw new Error(String(reply?.error ?? "the host refused a keypair"))
    return { privateKey: String(reply.privateKey), publicKey: String(reply.publicKey) }
  }

  async stats(): Promise<{ handshakes: number, received: number, sent: number, problem: string | null } | null> {
    const reply = await this.call({ cmd: "stats" }, 5000)
    if (reply?.ok !== true || reply?.peer == null) return null
    return {
      handshakes: Number(reply.peer.handshakes),
      received: Number(reply.peer.received),
      sent: Number(reply.peer.sent),
      problem: typeof reply.peer.problem === "string" ? reply.peer.problem : null,
    }
  }

  close(): void {
    try { this.socket.destroy() } catch { }
  }
}

function freePort(): Promise<number> {
  const net: any = require("node:net")
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise<void>(resolve => { setTimeout(() => resolve(), ms) })
}

export async function startPythonHost(): Promise<PythonHost> {
  if (current !== null) return current
  if (!pythonPresent()) throw new Error("host: this run has no Python")
  const python: any = (globalThis as any).Python
  let reason = "host: never listened"
  for (let attempt = 0; attempt < START_ATTEMPTS; attempt++) {
    const controlPort = await freePort()
    let exited = false
    const held = holdPython()
    void python.run(hostSource(controlPort)).then(
      () => { exited = true },
      () => { exited = true },
    )
    let socket: any = null
    const started = Date.now()
    while (socket === null && !exited && Date.now() - started < START_TIMEOUT_MS) {
      try {
        socket = await connect(controlPort, 1000)
      } catch {
        await sleep(100)
      }
    }
    if (socket === null) {
      held()
      reason = exited ? "host: exited before listening" : "host: did not start in time"
      continue
    }
    const connection = new HostConnection(socket, () => {
      if (current === connection) {
        current = null
        if (release !== null) {
          release()
          release = null
        }
      }
    })
    try {
      await connection.ping()
      current = connection
      release = held
      setPythonRunner(script => connection.exec(script))
      return connection
    } catch (error) {
      connection.close()
      held()
      reason = error instanceof Error ? error.message : String(error)
    }
  }
  throw new Error(reason)
}

export function closePythonHost(): void {
  const connection = current
  current = null
  setPythonRunner(null)
  if (connection !== null) connection.close()
  if (release !== null) {
    release()
    release = null
  }
}
