import {
  Button, HStack, Image, List, NavigationLink, ProgressView, Rectangle, Section, Text, Toolbar, ToolbarItem, VStack,
  useEffect, useObservable,
} from "scripting"
import { t, type TranslationKey } from "../i18n"
import {
  APP_GROUPS_CAPABILITY, CAPABILITY_GROUPS, allCapabilityIds, appDisplayName, capabilitiesIn, capabilityName,
  initialCapabilitySelection, remoteEnabledCapabilityIds, recommendedCapabilityIds,
  type AppIdentifier, type Capability, type CapabilityGroup, type CapabilityOutcome, type EntitlementReport,
} from "../entitlements"
import type { StepError } from "../engine"
import { Caption, EDGE, WideButton, type Palette } from "./design"
import { entitlements, useEntitlements } from "./entitlement-manager"
import { FailureSection, WorkingRow } from "./list-rows"
import { RunBar } from "./run-screen"

const ACTION: Palette = { fill: "systemBlue", onFill: "white", text: "systemBlue" }

const GROUP_TITLE: Record<CapabilityGroup, TranslationKey> = {
  memory: "entitlements.group.memory",
  other: "entitlements.group.other",
}

function Failure({ failure }: { failure: StepError | null }) {
  if (failure === null) return null
  return <FailureSection message={t(failure.key, failure.params)} onClose={() => entitlements.closeFailure()} />
}

function AppRow({ app, outcomes }: { app: AppIdentifier, outcomes: CapabilityOutcome[] | undefined }) {
  const granted = outcomes?.filter(outcome => outcome.ok).length ?? 0
  const remote = remoteEnabledCapabilityIds(app.features).size
  return (
    <VStack alignment="leading" spacing={3} padding={{ vertical: 2 }}>
      <Text font="body" foregroundStyle="label" lineLimit={1}>{appDisplayName(app)}</Text>
      <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1} truncationMode="middle">{app.identifier}</Text>
      {remote > 0 ? <Text font="caption" foregroundStyle="systemGreen">{t("entitlements.remoteEnabled", { count: remote })}</Text> : null}
      {outcomes !== undefined
        ? (
          <Text font="caption" foregroundStyle={granted > 0 ? "systemGreen" : "systemOrange"}>
            {t("entitlements.lastRun", { count: granted, total: outcomes.length })}
          </Text>
        )
        : null}
    </VStack>
  )
}

export function EntitlementsPage() {
  useEntitlements()
  const manager = entitlements
  const { apps, team } = manager

  useEffect(() => {
    manager.autoLoad()
  }, [])

  return (
    <List
      navigationTitle={t("tool.entitlements")}
      navigationBarTitleDisplayMode="inline"
      listStyle="insetGroup"
      safeAreaInset={{ bottom: { content: <RunBar /> } }}
      toolbar={
        <Toolbar>
          <ToolbarItem placement="topBarTrailing">
            {manager.working
              ? <ProgressView />
              : <Button title={t("entitlements.refresh")} systemImage="arrow.clockwise" action={() => { void manager.load() }} disabled={manager.busy} />}
          </ToolbarItem>
        </Toolbar>
      }
    >
      <Failure failure={manager.failure} />
      <Section header={team !== null ? <Text textCase={null}>{t("entitlements.team", { name: team.name, teamId: team.teamId })}</Text> : undefined}>
        {apps.length > 0
          ? apps.map(app => (
            <NavigationLink key={app.appIdId} destination={<EntitlementPicker app={app} />}>
              <AppRow app={app} outcomes={manager.outcomes[app.appIdId]} />
            </NavigationLink>
          ))
          : manager.working
            ? <WorkingRow title={t(manager.signedIn ? "entitlements.refreshing" : "entitlements.signingIn")} />
            : manager.loaded
              ? <Text foregroundStyle="secondaryLabel">{t("entitlements.empty.title")}</Text>
              : <Button title={t("entitlements.load")} action={() => { void manager.load() }} disabled={manager.busy} />}
      </Section>
    </List>
  )
}

function CapabilityRow({ capability, selected, remoteEnabled, outcome, locked, onToggle }: {
  capability: Capability
  selected: boolean
  remoteEnabled: boolean
  outcome: CapabilityOutcome | undefined
  locked: boolean
  onToggle: () => void
}) {
  return (
    <Button action={onToggle} disabled={locked}>
      <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect">
        <Image
          systemName={selected ? "checkmark.circle.fill" : "circle"}
          font="title3"
          foregroundStyle={selected ? "systemBlue" : "tertiaryLabel"}
        />
        <VStack alignment="leading" spacing={3} frame={{ maxWidth: "infinity", alignment: "leading" }}>
          <Text font="body" foregroundStyle="label" multilineTextAlignment="leading">{capability.name}</Text>
          <Caption verbatim>{capability.id}</Caption>
        </VStack>
        {remoteEnabled ? <Image systemName="checkmark.seal" foregroundStyle="systemGreen" /> : null}
        {outcome !== undefined
          ? <Image systemName={outcome.ok ? "checkmark.seal.fill" : "xmark.circle.fill"} foregroundStyle={outcome.ok ? "systemGreen" : "systemOrange"} />
          : null}
      </HStack>
    </Button>
  )
}

function Preset({ title, action }: { title: string, action: () => void }) {
  return (
    <Button action={action} buttonStyle="plain">
      <Text font="subheadline" fontWeight="semibold" foregroundStyle="label" padding={{ horizontal: 14, vertical: 7 }} background={<Rectangle fill="tertiarySystemFill" clipShape="capsule" />}>
        {title}
      </Text>
    </Button>
  )
}

function Report({ report }: { report: EntitlementReport }) {
  const granted = report.outcomes.filter(outcome => outcome.ok)
  const refused = report.outcomes.filter(outcome => !outcome.ok)
  const appGroups = report.outcomes.some(outcome => outcome.capability === APP_GROUPS_CAPABILITY)
  return (
    <Section>
      <Text fontWeight="semibold" foregroundStyle={granted.length > 0 ? "systemGreen" : "systemOrange"}>
        {t("entitlements.enabled", { count: granted.length, total: report.outcomes.length })}
      </Text>
      {appGroups ? <Text font="subheadline" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">{t("entitlements.results.appGroups")}</Text> : null}
      {refused.map(outcome => (
        <VStack key={outcome.capability} alignment="leading" spacing={2}>
          <Text font="subheadline" fontWeight="semibold" multilineTextAlignment="leading">{capabilityName(outcome.capability)}</Text>
          <Text font="footnote" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">{outcome.error}</Text>
        </VStack>
      ))}
      <Button title={t("button.close")} action={() => entitlements.closeReport()} />
    </Section>
  )
}

export function EntitlementPicker({ app }: { app: AppIdentifier }) {
  useEntitlements()
  const manager = entitlements
  const selected = useObservable<Set<string>>(initialCapabilitySelection(app.features))
  const picked = selected.value ?? new Set<string>()
  const outcomes = manager.outcomes[app.appIdId]
  const applying = manager.applyingId === app.appIdId
  const remoteEnabled = remoteEnabledCapabilityIds(app.features)
  const report = manager.report()

  const toggle = (id: string): void => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    selected.setValue(next)
  }

  return (
    <List
      navigationTitle={appDisplayName(app)}
      navigationBarTitleDisplayMode="inline"
      listStyle="insetGroup"
      safeAreaInset={{
        bottom: {
          content: (
            <VStack spacing={0} background={<Rectangle fill="systemGroupedBackground" ignoresSafeArea />}>
              <VStack spacing={12} padding={{ horizontal: EDGE, vertical: 12 }}>
                <HStack spacing={8}>
                  <Preset title={t("entitlements.recommended")} action={() => selected.setValue(recommendedCapabilityIds())} />
                  <Preset title={t("entitlements.selectAll")} action={() => selected.setValue(allCapabilityIds())} />
                  <Preset title={t("entitlements.none")} action={() => selected.setValue(new Set<string>())} />
                </HStack>
                <WideButton
                  title={applying ? t("entitlements.applying") : t("entitlements.apply", { count: picked.size })}
                  palette={ACTION}
                  busy={applying}
                  disabled={picked.size === 0 || manager.busy}
                  action={() => { void manager.enable(Array.from(picked), app) }}
                />
              </VStack>
              <RunBar />
            </VStack>
          ),
        },
      }}
    >
      {report !== null && report.app.appIdId === app.appIdId ? <Report report={report} /> : null}
      <Failure failure={manager.failure} />
      {CAPABILITY_GROUPS.map((group, index) => (
        <Section
          key={group}
          header={<Text>{group === "other" ? `${t(GROUP_TITLE[group])} · ${t("entitlements.beta")}` : t(GROUP_TITLE[group])}</Text>}
          footer={index === CAPABILITY_GROUPS.length - 1 ? <Text>{t("entitlements.apply.note")}</Text> : undefined}
        >
          {capabilitiesIn(group).map(capability => (
            <CapabilityRow
              key={capability.id}
              capability={capability}
              selected={picked.has(capability.id)}
              remoteEnabled={remoteEnabled.has(capability.id)}
              outcome={outcomes?.find(outcome => outcome.capability === capability.id)}
              locked={manager.busy}
              onToggle={() => toggle(capability.id)}
            />
          ))}
        </Section>
      ))}
    </List>
  )
}
