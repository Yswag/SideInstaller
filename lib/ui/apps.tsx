// Apps: what this app has installed, the profile each one is running under, how long that profile
// has left, and the one action that renews it.
//
// The list is the engine's own records, so the page paints immediately and needs no device link;
// only a refresh touches the device, and only to install a profile. Each row carries its own
// countdown pill, which is also that row's refresh button — there is no separate progress card.
import {
  Button, Capsule, Circle, GeometryReader, HStack, Image, Navigation, NavigationStack, ProgressView, Rectangle, ScrollView, Spacer,
  Text, VStack, ZStack, gradient, modifiers, useObservable, useEffect,
  type Color,
} from "scripting"
import {
  daysLeft, expiryOf, urgencyOf,
  type ExpiryUrgency, type InstalledRecord,
} from "../apps"
import { t } from "../i18n"
import type { RefreshJob } from "../engine"
import { engine, useLiveTick } from "./engine"
import { RunBar } from "./home"
import { pageToolbar } from "./toolbar"
import {
  ACCENT, ACCENT2, AppBackground, DARK_SCHEME, ERROR, Hairline, OK, PanelCard,
  WARN, cascadeProps, withAlpha,
} from "./theme"

/** A record's remaining time, as the colour its band stands for. */
const URGENCY_COLOR: Record<ExpiryUrgency, Color> = {
  expired: ERROR,
  critical: ERROR,
  soon: WARN,
  later: ACCENT2,
  comfortable: OK,
  unknown: "secondaryLabel",
}

const URGENCY_SYMBOL: Record<ExpiryUrgency, string> = {
  expired: "exclamationmark.triangle.fill",
  critical: "clock.badge.exclamationmark.fill",
  soon: "clock.fill",
  later: "clock.fill",
  comfortable: "checkmark.circle.fill",
  unknown: "questionmark.circle",
}

/** A date short enough to fit a row: "23 Aug". */
function shortDate(date: Date): string {
  try {
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

function expiryText(record: InstalledRecord): string {
  // A certificate that has ended outranks the countdown: what is left of the seven days is beside
  // the point when the app cannot launch whatever the profile says.
  if (record.certificateStatus === "revoked") return t("apps.revoked")
  if (record.certificateStatus === "expired") return t("apps.expiredPill")
  const expiry = expiryOf(record)
  if (expiry === null) return t("apps.noProfile")
  const days = daysLeft(record)
  if (urgencyOf(record) === "expired") return t("apps.expired", { date: shortDate(expiry) })
  if (days === null) return t("apps.noProfile")
  if (days <= 0) return t("apps.expiresToday")
  if (days === 1) return t("apps.expiresTomorrow")
  return t("apps.expiresInDays", { days })
}

/** What the device last said, when it is not "the app this app installed". */
function deviceLabel(state: InstalledRecord["deviceState"]): string | null {
  if (state === "missing") return t("apps.device.missing")
  if (state === "foreign") return t("apps.device.foreign")
  if (state === "stale") return t("apps.device.stale")
  return null
}

/**
 * The countdown, as a capsule that refreshes the app when tapped — SideStore's arrangement.
 *
 * The words are the row's most important fact, in this order: what the run is doing, what the device
 * last said (an app re-signed elsewhere or removed is not a countdown), the certificate, the days.
 * A row the device check found gone, or signed by another team, has no app a profile could apply
 * to, so its capsule is not a button.
 */
function CountdownPill({ record, job, canRefresh }: {
  record: InstalledRecord
  job: RefreshJob | undefined
  canRefresh: boolean
}) {
  const urgency = urgencyOf(record)
  const isWorking = job?.state === "pending" || job?.state === "working"
  const isDone = job?.state === "done"
  const isFailed = job?.state === "failed"
  // The certificate outranks the countdown, exactly as it does in SideStore's pill.
  const certificateEnded = record.certificateStatus === "revoked" || record.certificateStatus === "expired"
  const device = deviceLabel(record.deviceState)
  const noAppHere = record.deviceState === "missing" || record.deviceState === "foreign"

  const color = isFailed
    ? ERROR
    : isDone
      ? OK
      : isWorking
        ? ACCENT2
        : record.deviceState === "missing"
          ? "secondaryLabel"
          : device !== null
            ? WARN
            : certificateEnded
              ? ERROR
              : URGENCY_COLOR[urgency]
  const symbol = isFailed
    ? "exclamationmark.triangle.fill"
    : isDone
      ? "checkmark.circle.fill"
      : record.deviceState === "missing"
        ? "iphone.slash"
        : record.deviceState === "foreign"
          ? "signature"
          : record.deviceState === "stale"
            ? "exclamationmark.triangle.fill"
            : record.certificateStatus === "revoked"
              ? "xmark.octagon.fill"
              : certificateEnded
                ? "exclamationmark.triangle.fill"
                : URGENCY_SYMBOL[urgency]

  const text = isWorking
    ? t("apps.refreshingShort")
    : device ?? expiryText(record)

  const body = (
    <HStack
      spacing={6}
      padding={{ horizontal: 12, vertical: 0 }}
      frame={{ height: 28 }}
      background={
        <Capsule
          fill={withAlpha(color, isWorking ? 0.28 : isDone ? 0.35 : 0.16)}
        />
      }
      overlay={isDone
        ? <Capsule stroke={{ shapeStyle: withAlpha(OK, 0.7), strokeStyle: { lineWidth: 1 } }} />
        : undefined}
      contentShape="capsule"
      scaleEffect={isDone ? 1.05 : 1}
      animation={{ animation: Animation.spring({ duration: 0.35, bounce: 0.2 }), value: job?.state ?? "idle" }}
    >
      <ZStack frame={{ width: 14, height: 14 }}>
        {isWorking
          ? <ProgressView controlSize="mini" tint={color} />
          : (
            <Image
              systemName={symbol}
              font="caption"
              fontWeight="semibold"
              foregroundStyle={color}
            />
          )}
      </ZStack>
      <Text font="caption" fontWeight="semibold" foregroundStyle={color}>
        {text}
      </Text>
    </HStack>
  )

  if (!canRefresh || noAppHere) return body
  return (
    <Button
      action={() => {
        withAnimation(Animation.spring({ duration: 0.35, bounce: 0.2 }), () => {
          engine.refreshApps([record.identifier])
        })
      }}
      disabled={isWorking}
    >
      {body}
    </Button>
  )
}

/**
 * Long press on a row: what a record offers.
 *
 * Enable JIT attaches a debugger to the app and answers its region requests; removing drops this
 * app's note only. Leaving the app on the device alone is what "remove" always meant.
 */
async function askWhatToDo(record: InstalledRecord): Promise<void> {
  const index = await Dialog.actionSheet({
    title: record.name,
    message: t("apps.menuMessage"),
    actions: [
      { label: t("apps.jitAction") },
      { label: t("apps.removeAction"), destructive: true },
    ],
  })
  if (index === 0) {
    void engine.enableJIT(record.identifier)
    return
  }
  if (index === 1) await askToRemove(record)
}

/** Shown while that app's JIT is being enabled, in place of the countdown. */
function JitPill() {
  return (
    <HStack
      spacing={6}
      padding={{ horizontal: 12, vertical: 0 }}
      frame={{ height: 28 }}
      background={<Capsule fill={withAlpha(ACCENT2, 0.2)} />}
    >
      <ProgressView controlSize="mini" tint={ACCENT2} />
      <Text font="caption" fontWeight="semibold" foregroundStyle={ACCENT2}>
        {t("apps.jitWorking")}
      </Text>
    </HStack>
  )
}
async function askToRemove(record: InstalledRecord): Promise<void> {
  const index = await Dialog.actionSheet({
    title: t("apps.removeTitle", { name: record.name }),
    message: t("apps.removeMessage"),
    actions: [{ label: t("apps.removeAction"), destructive: true }],
  })
  if (index === 0) engine.forgetInstalledApp(record.identifier)
}

/** One app: its name, the App ID it was signed as, and the countdown that also refreshes it. */
function AppRow({ record, job, canRefresh, enabling, failure }: {
  record: InstalledRecord
  job: RefreshJob | undefined
  canRefresh: boolean
  enabling: boolean
  failure: string
}) {
  // Held down: the row shrinks and dims a little, so the press answers before the sheet appears.
  const pressing = useObservable(false)
  const held = pressing.value === true

  return (
    <VStack
      alignment="leading"
      spacing={6}
      frame={{ maxWidth: "infinity", alignment: "leading" }}
      contentShape="rect"
      scaleEffect={held ? 0.985 : 1}
      opacity={held ? 0.55 : 1}
      animation={{ animation: Animation.easeOut(0.16), value: held }}
      onLongPressGesture={{
        perform: () => {
          void Haptics.transient(0.7, 0.5)
          void askWhatToDo(record)
        },
        onPressingChanged: state => pressing.setValue(state),
      }}
    >
      <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <VStack alignment="leading" spacing={3} frame={{ maxWidth: "infinity", alignment: "leading" }}>
          <Text font="headline" foregroundStyle="label">{record.name}</Text>
          <Text
            font="caption2"
            foregroundStyle="tertiaryLabel"
            lineLimit={1}
            truncationMode="middle"
            frame={{ maxWidth: "infinity", alignment: "leading" }}
          >
            {record.version.length > 0 ? `${record.identifier} · ${record.version}` : record.identifier}
          </Text>
        </VStack>
        <Spacer />
        {enabling ? <JitPill /> : <CountdownPill record={record} job={job} canRefresh={canRefresh} />}
      </HStack>
      {job?.state === "failed" && job.reason.length > 0
        ? (
          <Text font="caption2" foregroundStyle={ERROR} multilineTextAlignment="leading" frame={{ maxWidth: "infinity", alignment: "leading" }}>
            {job.reason}
          </Text>
        )
        : failure.length > 0
          ? (
            <Text font="caption2" foregroundStyle={ERROR} multilineTextAlignment="leading" frame={{ maxWidth: "infinity", alignment: "leading" }}>
              {failure}
            </Text>
          )
          : null}
    </VStack>
  )
}

/** An animated marquee border trimmed to a capsule, ported from the long-screenshot tool. */
function CapsuleMarqueeBorder({
  colors,
  lineWidth = 1.5,
  duration = 4.5,
}: {
  colors: [Color, Color]
  lineWidth?: number
  duration?: number
}) {
  const rotation = useObservable(0)
  useEffect(() => {
    withAnimation(Animation.linear(duration).repeatForever(false), () => {
      rotation.setValue(360)
    })
  }, [])

  return (
    <GeometryReader
      frame={{
        maxWidth: "infinity",
        maxHeight: "infinity",
        alignment: "center",
      }}
      allowsHitTesting={false}
    >
      {({ size }) => {
        const frame = {
          width: size.width,
          height: size.height,
        }
        const beamDim = Math.max(frame.width, frame.height) * 1.5

        return (
          <ZStack
            frame={frame}
            compositingGroup
            modifiers={modifiers().mask(
              <Capsule
                frame={frame}
                stroke={{
                  shapeStyle: "white",
                  strokeStyle: { lineWidth, lineJoin: "round" },
                }}
              />
            )}
          >
            <Rectangle
              frame={{ width: beamDim, height: beamDim }}
              fill={gradient("angular", {
                stops: [
                  { color: "clear", location: 0 },
                  { color: "clear", location: 0.62 },
                  { color: colors[0], location: 0.8 },
                  { color: colors[1], location: 0.93 },
                  { color: colors[0], location: 0.98 },
                  { color: "clear", location: 1 },
                ],
                center: { x: 0.5, y: 0.5 },
                startAngle: { type: "degrees", value: 0 },
                endAngle: { type: "degrees", value: 360 },
              })}
              rotationEffect={{ degrees: rotation.value ?? 0, anchor: { x: 0.5, y: 0.5 } }}
            />
          </ZStack>
        )
      }}
    </GeometryReader>
  )
}

/** Floating refresh pill that hovers above the bottom tab bar. */
function FloatingRefreshPill({
  refreshing,
  count,
  onRefresh,
  onCancel,
}: {
  refreshing: boolean
  count: number
  onRefresh: () => void
  onCancel: () => void
}) {
  if (!refreshing && count === 0) return null

  return (
    <HStack padding={{ bottom: 20 }} frame={{ maxWidth: "infinity" }}>
      <Button action={refreshing ? onCancel : onRefresh}>
        <HStack
          spacing={8}
          padding={{ horizontal: 18, vertical: 11 }}
          background={
            <Capsule
              fill={refreshing ? withAlpha(ERROR, 0.24) : "rgba(18, 26, 42, 0.92)"}
            />
          }
          overlay={
            <CapsuleMarqueeBorder
              colors={
                refreshing
                  ? ["rgba(255, 69, 58, 0.4)", "rgba(255, 120, 110, 1.0)"]
                  : ["rgba(96, 165, 250, 0.4)", "rgba(255, 255, 255, 1.0)"]
              }
              lineWidth={1.5}
              duration={4}
            />
          }
          shadow={{
            color: refreshing ? withAlpha(ERROR, 0.35) : "rgba(0, 0, 0, 0.45)",
            radius: 16,
            x: 0,
            y: 6,
          }}
          contentShape="capsule"
          animation={{ animation: Animation.spring({ duration: 0.4, bounce: 0.2 }), value: refreshing }}
        >
          {refreshing
            ? <ProgressView controlSize="mini" tint={ERROR} />
            : (
              <Image
                systemName="arrow.triangle.2.circlepath"
                font="subheadline"
                fontWeight="semibold"
                foregroundStyle={ACCENT2}
              />
            )}
          <Text
            font="subheadline"
            fontWeight="semibold"
            foregroundStyle={refreshing ? ERROR : "label"}
          >
            {refreshing ? t("apps.stop") : t("apps.refreshAll")}
          </Text>
        </HStack>
      </Button>
    </HStack>
  )
}

interface AccountAppsGroup {
  key: string
  account: string
  teamId: string
  isCurrent: boolean
  records: InstalledRecord[]
}

function groupAppsByAccount(
  records: InstalledRecord[],
  currentAccount: string | null,
  refreshableIds: Set<string>,
): AccountAppsGroup[] {
  const groupsMap = new Map<string, AccountAppsGroup>()

  for (const record of records) {
    const rawAccount = record.account.trim()
    const rawTeam = record.teamId.trim()
    const key = rawAccount.length > 0 ? rawAccount.toLowerCase() : (rawTeam.length > 0 ? rawTeam : "unknown")

    let group = groupsMap.get(key)
    if (!group) {
      const isCurrent = refreshableIds.has(record.identifier) ||
        (currentAccount !== null && rawAccount.length > 0 && rawAccount.toLowerCase() === currentAccount.toLowerCase())

      group = {
        key,
        account: rawAccount,
        teamId: rawTeam,
        isCurrent,
        records: [],
      }
      groupsMap.set(key, group)
    } else if (!group.isCurrent && refreshableIds.has(record.identifier)) {
      group.isCurrent = true
    }
    group.records.push(record)
  }

  return Array.from(groupsMap.values()).sort((a, b) => {
    if (a.isCurrent && !b.isCurrent) return -1
    if (!a.isCurrent && b.isCurrent) return 1
    const nameA = a.account || a.teamId
    const nameB = b.account || b.teamId
    return nameA.localeCompare(nameB)
  })
}

function SpinningSwitchIcon({ spinning, tint }: { spinning: boolean, tint: Color }) {
  const rotation = useObservable(0)
  useEffect(() => {
    if (spinning) {
      withAnimation(Animation.linear(1.0).repeatForever(false), () => {
        rotation.setValue(360)
      })
    } else {
      rotation.setValue(0)
    }
  }, [spinning])

  return (
    <Image
      systemName="arrow.triangle.2.circlepath"
      font="caption2"
      fontWeight="bold"
      foregroundStyle={tint}
      rotationEffect={{ degrees: rotation.value ?? 0, anchor: { x: 0.5, y: 0.5 } }}
    />
  )
}

function AccountGroupHeader({
  group,
  savedAccounts,
  isSwitching,
  onSwitch,
}: {
  group: AccountAppsGroup
  savedAccounts: string[]
  isSwitching: boolean
  onSwitch?: (account: string) => void
}) {
  const accountTitle = group.account.length > 0
    ? group.account
    : (group.teamId.length > 0 ? `Team ${group.teamId}` : t("apps.unknownAccount"))

  const canSwitch = !group.isCurrent &&
    group.account.length > 0 &&
    savedAccounts.some(acc => acc.toLowerCase() === group.account.toLowerCase()) &&
    onSwitch !== undefined

  const buttonTint = isSwitching ? "white" : ACCENT2
  const buttonBg = isSwitching ? withAlpha(ACCENT, 0.45) : withAlpha(ACCENT, 0.18)

  return (
    <HStack spacing={10} alignment="center" frame={{ maxWidth: "infinity", alignment: "leading" }}>
      <Image
        systemName="person.crop.circle.fill"
        font="title3"
        foregroundStyle={group.isCurrent ? ACCENT2 : "secondaryLabel"}
      />
      <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Text font="subheadline" fontWeight="semibold" foregroundStyle="label" lineLimit={1} truncationMode="middle">
          {accountTitle}
        </Text>
        <HStack spacing={6} alignment="center">
          {group.isCurrent ? (
            <HStack spacing={4} alignment="center">
              <Circle fill={OK} frame={{ width: 6, height: 6 }} />
              <Text font="caption2" fontWeight="semibold" foregroundStyle={OK}>
                {t("settings.account.inUse")}
              </Text>
            </HStack>
          ) : (
            <Text font="caption2" foregroundStyle="secondaryLabel">
              {t("apps.otherAccountBadge")}
            </Text>
          )}
          <Text font="caption2" foregroundStyle="tertiaryLabel">
            · {t("apps.header.count", { count: group.records.length })}
          </Text>
        </HStack>
      </VStack>
      <Spacer />
      {canSwitch ? (
        <Button
          action={() => onSwitch(group.account)}
          disabled={isSwitching || engine.isRunning || engine.accountBusy}
        >
          <HStack
            spacing={5}
            padding={{ horizontal: 10, vertical: 5 }}
            background={<Capsule fill={buttonBg} />}
            contentShape="capsule"
            scaleEffect={isSwitching ? 0.95 : 1}
            animation={{ animation: Animation.spring({ duration: 0.35, bounce: 0.2 }), value: isSwitching }}
          >
            <SpinningSwitchIcon spinning={isSwitching} tint={buttonTint} />
            <Text font="caption2" fontWeight="bold" foregroundStyle={buttonTint}>
              {isSwitching ? t("apps.switchingAccount") : t("apps.switchAccount")}
            </Text>
          </HStack>
        </Button>
      ) : null}
    </HStack>
  )
}

function AccountGroupCard({
  group,
  jobOf,
  refreshableIds,
  savedAccounts,
  switchingAccount,
  enablingId,
  failureOf,
  onSwitch,
}: {
  group: AccountAppsGroup
  jobOf: Map<string, RefreshJob>
  refreshableIds: Set<string>
  savedAccounts: string[]
  switchingAccount: string | null
  enablingId: string | null
  failureOf: (identifier: string) => string
  onSwitch: (account: string) => void
}) {
  const isSwitching = switchingAccount !== null &&
    group.account.length > 0 &&
    switchingAccount.toLowerCase() === group.account.toLowerCase()

  return (
    <PanelCard>
      <VStack alignment="leading" spacing={14} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <AccountGroupHeader
          group={group}
          savedAccounts={savedAccounts}
          isSwitching={isSwitching}
          onSwitch={onSwitch}
        />
        <Hairline />
        <VStack alignment="leading" spacing={14} frame={{ maxWidth: "infinity", alignment: "leading" }}>
          {group.records.map(record => (
            <AppRow
              key={record.identifier}
              record={record}
              job={jobOf.get(record.identifier)}
              canRefresh={refreshableIds.has(record.identifier)}
              enabling={enablingId === record.identifier}
              failure={failureOf(record.identifier)}
            />
          ))}
        </VStack>
        {!group.isCurrent && !group.records.some(r => refreshableIds.has(r.identifier)) ? (
          <Text
            font="caption2"
            foregroundStyle="tertiaryLabel"
            multilineTextAlignment="leading"
            frame={{ maxWidth: "infinity", alignment: "leading" }}
          >
            {t("apps.otherAccount")}
          </Text>
        ) : null}
      </VStack>
    </PanelCard>
  )
}

/**
 * The one control that reads the device: a person asks, and the rows are told what the device says.
 * The page itself never opens a link, which is what keeps it painting instantly.
 */
function DeviceCheckButton({ checking, disabled, onCheck }: {
  checking: boolean
  disabled: boolean
  onCheck: () => void
}) {
  return (
    <Button action={onCheck} disabled={disabled || checking}>
      <HStack
        spacing={5}
        padding={{ horizontal: 11, vertical: 6 }}
        background={<Capsule fill={withAlpha(ACCENT2, checking ? 0.22 : 0.1)} />}
        contentShape="capsule"
        animation={{ animation: Animation.spring({ duration: 0.3, bounce: 0.2 }), value: checking }}
      >
        {checking
          ? <ProgressView controlSize="mini" tint={ACCENT2} />
          : (
            <Image
              systemName="antenna.radiowaves.left.and.right"
              font="caption"
              fontWeight="semibold"
              foregroundStyle="secondaryLabel"
            />
          )}
        <Text font="caption" fontWeight="semibold" foregroundStyle={checking ? ACCENT2 : "secondaryLabel"}>
          {checking ? t("apps.checking") : t("apps.check")}
        </Text>
      </HStack>
    </Button>
  )
}

export function AppsPage({ onSettings, onShowInstall }: { onSettings: () => void, onShowInstall: () => void }) {
  const dismiss = Navigation.useDismiss()
  useLiveTick()

  // The same deferred entrance the other pages use: a flag flipped straight from `onAppear` has no
  // painted starting state to interpolate from.
  const revealed = useObservable(false)
  const reveal = () => {
    setTimeout(() => revealed.setValue(true), 30)
  }
  useEffect(reveal, [])

  const box = (index: number) => ({
    spacing: 0,
    frame: { maxWidth: "infinity" as const, alignment: "leading" as const },
    ...cascadeProps(index, revealed.value === true),
  })

  const records = engine.installedApps
  const jobs = engine.refreshJobs
  const jobOf = new Map(jobs.map(job => [job.bundleId, job]))
  const refreshable = new Set(engine.refreshableApps.map(record => record.identifier))
  const refreshing = engine.isRefreshing
  const checkingDevice = engine.isCheckingDevice
  const savedAccount = engine.savedAccount
  const savedAccounts = engine.savedAccounts
  const switchingAccount = useObservable<string | null>(null)
  const enablingJIT = engine.enablingJIT

  const groups = groupAppsByAccount(records, savedAccount, refreshable)

  return (
    <NavigationStack {...DARK_SCHEME}>
      <ZStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>
        <AppBackground />
        <ScrollView
          toolbar={pageToolbar(dismiss, onSettings)}
          frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
          scrollBounceBehavior="basedOnSize"
          safeAreaInset={{
            bottom: {
              content: (
                <VStack spacing={0}>
                <RunBar onOpen={onShowInstall} />
                <FloatingRefreshPill
                  refreshing={refreshing}
                  count={refreshable.size}
                  onRefresh={() => {
                    withAnimation(Animation.spring({ duration: 0.35, bounce: 0.2 }), () => {
                      engine.refreshApps()
                    })
                  }}
                  onCancel={() => {
                    withAnimation(Animation.spring({ duration: 0.35, bounce: 0.2 }), () => {
                      engine.cancelRefresh()
                    })
                  }}
                />
                </VStack>
              ),
            },
          }}
          onAppear={reveal}
        >
          <VStack spacing={18} frame={{ maxWidth: "infinity" }} padding={{ horizontal: 20, top: 20, bottom: 28 }}>
            <VStack {...box(0)}>
              <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
                <Text font="largeTitle" fontWeight="bold">{t("tab.apps")}</Text>
                <Spacer />
                <DeviceCheckButton
                  checking={checkingDevice}
                  disabled={refreshing || engine.isRunning}
                  onCheck={() => { void engine.checkDeviceRecords() }}
                />
              </HStack>
            </VStack>

            {groups.length === 0 ? (
              <VStack {...box(1)}>
                <PanelCard>
                  <Text
                    font="subheadline"
                    foregroundStyle="secondaryLabel"
                    multilineTextAlignment="leading"
                    frame={{ maxWidth: "infinity", alignment: "leading" }}
                  >
                    {t("apps.empty")}
                  </Text>
                </PanelCard>
              </VStack>
            ) : (
              groups.map((group, index) => (
                <VStack key={group.key} {...box(index + 1)}>
                  <AccountGroupCard
                    group={group}
                    jobOf={jobOf}
                    refreshableIds={refreshable}
                    savedAccounts={savedAccounts}
                    switchingAccount={switchingAccount.value}
                    enablingId={enablingJIT}
                    failureOf={identifier => engine.jitFailureOf(identifier)}
                    onSwitch={account => {
                      if (switchingAccount.value !== null || engine.isRunning || engine.accountBusy) return
                      withAnimation(Animation.spring({ duration: 0.35, bounce: 0.2 }), () => {
                        switchingAccount.setValue(account)
                      })
                      void (async () => {
                        try {
                          await engine.useAccount(account)
                        } finally {
                          withAnimation(Animation.spring({ duration: 0.35, bounce: 0.2 }), () => {
                            switchingAccount.setValue(null)
                          })
                        }
                      })()
                    }}
                  />
                </VStack>
              ))
            )}
          </VStack>
        </ScrollView>
      </ZStack>
    </NavigationStack>
  )
}
