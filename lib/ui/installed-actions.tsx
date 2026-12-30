import { Button, VStack } from "scripting"
import { t } from "../i18n"
import { engine } from "./engine"
import { isGone, type InstalledEntry } from "./installed"

async function report(error: unknown): Promise<void> {
  await Dialog.alert({ title: t("state.failed"), message: error instanceof Error ? error.message : String(error) })
}

async function askToUninstall(entry: InstalledEntry): Promise<void> {
  const { record, tv, tvUdid, device } = entry
  const gone = isGone(record)
  const index = await Dialog.actionSheet({
    title: t(gone ? "apps.removeTitle" : "apps.uninstallTitle", { name: record.name }),
    message: gone ? t("apps.removeMessage") : t("apps.uninstallMessage", { device }),
    actions: [{ label: t(gone ? "apps.removeAction" : "apps.uninstallAction"), destructive: true }],
  })
  if (index !== 0) return
  try {
    if (tv) {
      if (tvUdid === null) return
      await engine.uninstallTvApp(tvUdid, record.identifier)
    } else {
      await engine.uninstallInstalledApp(record.identifier)
    }
  } catch (error) {
    await report(error)
  }
}

export function refreshEntry({ record, tvUdid }: InstalledEntry): void {
  if (tvUdid === null) void engine.refreshApps([record.identifier])
  else void engine.refreshTvApps(tvUdid, [record.identifier])
}

export function InstalledMenu({ entry, canRefresh, uninstalling }: { entry: InstalledEntry, canRefresh: boolean, uninstalling: boolean }) {
  const { record, tv } = entry
  const gone = isGone(record)
  return (
    <VStack>
      {canRefresh
        ? <Button title={t("sources.refresh")} systemImage="arrow.clockwise" action={() => refreshEntry(entry)} />
        : null}
      {!tv && !gone
        ? <Button title={t("apps.jitAction")} systemImage="bolt" action={() => { void engine.enableJIT(record.identifier) }} />
        : null}
      <Button
        title={t(gone ? "apps.removeAction" : "apps.uninstallAction")}
        systemImage="trash"
        role="destructive"
        disabled={uninstalling}
        action={() => { void askToUninstall(entry) }}
      />
    </VStack>
  )
}
