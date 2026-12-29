import { discoverManualTunnelPort } from "./manual"
import type { TvRecord } from "./records"
import { openTvSession, type OpenTvSessionOptions, type TvSession } from "./session"

export class TvTunnelPortError extends Error {
  constructor(readonly ip: string) {
    super(`Apple TV tunnel port not found at ${ip}`)
  }
}

export async function openTvLink(tv: TvRecord, options: OpenTvSessionOptions = {}): Promise<TvSession> {
  if (!tv.manual) return openTvSession(tv, options)
  if (tv.ip === null) throw new Error("Apple TV: the pairing record has no address")
  const found = await discoverManualTunnelPort(tv.ip)
  if (found.kind !== "found") throw new TvTunnelPortError(tv.ip)
  options.onStep?.(`Apple TV tunnel port ${found.port}`)
  return openTvSession({ ...tv, port: found.port }, options)
}
