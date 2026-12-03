import type { Translate, TranslationKey } from "./i18n"

export interface StepProgress {
  phase: string
  fraction: number | null
  key: TranslationKey
  params?: Record<string, string | number>
}

export type InstallPhase = "prepare" | "transfer" | "device"

export const INSTALL_PHASE_WEIGHTS: ReadonlyArray<readonly [InstallPhase, number]> = [
  ["prepare", 0.05],
  ["transfer", 0.9],
  ["device", 0.05],
]

export interface ForegroundTask {
  key: TranslationKey
  params?: Record<string, string | number>
}

export function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

export function installFraction(phase: InstallPhase, within: number | null): number {
  let start = 0
  for (const [name, weight] of INSTALL_PHASE_WEIGHTS) {
    if (name === phase) return start + weight * clampFraction(within ?? 0)
    start += weight
  }
  return start
}

export function runFraction(doneSteps: number, totalSteps: number, current: number | null): number {
  if (totalSteps <= 0) return 0
  return clampFraction((doneSteps + clampFraction(current ?? 0)) / totalSteps)
}

export class RateMeter {
  private readonly samples: Array<{ at: number, bytes: number }> = []

  constructor(private readonly windowMs: number = 5000, private readonly minimumSpanMs: number = 1000) {}

  sample(bytes: number, at: number = Date.now()): void {
    this.samples.push({ at, bytes })
    while (this.samples.length > 2 && at - this.samples[1].at >= this.windowMs) this.samples.shift()
  }

  bytesPerSecond(): number | null {
    if (this.samples.length < 2) return null
    const first = this.samples[0]
    const last = this.samples[this.samples.length - 1]
    const span = last.at - first.at
    if (span < this.minimumSpanMs || last.bytes <= first.bytes) return null
    return (last.bytes - first.bytes) / (span / 1000)
  }

  secondsLeft(totalBytes: number): number | null {
    const rate = this.bytesPerSecond()
    if (rate === null || this.samples.length === 0) return null
    const remaining = Math.max(0, totalBytes - this.samples[this.samples.length - 1].bytes)
    return remaining / rate
  }
}

const MEBIBYTE = 1024 * 1024

export function megabytes(bytes: number): string {
  const value = bytes / MEBIBYTE
  return value >= 10 ? String(Math.round(value)) : value.toFixed(1)
}

export function formatDuration(seconds: number, t: Translate): string {
  const whole = Math.max(1, Math.round(seconds))
  if (whole < 60) return t("duration.seconds", { seconds: whole })
  return t("duration.minutes", { minutes: Math.floor(whole / 60), seconds: whole % 60 })
}

export function transferProgress(
  foreground: ForegroundTask | null,
  sent: number,
  total: number,
  meter: RateMeter,
  t: Translate,
): StepProgress {
  const fraction = installFraction("transfer", total > 0 ? sent / total : 0)
  const base = { done: megabytes(sent), total: megabytes(total) }
  if (foreground !== null) {
    return {
      phase: `transfer:${foreground.key}`,
      fraction,
      key: "install.phase.withUpload",
      params: { ...base, task: t(foreground.key, foreground.params) },
    }
  }
  const rate = meter.bytesPerSecond()
  const left = meter.secondsLeft(total)
  return {
    phase: "transfer",
    fraction,
    key: rate === null || left === null ? "install.phase.upload" : "install.phase.uploadRate",
    params: rate === null || left === null
      ? base
      : { ...base, speed: megabytes(rate), eta: formatDuration(left, t) },
  }
}
