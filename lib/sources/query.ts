import type { Source, SourceApp } from "./parse"

export interface AppMatch {
  source: Source
  app: SourceApp
}

const CLOCK_TOLERANCE_MS = 24 * 60 * 60 * 1000

export function searchApps(sources: readonly Source[], query: string): AppMatch[] {
  const needle = query.trim().toLowerCase()
  return sources.flatMap(source => source.apps
    .filter(app => needle.length === 0 || haystack(app).includes(needle))
    .map(app => ({ source, app })))
}

export function recentlyUpdated(sources: readonly Source[], now: number): AppMatch | null {
  let newest: AppMatch | null = null
  let newestTime = -Infinity
  for (const match of searchApps(sources, "")) {
    const time = updatedAt(match.app, now + CLOCK_TOLERANCE_MS)
    if (time <= newestTime) continue
    newest = match
    newestTime = time
  }
  return newest
}

function updatedAt(app: SourceApp, latest: number): number {
  const times = app.versions
    .filter(version => version.build?.channel !== "nightly")
    .map(version => Date.parse(version.date ?? ""))
    .filter(time => !Number.isNaN(time) && time <= latest)
  return times.reduce((newest, time) => Math.max(newest, time), -Infinity)
}

function haystack(app: SourceApp): string {
  return [app.name, app.developer, app.subtitle ?? "", app.bundleIdentifier ?? ""].join("\n").toLowerCase()
}
