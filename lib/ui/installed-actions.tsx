import { Button, VStack } from "scripting"
import type { InstalledRecord } from "../apps"
import { t } from "../i18n"
import { engine } from "./engine"
import type { InstalledEntry } from "./installed"

async function askToRemove(record: InstalledRecord): Promise<void> {
  const index = await Dialog.actionSheet({
    title: t("apps.removeTitle", { name: record.name }),
    message: t("apps.removeMessage"),
    actions: [{ label: t("apps.removeAction"), destructive: true }],
  })
  if (index === 0) engine.forgetInstalledApp(record.identifier)
}

async function askToUninstallTv(entry: InstalledEntry): Promise<void> {
  if (entry.tvUdid === null) return
  const index = await Dialog.actionSheet({
    title: t("apps.tv.removeTitle", { name: entry.record.name }),
    message: t("apps.tv.removeMessage", { device: entry.device }),
    actions: [{ label: t("apps.tv.removeAction"), destructive: true }],
  })
  if (index !== 0) return
  try {
    await engine.uninstallTvApp(entry.tvUdid, entry.record.identifier)
  } catch (error) {
    await Dialog.alert({ title: t("state.failed"), message: error instanceof Error ? error.message : String(error) })
  }
}

export function refreshEntry({ record, tvUdid }: InstalledEntry): void {
  if (tvUdid === null) void engine.refreshApps([record.identifier])
  else void engine.refreshTvApps(tvUdid, [record.identifier])
}

export function InstalledMenu({ entry, canRefresh }: { entry: InstalledEntry, canRefresh: boolean }) {
  const { record, tv } = entry
  return (
    <VStack>
      {canRefresh
        ? <Button title={t("sources.refresh")} systemImage="arrow.clockwise" action={() => refreshEntry(entry)} />
        : null}
      {tv
        ? <Button title={t("apps.tv.removeAction")} systemImage="trash" role="destructive" action={() => { void askToUninstallTv(entry) }} />
        : <Button title={t("apps.jitAction")} systemImage="bolt" action={() => { void engine.enableJIT(record.identifier) }} />}
      {tv
        ? null
        : <Button title={t("apps.removeAction")} systemImage="trash" role="destructive" action={() => { void askToRemove(record) }} />}
    </VStack>
  )
}
