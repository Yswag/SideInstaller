import { Button, HStack, List, NavigationLink, Picker, Section, Spacer, Text, TextField, Toggle, useObservable } from "scripting"
import {
  DEFAULT_DEVICE_HOST, REFLECTOR_SERVER_ADDRESS, builtInReflectionAvailable, loadConnectionSettings,
  saveConnectionSettings, type TunnelSource,
} from "../connection"
import { t } from "../i18n"
import { startPythonHost } from "../pyhost"
import { startReflector, stopReflector } from "../reflector"
import { engine, useLiveTick } from "./engine"
import { PairingPage } from "./pairing"
import { RunBar } from "./run-screen"

let reflectorEnsured = false

export function connectionModeLabel(): string {
  const settings = loadConnectionSettings()
  if ((settings.pairing ?? "rp") === "lockdown") return t("home.link.direct")
  if (settings.reflector === true) return "WireGuard"
  if (builtInReflectionAvailable() && settings.source === "builtIn") return t("settings.connection.builtIn")
  return t("settings.connection.proxyApp")
}

export function ConnectionSettingsPage() {
  useLiveTick()
  const locked = engine.isRunning || engine.accountBusy
  const current = loadConnectionSettings()
  const pairingMode = current.pairing ?? "rp"
  const source = useObservable<TunnelSource>(() => current.source)
  const host = useObservable<string>(() => current.host)
  const reflector = useObservable<boolean>(() => current.reflector === true)
  const builtIn = builtInReflectionAvailable()

  if (pairingMode === "rp" && reflector.value && !reflectorEnsured) {
    reflectorEnsured = true
    void startReflector().catch(() => {})
  }

  const setSource = (next: TunnelSource): void => {
    source.setValue(next)
    saveConnectionSettings({ pairing: pairingMode, source: next, host: host.value, reflector: reflector.value })
  }
  const setHost = (next: string): void => {
    host.setValue(next)
    saveConnectionSettings({ pairing: pairingMode, source: source.value, host: next, reflector: reflector.value })
  }
  const setReflector = (on: boolean): void => {
    reflector.setValue(on)
    saveConnectionSettings({ pairing: pairingMode, source: source.value, host: host.value, reflector: on })
    if (on) void startReflector().catch(() => {})
    else void stopReflector().catch(() => {})
  }
  const exportReflectorConfig = async (): Promise<void> => {
    try {
      const started = await startReflector()
      const data = Data.fromString(started.config)
      if (data === null) throw new Error(t("settings.connection.reflectorFailed", { message: "encode" }))
      await DocumentPicker.exportFiles({ files: [{ data, name: "Signet-wireguard.conf" }] })
    } catch (error) {
      await Dialog.alert(t("settings.connection.reflectorFailed", { message: error instanceof Error ? error.message : String(error) }))
    }
  }
  const checkReflector = async (): Promise<void> => {
    try {
      const pyhost = await startPythonHost()
      const stats = await pyhost.stats()
      if (stats === null) {
        await Dialog.alert(t("settings.connection.reflectorIdle"))
        return
      }
      await Dialog.alert(t("settings.connection.reflectorStats", {
        handshakes: String(stats.handshakes),
        received: String(stats.received),
        sent: String(stats.sent),
        problem: stats.problem ?? "—",
      }))
    } catch (error) {
      await Dialog.alert(t("settings.connection.reflectorFailed", { message: error instanceof Error ? error.message : String(error) }))
    }
  }

  return (
    <List
      navigationTitle={t("settings.connection")}
      navigationBarTitleDisplayMode="inline"
      listStyle="insetGroup"
      safeAreaInset={{ bottom: { content: <RunBar /> } }}
    >
      {pairingMode === "lockdown"
        ? (
          <Section>
            <HStack>
              <Text foregroundStyle="label">{t("pairing.mode.lockdown")}</Text>
              <Spacer />
              <Text foregroundStyle="secondaryLabel">{t("home.link.direct")}</Text>
            </HStack>
            <NavigationLink destination={<PairingPage />}>
              <Text foregroundStyle="label">{t("tool.pairing")}</Text>
            </NavigationLink>
          </Section>
        )
        : (
          <Section
            footer={
              <Text>
                {reflector.value
                  ? t("settings.connection.reflectorNote", { address: REFLECTOR_SERVER_ADDRESS })
                  : builtIn
                    ? t("settings.connection.note")
                    : t("settings.connection.hostNote", { default: DEFAULT_DEVICE_HOST })}
              </Text>
            }
          >
            <Toggle
              title={t("settings.connection.reflector")}
              value={reflector.value}
              onChanged={setReflector}
              disabled={locked}
            />
            {reflector.value
              ? (
                <>
                  <Button title={t("settings.connection.reflectorExport")} action={() => { void exportReflectorConfig() }} disabled={locked} />
                  <Button title={t("settings.connection.reflectorStatus")} action={() => { void checkReflector() }} disabled={locked} />
                </>
              )
              : null}
            {!reflector.value && builtIn
              ? (
                <Picker
                  title={t("settings.connection.source")}
                  value={source.value}
                  onChanged={(value: unknown) => setSource(value === "proxyApp" ? "proxyApp" : "builtIn")}
                >
                  <Text tag="builtIn">{t("settings.connection.builtIn")}</Text>
                  <Text tag="proxyApp">{t("settings.connection.proxyApp")}</Text>
                </Picker>
              )
              : null}
            {!reflector.value && (!builtIn || source.value === "proxyApp")
              ? (
                <HStack>
                  <Text foregroundStyle="label">{t("settings.connection.host")}</Text>
                  <TextField
                    title=""
                    value={host.value}
                    prompt={DEFAULT_DEVICE_HOST}
                    keyboardType="numbersAndPunctuation"
                    multilineTextAlignment="trailing"
                    fontDesign="monospaced"
                    onChanged={(value: string) => setHost(value)}
                  />
                </HStack>
              )
              : null}
            {reflector.value
              ? (
                <HStack>
                  <Text foregroundStyle="secondaryLabel">{t("settings.connection.host")}</Text>
                  <Spacer />
                  <Text fontDesign="monospaced">{REFLECTOR_SERVER_ADDRESS}</Text>
                </HStack>
              )
              : null}
          </Section>
        )}
    </List>
  )
}
