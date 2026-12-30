import { HStack, Text, TextField, Toggle, VStack } from "scripting"
import { t } from "../i18n"
import { isValidBundleIdentifier } from "../util"
import { Hairline } from "./design"
import { engine, useLiveTick } from "./engine"

export function InstallOptions({ locked }: { locked: boolean }) {
  useLiveTick()
  const custom = engine.customBundleId
  const showMemory = engine.activeCustomCertificate === null
  return (
    <VStack spacing={0} onAppear={() => { if (!engine.inRun) engine.setCustomBundleId(null) }}>
      <Toggle
        title={t("install.customBundleId")}
        value={custom !== null}
        onChanged={(on: boolean) => engine.setCustomBundleId(on ? "" : null)}
        disabled={locked}
        font="subheadline"
        padding={{ vertical: 10 }}
      />
      {custom !== null
        ? (
          <VStack key="custom-bundle-input" spacing={0} transition={Transition.opacity()}>
            <Hairline />
            <HStack spacing={12} padding={{ vertical: 10 }}>
              <Text font="subheadline" foregroundStyle="secondaryLabel">{t("install.customBundleId.label")}</Text>
              <TextField
                title=""
                value={custom}
                multilineTextAlignment="trailing"
                fontDesign="monospaced"
                autocorrectionDisabled
                textInputAutocapitalization="never"
                foregroundStyle={custom.length === 0 || isValidBundleIdentifier(custom) ? "label" : "systemRed"}
                onChanged={(value: string) => engine.setCustomBundleId(value)}
                disabled={locked}
              />
            </HStack>
          </VStack>
        )
        : null}
      {showMemory
        ? (
          <VStack spacing={0}>
            <Hairline />
            <Toggle
              title={t("install.moreMemory")}
              value={engine.requestMoreMemory}
              onChanged={(on: boolean) => engine.setRequestMoreMemory(on)}
              disabled={locked}
              font="subheadline"
              padding={{ vertical: 10 }}
            />
          </VStack>
        )
        : null}
    </VStack>
  )
}
