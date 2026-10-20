// Enabling JIT for one app: launch it under the debugger, answer its requests for executable
// regions, then let go.
//
// Two things make the process JIT-capable, and neither is ours to grant:
//   - attaching a debugger, which sets the debug flag the kernel checks (every device);
//   - preparing each executable region through that connection, which is what a device with TXM
//     requires before the app may run code out of it.
// The app asks for the second by executing a `brk` with its arguments in x0/x1 and a command in
// x16; this answers those stops and resumes it. An app that asks for nothing is simply resumed.
import type { DeviceLink } from "../rsd"
import { AppService } from "./appservice"
import { Clock } from "./clock"
import {
  DebugProxy,
  REGISTER,
  breakpointImmediate,
  isBreakpoint,
  parseStopReply,
  withDeadline,
} from "./rsp"

/** Where RSD exposes debugserver. */
export const DEBUG_PROXY_SERVICE = "com.apple.internal.dt.remote.debugproxy"

/** `brk #0x69` — the original request: x0 is the region, x1 its size. */
const BRK_LEGACY = 0x69
/** `brk #0x68` — the original way a script payload was handed over. */
const BRK_SCRIPT = 0x68
/** `brk #0xf00d` — the current one: the command is in x16. */
const BRK_UNIVERSAL = 0xf00d

const COMMAND_DETACH = 0n
const COMMAND_PREPARE_REGION = 1n

/** A cap on the work one attach may do, so a chatty target cannot hold the session open. */
const MAX_REGIONS = 256
/** Stops that lead nowhere still cost a round trip; this keeps a spin from running forever. */
const MAX_STOPS = 512

/** The literal the reference script puts in `x0` for the old request: "not here, use JIT26". */
const LEGACY_REFUSED = "E0000069"
export type EnableStep = "launch" | "attach" | "regions" | "detach"

export interface EnableJITOptions {
  bundleIdentifier: string
  /** Progress, in the caller's words. */
  onStep?: (step: EnableStep, detail?: string) => void
  /** Each packet the debugger stops on, for a log that can be read after the fact. */
  onTrace?: (line: string) => void
  /** How long the app may take to ask for its first region, and between regions. */
  windowMs?: number
  /** How long a single debug proxy packet may take. */
  timeoutMs?: number
}

export interface EnableJITResult {
  pid: number
  /** How many executable regions were prepared. */
  regions: number
}

export class EnableJITError extends Error {
  constructor(readonly stage: EnableStep, message: string) {
    super(message)
  }
}

export async function enableJIT(link: DeviceLink, options: EnableJITOptions): Promise<EnableJITResult> {
  const say = options.onStep ?? (() => {})
  const trace = options.onTrace ?? (() => {})
  const timeoutMs = options.timeoutMs ?? 10_000
  const windowMs = options.windowMs ?? 5_000

  // Armed here, on the main queue: every later wait happens in a continuation, where a timer of its
  // own cannot be created.
  const clock = new Clock()
  clock.start()

  let stage: EnableStep = "launch"
  let proxy: DebugProxy | null = null
  try {
    const app = await AppService.connect(link)
    let pid: number
    try {
      pid = await app.launch(options.bundleIdentifier, { startStopped: true })
    } finally {
      await app.close()
    }
    say("launch", String(pid))

    stage = "attach"
    proxy = new DebugProxy(await link.open(DEBUG_PROXY_SERVICE), { timeoutMs, clock })
    say("attach")
    // The handshake goes: acknowledge the connection twice, turn acks off, then attach.
    await proxy.acknowledge()
    await proxy.acknowledge()
    await proxy.startNoAckMode()
    const attached = await proxy.attach(pid)
    trace(`attach: ${short(attached)}`)

    stage = "regions"
    const regions = await answerRegionRequests(proxy, clock, windowMs, say, trace)
    return { pid, regions }
  } catch (error) {
    if (error instanceof EnableJITError) throw error
    throw new EnableJITError(stage, error instanceof Error ? error.message : String(error))
  } finally {
    if (proxy !== null) {
      if (proxy.isAttached) {
        say("detach")
        try {
          await proxy.detach()
        } catch {
          // The target may already be gone; the connection is what matters now.
        }
      }
      await proxy.close()
    }
    clock.stop()
  }
}

/**
 * Answers `brk` stops until the app says it is done or the window closes.
 *
 * A device without TXM sends no stops at all: the attach alone was the whole job, so the target is
 * interrupted and this returns zero regions.
 */
async function answerRegionRequests(
  proxy: DebugProxy,
  clock: Clock,
  windowMs: number,
  say: (step: EnableStep, detail?: string) => void,
  trace: (line: string) => void,
): Promise<number> {
  let regions = 0
  let attempts = 0
  let refused = 0
  let stop = await nextStop(proxy, clock, windowMs, trace)
  while (stop !== null) {
    if (++attempts > MAX_STOPS) {
      trace(`${MAX_STOPS} stops without a region — giving up`)
      break
    }

    const reply = parseStopReply(stop)
    if (reply === null) {
      if (stop.startsWith("W") || stop.startsWith("X")) {
        trace(`the target is gone: ${short(stop)}`)
        break
      }
      // Anything else — an empty packet, a console line — is not a reason to give up.
      trace(`not a stop reply: ${short(stop)} — asking again`)
      stop = await nextStop(proxy, clock, windowMs, trace)
      continue
    }

    const thread = reply.thread
    const pc = reply.registers.get(REGISTER.pc)
    if (thread === null || pc === undefined) {
      trace(`a stop without a thread or a pc: ${short(stop)} — asking again`)
      stop = await nextStop(proxy, clock, windowMs, trace)
      continue
    }

    const x0 = reply.registers.get(REGISTER.x0) ?? 0n
    const x1 = reply.registers.get(REGISTER.x1) ?? 0n
    const x16 = reply.registers.get(REGISTER.x16) ?? 0n

    const word = await readInstruction(proxy, pc)
    if (!isBreakpoint(word)) {
      // Something other than a request stopped the target: let it run on, signal intact.
      trace(`stop at pc=0x${pc.toString(16)} (signal ${reply.signal}) is not a brk — running on`)
      stop = await nextStop(proxy, clock, windowMs, trace, { signal: reply.signal, thread })
      continue
    }

    const immediate = breakpointImmediate(word)
    trace(`brk 0x${immediate.toString(16)} at 0x${pc.toString(16)} tid=0x${thread.toString(16)}, x0=0x${x0.toString(16)} x1=0x${x1.toString(16)} x16=0x${x16.toString(16)}`)

    // Whichever dialect, the stop is skipped before the command runs, or it stops again forever.
    await proxy.writeRegister(REGISTER.pc, thread, pc + 4n)

    // A region that will not take the writes is this request's problem, not the session's: say so
    // and let the app carry on, which is what the reference scripts do.
    if (immediate === BRK_UNIVERSAL) {
      if (x16 === COMMAND_DETACH) {
        trace("the app asks to detach")
        break
      }
      if (x16 === COMMAND_PREPARE_REGION) {
        try {
          const address = await prepareRegion(proxy, reply.registers, trace)
          await proxy.writeRegister(REGISTER.x0, thread, address)
          regions++
          say("regions", String(regions))
        } catch (error) {
          trace(`preparing the region failed: ${messageOf(error)}`)
        }
      } else {
        trace(`command ${x16} is a script this cannot run`)
      }
    } else if (immediate === BRK_LEGACY) {
      // The universal dialect answers the old request by putting an error code in x0, which is how an
      // app learns to use the JIT26 calls instead. Nothing is prepared here.
      await proxy.writeRegisterRaw(REGISTER.x0, thread, LEGACY_REFUSED)
      if (refused++ === 0) trace("the old request was answered with 0xE0000069")
    } else if (immediate === BRK_SCRIPT) {
      trace("a script payload is not run here")
    }

    if (regions >= MAX_REGIONS) break
    stop = await nextStop(proxy, clock, windowMs, trace)
  }
  return regions
}

/** The region the app named, or one the debug server allocates when it named none. */
async function prepareRegion(
  proxy: DebugProxy,
  registers: Map<number, bigint>,
  trace: (line: string) => void,
): Promise<bigint> {
  const address = registers.get(REGISTER.x0) ?? 0n
  const size = registers.get(REGISTER.x1) ?? 0n
  if (size <= 0n) return address

  const start = address === 0n ? await proxy.allocateExecutable(size) : address
  const refused = await proxy.prepareRegion(start, size)
  if (refused > 0) trace(`${refused} page(s) of 0x${start.toString(16)} would not take the write`)
  return start
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The next stop, or null once the window closes — at which point the target is stopped again. */
async function nextStop(
  proxy: DebugProxy,
  clock: Clock,
  windowMs: number,
  trace: (line: string) => void,
  resume?: { signal: number, thread: bigint },
): Promise<string | null> {
  // A stop that was not a request keeps its signal: dropping it would change what the app sees.
  const work = resume === undefined
    ? () => proxy.continueUntilStop()
    : () => proxy.continueWithSignal(resume.signal, resume.thread)

  try {
    return await withDeadline(clock, windowMs, "the app asking for JIT", work)
  } catch (error) {
    trace(error instanceof Error ? error.message : String(error))
    await stopTarget(proxy, clock)
    return null
  }
}

/** A packet as a log line: enough to recognise it, not the whole reply. */
function short(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > 120 ? `${flat.slice(0, 120)}…` : flat
}

/** Interrupts the target so a detach leaves it in a known state. */
async function stopTarget(proxy: DebugProxy, clock: Clock): Promise<void> {
  try {
    await proxy.interrupt()
    await withDeadline(clock, 2_000, "the target stopping", () => proxy.readPacket())
  } catch {
    // Detaching stops it anyway.
  }
}

async function readInstruction(proxy: DebugProxy, pc: bigint): Promise<number> {
  const bytes = await proxy.readMemory(pc, 4)
  return (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0
}
