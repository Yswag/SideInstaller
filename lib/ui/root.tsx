import { TabView, Tab, useObservable } from "scripting"
import { t } from "../i18n"
import { useLiveTick } from "./engine"
import { AppsPage } from "./apps"
import { InstallPage } from "./install"
import { SourcesPage } from "./sources"
import { ToolsPage } from "./tools"
import { SettingsPage } from "./settings"

export function RootView() {
  useLiveTick()
  const page = useObservable("install")
  const settings = useObservable(false)

  const openSettings = () => settings.setValue(true)
  const showInstall = () => page.setValue("install")

  return (
    <TabView
      selection={page}
      sheet={{ isPresented: settings, content: <SettingsPage /> }}
    >
      <Tab title={t("tab.install")} systemImage="iphone" value="install">
        <InstallPage onSettings={openSettings} />
      </Tab>
      <Tab title={t("tab.sources")} systemImage="square.stack" value="sources">
        <SourcesPage onSettings={openSettings} onInstall={showInstall} />
      </Tab>
      <Tab title={t("tab.apps")} systemImage="checkmark.seal" value="apps">
        <AppsPage onSettings={openSettings} />
      </Tab>
      <Tab title={t("tab.tools")} systemImage="wrench.and.screwdriver" value="tools">
        <ToolsPage onSettings={openSettings} />
      </Tab>
    </TabView>
  )
}

export default RootView
