import {
  Button, HStack, Image, LazyHStack, LazyVStack, Menu, Navigation, NavigationLink, NavigationStack, Rectangle, ScrollView,
  Spacer, Text, Toolbar, ToolbarItem, VStack, ZStack, useColorScheme, useEffect, useState,
  type Color,
} from "scripting"
import { t } from "../i18n"
import type { Source, SourceApp, SourceEntry, SourceVersion } from "../sources"
import {
  AppIcon, Caption, EmptyState, Hairline, MARGIN, Readout, WideButton, megabytes, paletteOf, shortDate,
} from "./design"
import { engine, useLiveTick } from "./engine"
import { RunBar } from "./home"
import { usePage } from "./paging"
import { SourceDirectoryPage } from "./source-directory"
import { DIRECTORY_NAME, sourceErrorText, sourceLibrary, targetOf, useSources } from "./source-manager"

type Install = () => void

const SHELF_PAGE = 20
const RESULTS_PAGE = 40
const VERSIONS_PAGE = 30

async function addSource(): Promise<void> {
  const input = await Dialog.prompt({
    title: t("sources.add"),
    placeholder: t("sources.addPrompt"),
    keyboardType: "URL",
  })
  if (typeof input !== "string" || input.trim().length === 0) return
  try {
    await sourceLibrary().add(input)
  } catch (error) {
    await Dialog.alert({ title: t("sources.add"), message: sourceErrorText(error) })
  }
}

async function removeSource(entry: SourceEntry): Promise<void> {
  const confirmed = await Dialog.confirm({
    title: t("sources.remove"),
    message: entry.source?.name ?? entry.url,
    confirmLabel: t("sources.remove"),
  })
  if (confirmed) sourceLibrary().remove(entry.url)
}

function host(url: string): string {
  return url.replace(/^https?:\/\//, "").split("/")[0]
}

function SourceHeader({ entry }: { entry: SourceEntry }) {
  const source = entry.source
  return (
    <HStack
      spacing={10}
      padding={{ horizontal: MARGIN }}
      contentShape="rect"
      contextMenu={{
        menuItems: (
          <VStack>
            <Button title={t("sources.refresh")} systemImage="arrow.clockwise" action={() => { void sourceLibrary().refresh() }} />
            <Button title={t("sources.remove")} systemImage="trash" role="destructive" action={() => { void removeSource(entry) }} />
          </VStack>
        ),
      }}
    >
      <Text font="title3" fontWeight="bold" kerning={-0.3} lineLimit={1}>{source?.name ?? host(entry.url)}</Text>
      <Spacer />
      {entry.loading
        ? <Caption>···</Caption>
        : source === null
          ? <Caption color="systemOrange">{t("sources.unavailable")}</Caption>
          : <Caption>{t("sources.appCount", { count: source.apps.length })}</Caption>}
    </HStack>
  )
}

function Tile({ app, source, onInstall }: { app: SourceApp, source: Source, onInstall: Install }) {
  return (
    <NavigationLink destination={<AppDetail app={app} source={source} onInstall={onInstall} />}>
      <VStack alignment="leading" spacing={0} frame={{ width: 92 }}>
        <AppIcon url={app.iconURL} name={app.name} size={92} badge={app.beta ? "Beta" : undefined} />
        <Text font="subheadline" fontWeight="semibold" foregroundStyle="label" lineLimit={1} padding={{ top: 16 }} frame={{ maxWidth: "infinity", alignment: "leading" }}>{app.name}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={{ max: 2, reservesSpace: true }} multilineTextAlignment="leading" padding={{ top: 2 }} frame={{ maxWidth: "infinity", alignment: "leading" }}>{app.subtitle ?? app.developer}</Text>
      </VStack>
    </NavigationLink>
  )
}

function Shelf({ entry, onInstall }: { entry: SourceEntry, onInstall: Install }) {
  const source = entry.source
  const { shown, more } = usePage(source?.apps ?? [], SHELF_PAGE)
  return (
    <VStack alignment="leading" spacing={14}>
      <SourceHeader entry={entry} />
      {source !== null && source.apps.length > 0
        ? (
          <ScrollView axes="horizontal" scrollIndicator="hidden" contentMargins={{ edges: "horizontal", insets: MARGIN }}>
            <LazyHStack alignment="top" spacing={18}>
              {shown.map(app => <Tile key={app.id} app={app} source={source} onInstall={onInstall} />)}
              {more}
            </LazyHStack>
          </ScrollView>
        )
        : null}
    </VStack>
  )
}

function ResultRow({ app, source, onInstall }: { app: SourceApp, source: Source, onInstall: Install }) {
  return (
    <NavigationLink destination={<AppDetail app={app} source={source} onInstall={onInstall} />}>
      <HStack spacing={14} padding={{ vertical: 12 }} contentShape="rect">
        <AppIcon url={app.iconURL} name={app.name} size={52} badge={app.beta ? "Beta" : undefined} />
        <VStack alignment="leading" spacing={3} frame={{ maxWidth: "infinity", alignment: "leading" }}>
          <Text font="body" fontWeight="semibold" foregroundStyle="label" lineLimit={1}>{app.name}</Text>
          <Text font="subheadline" foregroundStyle="secondaryLabel" lineLimit={1}>{app.subtitle ?? app.developer}</Text>
          <Caption>{source.name}</Caption>
        </VStack>
      </HStack>
    </NavigationLink>
  )
}

function Results({ query, onInstall }: { query: string, onInstall: Install }) {
  const matches = sourceLibrary().search(query)
  const { shown, more } = usePage(matches, RESULTS_PAGE)
  if (matches.length === 0) return <EmptyState systemImage="magnifyingglass" title={t("sources.noResults")} />
  return (
    <LazyVStack spacing={0} padding={{ horizontal: MARGIN }}>
      {shown.map((match, index) => (
        <VStack key={`${match.source.identifier}|${match.app.id}`} spacing={0}>
          {index > 0 ? <Hairline /> : null}
          <ResultRow app={match.app} source={match.source} onInstall={onInstall} />
        </VStack>
      ))}
      {more}
    </LazyVStack>
  )
}

export function SourcesPage({ onSettings, onInstall }: { onSettings: () => void, onInstall: Install }) {
  const dismiss = Navigation.useDismiss()
  useSources()
  const [query, setQuery] = useState("")
  const [browsing, setBrowsing] = useState(false)
  const library = sourceLibrary()
  const entries = library.list

  useEffect(() => {
    if (entries.length > 0 && !engine.isRunning) void library.refresh()
  }, [])

  return (
    <NavigationStack>
      <ScrollView
        navigationTitle={t("tab.sources")}
        navigationBarTitleDisplayMode="large"
        searchable={entries.length > 0 ? { value: query, onChanged: setQuery, prompt: t("sources.search") } : undefined}
        refreshable={async () => { await library.refresh() }}
        safeAreaInset={{ bottom: { content: <RunBar onOpen={onInstall} /> } }}
        navigationDestination={{ isPresented: browsing, onChanged: setBrowsing, content: <SourceDirectoryPage /> }}
        toolbar={
          <Toolbar>
            <ToolbarItem placement="topBarLeading">
              <Button title={t("button.close")} systemImage="xmark" action={dismiss} />
            </ToolbarItem>
            <ToolbarItem placement="topBarTrailing">
              <Menu title={t("sources.add")} systemImage="plus">
                <Button title={DIRECTORY_NAME} systemImage="books.vertical" action={() => setBrowsing(true)} />
                <Button title={t("sources.enterURL")} systemImage="link" action={() => { void addSource() }} />
              </Menu>
            </ToolbarItem>
            <ToolbarItem placement="topBarTrailing">
              <Button title={t("button.settings")} systemImage="gearshape" action={onSettings} />
            </ToolbarItem>
          </Toolbar>
        }
      >
        {entries.length === 0
          ? <EmptyState systemImage="square.stack" title={t("sources.empty")} action={{ title: DIRECTORY_NAME, run: () => setBrowsing(true) }} />
          : query.trim().length > 0
            ? <Results key={query} query={query} onInstall={onInstall} />
            : (
              <VStack alignment="leading" spacing={28} padding={{ top: 8, bottom: 40 }}>
                {entries.map((entry, index) => (
                  <VStack key={entry.url} alignment="leading" spacing={28}>
                    {index > 0 ? <Hairline /> : null}
                    <Shelf entry={entry} onInstall={onInstall} />
                  </VStack>
                ))}
              </VStack>
            )}
      </ScrollView>
    </NavigationStack>
  )
}

function Screenshots({ app }: { app: SourceApp }) {
  if (app.screenshots.length === 0) return null
  return (
    <ScrollView axes="horizontal" scrollIndicator="hidden" contentMargins={{ edges: "horizontal", insets: MARGIN }} padding={{ top: 24 }}>
      <HStack spacing={12}>
        {app.screenshots.map(shot => {
          const ratio = shot.width !== undefined && shot.height !== undefined ? shot.width / shot.height : 0.4615
          const height = ratio > 1 ? 220 : 424
          const width = Math.round(height * ratio)
          return (
            <Image
              key={shot.url}
              imageUrl={shot.url}
              placeholder={<Rectangle fill="secondarySystemFill" frame={{ width, height }} />}
              resizable
              scaleToFill
              frame={{ width, height }}
              clipShape={{ type: "rect", cornerRadius: 22, style: "continuous" }}
            />
          )
        })}
      </HStack>
    </ScrollView>
  )
}

function VersionRow({ app, version, notes, tint, disabled, onInstall }: {
  app: SourceApp
  version: SourceVersion
  notes?: string
  tint: Color
  disabled: boolean
  onInstall: (version: SourceVersion) => void
}) {
  return (
    <HStack padding={{ vertical: 14 }} spacing={12}>
      <VStack alignment="leading" spacing={4}>
        <Text font="body" fontWeight="semibold" monospacedDigit>{version.version}</Text>
        {notes !== undefined
          ? <Text font="subheadline" foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="leading">{notes}</Text>
          : null}
        <Caption>{`${shortDate(version.date)}  ·  ${megabytes(version.size)}`}</Caption>
      </VStack>
      <Spacer />
      <Button action={() => onInstall(version)} buttonStyle="plain" disabled={disabled}>
        <Image systemName="arrow.down.circle" font="title2" foregroundStyle={tint} opacity={disabled ? 0.35 : 1} accessibilityLabel={`${t("detail.install")} ${app.name} ${version.version}`} />
      </Button>
    </HStack>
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

export function AppDetail({ app, source, onInstall }: { app: SourceApp, source: Source, onInstall: Install }) {
  useLiveTick()
  const scheme = useColorScheme()
  const palette = paletteOf(app.tint, scheme === "dark" ? "dark" : "light")
  const [expanded, setExpanded] = useState(false)
  const { shown, more } = usePage(app.versions, VERSIONS_PAGE)
  const shared = sharedVersions(app.versions)
  const latest = app.versions[0]
  const running = engine.isRunning
  const installingThis = running && engine.sourceTarget?.name === app.name

  const install = (version: SourceVersion) => {
    engine.setSourceTarget(targetOf(app, version))
    onInstall()
    void engine.runAll()
  }

  return (
    <ScrollView navigationTitle="" navigationBarTitleDisplayMode="inline" tint={palette.text}>
      <VStack spacing={0}>
        <ZStack>
          <Rectangle fill={palette.fill} opacity={0.12} ignoresSafeArea={{ edges: "top" }} />
          <VStack spacing={0} padding={{ top: 20, bottom: 30, horizontal: MARGIN }}>
            <AppIcon url={app.iconURL} name={app.name} size={128} badge={app.beta ? "Beta" : undefined} />
            <Text font={30} fontWeight="bold" kerning={-0.8} multilineTextAlignment="center" lineLimit={2} padding={{ top: app.beta ? 26 : 18 }}>{app.name}</Text>
            <Text font="subheadline" foregroundStyle="secondaryLabel" padding={{ top: 3, bottom: 20 }}>{app.developer.length > 0 ? app.developer : source.name}</Text>
            <WideButton
              title={installingThis ? t("detail.installing") : t("detail.install")}
              palette={palette}
              width={220}
              disabled={running}
              action={() => install(latest)}
            />
          </VStack>
        </ZStack>
        <VStack alignment="leading" spacing={0} padding={{ horizontal: MARGIN }}>
          <Readout cells={[
            { label: t("detail.version"), value: latest.version },
            { label: t("detail.size"), value: megabytes(latest.size) },
            { label: t("detail.requires"), value: latest.minOSVersion !== undefined ? `iOS ${latest.minOSVersion}` : "—" },
          ]} />
        </VStack>
        <Screenshots app={app} />
        <VStack alignment="leading" spacing={0} padding={{ horizontal: MARGIN, top: 24 }}>
          {app.description !== undefined
            ? (
              <VStack alignment="leading" spacing={6} padding={{ bottom: 10 }}>
                <Text font="body" lineLimit={expanded ? undefined : 3} lineSpacing={3}>{app.description}</Text>
                {expanded ? null : (
                  <Button action={() => setExpanded(true)} buttonStyle="plain">
                    <Text font="subheadline" fontWeight="semibold" foregroundStyle={palette.text}>{t("detail.more")}</Text>
                  </Button>
                )}
              </VStack>
            )
            : null}
          <Text font="title3" fontWeight="bold" kerning={-0.3} padding={{ top: 24, bottom: 4 }}>{t("detail.versions")}</Text>
          <LazyVStack spacing={0}>
            {shown.map((version, index) => (
              <VStack key={`${version.version}|${index}`} spacing={0}>
                {index > 0 ? <Hairline /> : null}
                <VersionRow
                  app={app}
                  version={version}
                  notes={shared.has(version.version) ? version.notes?.replace(/\s+/g, " ") : undefined}
                  tint={palette.text}
                  disabled={running}
                  onInstall={install}
                />
              </VStack>
            ))}
            {more}
          </LazyVStack>
          <Spacer minLength={48} />
        </VStack>
      </VStack>
    </ScrollView>
  )
}
