// The app shell: three tabs (Install, Tools, About) and settings in the top right of every
// page's bar. Laid out like the iOS app this is a port of, and kept out of the entry point so
// it can be rendered on its own (see `dev/preview-ui.tsx`).
import { TabView, Tab, useObservable } from "scripting"
import { t } from "../i18n"
import { useLiveTick } from "./engine"
import { InstallPage } from "./install"
import { ToolsPage } from "./tools"
import { AboutPage } from "./about"
import { SettingsPage } from "./settings"

export function RootView() {
  useLiveTick()
  const page = useObservable("install")
  const settings = useObservable(false)

  const openSettings = () => settings.setValue(true)

  return (
    <TabView
      selection={page}
      sheet={{ isPresented: settings, content: <SettingsPage /> }}
    >
      <Tab title={t("tab.install")} systemImage="square.and.arrow.down" value="install">
        <InstallPage onSettings={openSettings} />
      </Tab>
      <Tab title={t("tab.tools")} systemImage="wrench.and.screwdriver" value="tools">
        <ToolsPage onSettings={openSettings} />
      </Tab>
      <Tab title={t("tab.about")} systemImage="info.circle" value="about">
        <AboutPage onSettings={openSettings} />
      </Tab>
    </TabView>
  )
}

export default RootView
