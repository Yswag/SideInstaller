import { BUILD_PROFILES, type BuildProfile, type InstallSource } from "../builds"
import { iconFile } from "../icons"
import type { TranslationKey } from "../i18n"
import { sourceLibrary } from "./source-manager"

export interface BuildLook extends BuildProfile {
  note: TranslationKey
}

export const BUILD_LOOK: Record<InstallSource, BuildLook> = {
  sideStore: { ...BUILD_PROFILES.sideStore, note: "home.plate.sideStore" },
  liveContainer: { ...BUILD_PROFILES.liveContainer, note: "home.plate.liveContainer" },
  liveContainerPlain: { ...BUILD_PROFILES.liveContainerPlain, note: "home.plate.liveContainerPlain" },
}

const KNOWN: Record<string, BuildProfile> = {
  [BUILD_PROFILES.sideStore.bundleIdentifier]: BUILD_PROFILES.sideStore,
  [BUILD_PROFILES.liveContainer.bundleIdentifier]: BUILD_PROFILES.liveContainer,
}

export interface IconLook {
  file?: string
  url?: string
  tint?: string
}

export function lookOf(identifier: string, teamId: string): IconLook {
  const suffix = teamId.length > 0 ? `.${teamId}` : ""
  const base = suffix.length > 0 && identifier.endsWith(suffix) ? identifier.slice(0, -suffix.length) : identifier
  const file = iconFile(base) ?? undefined
  const known = KNOWN[base]
  if (known !== undefined) return { file, url: known.icon, tint: known.tint }
  for (const entry of sourceLibrary().list) {
    const app = entry.source?.apps.find(candidate => candidate.bundleIdentifier === base)
    if (app !== undefined) return { file, url: app.iconURL, tint: app.tint }
  }
  return { file }
}
