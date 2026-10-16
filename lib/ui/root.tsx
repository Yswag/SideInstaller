// The app shell: three tabs (Install, Tools, About) and settings in the top right of every
// page's bar. Laid out like the iOS app this is a port of, and kept out of the entry point so
// it can be rendered on its own (see `dev/preview-ui.tsx`).
import {
  Navigation, NavigationStack, List, Section, Button, Text, VStack, HStack,
  Image, ScrollView, ProgressView, Picker, TabView, Tab, Toolbar, ToolbarItem,
  useObservable, useState, useEffect,
} from "scripting"
import { createEngine, type Engine, type StepState, type StepDefinition } from "../engine"
// The pairing code needs a surface a person in Settings can still read, and a Live Activity is one;
// the engine is told nothing about how it is drawn.
import { createPairingSurface } from "../../live_activity"
import {
  t, subscribeToLocale, getPreference, getLocale, setPreference,
  availableLocales, localeName, type LocalePreference, type LocaleId, type TranslationKey,
} from "../i18n"

const engine: Engine = createEngine({ t, surface: createPairingSurface() })

// `as const`, not `Record<…, string>`: foregroundStyle wants a colour literal, and an
// explicit Record annotation widens these to plain `string`.
const STATE_TINT = {
  pending: "secondaryLabel",
  running: "#0A84FF",
  done: "#30D158",
  failed: "#FF453A",
  blocked: "#FF9F0A",
  skipped: "tertiaryLabel",
} as const

const STATE_GLYPH: Record<StepState, string> = {
  pending: "circle",
  running: "arrow.triangle.2.circlepath",
  done: "checkmark.circle.fill",
  failed: "xmark.circle.fill",
  blocked: "exclamationmark.triangle.fill",
  skipped: "minus.circle",
}

const LEVEL_TINT = {
  info: "secondaryLabel",
  ok: "#30D158",
  warn: "#FF9F0A",
  error: "#FF453A",
} as const

/** The tool pages, in the app's order. */
const TOOLS: { systemImage: string, titleKey: TranslationKey }[] = [
  { systemImage: "square.split.2x1", titleKey: "tool.sideBySide" },
  { systemImage: "iphone.gen3.radiowaves.left.and.right", titleKey: "tool.pairing" },
  { systemImage: "checkmark.seal", titleKey: "tool.certificates" },
  { systemImage: "list.bullet.rectangle", titleKey: "tool.entitlements" },
  { systemImage: "location", titleKey: "tool.location" },
  { systemImage: "square.stack.3d.up", titleKey: "tool.apps" },
]

const LINKS: { systemImage: string, titleKey: TranslationKey, url: string }[] = [
  { systemImage: "chevron.left.forwardslash.chevron.right", titleKey: "link.source",
    url: "https://github.com/FrizzleM/SideInstaller" },
  { systemImage: "bubble.left.and.bubble.right", titleKey: "link.discord",
    url: "https://discord.gg/sQ5Y8vbYJS" },
  { systemImage: "cup.and.saucer", titleKey: "link.support", url: "https://ko-fi.com/frizzlem" },
]

const CREDITS: { title: string, url: string }[] = [
  { title: "idevice", url: "https://github.com/jkcoxson/idevice" },
  { title: "isideload", url: "https://github.com/nab138/isideload" },
  { title: "SideStore", url: "https://github.com/SideStore/SideStore" },
  { title: "LiveContainer", url: "https://github.com/LiveContainer/LiveContainer" },
]

/** Re-renders a page when the engine logs or the language changes. */
function useLiveTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const bump = () => setTick(n => (n ?? 0) + 1)
    const stopEngine = engine.subscribe(bump)
    const stopLocale = subscribeToLocale(bump)
    return () => {
      stopEngine()
      stopLocale()
    }
  }, [])
  return tick ?? 0
}

/** Close on the left, settings on the right — the two the app puts on every page. */
function pageToolbar(dismiss: () => void, onSettings: () => void) {
  return (
    <Toolbar>
      <ToolbarItem placement="cancellationAction">
        <Button title={t("button.close")} action={dismiss} />
      </ToolbarItem>
      <ToolbarItem placement="topBarTrailing">
        <Button title={t("button.settings")} systemImage="gearshape" action={onSettings} />
      </ToolbarItem>
    </Toolbar>
  )
}

function GateRow({ step, state, detail, secondary }: {
  step: StepDefinition
  state: StepState
  detail: string
  secondary: string
}) {
  return (
    <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
      <Image systemName={STATE_GLYPH[state]} font="body" foregroundStyle={STATE_TINT[state]} />
      <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Text font="body">{t(step.titleKey)}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={2}>{secondary}</Text>
      </VStack>
      {detail.length > 0
        ? <Image systemName="info.circle" font="caption" foregroundStyle="tertiaryLabel" />
        : null}
    </HStack>
  )
}

/** A tinted icon, a title and a detail line — what the Tools page is made of. */
function InfoRow({ systemImage, title, detail }: {
  systemImage: string
  title: string
  detail: string
}) {
  return (
    <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
      <Image systemName={systemImage} font="body" foregroundStyle="tertiaryLabel"
        frame={{ width: 24 }} />
      <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Text font="body">{title}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
          {detail}
        </Text>
      </VStack>
    </HStack>
  )
}

/** A row that opens a URL. */
function LinkRow({ systemImage, title, url }: { systemImage: string, title: string, url: string }) {
  return (
    <Button action={() => { void Safari.openURL(url) }} frame={{ maxWidth: "infinity" }}>
      <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Image systemName={systemImage} font="body" foregroundStyle="#0A84FF"
          frame={{ width: 24 }} />
        <Text font="body" frame={{ maxWidth: "infinity", alignment: "leading" }}>{title}</Text>
        <Image systemName="arrow.up.right" font="caption" foregroundStyle="tertiaryLabel" />
      </HStack>
    </Button>
  )
}

function LogConsole({ tick }: { tick: number }) {
  const lines = engine.log
  void tick
  if (lines.length === 0) {
    return <Text font="caption" foregroundStyle="secondaryLabel">{t("log.empty")}</Text>
  }
  return (
    <ScrollView frame={{ height: 220, maxWidth: "infinity" }}>
      <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        {lines.map((line, index) => (
          <Text
            key={String(index)}
            font={{ name: "Menlo", size: 11 }}
            foregroundStyle={LEVEL_TINT[line.level]}
            multilineTextAlignment="leading"
          >
            {`${line.at.toLocaleTimeString()}  ${line.text}`}
          </Text>
        ))}
      </VStack>
    </ScrollView>
  )
}

// MARK: - Install

function InstallPage({ onSettings }: { onSettings: () => void }) {
  const dismiss = Navigation.useDismiss()
  useLiveTick()

  const current = engine.currentStep
  const running = engine.isRunning

  return (
    <NavigationStack>
      <List
        navigationTitle={t("app.title")}
        navigationBarTitleDisplayMode="inline"
        toolbar={pageToolbar(dismiss, onSettings)}
      >
        <Section header={<Text>{t("section.progress")}</Text>}>
          {engine.steps.map(step => {
            const state = engine.stateOf(step.id)
            const detail = engine.detailOf(step.id)
            return (
              <GateRow
                key={step.id}
                step={step}
                state={state}
                detail={detail}
                secondary={detail.length > 0 ? detail : t(step.summaryKey)}
              />
            )
          })}
        </Section>

        <Section>
          <VStack spacing={10} frame={{ maxWidth: "infinity", alignment: "leading" }}>
            <Button
              title={current === null ? t("button.allDone") : t("button.continue", { title: t(current.titleKey) })}
              action={() => { void engine.runAll() }}
              disabled={running || current === null}
            />
            {running ? <ProgressView /> : null}
            <Text font="caption" foregroundStyle="secondaryLabel">
              {t("progress.count", { done: engine.doneCount, total: engine.steps.length })}
            </Text>
          </VStack>
        </Section>

        {current !== null ? (
          <Section header={<Text>{t("section.next")}</Text>}>
            <VStack alignment="leading" spacing={6} frame={{ maxWidth: "infinity", alignment: "leading" }}>
              <Text font="headline">{t(current.titleKey)}</Text>
              <Text font="footnote" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
                {t(current.guideKey)}
              </Text>
            </VStack>
          </Section>
        ) : null}
      </List>
    </NavigationStack>
  )
}

// MARK: - Tools

function ToolsPage({ onSettings }: { onSettings: () => void }) {
  const dismiss = Navigation.useDismiss()
  useLiveTick()

  return (
    <NavigationStack>
      <List
        navigationTitle={t("tab.tools")}
        navigationBarTitleDisplayMode="inline"
        toolbar={pageToolbar(dismiss, onSettings)}
      >
        <Section header={<Text>{t("section.tools")}</Text>}>
          {TOOLS.map(tool => (
            <InfoRow
              key={tool.titleKey}
              systemImage={tool.systemImage}
              title={t(tool.titleKey)}
              detail={t("tools.planned")}
            />
          ))}
        </Section>
        <Section>
          <Text font="footnote" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
            {t("tools.note")}
          </Text>
        </Section>
      </List>
    </NavigationStack>
  )
}

// MARK: - About

function AboutPage({ onSettings }: { onSettings: () => void }) {
  const dismiss = Navigation.useDismiss()
  useLiveTick()

  return (
    <NavigationStack>
      <List
        navigationTitle={t("tab.about")}
        navigationBarTitleDisplayMode="inline"
        toolbar={pageToolbar(dismiss, onSettings)}
      >
        <Section>
          <VStack alignment="leading" spacing={6} frame={{ maxWidth: "infinity", alignment: "leading" }}>
            <Text font="headline">{t("app.title")}</Text>
            <Text font="footnote" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
              {t("about.summary")}
            </Text>
          </VStack>
        </Section>

        <Section header={<Text>{t("about.links")}</Text>}>
          {LINKS.map(link => (
            <LinkRow
              key={link.titleKey}
              systemImage={link.systemImage}
              title={t(link.titleKey)}
              url={link.url}
            />
          ))}
        </Section>

        <Section header={<Text>{t("about.credits")}</Text>}>
          {CREDITS.map(credit => (
            <LinkRow
              key={credit.title}
              systemImage="shippingbox"
              title={credit.title}
              url={credit.url}
            />
          ))}
          <Text font="caption" foregroundStyle="tertiaryLabel" multilineTextAlignment="leading">
            {t("about.credits.note")}
          </Text>
        </Section>
      </List>
    </NavigationStack>
  )
}

// MARK: - Settings

/** The settings sheet: the language, the gates run one at a time, and the log. */
function SettingsPage() {
  const dismiss = Navigation.useDismiss()
  const tick = useLiveTick()
  const running = engine.isRunning

  return (
    <NavigationStack>
      <List
        navigationTitle={t("button.settings")}
        navigationBarTitleDisplayMode="inline"
        toolbar={
          <Toolbar>
            <ToolbarItem placement="confirmationAction">
              <Button title={t("button.done")} action={dismiss} />
            </ToolbarItem>
          </Toolbar>
        }
      >
        <Section header={<Text>{t("section.language")}</Text>}>
          <Picker
            title={t("section.language")}
            value={getPreference()}
            onChanged={(value: unknown) => setPreference(value as LocalePreference)}
          >
            <Text tag="system">{t("language.system", { name: localeName(getLocale()) })}</Text>
            {availableLocales.map((id: LocaleId) => (
              <Text key={id} tag={id}>{localeName(id)}</Text>
            ))}
          </Picker>
        </Section>

        <Section header={<Text>{t("section.advanced")}</Text>}>
          {engine.steps.map(step => (
            <Button
              key={step.id}
              title={t("button.run", { title: t(step.titleKey) })}
              action={() => { void engine.runStep(step.id) }}
              disabled={running}
            />
          ))}
        </Section>

        <Section header={<Text>{t("section.log")}</Text>}>
          <LogConsole tick={tick} />
          <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
            <Button
              title={t("button.copy")}
              action={() => {
                const text = engine.log
                  .slice()
                  .reverse()
                  .map(l => `${l.at.toISOString()} [${l.level}] ${l.text}`)
                  .join("\n")
                void Pasteboard.setString(text)
              }}
            />
            <Button title={t("button.clear")} action={() => engine.clearLog()} />
          </HStack>
        </Section>
      </List>
    </NavigationStack>
  )
}

// MARK: - Root

export function RootView() {
  useLiveTick()
  const page = useObservable("install")
  const settings = useObservable(false)

  const openSettings = () => settings.setValue(true)

  return (
    <TabView
      selection={page}
      sheet={{ isPresented: settings, content: <SettingsPage /> }}
    >
      <Tab title={t("tab.install")} systemImage="square.and.arrow.down" value="install">
        <InstallPage onSettings={openSettings} />
      </Tab>
      <Tab title={t("tab.tools")} systemImage="wrench.and.screwdriver" value="tools">
        <ToolsPage onSettings={openSettings} />
      </Tab>
      <Tab title={t("tab.about")} systemImage="info.circle" value="about">
        <AboutPage onSettings={openSettings} />
      </Tab>
    </TabView>
  )
}

export default RootView
