import { recordOfInstall, type InstallFacts, type InstalledRecord } from "../apps"
import { globalStore, type KeyValueStore } from "../util"

export interface TvInstalledRecord extends InstalledRecord {
  tvUdid: string
}

const KEY = "atv.installed"

function isTvInstalledRecord(value: unknown): value is TvInstalledRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return typeof record.tvUdid === "string" && record.tvUdid.length > 0
    && typeof record.identifier === "string" && record.identifier.length > 0
}

export function tvRecordOfInstall(tvUdid: string, facts: InstallFacts): TvInstalledRecord {
  return { ...recordOfInstall(facts), tvUdid }
}

export class TvInstalledStore {
  constructor(private readonly store: KeyValueStore = globalStore()) {}

  list(tvUdid?: string): TvInstalledRecord[] {
    const raw = this.store.get<TvInstalledRecord[]>(KEY)
    if (!Array.isArray(raw)) return []
    const records = raw.filter(isTvInstalledRecord)
    return tvUdid === undefined ? records : records.filter(record => record.tvUdid === tvUdid)
  }

  remember(record: TvInstalledRecord): void {
    const records = this.list().filter(existing => existing.tvUdid !== record.tvUdid || existing.identifier !== record.identifier)
    records.push(record)
    this.store.set(KEY, records)
  }

  forgetTv(tvUdid: string): void {
    this.store.set(KEY, this.list().filter(record => record.tvUdid !== tvUdid))
  }
}
