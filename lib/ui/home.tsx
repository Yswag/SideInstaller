import {
  Button, Circle, Divider, HStack, Image, Menu, Navigation, NavigationLink, NavigationStack, Picker, ProgressView,
  Rectangle, RoundedRectangle, ScrollView, Spacer, Text, Toolbar, ToolbarItem, ToolbarSpacer, VStack, ZStack,
  useEffect, useObservable, type Color, type VirtualNode,
} from "scripting"
import type { TvRecord } from "../atv"
import { t } from "../i18n"
import { releaseOf, type AppMatch } from "../sources"
import { signInWithAccount, signInWithNewAccount } from "./account-sign-in"
import { AddSourceItems } from "./add-source"
import { AppDetail } from "./app-detail"
import { lookOf } from "./app-icons"
import { AppleTvPage } from "./apple-tv"
import { AppsPage } from "./apps"
import { AppIcon, Hairline, usePalette } from "./design"
import { TONE_COLOR, phoneStatus, tvStatus, usePhoneLink, useTvLink, type LinkStatus } from "./device-link"
import { Dock } from "./dock"
import { engine, useLiveTick } from "./engine"
import { GlassButton, GlassGroup, glassSurface, liquidGlassAvailable } from "./glass"
import { installedEntries, installedStatus, isGone, jobOf, refreshableKeys, soonestFirst, type InstalledEntry } from "./installed"
import { InstalledMenu } from "./installed-actions"
import { ipaImporter } from "./ipa-importer"
import { PairingPage } from "./pairing"
import { runPresenter } from "./run-presenter"
import { SettingsPage } from "./settings"
import { refreshSources, refreshStaleSources, shelfOf, targetSources } from "./shelf"
import { AllAppsPage } from "./source-apps"
import { SourceDirectoryPage } from "./source-directory"
import { useSources } from "./source-manager"
import { useTvRecords } from "./tv-records"

const EDGE = 18
const SHOWN_APPS = 6
const SHOWN_INSTALLED = 8
const SETTLE = Animation.smooth({ duration: 0.35 })

type Route =
  | { page: "settings" }
  | { page: "search" }
  | { page: "directory" }
  | { page: "appleTv" }
  | { page: "pairing" }

function RoutePage({ route, onTvPaired }: { route: Route, onTvPaired: (record: TvRecord) => void }) {
  switch (route.page) {
    case "settings": return <SettingsPage />
    case "search": return <AllAppsPage searching />
    case "directory": return <SourceDirectoryPage />
    case "appleTv": return <AppleTvPage onPaired={onTvPaired} />
    case "pairing": return <PairingPage />
  }
}

export function DevicePill({ name, status }: { name: string, status: LinkStatus }) {
  const healthy = status.tone === "ready" || status.tone === "pending"
  return (
    <HStack spacing={7} padding={{ horizontal: 4 }}>
      <Circle fill={TONE_COLOR[status.tone]} frame={{ width: 7, height: 7 }} />
      <Text font="subheadline" fontWeight="medium" foregroundStyle="label" lineLimit={1} frame={{ maxWidth: 130 }}>
        {healthy ? name : t(status.key)}
      </Text>
    </HStack>
  )
}

function DeviceMenu({ onAddTv }: { onAddTv: () => void }) {
  useLiveTick()
  const tvs = useTvRecords()
  const target = tvs.find(record => record.udid === engine.tvTargetUdid) ?? null
  const phone = usePhoneLink()
  const tv = useTvLink(target)
  const phoneName = engine.pairedDevice?.name ?? "iPhone"
  return (
    <Menu
      disabled={engine.inRun}
      label={<DevicePill name={target?.name ?? phoneName} status={target === null ? phoneStatus(phone) : tvStatus(tv)} />}
    >
      <Picker
        key={`${target?.udid ?? ""}|${tvs.map(record => record.udid).join(",")}`}
        title={t("install.target")}
        pickerStyle="inline"
        value={target?.udid ?? ""}
        onChanged={(value: unknown) => {
          const udid = String(value)
          engine.setTvTargetUdid(udid.length === 0 ? null : udid)
        }}
      >
        <Text tag="">{engine.pairedDevice?.name ?? t("install.target.thisDevice")}</Text>
        {tvs.map(record => <Text key={record.udid} tag={record.udid}>{record.name}</Text>)}
      </Picker>
      <Divider />
      <Button title={t("install.target.addAppleTv")} systemImage="plus" action={onAddTv} />
    </Menu>
  )
}

function needsSignIn(): boolean {
  if (engine.activeSigner?.kind === "customCert") return false
  const account = engine.savedAccount
  return account === null || engine.accountNeedsSignIn(account)
}

function needsPairing(): boolean {
  if (engine.tvTargetUdid !== null) return false
  return engine.pairingMode === "lockdown" ? engine.pairedDevice === null : !engine.hasPairingRecord
}

function AlertStrip({ symbol, title, subtitle, actionTitle, busy = false, locked = false, onAction }: {
  symbol: string
  title: string
  subtitle: string
  actionTitle: string
  busy?: boolean
  locked?: boolean
  onAction: () => void
}) {
  return (
    <HStack
      spacing={12}
      padding={{ horizontal: 14, vertical: 12 }}
      {...glassSurface(
        { cornerRadius: 22 },
        {
          interactive: true,
          tint: "rgba(255,159,10,0.42)",
          fallbackFill: "rgba(255,159,10,0.16)",
          fallbackStroke: "systemOrange",
          strokeOpacity: 0.45,
        },
      )}
    >
      <ZStack frame={{ width: 36, height: 36 }} background={<Circle fill="rgba(255,159,10,0.22)" />}>
        <Image systemName={symbol} font="body" fontWeight="semibold" foregroundStyle="systemOrange" />
      </ZStack>
      <VStack alignment="leading" spacing={1} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Text font="subheadline" fontWeight="bold" foregroundStyle="label" lineLimit={1}>{title}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1} truncationMode="middle">{subtitle}</Text>
      </VStack>
      {busy
        ? <ProgressView controlSize="small" />
        : (
          <GlassButton
            title={actionTitle}
            prominent
            accent="systemOrange"
            ink="white"
            size="small"
            locked={locked}
            action={onAction}
          />
        )}
    </HStack>
  )
}

function ActionTile({ symbol, title, accent, locked, action }: {
  symbol: string
  title: string
  accent: Color
  locked: boolean
  action: () => void
}) {
  return (
    <Button action={action} buttonStyle="plain" disabled={locked} frame={{ maxWidth: "infinity" }}>
      <HStack
        spacing={10}
        padding={{ horizontal: 14, vertical: 13 }}
        frame={{ maxWidth: "infinity", alignment: "leading" }}
        contentShape="rect"
        opacity={locked ? 0.45 : 1}
        {...glassSurface({ cornerRadius: 20 }, { interactive: true })}
      >
        <ZStack frame={{ width: 34, height: 34 }} background={<RoundedRectangle cornerRadius={10} style="continuous" fill={accent} />}>
          <Image systemName={symbol} font="subheadline" fontWeight="semibold" foregroundStyle="white" />
        </ZStack>
        <Text font="subheadline" fontWeight="semibold" foregroundStyle="label" lineLimit={1}>{title}</Text>
        <Spacer minLength={0} />
      </HStack>
    </Button>
  )
}

function SectionHeader({ title, trailing, destination }: {
  title: string
  trailing?: string
  destination?: VirtualNode
}) {
  const row = (
    <HStack spacing={4} padding={{ top: 22, bottom: 10 }} contentShape="rect">
      <Text font="headline" foregroundStyle="label">{title}</Text>
      <Spacer />
      {trailing !== undefined
        ? <Text font="subheadline" monospacedDigit foregroundStyle="secondaryLabel">{trailing}</Text>
        : null}
      {destination !== undefined
        ? <Image systemName="chevron.right" font="caption" fontWeight="semibold" foregroundStyle="tertiaryLabel" />
        : null}
    </HStack>
  )
  return destination === undefined ? row : <NavigationLink destination={destination}>{row}</NavigationLink>
}

function InstalledCard({ entry, owned }: { entry: InstalledEntry, owned: boolean }) {
  useLiveTick()
  const { record, tv } = entry
  const look = lookOf(record.identifier, record.teamId)
  const status = installedStatus(record, jobOf(entry), !tv && engine.enablingJIT === record.identifier)
  const jitFailed = !tv && !status.busy && engine.jitFailureOf(record.identifier).length > 0
  const canRefresh = owned && !isGone(record) && !status.busy
  return (
    <VStack contextMenu={{ menuItems: <InstalledMenu entry={entry} canRefresh={canRefresh} /> }}>
      <NavigationLink destination={<AppsPage />}>
        <VStack
          alignment="leading"
          spacing={10}
          padding={12}
          frame={{ width: 156 }}
          contentShape="rect"
          background={<RoundedRectangle cornerRadius={20} style="continuous" fill="secondarySystemGroupedBackground" />}
          overlay={<RoundedRectangle cornerRadius={20} style="continuous" stroke={{ shapeStyle: "separator", strokeStyle: { lineWidth: 0.5 } }} opacity={0.45} />}
        >
          <HStack spacing={10}>
            <AppIcon url={look.url} file={look.file} name={record.name} size={38} saturation={record.deviceState === "missing" ? 0 : 1} />
            <VStack alignment="leading" spacing={1} frame={{ maxWidth: "infinity", alignment: "leading" }}>
              <Text font="subheadline" fontWeight="semibold" foregroundStyle="label" lineLimit={1}>{record.name}</Text>
              <Text font="caption" fontWeight="semibold" monospacedDigit foregroundStyle={jitFailed ? "systemRed" : status.color} lineLimit={1}>
                {jitFailed ? t("state.failed") : status.text}
              </Text>
            </VStack>
          </HStack>
          <ProgressView value={status.days} total={7} progressViewStyle="linear" tint={status.color} />
        </VStack>
      </NavigationLink>
    </VStack>
  )
}

function BrowseRow({ match, locked }: { match: AppMatch, locked: boolean }) {
  const { app, source } = match
  const version = releaseOf(app)
  const palette = usePalette(app.tint)
  const accent: Color | undefined = palette.fill === "label" ? undefined : palette.fill
  return (
    <HStack spacing={12} padding={{ horizontal: 14, vertical: 11 }}>
      <NavigationLink destination={<AppDetail app={app} sourceName={source.name} />}>
        <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect">
          <AppIcon url={app.iconURL} name={app.name} size={46} ribbon={app.beta ? "Beta" : undefined} />
          <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
            <Text font="body" fontWeight="semibold" foregroundStyle="label" lineLimit={2} minScaleFactor={0.85} multilineTextAlignment="leading">{app.name}</Text>
            <Text font="caption" monospacedDigit foregroundStyle="secondaryLabel" lineLimit={1}>
              {`${version.version} · ${source.name}`}
            </Text>
          </VStack>
        </HStack>
      </NavigationLink>
      <GlassButton
        title={t("detail.install")}
        size="small"
        accent={accent}
        locked={locked}
        action={() => runPresenter.prepare(app, version)}
      />
    </HStack>
  )
}

function AddSourceRow({ onBrowse }: { onBrowse: () => void }) {
  return (
    <Menu
      label={
        <HStack spacing={12} padding={{ horizontal: 14, vertical: 11 }} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect">
          <ZStack frame={{ width: 46, height: 46 }} background={<RoundedRectangle cornerRadius={10.35} style="continuous" fill="tertiarySystemFill" />}>
            <Image systemName="plus" font="title3" fontWeight="medium" foregroundStyle="secondaryLabel" />
          </ZStack>
          <Text font="body" fontWeight="semibold" foregroundStyle="label" lineLimit={1}>{t("sources.add")}</Text>
          <Spacer minLength={0} />
        </HStack>
      }
    >
      <AddSourceItems onBrowse={onBrowse} />
    </Menu>
  )
}

function EmptyBrowseCard({ onBrowse }: { onBrowse: () => void }) {
  return (
    <VStack
      spacing={12}
      padding={{ horizontal: 16, vertical: 22 }}
      frame={{ maxWidth: "infinity" }}
      background={<RoundedRectangle cornerRadius={22} style="continuous" fill="secondarySystemGroupedBackground" />}
      overlay={<RoundedRectangle cornerRadius={22} style="continuous" stroke={{ shapeStyle: "separator", strokeStyle: { lineWidth: 0.5 } }} opacity={0.45} />}
    >
      <Menu
        label={
          <HStack spacing={8}>
            <Image systemName="plus.circle.fill" font="title3" foregroundStyle="systemBlue" />
            <Text font="headline" foregroundStyle="label">{t("sources.add")}</Text>
          </HStack>
        }
      >
        <AddSourceItems onBrowse={onBrowse} />
      </Menu>
    </VStack>
  )
}

export function HomePage() {
  const dismiss = Navigation.useDismiss()
  useLiveTick()
  useSources()
  const route = useObservable<Route>({ page: "settings" })
  const pushed = useObservable(false)
  const go = (next: Route): void => {
    route.setValue(next)
    pushed.setValue(true)
  }

  useEffect(() => { void refreshStaleSources() }, [])

  const shelf = shelfOf(targetSources(), SHOWN_APPS, Date.now())
  const installed = soonestFirst(installedEntries())
  const owned = refreshableKeys()
  const signInAlert = needsSignIn()
  const pairAlert = !signInAlert && needsPairing()
  const alertKey = signInAlert ? "signIn" : pairAlert ? "pair" : "none"
  const glass = liquidGlassAvailable()
  const account = engine.savedAccount
  const locked = engine.inRun

  return (
    <NavigationStack>
      <ScrollView
        navigationTitle=""
        navigationBarTitleDisplayMode="inline"
        refreshable={refreshSources}
        background={<Rectangle fill="systemGroupedBackground" ignoresSafeArea />}
        safeAreaInset={{
          bottom: {
            content: <Dock hasApps={shelf.total > 0} onSearch={() => go({ page: "search" })} onBrowse={() => go({ page: "directory" })} />,
          },
        }}
        navigationDestination={{
          isPresented: pushed.value === true,
          onChanged: (open: boolean) => pushed.setValue(open),
          content: (
            <RoutePage
              route={route.value ?? { page: "settings" }}
              onTvPaired={record => {
                engine.setTvTargetUdid(record.udid)
                pushed.setValue(false)
              }}
            />
          ),
        }}
        toolbar={
          <Toolbar>
            <ToolbarItem placement="topBarLeading">
              <Button title={t("button.close")} systemImage="xmark" action={dismiss} />
            </ToolbarItem>
            <ToolbarItem placement="topBarLeading" {...(glass ? { sharedBackgroundVisibility: "hidden" as const } : {})}>
              <Text font="title2" fontWeight="bold" fixedSize>{t("app.title")}</Text>
            </ToolbarItem>
            <ToolbarItem placement="topBarTrailing">
              <DeviceMenu onAddTv={() => go({ page: "appleTv" })} />
            </ToolbarItem>
            {glass ? <ToolbarSpacer sizing="fixed" placement="topBarTrailing" /> : null}
            <ToolbarItem placement="topBarTrailing">
              <Button title={t("button.settings")} systemImage="gearshape" action={() => go({ page: "settings" })} />
            </ToolbarItem>
          </Toolbar>
        }
      >
        <VStack alignment="leading" spacing={0} padding={{ top: 8, bottom: 28 }} animation={{ animation: SETTLE, value: alertKey }}>
          <VStack alignment="leading" spacing={0} padding={{ horizontal: EDGE }}>
            {signInAlert
              ? (
                <VStack padding={{ bottom: 14 }}>
                  <AlertStrip
                    symbol="person.crop.circle.badge.exclamationmark"
                    title={t(account === null ? "home.notSignedIn" : "home.signInExpired")}
                    subtitle={account ?? "Apple ID"}
                    actionTitle={t("stage.signin")}
                    busy={engine.accountBusy}
                    locked={locked}
                    onAction={() => { void (account === null ? signInWithNewAccount() : signInWithAccount(account)) }}
                  />
                </VStack>
              )
              : pairAlert
                ? (
                  <VStack padding={{ bottom: 14 }}>
                    <AlertStrip
                      symbol="iphone.badge.exclamationmark"
                      title={t("tool.status.notPaired")}
                      subtitle={t("tool.pairing")}
                      actionTitle={t("pairing.generate")}
                      locked={locked}
                      onAction={() => go({ page: "pairing" })}
                    />
                  </VStack>
                )
                : null}

            <GlassGroup spacing={10}>
              <HStack spacing={10}>
                <ActionTile
                  symbol="folder.fill"
                  title={t("install.import")}
                  accent="systemBlue"
                  locked={locked}
                  action={() => { void ipaImporter.pickFile() }}
                />
                <ActionTile
                  symbol="link"
                  title={t("home.import.url")}
                  accent="systemIndigo"
                  locked={locked}
                  action={() => { void ipaImporter.enterAddress() }}
                />
              </HStack>
            </GlassGroup>
          </VStack>

          {installed.length > 0
            ? (
              <VStack alignment="leading" spacing={0}>
                <VStack padding={{ horizontal: EDGE }}>
                  <SectionHeader title={t("home.installed")} trailing={`${installed.length}`} destination={<AppsPage />} />
                </VStack>
                <ScrollView axes="horizontal" scrollIndicator="hidden" contentMargins={{ edges: "horizontal", insets: EDGE }}>
                  <HStack spacing={10}>
                    {installed.slice(0, SHOWN_INSTALLED).map(entry => <InstalledCard key={entry.key} entry={entry} owned={owned.has(entry.key)} />)}
                  </HStack>
                </ScrollView>
              </VStack>
            )
            : null}

          <VStack alignment="leading" spacing={0} padding={{ horizontal: EDGE }}>
            <SectionHeader
              title={t("home.available")}
              trailing={shelf.total > 0 ? `${shelf.total}` : undefined}
              destination={shelf.total > 0 ? <AllAppsPage /> : undefined}
            />
            {shelf.shown.length === 0
              ? <EmptyBrowseCard onBrowse={() => go({ page: "directory" })} />
              : (
                <VStack
                  spacing={0}
                  background={<RoundedRectangle cornerRadius={22} style="continuous" fill="secondarySystemGroupedBackground" />}
                  overlay={<RoundedRectangle cornerRadius={22} style="continuous" stroke={{ shapeStyle: "separator", strokeStyle: { lineWidth: 0.5 } }} opacity={0.45} />}
                >
                  {shelf.shown.map((match, index) => (
                    <VStack key={`${match.source.url}|${match.app.id}`} spacing={0}>
                      {index > 0 ? <VStack padding={{ leading: 72 }}><Hairline /></VStack> : null}
                      <BrowseRow match={match} locked={locked} />
                    </VStack>
                  ))}
                  <VStack padding={{ leading: 72 }}><Hairline /></VStack>
                  <AddSourceRow onBrowse={() => go({ page: "directory" })} />
                </VStack>
              )}
          </VStack>
        </VStack>
      </ScrollView>
    </NavigationStack>
  )
}
