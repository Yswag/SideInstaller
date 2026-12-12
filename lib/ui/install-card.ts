import { createInstallCard, type InstallCardState } from "../../live_activity"
import { t } from "../i18n"
import { runFraction } from "../progress"
import { engine } from "./engine"
import { currentStepOf, installIdentity, stageLabelOf, stoppedStepOf } from "./stage"

const MIN_INTERVAL_MS = 900

function snapshot(): InstallCardState {
  const steps = engine.steps
  const current = currentStepOf(steps)
  const live = engine.stateOf(current.id) === "running" ? engine.progressOf(current.id) : null
  const stopped = stoppedStepOf(steps)
  const finished = steps.length > 0 && engine.doneCount === steps.length
  const percent = Math.round(runFraction(engine.doneCount, steps.length, live?.fraction ?? null) * 100)
  return {
    name: installIdentity().name,
    stage: stageLabelOf(current),
    line: stopped !== null
      ? engine.detailOf(stopped.id)
      : finished ? t("install.finished") : live !== null ? t(live.key, live.params) : engine.titleOf(current),
    percent,
    tone: stopped !== null ? "failed" : finished ? "done" : "running",
  }
}

/**
 * Draws the run on a Live Activity for as long as it runs.
 *
 * The card is the run's own progress, seen from outside the app; it is driven from here rather than
 * from the engine because how a run is shown is the shell's business, and because the engine's
 * progress channel is already what the screens read. Updates are held to about one a second: the
 * channel is throttled to four, and a card that redraws four times a second costs more than it says.
 */
export function watchInstallCard(): () => void {
  const card = createInstallCard()
  let active = false
  let lastAt = 0
  let lastKey = ""

  const sync = () => {
    const running = engine.isRunning
    if (!running && !active) return
    const state = snapshot()
    const key = `${state.percent}|${state.line}|${state.tone}|${state.stage}`
    if (!running) {
      active = false
      lastKey = ""
      void card.finish(state)
      return
    }
    if (!active) {
      active = true
      lastAt = Date.now()
      lastKey = key
      void card.start(state)
      return
    }
    const now = Date.now()
    if (key === lastKey || now - lastAt < MIN_INTERVAL_MS) return
    lastAt = now
    lastKey = key
    void card.update(state)
  }

  const stopProgress = engine.subscribeProgress(sync)
  const stopStructure = engine.subscribe(sync)
  return () => {
    stopProgress()
    stopStructure()
    if (active) {
      active = false
      void card.finish(snapshot())
    }
  }
}
