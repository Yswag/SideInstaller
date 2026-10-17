// Tools: the six tools the app has, listed as planned work.
import {
  Navigation, NavigationStack, List, Section, Text, VStack, HStack, Image,
} from "scripting"
import { t, type TranslationKey } from "../i18n"
import { useLiveTick } from "./engine"
import { pageToolbar } from "./toolbar"

/** The tool pages, in the app's order. */
const TOOLS: { systemImage: string, titleKey: TranslationKey }[] = [
  { systemImage: "square.split.2x1", titleKey: "tool.sideBySide" },
  { systemImage: "iphone.gen3.radiowaves.left.and.right", titleKey: "tool.pairing" },
  { systemImage: "checkmark.seal", titleKey: "tool.certificates" },
  { systemImage: "list.bullet.rectangle", titleKey: "tool.entitlements" },
  { systemImage: "location", titleKey: "tool.location" },
  { systemImage: "square.stack.3d.up", titleKey: "tool.apps" },
]

/** A tinted icon, a title and a detail line — what the Tools page is made of. */
function InfoRow({ systemImage, title, detail }: {
  systemImage: string
  title: string
  detail: string
}) {
  return (
    <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
      <Image systemName={systemImage} font="body" foregroundStyle="tertiaryLabel"
        frame={{ width: 24 }} />
      <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Text font="body">{title}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
          {detail}
        </Text>
      </VStack>
    </HStack>
  )
}

export function ToolsPage({ onSettings }: { onSettings: () => void }) {
  const dismiss = Navigation.useDismiss()
  useLiveTick()

  return (
    <NavigationStack>
      <List
        navigationTitle={t("tab.tools")}
        navigationBarTitleDisplayMode="inline"
        toolbar={pageToolbar(dismiss, onSettings)}
      >
        <Section header={<Text>{t("section.tools")}</Text>}>
          {TOOLS.map(tool => (
            <InfoRow
              key={tool.titleKey}
              systemImage={tool.systemImage}
              title={t(tool.titleKey)}
              detail={t("tools.planned")}
            />
          ))}
        </Section>
        <Section>
          <Text font="footnote" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
            {t("tools.note")}
          </Text>
        </Section>
      </List>
    </NavigationStack>
  )
}
