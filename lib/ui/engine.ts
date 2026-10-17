// The one engine the shell runs on, and the hook that re-renders a page when it logs or the
// language changes. A module of its own so the pages can share it without importing each other.
import { useEffect, useState } from "scripting"
import { createEngine, type Engine } from "../engine"
// The pairing code needs a surface a person in Settings can still read, and a Live Activity is one;
// the engine is told nothing about how it is drawn.
import { createPairingSurface } from "../../live_activity"
import { t, subscribeToLocale } from "../i18n"

export const engine: Engine = createEngine({ t, surface: createPairingSurface() })

/** Re-renders a page when the engine logs or the language changes. */
export function useLiveTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const bump = () => setTick(n => (n ?? 0) + 1)
    const stopEngine = engine.subscribe(bump)
    const stopLocale = subscribeToLocale(bump)
    return () => {
      stopEngine()
      stopLocale()
    }
  }, [])
  return tick ?? 0
}
