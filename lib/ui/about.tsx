// About: what this is, where its source is, and who it stands on.
import {
  Navigation, NavigationStack, List, Section, Button, Text, VStack, HStack, Image,
} from "scripting"
import { t, type TranslationKey } from "../i18n"
import { useLiveTick } from "./engine"
import { pageToolbar } from "./toolbar"

const LINKS: { systemImage: string, titleKey: TranslationKey, url: string }[] = [
  { systemImage: "chevron.left.forwardslash.chevron.right", titleKey: "link.source",
    url: "https://github.com/FrizzleM/SideInstaller" },
  { systemImage: "bubble.left.and.bubble.right", titleKey: "link.discord",
    url: "https://discord.gg/sQ5Y8vbYJS" },
  { systemImage: "cup.and.saucer", titleKey: "link.support", url: "https://ko-fi.com/frizzlem" },
]

const CREDITS: { title: string, url: string }[] = [
  { title: "idevice", url: "https://github.com/jkcoxson/idevice" },
  { title: "isideload", url: "https://github.com/nab138/isideload" },
  { title: "SideStore", url: "https://github.com/SideStore/SideStore" },
  { title: "LiveContainer", url: "https://github.com/LiveContainer/LiveContainer" },
]

/** A row that opens a URL. */
function LinkRow({ systemImage, title, url }: { systemImage: string, title: string, url: string }) {
  return (
    <Button action={() => { void Safari.openURL(url) }} frame={{ maxWidth: "infinity" }}>
      <HStack spacing={12} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <Image systemName={systemImage} font="body" foregroundStyle="#0A84FF"
          frame={{ width: 24 }} />
        <Text font="body" frame={{ maxWidth: "infinity", alignment: "leading" }}>{title}</Text>
        <Image systemName="arrow.up.right" font="caption" foregroundStyle="tertiaryLabel" />
      </HStack>
    </Button>
  )
}

export function AboutPage({ onSettings }: { onSettings: () => void }) {
  const dismiss = Navigation.useDismiss()
  useLiveTick()

  return (
    <NavigationStack>
      <List
        navigationTitle={t("tab.about")}
        navigationBarTitleDisplayMode="inline"
        toolbar={pageToolbar(dismiss, onSettings)}
      >
        <Section>
          <VStack alignment="leading" spacing={6} frame={{ maxWidth: "infinity", alignment: "leading" }}>
            <Text font="headline">{t("app.title")}</Text>
            <Text font="footnote" foregroundStyle="secondaryLabel" multilineTextAlignment="leading">
              {t("about.summary")}
            </Text>
          </VStack>
        </Section>

        <Section header={<Text>{t("about.links")}</Text>}>
          {LINKS.map(link => (
            <LinkRow
              key={link.titleKey}
              systemImage={link.systemImage}
              title={t(link.titleKey)}
              url={link.url}
            />
          ))}
        </Section>

        <Section header={<Text>{t("about.credits")}</Text>}>
          {CREDITS.map(credit => (
            <LinkRow
              key={credit.title}
              systemImage="shippingbox"
              title={credit.title}
              url={credit.url}
            />
          ))}
          <Text font="caption" foregroundStyle="tertiaryLabel" multilineTextAlignment="leading">
            {t("about.credits.note")}
          </Text>
        </Section>
      </List>
    </NavigationStack>
  )
}
