// Orchestration: the ordered gates of the install flow, a log bus, and the one place the UI
// talks to. Steps carry translation KEYS, never literals, and the translate function is
// injected — so this module has no opinion about language and stays testable on its own.
//
// A step with no `run` is not a failure: it reports `blocked` with a reason, so a gate that
// is not wired up yet never looks like it succeeded.
import { Script } from "scripting"
import type { TranslationKey } from "./i18n"
import {
  AnisetteServer, AppleHttpError, GSA_CLIENT_INFO, GSA_USER_AGENT, GrandSlam, GrandSlamError,
  PortalClient, anisetteCandidates, clearSession, ensureSigningIdentity, fetchUrlBag,
  isCredentialRejection, isSessionUsable, loadOrCreateSigningKey, loadSession, saveSession,
  selectIdentity, signInForDeveloperToken, verdictFor,
  type DeveloperCertificate, type ProvisioningUrls, type Team,
} from "./apple"
import { signBundle, parseProvisioningProfile } from "./sign"
import {
  AfcClient, InstallationProxy, SERVICES, deployBundle, openDeviceLink,
} from "./rsd"
import {
  PairSetupHost, PairStore, SocketPeer,
  pairableHostTxt, publishPairableHost,
} from "./rpp"
import { asDict, parsePlist, str, unpackIpa } from "./util"

export type StepId = string

export type StepState = "pending" | "running" | "done" | "failed" | "blocked" | "skipped"

export type LogLevel = "info" | "ok" | "warn" | "error"

export interface LogLine {
  at: Date
  level: LogLevel
  text: string
}

export type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string

export interface EngineContext {
  say: (key: TranslationKey, params?: Record<string, string | number>, level?: LogLevel) => void
  /** Raw device output, which no catalogue should pretend to phrase. Redacted, like everything else. */
  sayRaw: (text: string, level?: LogLevel) => void
  /** Resolves a catalogue key, for the bits that build their own text. */
  t: Translate
  /** Absolute path of the project directory, for modules that need to write files. */
  directory: string
}

export interface StepDefinition {
  id: StepId
  titleKey: TranslationKey
  summaryKey: TranslationKey
  guideKey: TranslationKey
  /** Shown as the reason when `run` is absent. */
  blockedKey?: TranslationKey
  /**
   * Runs the gate. Throw to fail. Absent while the module it depends on is still being
   * written — that is the `blocked` path, not an error.
   */
  run?: (ctx: EngineContext) => Promise<void>
}

export interface EngineOptions {
  t?: Translate
  /** Defaults to `Script.directory`. */
  directory?: string
}

// MARK: - errors

/**
 * A failure whose message is a catalogue key rather than a literal. Steps throw this so the
 * engine can resolve the text in the active language instead of leaking a raw key.
 */
export class StepError extends Error {
  readonly key: TranslationKey
  readonly params?: Record<string, string | number>

  constructor(key: TranslationKey, params?: Record<string, string | number>) {
    super(key)
    this.name = "StepError"
    this.key = key
    this.params = params
  }
}

// MARK: - redaction

/**
 * Backstop only. The design keeps secrets out of the log in the first place — the Apple ID
 * password is never passed to `say`, never stored, and never put in an error message.
 */
export function redact(text: string): string {
  return text
    // JWTs and other long base64-ish blobs
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "<token>")
    // p12 / adi blobs
    .replace(/\bMII[A-Za-z0-9+/]{60,}={0,2}\b/g, "<blob>")
    // "password": "..." in any blob we might one day log
    .replace(/("(?:password|passwd|pwd)"\s*:\s*")[^"]*(")/gi, "$1<redacted>$2")
}

// MARK: - engine

/** Used when no translator is injected: the key itself, which is what tests assert on. */
const passthrough: Translate = key => key

export class Engine {
  readonly steps: StepDefinition[]
  private readonly t: Translate
  readonly directory: string
  private readonly state = new Map<StepId, StepState>()
  private readonly details = new Map<StepId, string>()
  private readonly lines: LogLine[] = []
  private readonly listeners = new Set<() => void>()

  constructor(steps: StepDefinition[], options: EngineOptions = {}) {
    this.steps = steps
    this.t = options.t ?? passthrough
    this.directory = options.directory ?? Script.directory
    for (const step of steps) this.state.set(step.id, "pending")
  }

  // MARK: observation

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private notify() {
    for (const listener of this.listeners) listener()
  }

  stateOf(id: StepId): StepState {
    return this.state.get(id) ?? "pending"
  }

  detailOf(id: StepId): string {
    return this.details.get(id) ?? ""
  }

  titleOf(step: StepDefinition): string {
    return this.t(step.titleKey)
  }

  /** Newest first — that is how the console reads. */
  get log(): LogLine[] {
    return this.lines.slice().reverse()
  }

  /** The first gate that still needs work, or null when they are all settled. */
  get currentStep(): StepDefinition | null {
    for (const step of this.steps) {
      const s = this.stateOf(step.id)
      if (s === "pending" || s === "running" || s === "failed") return step
    }
    return null
  }

  get doneCount(): number {
    let n = 0
    for (const step of this.steps) if (this.stateOf(step.id) === "done") n++
    return n
  }

  get isRunning(): boolean {
    return this.steps.some(s => this.stateOf(s.id) === "running")
  }

  // MARK: mutation

  say(key: TranslationKey, params?: Record<string, string | number>, level: LogLevel = "info") {
    this.push(this.t(key, params), level)
  }

  /** For raw device output that is not a catalogue string. Still redacted. */
  sayRaw(text: string, level: LogLevel = "info") {
    this.push(text, level)
  }

  private push(text: string, level: LogLevel) {
    this.lines.push({ at: new Date(), level, text: redact(text) })
    // Keep memory bounded; the log is a debug console, not an archive.
    if (this.lines.length > 500) this.lines.splice(0, this.lines.length - 500)
    this.notify()
  }

  private setState(id: StepId, state: StepState, detail = "") {
    this.state.set(id, state)
    if (detail.length > 0) this.details.set(id, detail)
    this.notify()
  }

  reset(id: StepId) {
    this.setState(id, "pending")
  }

  clearLog() {
    this.lines.length = 0
    this.notify()
  }

  async runStep(id: StepId): Promise<void> {
    const step = this.steps.find(s => s.id === id)
    if (step === undefined) throw new Error(`unknown step ${id}`)
    if (this.isRunning) {
      this.say("log.busy", undefined, "warn")
      return
    }

    const ctx: EngineContext = {
      say: (key, params, level) => this.say(key, params, level),
      sayRaw: (text, level) => this.sayRaw(text, level),
      t: this.t,
      directory: this.directory,
    }

    if (step.run === undefined) {
      const reasonKey: TranslationKey = step.blockedKey ?? "state.blocked"
      this.setState(id, "blocked", this.t(reasonKey))
      this.say("log.stepBlocked", { title: this.titleOf(step), reason: this.t(reasonKey) }, "warn")
      return
    }

    this.setState(id, "running", "")
    this.say("log.stepBegin", { title: this.titleOf(step) })
    const t0 = Date.now()
    try {
      await step.run(ctx)
      const seconds = ((Date.now() - t0) / 1000).toFixed(1)
      this.setState(id, "done", this.t("log.stepFinishedIn", { title: this.titleOf(step), seconds }))
      this.say("log.stepDone", { title: this.titleOf(step) }, "ok")
    } catch (e) {
      const detail = e instanceof StepError
        ? this.t(e.key, e.params)
        : e instanceof Error ? e.message : String(e)
      this.setState(id, "failed", detail)
      this.say("log.stepFailed", { title: this.titleOf(step), message: detail }, "error")
    }
  }

  /** Runs every gate in order, stopping at the first failure or unavailable gate. */
  async runAll(): Promise<void> {
    for (const step of this.steps) {
      if (this.stateOf(step.id) === "done") {
        this.say("log.skipDone", { title: this.titleOf(step) })
        continue
      }
      await this.runStep(step.id)
      const after = this.stateOf(step.id)
      if (after === "failed" || after === "blocked") {
        this.say("log.stoppedAt", { title: this.titleOf(step) })
        return
      }
    }
    this.say("log.allDone", undefined, "ok")
  }
}

// MARK: - prompts

/** One line of text from the user. `null` means they cancelled. */
async function ask(
  ctx: EngineContext,
  titleKey: TranslationKey,
  defaultValue: string,
  obscure: boolean,
): Promise<string | null> {
  const result = await (globalThis as any).Dialog.prompt({
    title: ctx.t(titleKey),
    defaultValue,
    obscureText: obscure,
    selectAll: true,
  })
  return result === undefined ? null : result
}

/**
 * A choice between named options. Index, or `null` when the sheet was dismissed.
 *
 * Reached through `globalThis` for the same reason `ask` is: at runtime `Dialog` is a global, and
 * a test can put a person in its place to see what the sheet was asked to offer.
 */
async function choose(
  title: string, message: string, actions: { label: string, destructive?: boolean }[],
): Promise<number | null> {
  const result = await (globalThis as any).Dialog.actionSheet({ title, message, actions })
  return typeof result === "number" ? result : null
}

/** Yes or no for something that cannot be undone. */
async function confirm(title: string, message: string, confirmLabel: string): Promise<boolean> {
  return (await (globalThis as any).Dialog.confirm({ title, message, confirmLabel })) === true
}

// MARK: - anisette

/**
 * Bring up an anisette server with a usable identity, preferring the one a saved token
 * belongs to. `selectIdentity` does the interesting part: it reloads a remembered identity
 * for that server, reuses one that still works, or provisions a fresh one.
 *
 * The order is the app's (`AnisetteServer.candidates`): the caller's pick, the Windows-ADI
 * servers, then the rest — and it matters, because the identity's ADI library is what decides
 * both -45061 and the -80045 a Mac client info gets on the Android one. See
 * `anisetteCandidates`.
 */
async function bringUpAnisette(
  ctx: { say: EngineContext["say"] },
  bag: Record<string, string>,
  provisioning: ProvisioningUrls,
  preferred: string,
): Promise<AnisetteServer> {
  const candidates = anisetteCandidates(preferred)
  const tried = new Set<string>()
  let lastError = ""

  for (const url of candidates.slice(0, 4)) {
    if (tried.has(url)) continue
    tried.add(url)
    try {
      ctx.say("signin.connectingAnisette", { server: url })
      const server = await AnisetteServer.connect(url)
      const grandSlam = new GrandSlam(bag, server)
      await selectIdentity(server, provisioning, grandSlam.postPlist)
      return server
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
      ctx.say("signin.anisetteFailed", { server: url }, "warn")
    }
  }
  throw new StepError("signin.noAnisette", { message: lastError })
}

// MARK: - the saved session, and the portal it opens

/** The two anisette provisioning endpoints, which live in the URL bag. */
export function provisioningFrom(bag: Record<string, string>): ProvisioningUrls {
  const start = bag["midStartProvisioning"]
  const finish = bag["midFinishProvisioning"]
  if (start === undefined || finish === undefined) {
    throw new Error("the URL bag carried no anisette provisioning endpoints")
  }
  return { midStartProvisioning: start, midFinishProvisioning: finish }
}

/**
 * The portal client for a saved session, or null when the account has none that is still usable.
 *
 * Sign-in uses this to skip the password; a probe uses it to reach the portal without one. Both
 * matter: the token belongs to the anisette identity it was issued for, so the same server has to
 * be brought back up before the token means anything. Throws the same way sign-in would — a stale
 * session and an unreachable anisette server are both the caller's to decide about.
 */
export async function openSavedSession(
  email: string,
  say: EngineContext["say"],
  bag: Record<string, string>,
  provisioning: ProvisioningUrls,
): Promise<PortalClient | null> {
  const saved = loadSession(email)
  if (saved === null || !isSessionUsable(saved)) return null
  const anisette = await bringUpAnisette({ say }, bag, provisioning, saved.anisette.server)
  return new PortalClient(anisette, saved.token, saved.adsid)
}

// MARK: - the identity's two questions

/**
 * Which team signs the app.
 *
 * A free Apple ID is on one team, so the question is usually not worth asking; an account that
 * belongs to a real team has several, and which of them signs is the account holder's to say.
 */
export async function chooseTeam(t: Translate, teams: Team[]): Promise<Team> {
  if (teams.length === 0) throw new StepError("identity.noTeams")
  if (teams.length === 1) return teams[0]

  const index = await choose(
    t("identity.team.title"), t("identity.team.message"),
    teams.map(team => ({ label: `${team.name} — ${team.teamId}` })),
  )
  const team = index === null ? undefined : teams[index]
  if (team === undefined) throw new StepError("identity.teamCancelled")
  return team
}

/** How a certificate reads in a list: what it is called, and the serial that identifies it. */
function certificateLabel(certificate: DeveloperCertificate): string {
  const name = certificate.name.length > 0 ? certificate.name : certificate.machineName ?? "unnamed"
  return certificate.serialNumber === null ? name : `${name} — ${certificate.serialNumber}`
}

/**
 * Which certificate to give up when Apple says the account is full (7460).
 *
 * Revoking one stops every app already signed with it from launching — including apps this project
 * never signed — so it is chosen from a list, then confirmed, and anything short of a clear yes
 * leaves the certificates alone. `null` means "revoke nothing", which ends the step instead of
 * spending another attempt.
 */
export async function askWhichCertificateToRevoke(
  t: Translate, certificates: DeveloperCertificate[],
): Promise<string | null> {
  const revocable = certificates.filter(certificate => certificate.serialNumber !== null)
  if (revocable.length === 0) return null

  const index = await choose(
    t("identity.revoke.title"), t("identity.revoke.message"),
    revocable.map(certificate => ({ label: certificateLabel(certificate), destructive: true })),
  )
  const chosen = index === null ? undefined : revocable[index]
  if (chosen === undefined || chosen.serialNumber === null) return null

  const sure = await confirm(
    t("identity.revoke.title"),
    t("identity.revoke.confirm", { name: certificateLabel(chosen) }),
    t("identity.revoke.button"),
  )
  return sure ? chosen.serialNumber : null
}

// MARK: - the gates

/**
 * The reflection must be up before anything can reach the device, so it is the first gate:
 * `openRSDTunnel` documents an active reflected IPv4 alias as a precondition.
 */
export const reflectionStep: StepDefinition = {
  id: "reflection",
  titleKey: "step.reflection.title",
  summaryKey: "step.reflection.summary",
  guideKey: "step.reflection.guide",
  run: async ctx => {
    const VPN_ANY: any = (globalThis as any).VPN
    if (VPN_ANY === undefined) throw new StepError("reflection.noApi")

    const granted = await Script.requestAccess(["vpn", "localDevVPN"] as any)
    const missing = ["vpn", "localDevVPN"].filter(id => !granted.includes(id as any))
    if (missing.length > 0) throw new StepError("reflection.permission", { list: missing.join(", ") })

    const before = await VPN_ANY.getState()
    ctx.say("reflection.vpnWas", { status: before.status })
    if (!before.active) {
      const state = await VPN_ANY.start()
      ctx.say("reflection.vpnStarted", { status: state.status })
    }

    let local = await VPN_ANY.localDevVPN.getState()
    if (!local.enabled) {
      local = await VPN_ANY.localDevVPN.setEnabled(true, { expectedState: local.expectedState })
      ctx.say("reflection.intentOn")
    }

    // The intent is not the same as the reflection being up; poll for the real thing.
    for (let i = 0; i < 20; i++) {
      const s = await VPN_ANY.localDevVPN.getState()
      const pool: string[] = s.effectiveAddresses?.length
        ? s.effectiveAddresses
        : s.resolvedAddresses?.length ? s.resolvedAddresses : s.addresses ?? []
      const v4 = pool.find(a => /^\d+\.\d+\.\d+\.\d+$/.test(a))
      if (s.effectiveStatus === "active" && v4 !== undefined) {
        // The gates after this one need the address: the tunnel and remoted are reached at the
        // reflection, not at the loopback alias.
        Storage.set("reflection.address", v4)
        ctx.say("reflection.activeAt", { address: v4 }, "ok")
        return
      }
      ctx.say("reflection.waiting", { status: s.effectiveStatus })
      await new Promise<void>(resolve => { setTimeout(() => resolve(), 1500) })
    }
    throw new StepError("reflection.failed")
  },
}

export const signinStep: StepDefinition = {
  id: "signin",
  titleKey: "step.signin.title",
  summaryKey: "step.signin.summary",
  guideKey: "step.signin.guide",
  run: async ctx => {
    // The URL bag is needed either way: it also carries the anisette provisioning endpoints.
    const bag = await fetchUrlBag(GSA_CLIENT_INFO, GSA_USER_AGENT)
    const start = bag["midStartProvisioning"]
    const finish = bag["midFinishProvisioning"]
    if (start === undefined || finish === undefined) throw new StepError("signin.noProvisioning")
    const provisioning: ProvisioningUrls = { midStartProvisioning: start, midFinishProvisioning: finish }

    /**
     * Uses the stored session for `email`, if there is one that is still good.
     *
     * Nothing is asked here on purpose: the token, the address it belongs to and the anisette
     * identity it was issued to are all already stored, so a sign-in that is still valid is not a
     * question. The token belongs to that identity, so `bringUpAnisette` has to bring the same one
     * back — if its slot is gone the call fails, the session is reported as stale, and the caller
     * falls through to a full sign-in rather than guessing.
     */
    const reuseSession = async (email: string): Promise<boolean> => {
      const saved = loadSession(email)
      if (saved === null || !isSessionUsable(saved)) return false
      ctx.say("signin.reusing", { email })
      try {
        const client = await openSavedSession(email, ctx.say, bag, provisioning)
        if (client === null) return false
        const teams = await client.listTeams()
        ctx.say("signin.verified", { teams: teams.length }, "ok")
        return true
      } catch (error) {
        ctx.say("signin.staleSession", { message: error instanceof Error ? error.message : String(error) }, "warn")
        // 1100, or an HTTP 401, is Apple having forgotten the token: drop it, or every later run
        // pays for the same refusal. 1102 and 2160 are the account refusing outright, which
        // signing in again cannot change either — so that session is kept.
        if (verdictFor(error) === "expired") clearSession(email)
        return false
      }
    }

    // 1. The account the last run signed in as: its session is used without asking anything.
    // (Signing in as a different one needs a sign-out, which this UI does not have yet.)
    const remembered = (Storage.get<string>("signin.email") ?? "").trim()
    if (remembered !== "" && await reuseSession(remembered)) return

    // 2. Otherwise the account is asked for — it is the key everything else is stored under, so
    // it survives between runs — and its session is tried once more, since the address may be
    // another one that was signed in as before.
    const email = await ask(ctx, "signin.email.title", remembered, false)
    if (email === null || email.trim().length === 0) throw new StepError("signin.cancelled")
    Storage.set("signin.email", email.trim())
    if (email.trim() !== remembered && await reuseSession(email.trim())) return

    // 3. Full sign-in. The password lives in this one binding and is cleared before we return
    // — including when something throws.
    let password = await ask(ctx, "signin.password.title", "", true)
    if (password === null) throw new StepError("signin.cancelled")

    try {
      const anisette = await bringUpAnisette(ctx, bag, provisioning, loadSession(email.trim())?.anisette.server ?? "")

      ctx.say("signin.signingIn")
      // The 2FA prompt takes no text: Apple's own prompt wording would have gone in the dialog's
      // small print, and the title is what the person is reading anyway.
      let token
      try {
        token = await signInForDeveloperToken(email.trim(), password, async () => {
          const code = await ask(ctx, "signin.code.title", "", false)
          if (code === null) throw new StepError("signin.cancelled")
          return code.trim()
        }, anisette, bag)
      } catch (error) {
        // A refused password is the one failure here a person can act on, and Apple's code alone
        // reads like a bug report. Everything else keeps its own message.
        if (error instanceof GrandSlamError && isCredentialRejection(error.code)) {
          throw new StepError("signin.rejected", { message: error.message })
        }
        // Apple's edge turning the client away. It is not the password and not the anisette
        // server, so the one useful thing to say is that waiting, and trying again, is the fix.
        if (error instanceof AppleHttpError && error.status === 503) {
          throw new StepError("signin.appleRefused", { message: error.message })
        }
        throw error
      }

      const secondsLeft = Math.max(0, token.expiresAt - Math.floor(Date.now() / 1000))
      ctx.say("signin.gotToken", { seconds: secondsLeft }, "ok")

      // 3. Prove the token works before storing it: listTeams is the cheapest authenticated
      // call and it separates "token works" from "token expired" cleanly.
      const identity = { server: anisette.url, identityKey: anisette.slotKey }
      const teams = await new PortalClient(anisette, token.token, token.adsid).listTeams()
      if (teams.length === 0) ctx.say("signin.noTeams", undefined, "warn")
      else ctx.say("signin.verified", { teams: teams.length }, "ok")

      saveSession(email.trim(), token, identity)
      ctx.say("signin.saved", undefined, "ok")
    } finally {
      password = ""
    }
  },
}

export const identityStep: StepDefinition = {
  id: "identity",
  titleKey: "step.identity.title",
  summaryKey: "step.identity.summary",
  guideKey: "step.identity.guide",
  run: async ctx => {
    // The account, not the password: this gate rides the session sign-in left behind, and it runs
    // before pairing because nothing here touches the device.
    const email = (Storage.get<string>("signin.email") ?? "").trim()
    if (email === "") throw new StepError("identity.noAccount")

    const bag = await fetchUrlBag(GSA_CLIENT_INFO, GSA_USER_AGENT)
    const client = await openSavedSession(email, ctx.say, bag, provisioningFrom(bag))
    if (client === null) throw new StepError("identity.noSession", { email })

    const team = await chooseTeam(ctx.t, await client.listTeams())
    ctx.say("identity.team", { name: team.name, teamId: team.teamId })

    // One key per Apple ID, made once. A key generated where one already existed orphans every
    // certificate the account holds, so which of the two happened is said out loud.
    const { key, created } = await loadOrCreateSigningKey(email)
    ctx.say(created ? "identity.keyCreated" : "identity.keyReused", { email })

    const identity = await ensureSigningIdentity(client, team.teamId, key, {
      onCertificateLimit: certificates => askWhichCertificateToRevoke(ctx.t, certificates),
    })
    ctx.say(
      identity.reused ? "identity.certificateReused" : "identity.certificateIssued",
      { name: certificateLabel(identity.certificate) },
      "ok",
    )

    // What the gates after this one need to know: the team every later call is filed under. The key
    // is already in `Storage` — and the certificate is deliberately not cached here, because it is
    // read back from the portal at the point of use rather than trusted from an earlier run.
    Storage.set("developer.teamId", team.teamId)
  },
}

export const pairStep: StepDefinition = {
  id: "pair",
  titleKey: "step.pair.title",
  summaryKey: "step.pair.summary",
  guideKey: "step.pair.guide",
  async run(ctx) {
    const createServer = require("node:net").createServer

    // 1. Get or create host identity
    ctx.say("step.pair.loading_identity")
    const store = new PairStore()
    const identity = await store.identity()
    const signingKey = await store.signingKey(identity)

    const existing = store.load()
    if (existing?.deviceAltIrk) {
      ctx.say("step.pair.already_paired")
      // Clear the old pairing so we can pair again
      store.clear()
    }

    // 2. Create TCP listener
    const server = createServer()

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject)
      server.listen({ port: 0, host: "0.0.0.0" }, () => resolve())
    })
    const port: number = (server as any).address().port

    // 3. Generate random PIN
    const pin = Math.floor(100000 + Math.random() * 900000).toString()

    // 4. Publish pairable host
    ctx.say("step.pair.publishing")
    const txt = pairableHostTxt({
      name: "SideInstaller",
      identifier: identity.identifier,
      model: "Mac17,7",
      altIrk: identity.altIrk,
    })

    let published: any = null
    try {
      published = await publishPairableHost({
        info: { name: "SideInstaller", identifier: identity.identifier, model: "Mac17,7", altIrk: identity.altIrk },
        port,
        includePeerToPeer: true,
      })
      ctx.say("step.pair.published", { port: published.port })
    } catch (e) {
      try { server.close() } catch {}
      throw new Error(`Failed to publish pairable host: ${e}`)
    }

    // 5. Wait for device connection (90s timeout)
    ctx.say("step.pair.waiting_device", { identifier: identity.identifier, pin })

    const connected = new Promise<any>((resolve, reject) => {
      server.once("connection", (socket: any) => resolve(socket))
      server.once("error", reject)
    })

    let timeoutHandle: number | null = null
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error("Device connection timed out after 90s"))
      }, 90000)
    })

    let socket: any
    try {
      socket = await Promise.race([connected, timeoutPromise])
      if (timeoutHandle !== null) clearTimeout(timeoutHandle)
      ctx.say("step.pair.device_connected")
    } catch (e) {
      if (timeoutHandle !== null) clearTimeout(timeoutHandle)
      try { published.stop() } catch {}
      try { server.close() } catch {}
      throw e
    }

    // 6. Run pair-setup
    ctx.say("step.pair.running_setup")
    const peer = new SocketPeer(socket)
    const host = new PairSetupHost({
      identity,
      signingKey,
      pin,
      onPin: displayedPin => {
        ctx.say("step.pair.pin_displayed", { pin: displayedPin })
      },
      verifyDeviceSignature: true,
    })

    let setupTimeoutHandle: number | null = null
    const setupTimeoutPromise = new Promise<never>((_, reject) => {
      setupTimeoutHandle = setTimeout(() => {
        reject(new Error("pair-setup timed out after 90s"))
      }, 90000)
    })

    let paired: Awaited<ReturnType<PairSetupHost["run"]>>
    try {
      paired = await Promise.race([host.run(peer), setupTimeoutPromise])
      if (setupTimeoutHandle !== null) clearTimeout(setupTimeoutHandle)
    } catch (e) {
      if (setupTimeoutHandle !== null) clearTimeout(setupTimeoutHandle)
      try { socket.destroy() } catch {}
      try { published.stop() } catch {}
      try { server.close() } catch {}
      throw e
    }

    // 7. Save pairing file
    store.save(paired.file)
    // The install step registers this device with the team, so the UDID has to outlive the step.
    Storage.set("device.udid", paired.device.udid)
    Storage.set("device.name", paired.device.name.length > 0 ? paired.device.name : "iPhone")
    ctx.say("step.pair.paired", { deviceName: paired.device.name, udid: paired.device.udid })

    // Cleanup
    try { socket.destroy() } catch {}
    try { published.stop() } catch {}
    try { server.close() } catch {}
  },
}

/**
 * What an IPA says about itself: enough to cut an App ID for it and to report what was installed.
 * Read the way the signer reads it, from the unpacked `Info.plist`.
 */
function appInfoAt(appPath: string): { identifier: string, version: string, name: string } {
  const manager: any = (globalThis as any).FileManager
  if (manager === undefined) throw new StepError("install.noFileManager")
  const raw = manager.readAsBytesSync(`${appPath}/Info.plist`)
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer)
  const info = asDict(parsePlist(bytes))
  const identifier = str(info, "CFBundleIdentifier")
  if (identifier === undefined) throw new StepError("install.noBundleId")
  const version = str(info, "CFBundleShortVersionString") ?? "?"
  const name = str(info, "CFBundleDisplayName") ?? str(info, "CFBundleName") ?? identifier
  return { identifier, version, name }
}

/**
 * The last gate: put the signed application on the device.
 *
 * It is the only step that needs everything the others produced — a live reflection, an account with
 * a certificate, a paired device — and the only one that spends Apple's quota. The App ID it cuts
 * is `<the IPA's bundle id>.<team id>`, which is the identifier a sideloaded app is known by and
 * what makes the plugins' identifiers follow it.
 */
export const installStep: StepDefinition = {
  id: "install",
  titleKey: "step.install.title",
  summaryKey: "step.install.summary",
  guideKey: "step.install.guide",
  async run(ctx) {
    // What the steps before this one left behind. Each of these is a fact the person can go and fix.
    const address = (Storage.get<string>("reflection.address") ?? "").trim()
    if (address === "") throw new StepError("install.noReflection")
    const udid = (Storage.get<string>("device.udid") ?? "").trim()
    if (udid === "") throw new StepError("install.notPaired")
    const deviceName = (Storage.get<string>("device.name") ?? "iPhone").trim()
    const email = (Storage.get<string>("signin.email") ?? "").trim()
    if (email === "") throw new StepError("identity.noAccount")
    const teamId = (Storage.get<string>("developer.teamId") ?? "").trim()
    if (teamId === "") throw new StepError("install.noTeam")

    // 1. the IPA. Asked for rather than searched for: which app to install is a decision, and this
    // project does not download one yet.
    const remembered = (Storage.get<string>("install.ipaPath") ?? "").trim()
    const chosen = await ask(ctx, "install.ipa.title", remembered, false)
    if (chosen === null || chosen.trim() === "") throw new StepError("install.cancelled")
    const ipaPath = chosen.trim()
    Storage.set("install.ipaPath", ipaPath)

    const manager: any = (globalThis as any).FileManager
    if (manager === undefined) throw new StepError("install.noFileManager")
    if (!manager.existsSync(ipaPath)) throw new StepError("install.ipaMissing", { path: ipaPath })

    // 2. unpack it, and learn what it calls itself.
    ctx.say("install.unpacking", { path: ipaPath })
    const unpacked = await unpackIpa(ipaPath, `${manager.temporaryDirectory}/sideinstaller-install`)
    const app = appInfoAt(unpacked.appPath)
    ctx.say("install.unpacked", { identifier: app.identifier, version: app.version })

    // 3. the portal: register this device, cut an App ID, and take the profile for it. This is the
    // only place in the flow that spends the account's quota.
    const bag = await fetchUrlBag(GSA_CLIENT_INFO, GSA_USER_AGENT)
    const client = await openSavedSession(email, ctx.say, bag, provisioningFrom(bag))
    if (client === null) throw new StepError("identity.noSession", { email })

    const identifier = `${app.identifier}.${teamId}`
    const registration = await client.ensureDeviceRegistered(teamId, deviceName, udid)
    ctx.say(registration === "added" ? "install.deviceAdded" : "install.deviceKnown", { udid })

    const listing = await client.listAppIds(teamId)
    const known = listing.appIds.find(appId => appId.identifier === identifier)
    const appId = known ?? await client.addAppId(teamId, identifier, app.name)
    ctx.say(known === undefined ? "install.appIdAdded" : "install.appIdKnown", { identifier })

    const reply = await client.downloadTeamProvisioningProfile(teamId, appId.appIdId)
    const profile = parseProvisioningProfile(reply.encodedProfile)
    ctx.say("install.profile", { name: profile.name ?? reply.filename })
    if (profile.provisionedDevices !== null && !profile.provisionedDevices.includes(udid)) {
      // The profile is the device's own account of who may run this app, so this is worth saying
      // before the device has to say it.
      ctx.say("install.profileWithoutDevice", { udid }, "warn")
    }

    // 4. sign it, with the certificate that belongs to the key this account already has.
    const { key } = await loadOrCreateSigningKey(email)
    const identity = await ensureSigningIdentity(client, teamId, key, {
      onCertificateLimit: certificates => askWhichCertificateToRevoke(ctx.t, certificates),
    })
    ctx.say(identity.reused ? "identity.certificateReused" : "identity.certificateIssued", {
      name: certificateLabel(identity.certificate),
    })
    const signed = signBundle(unpacked.appPath, {
      profile,
      certificate: identity.certificateDer,
      privateKey: key,
      identifier,
      onBundle: (path, bundleIdentifier) => ctx.say("install.signedBundle", {
        path: path.slice(unpacked.appPath.length + 1) || unpacked.bundleName,
        identifier: bundleIdentifier,
      }),
    })
    ctx.say("install.signed", { bundles: 1 + signed.nested.length, libraries: signed.libraries.length })

    // 5. the tunnel, then the two services an install uses: AFC to stage the bundle and
    // installation_proxy to ask for it to be installed.
    ctx.say("install.connecting", { address })
    const device = await openDeviceLink({ address, onStep: message => ctx.sayRaw(message) })
    try {
      const afc = await AfcClient.connect(await device.open(SERVICES.afc), "afc")
      const installer = await InstallationProxy.connect(
        await device.open(SERVICES.installationProxy), "installer")

      let lastDecile = -1
      const deployed = await deployBundle(unpacked.appPath, afc, installer, {
        bundleName: unpacked.bundleName,
        onProgress: (phase, done, total) => {
          // One line per tenth: enough to see it moving, not enough to bury the log.
          if (total <= 0) return
          const decile = Math.floor((done / total) * 10)
          if (decile === lastDecile) return
          lastDecile = decile
          ctx.say("install.progress", { percent: decile * 10, phase })
        },
      })
      ctx.say("install.installed", { bundle: unpacked.bundleName, files: deployed.files })
    } finally {
      await device.close()
    }

    ctx.say("install.done", { name: app.name, version: app.version }, "ok")
  },
}

export const defaultSteps: StepDefinition[] = [
  reflectionStep, signinStep, identityStep, pairStep, installStep,
]

export function createEngine(options: EngineOptions = {}): Engine {
  const engine = new Engine(defaultSteps, options)
  engine.say("log.started")
  return engine
}
