import { Button, HStack, Image, ProgressView, Spacer, Text, TextField, VStack, useObservable, useEffect } from "scripting"
import { discoverTvs, TvPairing, TvRecordStore, type TvRecord, type TvServiceInfo } from "../atv"
import { t } from "../i18n"
import { Caption, Hairline, WideButton, type Palette } from "./design"
import { engine } from "./engine"

const NEUTRAL: Palette = { fill: "label", onFill: "systemBackground", text: "label" }

interface TvCandidate {
  ip: string
  name: string
  model: string
  port: number | null
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function candidatesOf(services: TvServiceInfo[]): TvCandidate[] {
  const byIp = new Map<string, TvCandidate>()
  for (const service of services) {
    const current = byIp.get(service.ip) ?? { ip: service.ip, name: service.name || service.ip, model: service.model, port: null }
    if (current.name === current.ip && service.name.length > 0) current.name = service.name
    if (current.model.length === 0 && service.model.length > 0) current.model = service.model
    if (service.kind === "manual" && service.port > 0) current.port = service.port
    byIp.set(service.ip, current)
  }
  return [...byIp.values()]
}

function PinSheet({ name, code, busy, onCode, onSubmit, onCancel }: {
  name: string
  code: string
  busy: boolean
  onCode: (value: string) => void
  onSubmit: () => void
  onCancel: () => void
}) {
  return (
    <VStack alignment="leading" spacing={0} padding={{ horizontal: 24, top: 32, bottom: 24 }} presentationDetents={["medium", "large"]} presentationDragIndicator="visible" frame={{ maxWidth: "infinity" }}>
      <Caption>{t("pairing.appleTv.pin")}</Caption>
      <Text font={34} fontWeight="bold" kerning={-0.8} lineLimit={1} minScaleFactor={0.6} padding={{ top: 8 }}>{name}</Text>
      <TextField
        title=""
        value={code}
        prompt="••••••"
        keyboardType="numberPad"
        font={40}
        fontDesign="monospaced"
        monospacedDigit
        kerning={8}
        autofocus
        padding={{ top: 18 }}
        onChanged={(value: string) => onCode(value.replace(/[^0-9]/g, "").slice(0, 6))}
      />
      <Hairline />
      <VStack padding={{ top: 22 }} frame={{ maxWidth: "infinity" }}>
        <WideButton title={busy ? t("pairing.appleTv.pairing") : t("pairing.appleTv.pair")} palette={NEUTRAL} busy={busy} disabled={code.length !== 6} action={onSubmit} />
      </VStack>
      <Button action={onCancel} buttonStyle="plain" disabled={busy}>
        <Text font="body" fontWeight="semibold" foregroundStyle="systemRed" frame={{ maxWidth: "infinity" }} padding={{ vertical: 14 }}>
          {t("button.cancel")}
        </Text>
      </Button>
    </VStack>
  )
}

function TvRow({ record, onRemove }: { record: TvRecord, onRemove: () => void }) {
  return (
    <HStack alignment="center" spacing={12} padding={{ vertical: 16 }}>
      <VStack alignment="leading" spacing={5}>
        <Text font={24} fontWeight="semibold" kerning={-0.5} foregroundStyle="label" lineLimit={1}>{record.name}</Text>
        <Caption verbatim>{`${record.model} · ${record.ip ?? "—"} · ${record.udid.slice(-6)}`}</Caption>
      </VStack>
      <Spacer />
      <Button action={onRemove} buttonStyle="plain">
        <Image systemName="trash" font="body" foregroundStyle="tertiaryLabel" frame={{ width: 36, height: 36 }} contentShape="rect" />
      </Button>
    </HStack>
  )
}

export function AppleTvSection() {
  const recordsTick = useObservable(0)
  const discovered = useObservable<TvCandidate[] | null>(null)
  const scanning = useObservable(false)
  const busyIp = useObservable<string | null>(null)
  const failure = useObservable("")
  const pinTarget = useObservable<TvCandidate | null>(null)
  const pinCode = useObservable("")
  const submitting = useObservable(false)
  const session = useObservable<TvPairing | null>(null)

  useEffect(() => () => {
    session.value?.close()
    session.setValue(null)
  }, [])

  void recordsTick.value
  const records = new TvRecordStore().list()
  const found = discovered.value ?? null
  const busy = busyIp.value ?? null
  const target = pinTarget.value ?? null

  const bump = () => recordsTick.setValue((recordsTick.value ?? 0) + 1)

  const scan = async () => {
    if (scanning.value === true) return
    scanning.setValue(true)
    failure.setValue("")
    try {
      const result = await discoverTvs(1200)
      discovered.setValue(candidatesOf(result.devices))
    } catch (error) {
      failure.setValue(messageOf(error))
    } finally {
      scanning.setValue(false)
    }
  }

  const startPairing = async (candidate: TvCandidate) => {
    if (candidate.port === null || busy !== null) return
    busyIp.setValue(candidate.ip)
    failure.setValue("")
    try {
      const client = await TvPairing.start({ ip: candidate.ip, port: candidate.port, manual: true })
      session.setValue(client)
      pinCode.setValue("")
      pinTarget.setValue(candidate)
    } catch (error) {
      failure.setValue(t("pairing.appleTv.failed", { message: messageOf(error) }))
    } finally {
      busyIp.setValue(null)
    }
  }

  const submitPin = async () => {
    const client = session.value ?? null
    const candidate = pinTarget.value ?? null
    const code = (pinCode.value ?? "").trim()
    if (client === null || candidate === null || !/^[0-9]{6}$/.test(code) || submitting.value === true) return
    submitting.setValue(true)
    try {
      const record = await client.finish(code)
      new TvRecordStore().save(record)
      session.setValue(null)
      pinTarget.setValue(null)
      discovered.setValue(null)
      bump()
    } catch (error) {
      session.setValue(null)
      pinTarget.setValue(null)
      failure.setValue(t("pairing.appleTv.failed", { message: messageOf(error) }))
    } finally {
      submitting.setValue(false)
    }
  }

  const cancelPin = () => {
    if (submitting.value === true) return
    session.value?.close()
    session.setValue(null)
    pinTarget.setValue(null)
  }

  const remove = async (record: TvRecord) => {
    const confirmed = await Dialog.confirm({
      title: t("pairing.appleTv.removeTitle"),
      message: t("pairing.appleTv.removeMessage", { name: record.name }),
      confirmLabel: t("pairing.appleTv.removeConfirm"),
    })
    if (!confirmed) return
    new TvRecordStore().remove(record.udid)
    if (engine.tvTargetUdid === record.udid) engine.setTvTargetUdid(null)
    bump()
  }

  return (
    <VStack
      alignment="leading"
      spacing={0}
      frame={{ maxWidth: "infinity" }}
      sheet={{
        isPresented: target !== null,
        onChanged: (open: boolean) => { if (!open) cancelPin() },
        content: (
          <PinSheet
            name={target?.name ?? ""}
            code={pinCode.value ?? ""}
            busy={submitting.value === true}
            onCode={value => pinCode.setValue(value)}
            onSubmit={() => { void submitPin() }}
            onCancel={cancelPin}
          />
        ),
      }}
    >
      <Text font={42} fontWeight="bold" kerning={-1.2} lineLimit={1}>
        {"Apple TV"}
      </Text>
      <Text font={42} fontWeight="bold" kerning={-1.2} lineLimit={1} minScaleFactor={0.6} foregroundStyle={records.length > 0 ? "tertiaryLabel" : "systemOrange"} padding={{ bottom: 16 }}>
        {t(records.length > 0 ? "pairing.appleTv.paired" : "pairing.appleTv.none")}
      </Text>
      {records.length > 0
        ? (
          <VStack spacing={0} frame={{ maxWidth: "infinity" }}>
            <Hairline />
            {records.map((record, index) => (
              <VStack key={record.udid} spacing={0}>
                {index > 0 ? <Hairline /> : null}
                <TvRow record={record} onRemove={() => { void remove(record) }} />
              </VStack>
            ))}
            <Hairline />
          </VStack>
        )
        : null}
      <VStack padding={{ top: records.length > 0 ? 26 : 0 }} frame={{ maxWidth: "infinity" }}>
        <WideButton
          title={scanning.value === true ? t("pairing.appleTv.scanning") : t("pairing.appleTv.scan")}
          palette={NEUTRAL}
          busy={scanning.value === true}
          disabled={busy !== null}
          action={() => { void scan() }}
        />
      </VStack>
      {failure.value !== undefined && failure.value.length > 0
        ? <Text font="footnote" foregroundStyle="systemRed" multilineTextAlignment="leading" padding={{ top: 14 }}>{failure.value}</Text>
        : null}
      {found === null
        ? null
        : found.length === 0
          ? <Text font="footnote" foregroundStyle="secondaryLabel" padding={{ top: 14 }}>{t("pairing.appleTv.noneFound")}</Text>
          : (
            <VStack spacing={0} padding={{ top: 22 }} frame={{ maxWidth: "infinity" }}>
              <Hairline />
              {found.map((candidate, index) => (
                <VStack key={candidate.ip} spacing={0}>
                  {index > 0 ? <Hairline /> : null}
                  <Button
                    action={() => { void startPairing(candidate) }}
                    buttonStyle="plain"
                    disabled={candidate.port === null || busy !== null}
                  >
                    <HStack alignment="center" spacing={12} padding={{ vertical: 16 }} contentShape="rect" opacity={candidate.port === null ? 0.45 : 1}>
                      <VStack alignment="leading" spacing={5}>
                        <Text font={24} fontWeight="semibold" kerning={-0.5} foregroundStyle="label" lineLimit={1}>{candidate.name}</Text>
                        <Caption verbatim>{`${candidate.model || "Apple TV"} · ${candidate.ip}`}</Caption>
                        {candidate.port === null
                          ? <Caption color="systemOrange">{t("pairing.appleTv.notPairing")}</Caption>
                          : null}
                      </VStack>
                      <Spacer />
                      {busy === candidate.ip
                        ? <ProgressView controlSize="small" />
                        : candidate.port === null
                          ? null
                          : <Image systemName="arrow.up.right" font="body" fontWeight="medium" foregroundStyle="tertiaryLabel" />}
                    </HStack>
                  </Button>
                </VStack>
              ))}
              <Hairline />
            </VStack>
          )}
    </VStack>
  )
}
