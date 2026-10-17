// Install: the gates, one row each, and the button that advances them.
import {
  Navigation, NavigationStack, List, Section, Button, Text, VStack, HStack,
  Image, ProgressView,
} from "scripting"
import type { StepDefinition, StepState } from "../engine"
import { t } from "../i18n"
import { engine, useLiveTick } from "./engine"
import { pageToolbar } from "./toolbar"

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

export function InstallPage({ onSettings }: { onSettings: () => void }) {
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
