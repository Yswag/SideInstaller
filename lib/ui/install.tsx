// Install: the front page. A brand header carrying the tunnel pill, what is being installed,
// whatever the run is waiting on, the call to action that grows into the run's progress card, the
// step timeline, and the advanced section. Laid out like the Swift app's `ContentView`.
import {
  Button, HStack, Image, Navigation, NavigationStack, ProgressView, Rectangle, RoundedRectangle,
  ScrollView, Spacer, Text, VStack, ZStack, useObservable,
  type Color, type ShapeStyle,
} from "scripting"
import type { StepDefinition, StepState } from "../engine"
import { t } from "../i18n"
import { engine, useLiveTick } from "./engine"
import { pageToolbar } from "./toolbar"
import {
  ACCENT, AppBackground, BRAND, BrandHeader, CARD_APPEAR, CalloutCard, Cascade, CircleChip,
  DisclosureChevron, ERROR, Field, OK, PanelCard, PrimaryButton, ROUNDED, SURFACE_SWAP, StatusPill,
  WARN, cardSurface, tintGradient, withAlpha,
} from "./theme"

// MARK: - Step presentation

const NODE_GLYPH: Record<StepState, string> = {
  pending: "circle",
  running: "circle",
  done: "checkmark",
  failed: "xmark",
  blocked: "hand.tap.fill",
  skipped: "minus",
}

function nodeGlyph(state: StepState): string {
  return NODE_GLYPH[state]
}

function nodeFill(state: StepState): Color {
  if (state === "done") return OK
  if (state === "failed") return ERROR
  if (state === "blocked") return WARN
  return "clear"
}

function nodeStroke(state: StepState): Color {
  if (state === "done") return OK
  if (state === "failed") return ERROR
  if (state === "blocked") return WARN
  if (state === "running") return ACCENT
  return "separator"
}

function glyphColor(state: StepState): Color {
  if (state === "pending" || state === "skipped") return "tertiaryLabel"
  if (state === "running") return ACCENT
  return "white"
}

/** Status circle for a step. The running step gets a halo that pulses out of it. */
function StepNode({ state }: { state: StepState }) {
  const live = state === "running"
  return (
    <ZStack frame={{ width: 28, height: 28 }}>
      <Rectangle
        fill="clear"
        frame={{ width: 28, height: 28 }}
        clipShape={ROUNDED(14)}
        overlay={<RoundedRectangle {...ROUNDED(14)} stroke={{ shapeStyle: withAlpha(ACCENT, 0.75), strokeStyle: { lineWidth: 2 } }} />}
        scaleEffect={live ? 1.5 : 1}
        opacity={live ? 0 : 0.75}
        animation={{ animation: Animation.smooth({ duration: 0.8 }).repeatForever(true), value: live }}
      />
      <Rectangle fill={nodeFill(state)} frame={{ width: 28, height: 28 }} clipShape={ROUNDED(14)} />
      <Rectangle
        fill="clear"
        frame={{ width: 28, height: 28 }}
        clipShape={ROUNDED(14)}
        overlay={<RoundedRectangle {...ROUNDED(14)} stroke={{ shapeStyle: nodeStroke(state), strokeStyle: { lineWidth: 1.5 } }} />}
      />
      {live
        ? <ProgressView />
        : <Image systemName={nodeGlyph(state)} font={13} fontWeight="bold" foregroundStyle={glyphColor(state)} />}
    </ZStack>
  )
}

export function StepBadge({ state }: { state: StepState }) {
  if (state !== "blocked") return null
  return (
    <Text
      font="caption2" fontWeight="bold" foregroundStyle={WARN}
      padding={{ horizontal: 9, vertical: 4 }}
      background={<RoundedRectangle {...ROUNDED(11)} fill={withAlpha(WARN, 0.16)} />}
    >
      {t("state.blocked")}
    </Text>
  )
}

/** One row of the timeline: a status node, the step, and its detail line. */
function StepRow({ step, state, detail, isLast }: {
  step: StepDefinition
  state: StepState
  detail: string
  isLast: boolean
}) {
  return (
    <HStack
      alignment="top"
      spacing={14}
      frame={{ maxWidth: "infinity", minHeight: 46, alignment: "leading" }}
      padding={{ vertical: 6 }}
      animation={{ animation: Animation.smooth({ duration: 0.3 }), value: state }}
    >
      <VStack spacing={0} frame={{ width: 28, maxHeight: "infinity" }}>
        <StepNode state={state} />
        {isLast
          ? null
          : <Rectangle
            fill={state === "done" ? withAlpha(OK, 0.5) : "tertiarySystemFill"}
            frame={{ width: 2, maxHeight: "infinity" }}
          />}
      </VStack>

      <VStack alignment="leading" spacing={3} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <HStack spacing={8} frame={{ maxWidth: "infinity", minHeight: 28 }}>
          <Text
            font="subheadline"
            fontWeight={state === "pending" ? "regular" : "medium"}
            foregroundStyle={state === "pending" ? "secondaryLabel" : "label"}
          >
            {t(step.titleKey)}
          </Text>
          <Spacer />
          <StepBadge state={state} />
        </HStack>
        {detail.length > 0
          ? <Text font="caption" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">{detail}</Text>
          : null}
      </VStack>
    </HStack>
  )
}

/** The timeline closed: the step in flight, its place in the run, and its badge. */
function CurrentStepRow({ step, state, index, total }: {
  step: StepDefinition
  state: StepState
  index: number
  total: number
}) {
  return (
    <HStack spacing={14} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={{ vertical: 9 }}>
      <StepNode state={state} />
      <VStack alignment="leading" spacing={1} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Text font="subheadline" fontWeight="medium" lineLimit={1}>{t(step.titleKey)}</Text>
        <Text font="caption2" foregroundStyle="secondaryLabel">{t("install.stepOf", { index, total })}</Text>
      </VStack>
      <Spacer />
      <StepBadge state={state} />
    </HStack>
  )
}

// MARK: - Progress

/** Gradient bar for the run: a lit fill over the track. */
function ProgressBar({ progress, tint, fill }: {
  progress: number
  tint: Color
  fill: ShapeStyle
}) {
  const clamped = Math.max(0.03, Math.min(1, progress))
  return (
    <VStack
      spacing={0}
      frame={{ maxWidth: "infinity", height: 12, alignment: "leading" }}
      background={<RoundedRectangle {...ROUNDED(6)} fill="tertiarySystemFill" />}
      clipShape={ROUNDED(6)}
    >
      <Rectangle
        fill={fill}
        frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
        shadow={{ color: withAlpha(tint, 0.5), radius: 9 }}
        scaleEffect={{ x: clamped, y: 1, anchor: { x: 0, y: 0.5 } }}
        animation={{ animation: Animation.smooth({ duration: 0.45 }), value: clamped }}
      />
    </VStack>
  )
}

// MARK: - Page pieces

/** What is being installed. The archive comes from the engine's default, so the row states it. */
function TargetCard() {
  return (
    <PanelCard>
      <VStack alignment="leading" spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <HStack spacing={8}>
          <Image systemName="square.and.arrow.down.fill" font="headline" foregroundStyle={ACCENT} />
          <Text font="headline">{t("tab.install")}</Text>
        </HStack>
        <Field>
          <Text font="body">{t("install.target.name")}</Text>
          <Spacer />
          <Image systemName="shippingbox" font="footnote" foregroundStyle="secondaryLabel" />
        </Field>
        <Text font="caption" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
          {t("install.target.detail")}
        </Text>
      </VStack>
    </PanelCard>
  )
}

/** A red card for the step that stopped the run, or the one that cannot run at all. */
function RequirementCallout({ step, state }: { step: StepDefinition, state: StepState }) {
  const tint = state === "blocked" ? WARN : ERROR
  const glyph = state === "blocked" ? "wrench.and.screwdriver" : "exclamationmark.triangle.fill"
  return (
    <CalloutCard tint={tint}>
      <HStack alignment="top" spacing={14} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Image systemName={glyph} font="title2" foregroundStyle={tint} />
        <VStack alignment="leading" spacing={6} frame={{ maxWidth: "infinity", alignment: "leading" }}>
          <Text font="subheadline" fontWeight="semibold">{t(step.titleKey)}</Text>
          <Text font="footnote" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
            {engine.detailOf(step.id)}
          </Text>
        </VStack>
      </HStack>
    </CalloutCard>
  )
}

/** The run as a card: how far it has got, the bar, and the timeline. */
function ProgressCard({ steps, doneCount, expanded, onToggle }: {
  steps: StepDefinition[]
  doneCount: number
  expanded: boolean
  onToggle: () => void
}) {
  const total = steps.length
  const progress = total === 0 ? 0 : doneCount / total
  const failed = steps.some(step => engine.stateOf(step.id) === "failed")
  const finished = doneCount === total
  const tint = failed ? ERROR : finished ? OK : ACCENT
  const current = currentStepOf(steps)

  return (
    <VStack
      alignment="leading"
      spacing={0}
      frame={{ maxWidth: "infinity", alignment: "leading" }}
      clipShape={ROUNDED(22)}
      transition={SURFACE_SWAP}
      {...cardSurface(22)}
    >
      <VStack alignment="leading" spacing={16} frame={{ maxWidth: "infinity", alignment: "leading" }} padding={18}>
        <HStack spacing={10} frame={{ maxWidth: "infinity" }}>
          <Text font="headline">{t("install.running")}</Text>
          <Spacer />
          <Text font="headline" monospacedDigit foregroundStyle={tint}>{`${Math.round(progress * 100)}%`}</Text>
          <Button action={onToggle}>
            <CircleChip>
              <DisclosureChevron expanded={expanded} />
            </CircleChip>
          </Button>
        </HStack>

        <ProgressBar progress={progress} tint={tint} fill={tintGradient(tint)} />

        <VStack spacing={0} frame={{ maxWidth: "infinity", alignment: "leading" }} animation={{ animation: Animation.smooth({ duration: 0.38 }), value: expanded }}>
          {expanded
            ? steps.map((step, index) => (
              <StepRow
                key={step.id}
                step={step}
                state={engine.stateOf(step.id)}
                detail={engine.detailOf(step.id)}
                isLast={index === total - 1}
              />
            ))
            : <CurrentStepRow
              step={current}
              state={engine.stateOf(current.id)}
              index={indexOf(steps, current)}
              total={total}
            />}
        </VStack>
      </VStack>
    </VStack>
  )
}

// MARK: - Page

/** The step in flight, or the last one that finished. */
function currentStepOf(steps: StepDefinition[]): StepDefinition {
  const live = steps.find(step => {
    const state = engine.stateOf(step.id)
    return state === "running" || state === "blocked" || state === "failed"
  })
  if (live !== undefined) return live
  for (let index = steps.length - 1; index >= 0; index--) {
    if (engine.stateOf(steps[index].id) === "done") return steps[index]
  }
  return steps[0]
}

function indexOf(steps: StepDefinition[], step: StepDefinition): number {
  return steps.findIndex(candidate => candidate.id === step.id) + 1
}

/** The call to action, and the progress card it becomes once a run has started. */
function InstallSurface({ showProgress, steps, doneCount, expanded, onToggle, label, enabled, onInstall }: {
  showProgress: boolean
  steps: StepDefinition[]
  doneCount: number
  expanded: boolean
  onToggle: () => void
  label: string
  enabled: boolean
  onInstall: () => void
}) {
  return showProgress
    ? <ProgressCard
      steps={steps}
      doneCount={doneCount}
      expanded={expanded}
      onToggle={onToggle}
    />
    : <PrimaryButton
      title={label}
      systemImage="square.and.arrow.down.fill"
      action={onInstall}
      disabled={!enabled}
    />
}

/** The advanced section, folded away until its title is tapped: the step in hand, explained. */
function AdvancedSection({ expanded, onToggle, step }: {
  expanded: boolean
  onToggle: () => void
  step: StepDefinition
}) {
  return (
    <VStack
      alignment="leading"
      spacing={14}
      frame={{ maxWidth: "infinity", alignment: "leading" }}
      padding={{ horizontal: 18 }}
    >
      <Button action={onToggle}>
        <HStack spacing={8} frame={{ maxWidth: "infinity" }}>
          <Image systemName="slider.horizontal.3" font="headline" foregroundStyle={ACCENT} />
          <Text font="headline" foregroundStyle="label">{t("section.advanced")}</Text>
          <Spacer />
          <DisclosureChevron expanded={expanded} />
        </HStack>
      </Button>

      {expanded
        ? <VStack
          alignment="leading"
          spacing={8}
          frame={{ maxWidth: "infinity", alignment: "leading" }}
          transition={CARD_APPEAR}
        >
          <Text font="caption" fontWeight="semibold" foregroundStyle="secondaryLabel">
            {t("install.guide.title")}
          </Text>
          <Text font="footnote" multilineTextAlignment="leading">{t(step.guideKey)}</Text>
        </VStack>
        : null}
    </VStack>
  )
}

export function InstallPage({ onSettings }: { onSettings: () => void }) {
  const dismiss = Navigation.useDismiss()
  useLiveTick()
  const stepsExpanded = useObservable(false)
  const advancedExpanded = useObservable(false)

  const steps = engine.steps
  const total = steps.length
  const doneCount = engine.doneCount
  const running = engine.isRunning
  const nextStep = engine.currentStep
  const allDone = total > 0 && doneCount === total
  const showProgress = running || doneCount > 0
  const stoppedStep = steps.find(step => {
    const state = engine.stateOf(step.id)
    return state === "blocked" || state === "failed"
  }) ?? null
  const tunnelOn = engine.stateOf("reflection") === "done"
  const expanded = stepsExpanded.value === true
  const advanced = advancedExpanded.value === true

  const cascade = stoppedStep !== null ? 3 : 2
  const current = currentStepOf(steps)

  return (
    <NavigationStack>
      <ZStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>
        <AppBackground />
        <ScrollView
          toolbar={pageToolbar(dismiss, onSettings)}
          frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
        >
          <VStack spacing={18} frame={{ maxWidth: "infinity" }} padding={20}>
            <Cascade index={0}>
              <BrandHeader
                icon="arrow.down.app.fill"
                title={t("app.title")}
                animateIcon={running}
                accessory={<StatusPill
                  text={tunnelOn ? t("pill.tunnelOn") : t("pill.tunnelOff")}
                  systemImage={tunnelOn ? "checkmark.shield.fill" : "shield.slash.fill"}
                  color={tunnelOn ? OK : ERROR}
                />}
              />
            </Cascade>

            <Cascade index={1}>
              <TargetCard />
            </Cascade>

            {stoppedStep !== null
              ? <Cascade index={2}>
                <RequirementCallout step={stoppedStep} state={engine.stateOf(stoppedStep.id)} />
              </Cascade>
              : null}

            <Cascade index={cascade}>
              <InstallSurface
                showProgress={showProgress}
                steps={steps}
                doneCount={doneCount}
                expanded={expanded}
                onToggle={() => stepsExpanded.setValue(!expanded)}
                label={allDone ? t("button.allDone") : t("install.cta", { name: t("install.target.name") })}
                enabled={nextStep !== null && !running}
                onInstall={() => { void engine.runAll() }}
              />
            </Cascade>

            {showProgress && !running
              ? <Cascade index={cascade + 1}>
                <PrimaryButton
                  title={allDone ? t("button.allDone") : t("install.cta", { name: t("install.target.name") })}
                  systemImage={allDone ? "checkmark.circle.fill" : "square.and.arrow.down.fill"}
                  action={() => { void engine.runAll() }}
                  disabled={nextStep === null}
                  fill={allDone ? tintGradient(OK) : BRAND}
                  glow={allDone ? OK : ACCENT}
                />
              </Cascade>
              : null}

            <Cascade index={cascade + 2}>
              <AdvancedSection
                expanded={advanced}
                onToggle={() => advancedExpanded.setValue(!advanced)}
                step={current}
              />
            </Cascade>
          </VStack>
        </ScrollView>
      </ZStack>
    </NavigationStack>
  )
}
