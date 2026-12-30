import { Rectangle, ZStack, useEffect, useObservable } from "scripting"
import { dismissMilestone, engine, useLiveTick } from "./engine"
import { HomePage } from "./home"
import { watchInstallCard } from "./install-card"
import { ipaImporter, useIpaImporter } from "./ipa-importer"
import { MilestoneSheet, milestoneNow } from "./milestones"
import { runPresenter, useRunView } from "./run-presenter"
import { RunScreen } from "./run-screen"

const COVER = Animation.smooth({ duration: 0.35 })

export function RootView() {
  useLiveTick()
  useIpaImporter()
  useEffect(watchInstallCard, [])
  const view = useRunView()
  const milestoneTick = useObservable(0)

  const showingCard = view === "open" || ipaImporter.isPanelOpen
  const rawMilestone = milestoneNow()
  const milestone = rawMilestone === "installed" && view === "open" ? null : rawMilestone
  const closeMilestone = (): void => {
    if (milestone === null) return
    dismissMilestone(milestone)
    if (milestone === "installed") runPresenter.close()
    milestoneTick.setValue((milestoneTick.value ?? 0) + 1)
  }

  const dismissCard = (): void => {
    if (ipaImporter.isPanelOpen) {
      if (ipaImporter.download === null) ipaImporter.closePanel()
      return
    }
    if (runPresenter.draft !== null || !engine.inRun) {
      runPresenter.close()
      return
    }
    runPresenter.minimize()
  }

  return (
    <ZStack
      frame={{ maxWidth: "infinity", maxHeight: "infinity" }}
      animation={{ animation: COVER, value: showingCard }}
      sheet={{
        isPresented: milestone !== null,
        onChanged: (open: boolean) => { if (!open) closeMilestone() },
        content: <MilestoneSheet milestone={milestone} onClose={closeMilestone} />,
      }}
    >
      <HomePage />
      {showingCard
        ? (
          <Rectangle
            key="backdrop"
            fill="rgba(0,0,0,0.34)"
            ignoresSafeArea
            zIndex={1}
            transition={Transition.opacity()}
            onTapGesture={dismissCard}
          />
        )
        : null}
      {showingCard
        ? (
          <ZStack key="run" zIndex={2} transition={Transition.move("bottom").combined(Transition.opacity())}>
            <RunScreen />
          </ZStack>
        )
        : null}
    </ZStack>
  )
}

export default RootView
