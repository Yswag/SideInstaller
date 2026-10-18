// Apps: what this app has installed, the profile each one is running under, how long that profile
// has left, and the one action that renews it.
//
// The list is the engine's own records, so the page paints immediately and needs no device link;
// only a refresh touches the device, and only to install a profile. Each row carries its own
// countdown pill, which is also that row's refresh button — there is no separate progress card.
import {
  Button, Capsule, HStack, Image, Navigation, NavigationStack, ProgressView, ScrollView, Spacer,
  Text, VStack, ZStack, useObservable, useEffect,
  type Color,
} from "scripting"
import {
  countNeedingRefresh, daysLeft, expiryOf, urgencyOf,
  type ExpiryUrgency, type InstalledRecord,
} from "../apps"
import { t } from "../i18n"
import type { RefreshJob } from "../engine"
import { engine, useLiveTick } from "./engine"
import { pageToolbar } from "./toolbar"
import {
  ACCENT2, AppBackground, BrandHeader, DARK_SCHEME, ERROR, OK, PanelCard, PrimaryButton,
  StatusPill, WARN, cascadeProps, withAlpha,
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
  const expiry = expiryOf(record)
  if (expiry === null) return t("apps.noProfile")
  const days = daysLeft(record)
  if (urgencyOf(record) === "expired") return t("apps.expired", { date: shortDate(expiry) })
  if (days === null) return t("apps.noProfile")
  if (days <= 0) return t("apps.expiresToday")
  if (days === 1) return t("apps.expiresTomorrow")
  return t("apps.expiresInDays", { days })
}

/**
 * The countdown, as a capsule that refreshes the app when tapped — SideStore's arrangement.
 *
 * While that app is being refreshed the capsule keeps its words and shows a spinner in place of the
 * glyph, so the row still says how much time is left.
 */
function CountdownPill({ record, job, canRefresh }: {
  record: InstalledRecord
  job: RefreshJob | undefined
  canRefresh: boolean
}) {
  const urgency = urgencyOf(record)
  const color = job?.state === "failed" ? ERROR : URGENCY_COLOR[urgency]
  const busy = job?.state === "working"

  const body = (
    <HStack
      spacing={5}
      padding={{ horizontal: 12, vertical: 7 }}
      background={<Capsule fill={withAlpha(color, 0.16)} />}
      contentShape="capsule"
    >
      {busy
        ? <ProgressView controlSize="mini" tint={color} />
        : <Image systemName={URGENCY_SYMBOL[urgency]} font="caption" fontWeight="semibold" foregroundStyle={color} />}
      <Text font="caption" fontWeight="semibold" foregroundStyle={color}>
        {expiryText(record)}
      </Text>
    </HStack>
  )

  if (!canRefresh) return body
  return (
    <Button
      action={() => { engine.refreshApps([record.identifier]) }}
      disabled={busy}
    >
      {body}
    </Button>
  )
}

/** One app: its name, the App ID it was signed as, and the countdown that also refreshes it. */
function AppRow({ record, job, canRefresh }: {
  record: InstalledRecord
  job: RefreshJob | undefined
  canRefresh: boolean
}) {
  return (
    <VStack alignment="leading" spacing={6} frame={{ maxWidth: "infinity", alignment: "leading" }}>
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
        <CountdownPill record={record} job={job} canRefresh={canRefresh} />
      </HStack>
      {job?.state === "failed" && job.reason.length > 0
        ? (
          <Text font="caption2" foregroundStyle={ERROR} multilineTextAlignment="leading" frame={{ maxWidth: "infinity", alignment: "leading" }}>
            {job.reason}
          </Text>
        )
        : null}
    </VStack>
  )
}

export function AppsPage({ onSettings }: { onSettings: () => void }) {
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
  const expiring = countNeedingRefresh(records)
  const refreshing = engine.isRefreshing

  return (
    <NavigationStack {...DARK_SCHEME}>
      <ZStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>
        <AppBackground />
        <ScrollView
          toolbar={pageToolbar(dismiss, onSettings)}
          frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
          scrollBounceBehavior="basedOnSize"
          onAppear={reveal}
        >
          <VStack spacing={18} frame={{ maxWidth: "infinity" }} padding={{ horizontal: 20, top: 20, bottom: 28 }}>
            <VStack {...box(0)}>
              <BrandHeader
                icon="app.badge.clock"
                title={t("tab.apps")}
                accessory={records.length === 0
                  ? undefined
                  : (
                    <StatusPill
                      text={expiring > 0
                        ? t("apps.header.urgent", { count: expiring })
                        : t("apps.header.count", { count: records.length })}
                      systemImage={expiring > 0 ? "exclamationmark.triangle.fill" : "checkmark.circle.fill"}
                      color={expiring > 0 ? WARN : OK}
                    />
                  )}
              />
            </VStack>

            <VStack {...box(1)} spacing={10}>
              {refreshing
                ? (
                  <PrimaryButton
                    title={t("apps.stop")}
                    systemImage="stop.circle"
                    action={() => engine.cancelRefresh()}
                    fill={withAlpha(ERROR, 0.72)}
                    glow={ERROR}
                  />
                )
                : refreshable.size > 0
                  ? (
                    <VStack spacing={8} frame={{ maxWidth: "infinity" }}>
                      <PrimaryButton
                        title={t("apps.refreshAll")}
                        systemImage="arrow.triangle.2.circlepath"
                        action={() => engine.refreshApps()}
                      />
                      <Text
                        font="caption"
                        foregroundStyle="tertiaryLabel"
                        multilineTextAlignment="center"
                        frame={{ maxWidth: "infinity" }}
                      >
                        {t("apps.canRefresh", { count: refreshable.size })}
                      </Text>
                    </VStack>
                  )
                  : null}
            </VStack>

            <VStack {...box(2)}>
              <PanelCard>
                {records.length === 0
                  ? (
                    <Text
                      font="subheadline"
                      foregroundStyle="secondaryLabel"
                      multilineTextAlignment="leading"
                      frame={{ maxWidth: "infinity", alignment: "leading" }}
                    >
                      {t("apps.empty")}
                    </Text>
                  )
                  : (
                    <VStack alignment="leading" spacing={14} frame={{ maxWidth: "infinity", alignment: "leading" }}>
                      {records.map(record => (
                        <AppRow
                          key={record.identifier}
                          record={record}
                          job={jobOf.get(record.identifier)}
                          canRefresh={refreshable.has(record.identifier)}
                        />
                      ))}
                    </VStack>
                  )}
              </PanelCard>
            </VStack>

            {records.length > 0 && refreshable.size === 0 && !refreshing
              ? (
                <VStack {...box(3)}>
                  <Text
                    font="caption"
                    foregroundStyle="tertiaryLabel"
                    multilineTextAlignment="leading"
                    frame={{ maxWidth: "infinity", alignment: "leading" }}
                  >
                    {t("apps.otherAccount")}
                  </Text>
                </VStack>
              )
              : null}
          </VStack>
        </ScrollView>
      </ZStack>
    </NavigationStack>
  )
}
