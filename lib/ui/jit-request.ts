import { t } from "../i18n"
import { engine } from "./engine"

export function adoptJitRequest(identifier: string): boolean {
  const installed = engine.installedApps.some(record => record.identifier === identifier)
  if (installed && engine.canEnableJIT(identifier)) {
    void engine.enableJIT(identifier, { terminateExisting: true })
    return true
  }
  const reason = t(installed ? "jitRequest.busy" : "jitRequest.notInstalled")
  engine.say("jitRequest.refused", { reason }, "warn")
  void Dialog.alert({ title: t("settings.jitAddOn"), message: reason })
  return false
}
