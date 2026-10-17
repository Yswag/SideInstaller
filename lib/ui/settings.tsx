// Settings: the language, the gates run one at a time, and the log.
import {
  Navigation, NavigationStack, List, Section, Button, Text, VStack, HStack,
  ScrollView, Picker, Toolbar, ToolbarItem,
} from "scripting"
import {
  t, getPreference, getLocale, setPreference, availableLocales, localeName,
  type LocalePreference, type LocaleId,
} from "../i18n"
import { engine, useLiveTick } from "./engine"

const LEVEL_TINT = {
  info: "secondaryLabel",
  ok: "#30D158",
  warn: "#FF9F0A",
  error: "#FF453A",
} as const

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

export function SettingsPage() {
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
