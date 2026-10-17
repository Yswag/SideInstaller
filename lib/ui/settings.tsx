// Settings: the sheet the Swift app's `SettingsView` opens — the Apple ID it signs with, the
// language, and the activity log. Only the sections that have something behind them here are drawn:
// the original's Tunnel, Downloaded IPAs, Anisette Server and Advanced have no counterpart in this
// port.
import {
  Button, HStack, Image, List, Navigation, NavigationStack, Picker, ScrollView, Section,
  Text, Toolbar, ToolbarItem, VStack,
} from "scripting"
import {
  t, getPreference, getLocale, setPreference, availableLocales, localeName,
  type LocalePreference, type LocaleId,
} from "../i18n"
import { ACCENT, ACCENT2, DARK_SCHEME, ERROR, OK, WARN } from "./theme"
import { engine, useLiveTick } from "./engine"

const LEVEL_TINT = {
  info: "secondaryLabel",
  ok: OK,
  warn: WARN,
  error: ERROR,
} as const

/** The log, newest first, in a monospaced console that scrolls on its own. */
function LogConsole({ tick }: { tick: number }) {
  const lines = engine.log
  void tick
  if (lines.length === 0) {
    return <Text font="caption" foregroundStyle="secondaryLabel">{t("log.empty")}</Text>
  }
  return (
    <ScrollView frame={{ height: 240, maxWidth: "infinity" }}>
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

/** The Apple ID in use: its address, and what the screen does with it. */
function AccountRow({ email }: { email: string }) {
  return (
    <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
      <Image
        systemName="person.crop.circle.fill"
        font="title3"
        foregroundStyle={ACCENT}
        frame={{ width: 26 }}
      />
      <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Text font="subheadline" fontWeight="semibold" lineLimit={1} truncationMode="middle">
          {email}
        </Text>
        <Text font="caption" foregroundStyle="secondaryLabel">{t("settings.account.inUse")}</Text>
      </VStack>
      <Image systemName="checkmark" font="subheadline" fontWeight="bold" foregroundStyle={ACCENT2} />
    </HStack>
  )
}

/** A read-only row: a label, and a value that may be long. */
export function SettingsPage() {
  const dismiss = Navigation.useDismiss()
  const tick = useLiveTick()

  const account = engine.savedAccount
  const lineCount = engine.log.length

  return (
    <NavigationStack {...DARK_SCHEME}>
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
        <Section header={<Text>{t("settings.account")}</Text>}>
          {account === null
            ? <Text font="subheadline" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
              {t("settings.account.empty")}
            </Text>
            : <AccountRow email={account} />}
        </Section>

        {account === null
          ? null
          : <Section footer={<Text>{t("settings.account.forgetNote")}</Text>}>
            <Button
              title={t("settings.account.forget")}
              action={() => engine.forgetAccount()}
              disabled={engine.isRunning}
            />
          </Section>}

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

        <Section header={<Text>{t("settings.log.count", { count: lineCount })}</Text>}>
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
