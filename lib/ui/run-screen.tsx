import {
  Button, Capsule, GeometryReader, HStack, Image, ProgressView, Rectangle, RoundedRectangle, Spacer, Text, VStack,
  useObservable, type Color, type VirtualNode,
} from "scripting"
import type { StepDefinition } from "../engine"
import { t } from "../i18n"
import { AppIcon, Caption, Hairline, usePalette } from "./design"
import { useTargetDeviceName } from "./device-link"
import { engine, useLiveTick, useProgressTick } from "./engine"
import { GlassButton, glassSurface } from "./glass"
import { CardHeader, ImportBody, SourceDraftBody } from "./install-panel"
import { ipaImporter, useIpaImporter } from "./ipa-importer"
import { runPresenter, useInstallDraft, useRunView } from "./run-presenter"
import { currentStepOf, installIdentity, runProgress, stageLabelOf, stoppedStepOf } from "./stage"

const MORPH = Animation.smooth({ duration: 0.35 })
const SETTLE = Transition.opacity().combined(Transition.move("bottom"))

function StepRail({ steps, accent }: { steps: StepDefinition[], accent: Color }) {
  return (
    <HStack spacing={6}>
      {steps.map(step => {
        const state = engine.stateOf(step.id)
        const done = state === "done"
        const active = state === "running"
        return (
          <VStack key={step.id} spacing={6} frame={{ maxWidth: "infinity" }}>
            <Capsule
              fill={done || active ? accent : "tertiarySystemFill"}
              frame={{ height: 4 }}
              opacity={done ? 0.55 : 1}
            />
            <Text
              font="caption2"
              fontWeight={active ? "semibold" : "regular"}
              foregroundStyle={active ? "label" : "tertiaryLabel"}
              lineLimit={1}
            >
              {stageLabelOf(step)}
            </Text>
          </VStack>
        )
      })}
    </HStack>
  )
}

function RunningBody() {
  useLiveTick()
  useProgressTick()
  const device = useTargetDeviceName()
  const who = installIdentity()
  const palette = usePalette(who.tint)
  const accent: Color = palette.fill === "label" ? "systemBlue" : palette.fill
  const steps = engine.steps
  const current = currentStepOf(steps)
  const live = engine.stateOf(current.id) === "running" ? engine.progressOf(current.id) : null
  const fraction = runProgress()
  const pairing = engine.stateOf("pair") === "running"
  const detail = live !== null ? t(live.key, live.params) : stageLabelOf(current)

  return (
    <VStack spacing={18} frame={{ maxWidth: "infinity" }}>
      <CardHeader
        title={who.name}
        subtitle={t("install.installingTo", { device })}
        iconURL={who.iconURL}
        iconFile={who.iconFile}
        archive={who.iconURL === undefined && (who.iconFile === undefined || who.iconFile === null)}
        trailing={{ symbol: "chevron.down", label: t("run.minimize"), action: () => runPresenter.minimize() }}
      />
      <VStack
        spacing={12}
        padding={16}
        frame={{ maxWidth: "infinity" }}
        background={<RoundedRectangle cornerRadius={20} style="continuous" fill="tertiarySystemFill" />}
      >
        <HStack alignment="firstTextBaseline" spacing={8}>
          <Text font="subheadline" fontWeight="medium" foregroundStyle="secondaryLabel" lineLimit={1} truncationMode="middle">
            {detail}
          </Text>
          <Spacer minLength={4} />
          <Text font="title2" fontWeight="bold" monospacedDigit contentTransition="numericText">
            {`${Math.round(fraction * 100)}%`}
          </Text>
        </HStack>
        <ProgressView value={fraction} total={1} progressViewStyle="linear" tint={accent} />
      </VStack>
      <StepRail steps={steps} accent={accent} />
      {pairing
        ? <GlassButton title={t("button.cancel")} solid wide action={() => engine.cancelPairing()} />
        : null}
    </VStack>
  )
}

function CertificateRow({ trusted }: { trusted: boolean }) {
  useLiveTick()
  const busy = useObservable(false)
  const state = engine.certificatePushState
  return (
    <VStack alignment="leading" spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }}>
      {state === "sent"
        ? <Caption color="systemGreen">{t("install.certificate.sent")}</Caption>
        : busy.value === true
          ? (
            <HStack spacing={8} padding={{ vertical: 4 }}>
              <ProgressView controlSize="small" />
              <Text font="subheadline" foregroundStyle="secondaryLabel">{t("install.certificate.button")}</Text>
            </HStack>
          )
          : (
            <GlassButton
              title={t("install.certificate.button")}
              solid
              wide
              accent="systemBlue"
              action={() => {
                busy.setValue(true)
                void engine.pushCertificate().finally(() => busy.setValue(false))
              }}
            />
          )}
      {state === "failed"
        ? (
          <Text font="footnote" foregroundStyle="systemOrange" multilineTextAlignment="leading">
            {t(trusted ? "install.certificate.notAccepted" : "install.certificate.failed")}
          </Text>
        )
        : null}
    </VStack>
  )
}

function DoneBody() {
  useLiveTick()
  const who = installIdentity()
  const installed = engine.installedApp
  const name = installed?.name ?? who.name
  const subtitle = installed !== null && installed.version.length > 0
    ? `${t("install.finished")} · ${installed.version}`
    : t("install.finished")
  const trust = installed?.trust ?? "none"
  const hasCert = engine.certificatePush !== null
  const hasNotice = trust !== "none" || hasCert

  return (
    <VStack spacing={18} frame={{ maxWidth: "infinity" }}>
      <CardHeader
        title={name}
        subtitle={subtitle}
        subtitleColor="systemGreen"
        iconURL={who.iconURL}
        iconFile={who.iconFile}
        archive={who.iconURL === undefined && (who.iconFile === undefined || who.iconFile === null)}
        statusBadge={{ symbol: "checkmark", tone: "systemGreen" }}
      />
      {hasNotice
        ? (
          <VStack
            alignment="leading"
            spacing={12}
            padding={14}
            frame={{ maxWidth: "infinity", alignment: "leading" }}
            background={<RoundedRectangle cornerRadius={18} style="continuous" fill="tertiarySystemFill" />}
          >
            {trust !== "none"
              ? (
                <Text font="subheadline" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
                  {t(trust === "developer" ? "install.trustDeveloper" : "install.trust", { name })}
                </Text>
              )
              : null}
            {trust !== "none" && hasCert ? <Hairline /> : null}
            {hasCert ? <CertificateRow trusted={trust === "none"} /> : null}
          </VStack>
        )
        : null}
      <GlassButton title={t("button.done")} prominent solid wide accent="systemBlue" ink="white" action={() => runPresenter.close()} />
    </VStack>
  )
}

function FailedBody({ stopped }: { stopped: StepDefinition }) {
  useLiveTick()
  const who = installIdentity()
  const message = engine.detailOf(stopped.id)
  return (
    <VStack spacing={18} frame={{ maxWidth: "infinity" }}>
      <CardHeader
        title={who.name}
        subtitle={`${stageLabelOf(stopped)} · ${t("state.failed")}`}
        subtitleColor="systemRed"
        iconURL={who.iconURL}
        iconFile={who.iconFile}
        archive={who.iconURL === undefined && (who.iconFile === undefined || who.iconFile === null)}
        muted
        statusBadge={{ symbol: "exclamationmark", tone: "systemRed" }}
        trailing={{ symbol: "xmark", label: t("button.close"), action: () => runPresenter.close() }}
      />
      <HStack
        alignment="top"
        spacing={10}
        padding={14}
        frame={{ maxWidth: "infinity", alignment: "leading" }}
        background={<RoundedRectangle cornerRadius={18} style="continuous" fill="rgba(255,59,48,0.14)" />}
      >
        <Image systemName="exclamationmark.triangle.fill" font="subheadline" foregroundStyle="systemRed" padding={{ top: 1 }} />
        <Text font="subheadline" foregroundStyle="label" multilineTextAlignment="leading" lineLimit={6}>
          {message.length > 0 ? message : t("state.failed")}
        </Text>
      </HStack>
      <HStack spacing={10}>
        <GlassButton title={t("button.close")} solid wide action={() => runPresenter.close()} />
        <GlassButton title={t("home.retry")} prominent solid wide accent="systemRed" ink="white" action={() => runPresenter.start()} />
      </HStack>
    </VStack>
  )
}

function MorphCard({ children }: { children: VirtualNode }) {
  const height = useObservable(0)
  const shown = height.value ?? 0
  return (
    <VStack
      spacing={0}
      padding={20}
      frame={shown > 0 ? { maxWidth: "infinity", height: shown, alignment: "top" } : { maxWidth: "infinity" }}
      clipped
      {...glassSurface({ cornerRadius: 36 }, { fallbackFill: "secondarySystemGroupedBackground", strokeOpacity: 0.35 })}
    >
      <VStack
        spacing={0}
        frame={{ maxWidth: "infinity" }}
        fixedSize={{ horizontal: false, vertical: true }}
        background={
          <GeometryReader>
            {(proxy) => {
              const next = Math.round((proxy.size.height + 40) * 2) / 2
              if (Math.abs(next - shown) >= 0.5) withAnimation(MORPH, () => height.setValue(next))
              return <Rectangle fill="clear" frame={{ maxWidth: "infinity", maxHeight: "infinity" }} />
            }}
          </GeometryReader>
        }
      >
        {children}
      </VStack>
    </VStack>
  )
}

export function RunScreen() {
  useLiveTick()
  useIpaImporter()
  const draft = useInstallDraft()
  const steps = engine.steps
  const stopped = stoppedStepOf(steps)
  const finished = steps.length > 0 && engine.doneCount === steps.length
  const importing = ipaImporter.isPanelOpen

  return (
    <VStack spacing={0} padding={{ horizontal: 12, bottom: 10 }} frame={{ maxWidth: "infinity" }}>
      <MorphCard>
        {importing
          ? <ImportBody />
          : draft !== null
            ? <SourceDraftBody key={`${draft.app.id}|${draft.initial.downloadURL}|${draft.initial.version}`} draft={draft} />
            : finished
              ? <DoneBody />
              : stopped !== null
                ? <FailedBody stopped={stopped} />
                : <RunningBody />}
      </MorphCard>
    </VStack>
  )
}

export function RunBar() {
  useLiveTick()
  const view = useRunView()
  if (view !== "minimized") return <VStack frame={{ height: 0 }} />
  return (
    <HStack padding={{ horizontal: 18, bottom: 8 }} transition={SETTLE}>
      <Button action={() => runPresenter.open()} buttonStyle="plain">
        <RunBarBody />
      </Button>
    </HStack>
  )
}

function RunBarBody() {
  useLiveTick()
  useProgressTick()
  const who = installIdentity()
  const steps = engine.steps
  const fraction = runProgress()
  const stopped = stoppedStepOf(steps)
  return (
    <HStack
      spacing={12}
      padding={{ horizontal: 14, vertical: 10 }}
      frame={{ maxWidth: "infinity" }}
      contentShape="capsule"
      {...glassSurface("capsule", { interactive: true })}
    >
      <AppIcon url={who.iconURL} file={who.iconFile} name={who.name} size={32} saturation={stopped !== null ? 0 : 1} />
      <VStack alignment="leading" spacing={1}>
        <Text font="subheadline" fontWeight="semibold" foregroundStyle="label" lineLimit={1}>{who.name}</Text>
        <Caption color={stopped !== null ? "systemRed" : "tertiaryLabel"}>
          {stopped !== null ? t("state.failed") : stageLabelOf(currentStepOf(steps))}
        </Caption>
      </VStack>
      <Spacer />
      <Text
        font="subheadline"
        fontWeight="semibold"
        monospacedDigit
        foregroundStyle={stopped !== null ? "systemRed" : "label"}
        contentTransition="numericText"
      >
        {`${Math.round(fraction * 100)}%`}
      </Text>
    </HStack>
  )
}
