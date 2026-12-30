import {
  Button, HStack, Image, LazyVStack, Rectangle, RoundedRectangle, ScrollView, Spacer, Text, VStack, useColorScheme, useState,
  type Color, type LinearGradient,
} from "scripting"
import { t } from "../i18n"
import type { SourceApp, SourceVersion } from "../sources"
import { AppIcon, Caption, EDGE, Hairline, megabytes, paletteOf, shortDate, tintWash, type Palette } from "./design"
import { engine, useLiveTick } from "./engine"
import { GlassButton } from "./glass"
import { usePage } from "./paging"
import { runPresenter } from "./run-presenter"
import { RunBar } from "./run-screen"

const ICON_SIZE = 116
const VERSIONS_PAGE = 30
const DESCRIPTION_LINES = 3
const LINE_UNITS = 38

function Header({ app, sourceName, palette, wash, installing, locked, onInstall }: {
  app: SourceApp
  sourceName: string
  palette: Palette
  wash: LinearGradient | null
  installing: boolean
  locked: boolean
  onInstall: () => void
}) {
  const accent: Color = palette.fill === "label" ? "systemBlue" : palette.fill
  const ink: Color = palette.fill === "label" ? "white" : palette.onFill
  return (
    <HStack
      alignment="top"
      spacing={18}
      padding={{ horizontal: EDGE, top: 8, bottom: 26 }}
      background={wash !== null ? <Rectangle fill={wash} ignoresSafeArea={{ edges: "top" }} /> : undefined}
    >
      <AppIcon url={app.iconURL} name={app.name} size={ICON_SIZE} ribbon={app.beta ? "Beta" : undefined} />
      <VStack alignment="leading" spacing={3} frame={{ maxWidth: "infinity", minHeight: ICON_SIZE, alignment: "topLeading" }}>
        <Text font="title2" fontWeight="bold" kerning={-0.5} lineLimit={2} minScaleFactor={0.85}>{app.name}</Text>
        <Text font="subheadline" foregroundStyle="secondaryLabel" lineLimit={1}>{app.developer.length > 0 ? app.developer : sourceName}</Text>
        <Spacer minLength={8} />
        <GlassButton
          title={installing ? t("detail.installing") : t("detail.install")}
          prominent
          size="small"
          accent={accent}
          ink={ink}
          locked={locked}
          action={onInstall}
        />
      </VStack>
    </HStack>
  )
}

function Fact({ label, value }: { label: string, value: string }) {
  return (
    <VStack alignment="leading" spacing={5}>
      <Caption>{label}</Caption>
      <Text font="subheadline" fontWeight="semibold" monospacedDigit lineLimit={1} minScaleFactor={0.8} truncationMode="middle">{value}</Text>
    </VStack>
  )
}

function Facts({ version }: { version: SourceVersion }) {
  return (
    <VStack spacing={0} padding={{ horizontal: EDGE }}>
      <Hairline />
      <HStack alignment="top" spacing={8} padding={{ vertical: 14 }}>
        <Fact label={t("detail.version")} value={version.version} />
        <Spacer minLength={0} />
        <Fact label={t("detail.size")} value={megabytes(version.size)} />
        <Spacer minLength={0} />
        <Fact label={t("detail.updated")} value={shortDate(version.date)} />
        <Spacer minLength={0} />
        <Fact label={t("detail.requires")} value={version.minOSVersion !== undefined ? `iOS ${version.minOSVersion}` : "—"} />
      </HStack>
      <Hairline />
    </VStack>
  )
}

function Screenshots({ app }: { app: SourceApp }) {
  if (app.screenshots.length === 0) return null
  return (
    <ScrollView
      axes="horizontal"
      scrollIndicator="hidden"
      scrollTargetBehavior="viewAligned"
      contentMargins={{ edges: "horizontal", insets: EDGE }}
      padding={{ top: 24 }}
    >
      <HStack spacing={12} scrollTargetLayout>
        {app.screenshots.map(shot => {
          const ratio = shot.width !== undefined && shot.height !== undefined ? shot.width / shot.height : 0.4615
          const height = ratio > 1 ? 180 : 330
          const width = Math.round(height * ratio)
          return (
            <Image
              key={shot.url}
              imageUrl={shot.url}
              placeholder={<Rectangle fill="secondarySystemFill" frame={{ width, height }} />}
              resizable
              scaleToFill
              frame={{ width, height }}
              clipShape={{ type: "rect", cornerRadius: 18, style: "continuous" }}
              overlay={<RoundedRectangle cornerRadius={18} style="continuous" stroke={{ shapeStyle: "separator", strokeStyle: { lineWidth: 0.5 } }} opacity={0.35} />}
            />
          )
        })}
      </HStack>
    </ScrollView>
  )
}

function overflows(text: string): boolean {
  let lines = 0
  for (const line of text.split("\n")) {
    let units = 0
    for (const character of line) units += character.charCodeAt(0) >= 0x2e80 ? 2 : 1
    lines += Math.max(1, Math.ceil(units / LINE_UNITS))
    if (lines > DESCRIPTION_LINES) return true
  }
  return false
}

function Description({ text, palette }: { text: string, palette: Palette }) {
  const [expanded, setExpanded] = useState(false)
  const collapsed = !expanded && overflows(text)
  return (
    <VStack alignment="leading" spacing={6} padding={{ horizontal: EDGE, top: 24 }}>
      <Text font="body" lineLimit={collapsed ? DESCRIPTION_LINES : undefined} lineSpacing={3}>{text}</Text>
      {collapsed
        ? (
          <Button action={() => setExpanded(true)} buttonStyle="plain">
            <Text font="subheadline" fontWeight="semibold" foregroundStyle={palette.text}>{t("detail.more")}</Text>
          </Button>
        )
        : null}
    </VStack>
  )
}

function sharedVersions(versions: SourceVersion[]): Set<string> {
  const seen = new Set<string>()
  const shared = new Set<string>()
  for (const { version } of versions) {
    if (seen.has(version)) shared.add(version)
    seen.add(version)
  }
  return shared
}

function VersionRow({ app, version, notes, palette, locked, onInstall }: {
  app: SourceApp
  version: SourceVersion
  notes?: string
  palette: Palette
  locked: boolean
  onInstall: (version: SourceVersion) => void
}) {
  return (
    <HStack spacing={12} padding={{ vertical: 13 }}>
      <VStack alignment="leading" spacing={4} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        <HStack spacing={12}>
          <Text font="body" fontWeight="semibold" monospacedDigit lineLimit={1}>{version.version}</Text>
          <Spacer />
          <Caption>{`${shortDate(version.date)} · ${megabytes(version.size)}`}</Caption>
        </HStack>
        {notes !== undefined
          ? <Text font="subheadline" foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="leading">{notes}</Text>
          : null}
      </VStack>
      <Button action={() => onInstall(version)} buttonStyle="plain" disabled={locked}>
        <Image systemName="arrow.down.circle" font="title2" foregroundStyle={palette.text} opacity={locked ? 0.35 : 1} accessibilityLabel={`${t("detail.install")} ${app.name} ${version.version}`} />
      </Button>
    </HStack>
  )
}

function OtherVersions({ app, palette, locked, onInstall }: {
  app: SourceApp
  palette: Palette
  locked: boolean
  onInstall: (version: SourceVersion) => void
}) {
  const { shown, more } = usePage(app.versions.slice(1), VERSIONS_PAGE)
  const shared = sharedVersions(app.versions)
  if (shown.length === 0) return null
  return (
    <VStack alignment="leading" spacing={0} padding={{ horizontal: EDGE, top: 32 }}>
      <Text font="title3" fontWeight="bold" kerning={-0.3} padding={{ bottom: 4 }}>{t("detail.otherVersions")}</Text>
      <LazyVStack spacing={0}>
        {shown.map((version, index) => (
          <VStack key={`${version.version}|${index}`} spacing={0}>
            {index > 0 ? <Hairline /> : null}
            <VersionRow
              app={app}
              version={version}
              notes={shared.has(version.version) ? version.notes?.replace(/\s+/g, " ") : undefined}
              palette={palette}
              locked={locked}
              onInstall={onInstall}
            />
          </VStack>
        ))}
        {more}
      </LazyVStack>
    </VStack>
  )
}

export function AppDetail({ app, sourceName, zoom }: {
  app: SourceApp
  sourceName: string
  zoom?: { id: string, namespace: NamespaceID }
}) {
  useLiveTick()
  const scheme = useColorScheme()
  const mode: "light" | "dark" = scheme === "dark" ? "dark" : "light"
  const palette = paletteOf(app.tint, mode)
  const wash = tintWash(app.tint, mode, { peak: mode === "dark" ? 0.24 : 0.16, mid: mode === "dark" ? 0.08 : 0.04 })
  const latest = app.versions[0]
  const running = engine.inRun

  return (
    <ScrollView
      navigationTitle=""
      navigationBarTitleDisplayMode="inline"
      navigationTransition={zoom !== undefined ? { type: "zoom", sourceID: zoom.id, namespace: zoom.namespace } : undefined}
      tint={palette.text}
      safeAreaInset={{ bottom: { content: <RunBar /> } }}
    >
      <VStack alignment="leading" spacing={0} padding={{ bottom: 48 }}>
        <Header
          app={app}
          sourceName={sourceName}
          palette={palette}
          wash={wash}
          installing={running && engine.sourceTarget?.name === app.name}
          locked={running || engine.installBlocked}
          onInstall={() => runPresenter.prepare(app, latest)}
        />
        <Facts version={latest} />
        <Screenshots app={app} />
        {app.description !== undefined ? <Description text={app.description} palette={palette} /> : null}
        <OtherVersions app={app} palette={palette} locked={running || engine.installBlocked} onInstall={version => runPresenter.prepare(app, version)} />
      </VStack>
    </ScrollView>
  )
}
