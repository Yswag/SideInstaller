export interface BackgroundHold {
  held: boolean
  failure: string | null
  release(): Promise<void>
}

let holders = 0
let request: Promise<boolean> | null = null

function keeper(): any {
  return (globalThis as any).BackgroundKeeper
}

function notHeld(failure: string | null): BackgroundHold {
  return { held: false, failure, release: async () => {} }
}

async function failureOf(api: any): Promise<string> {
  try {
    const state = await api.getState()
    return String(state?.lastFailure ?? state?.status ?? "unknown")
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

export async function holdBackground(): Promise<BackgroundHold> {
  const api = keeper()
  if (api === undefined) return notHeld(null)
  holders += 1
  if (request === null) {
    request = Promise.resolve()
      .then(() => api.keepAlive())
      .then((ok: unknown) => ok === true, () => false)
  }
  if (!await request) {
    holders -= 1
    if (holders === 0) request = null
    return notHeld(await failureOf(api))
  }
  let released = false
  return {
    held: true,
    failure: null,
    async release() {
      if (released) return
      released = true
      holders -= 1
      if (holders > 0) return
      request = null
      try {
        await api.stopKeepAlive()
      } catch {
      }
    },
  }
}
