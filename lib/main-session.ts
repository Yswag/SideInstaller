const MAIN_SESSION_KEY = "main.session.id"
const IMPORT_SHARED = "importShared"
const ENABLE_JIT = "enableJit"
const REPLY_TIMEOUT_MS = 15_000

type MainSessionRequest =
  | { command: typeof IMPORT_SHARED, paths: string[] }
  | { command: typeof ENABLE_JIT, identifier: string }

export interface MainSessionHandlers {
  importShared(paths: string[]): Promise<boolean>
  enableJit(identifier: string): boolean
}

export function serveMainSession(handlers: MainSessionHandlers): string {
  const id = ScriptSession.register(async message => {
    const payload = message as { command?: unknown, paths?: unknown, identifier?: unknown } | null
    if (payload !== null && typeof payload === "object") {
      if (payload.command === IMPORT_SHARED && Array.isArray(payload.paths)) {
        return { accepted: await handlers.importShared(payload.paths.map(value => String(value))) }
      }
      if (payload.command === ENABLE_JIT && typeof payload.identifier === "string") {
        return { accepted: handlers.enableJit(payload.identifier) }
      }
    }
    throw new Error("Unknown command")
  })
  Storage.set(MAIN_SESSION_KEY, id)
  return id
}

export function closeMainSession(id: string): void {
  ScriptSession.unregister(id)
  if (Storage.get<string>(MAIN_SESSION_KEY) === id) Storage.remove(MAIN_SESSION_KEY)
}

async function askMainSession(request: MainSessionRequest): Promise<boolean | null> {
  const id = Storage.get<string>(MAIN_SESSION_KEY)
  if (typeof id !== "string" || id.length === 0) return null
  try {
    const reply = await ScriptSession.request(id, request, { timeout: REPLY_TIMEOUT_MS })
    if (reply === null || typeof reply !== "object" || Array.isArray(reply)) return null
    const accepted = (reply as { accepted?: unknown }).accepted
    return typeof accepted === "boolean" ? accepted : null
  } catch {
    return null
  }
}

export function handToMainSession(paths: string[]): Promise<boolean | null> {
  return askMainSession({ command: IMPORT_SHARED, paths })
}

export function handJitToMainSession(identifier: string): Promise<boolean | null> {
  return askMainSession({ command: ENABLE_JIT, identifier })
}
