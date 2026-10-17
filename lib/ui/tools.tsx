// Tools: the menu of utility pages, laid out like the Swift app's `ToolsView` — a large title over
// one card per tool. The pages themselves are not ported yet, so a row says so where the original
// shows its chevron, and the tabs stay a menu rather than a set of dead links.
import {
  HStack, Image, Navigation, NavigationStack, Rectangle, RoundedRectangle, ScrollView, Spacer, Text,
  VStack, ZStack, useObservable, useEffect,
} from "scripting"
import { t, type TranslationKey } from "../i18n"
import { useLiveTick } from "./engine"
import { pageToolbar } from "./toolbar"
import { AppBackground, BRAND, DARK_SCHEME, PanelCard, ROUNDED, cascadeProps } from "./theme"

/** The tool pages, in the app's order. */
const TOOLS: { systemImage: string, titleKey: TranslationKey }[] = [
  // The original hides this one below iOS 27, where a phone cannot pair itself; this port pairs on
  // the device it runs on, so the row is always there.
  { systemImage: "iphone.gen3.radiowaves.left.and.right", titleKey: "tool.pairing" },
  { systemImage: "checkmark.seal", titleKey: "tool.certificates" },
  { systemImage: "list.bullet.rectangle", titleKey: "tool.entitlements" },
]

/**
 * One tool: its glyph on the brand gradient, its name, and where the original has a chevron, what
 * is missing before the page behind it runs.
 */
function ToolRow({ systemImage, title }: { systemImage: string, title: string }) {
  return (
    <PanelCard>
      <HStack spacing={14} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <ZStack frame={{ width: 46, height: 46 }} clipShape={ROUNDED(12)}>
          <Rectangle fill={BRAND} frame={{ width: 46, height: 46 }} />
          <Image systemName={systemImage} font={22} fontWeight="semibold" foregroundStyle="white" />
        </ZStack>

        <Text font="headline">{title}</Text>

        <Spacer />

        <Text
          font="caption2"
          fontWeight="bold"
          foregroundStyle="secondaryLabel"
          padding={{ horizontal: 9, vertical: 4 }}
          background={<RoundedRectangle {...ROUNDED(11)} fill="tertiarySystemFill" />}
          fixedSize
        >
          {t("tools.planned")}
        </Text>
      </HStack>
    </PanelCard>
  )
}

export function ToolsPage({ onSettings }: { onSettings: () => void }) {
  const dismiss = Navigation.useDismiss()
  useLiveTick()

  // The same deferred entrance the install page uses: a flag flipped straight from `onAppear` has
  // no painted starting state, so the cascade would have nothing to interpolate from.
  const revealed = useObservable(false)
  const reveal = () => {
    setTimeout(() => revealed.setValue(true), 30)
  }
  useEffect(reveal, [])
  const box = (index: number) => ({
    spacing: 0,
    frame: { maxWidth: "infinity" as const, alignment: "leading" as const },
    ...cascadeProps(index, revealed.value === true),
  })

  return (
    <NavigationStack {...DARK_SCHEME}>
      <ZStack frame={{ maxWidth: "infinity", maxHeight: "infinity" }}>
        {/* The darker level, as the tab switch sets it in the original. */}
        <AppBackground dark />
        <ScrollView
          toolbar={pageToolbar(dismiss, onSettings)}
          frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
          scrollBounceBehavior="basedOnSize"
          onAppear={reveal}
        >
          <VStack spacing={18} frame={{ maxWidth: "infinity" }} padding={{ horizontal: 20, top: 20 }}>
            <VStack {...box(0)}>
              <Text font="largeTitle" fontWeight="bold" frame={{ maxWidth: "infinity" }}>
                {t("tab.tools")}
              </Text>
            </VStack>

            {TOOLS.map((tool, index) => (
              <VStack key={tool.titleKey} {...box(index + 1)}>
                <ToolRow systemImage={tool.systemImage} title={t(tool.titleKey)} />
              </VStack>
            ))}
          </VStack>
        </ScrollView>
      </ZStack>
    </NavigationStack>
  )
}
