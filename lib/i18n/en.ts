// English is the source of truth. Every other locale is checked against its key type, so a
// typo or a missing key is a compile error rather than a blank line at runtime.
export const en = {
  "app.title": "SideInstaller",

  "tab.install": "Install",
  "tab.tools": "Tools",
  "tab.about": "About",

  "section.progress": "Progress",
  "section.next": "Next step",
  "section.tools": "Tools",
  "section.advanced": "Advanced",
  "section.log": "Log",
  "section.language": "Language",

  "button.close": "Close",
  "button.settings": "Settings",
  "button.done": "Done",
  "button.continue": "Continue — {title}",
  "button.allDone": "All steps finished",
  "button.run": "Run: {title}",
  "button.copy": "Copy",
  "button.clear": "Clear",

  "progress.count": "{done} of {total} steps done",

  "log.empty": "No activity yet.",
  "log.busy": "Another step is still running.",
  "log.started": "SideInstaller (Scripting port)",
  "log.stepBegin": "--- {title} ---",
  "log.stepDone": "{title}: done",
  "log.stepFinishedIn": "{title}: finished in {seconds}s",
  "log.stepFailed": "{title}: {message}",
  "log.stepBlocked": "{title}: {reason}",
  "log.skipDone": "{title}: already done, skipping",
  "log.stoppedAt": "Stopped at \"{title}\".",
  "log.allDone": "All steps finished.",

  "state.pending": "Not started",
  "state.running": "Running",
  "state.done": "Done",
  "state.failed": "Failed",
  "state.blocked": "Not available yet",
  "state.skipped": "Skipped",

  "step.reflection.title": "Device link",
  "step.reflection.summary": "Turn on the local-device reflection",
  "step.reflection.guide":
    "The tunnel only carries traffic while the local-device reflection is up.\n\n" +
    "1. Install LocalDevVPN from the App Store if you have not already.\n" +
    "2. Turn it on, then come back here.\n" +
    "3. Tap Continue — this will start the Scripting VPN and switch the reflection on.",
  "reflection.vpnWas": "VPN was {status}",
  "reflection.vpnStarted": "VPN started: {status}",
  "reflection.intentOn": "Reflection intent switched on",
  "reflection.activeAt": "Reflection is active at {address}",
  "reflection.waiting": "Waiting for the reflection… ({status})",
  "reflection.failed": "The reflection never became active. Check that LocalDevVPN is running.",
  "reflection.noApi": "This build of Scripting has no VPN API.",
  "reflection.permission": "Permission not granted: {list}",

  "step.signin.title": "Apple ID",
  "step.signin.summary": "Sign in and obtain a developer session",
  "step.signin.guide":
    "Your Apple ID and password are used only on this device to obtain a signing session.\n" +
    "They are never stored and never sent anywhere except Apple.",
  "step.signin.blocked": "Waiting on the sign-in module.",
  "signin.email.title": "Apple ID",
  "signin.password.title": "Apple ID password",
  "signin.code.title": "Two-factor code",
  "signin.cancelled": "Sign-in was cancelled.",
  "signin.reusing": "A saved session for {email} is still valid — checking it with Apple…",
  "signin.staleSession": "The saved session was refused ({message}); signing in again.",
  "signin.rejected": "Apple refused the Apple ID or the password. Check the address and the password, then try again — if you are sure they are right, Apple may be limiting sign-in attempts, so wait a while. ({message})",
  "signin.appleRefused": "Apple's sign-in server turned the request away (HTTP 503). That is not the password and not the anisette server, so another server will not help — it clears by itself, so try again in a moment. ({message})",
  "signin.connectingAnisette": "Anisette: {server}",
  "signin.anisetteFailed": "Anisette server did not work out: {server}",
  "signin.noAnisette": "No anisette server could be reached. {message}",
  "signin.noProvisioning": "Apple's URL bag has no provisioning endpoints.",
  "signin.signingIn": "Signing in to Apple…",
  "signin.gotToken": "Developer token issued, valid for {seconds}s.",
  "signin.verified": "Token accepted by Apple ({teams} team(s)).",
  "signin.noTeams": "The token works, but this account has no teams — open Xcode once, or accept the free developer agreement.",
  "signin.saved": "Session saved. The next run will reuse it.",

  "step.pair.title": "Pair with this iPhone",
  "step.pair.summary": "Show a code, then confirm it in Settings",
  "step.pair.guide":
    "This iPhone has to trust this script before it will accept anything.\n\n" +
    "1. Tap Continue — a six-digit code appears here and stays on screen.\n" +
    "2. Open Settings › Privacy & Security › Developer Mode.\n" +
    "3. Find the pairable host below and enter the code.",
  "step.pair.blocked": "Waiting on the pairing module.",

  "step.install.title": "Install SideStore",
  "step.install.summary": "Download, sign, then install",
  "step.install.guide":
    "The app is downloaded from the SideStore release, signed with your own development\n" +
    "certificate, then installed over the device link.",
  "step.install.blocked": "Waiting on the transport and signing modules.",

  "tools.planned": "Not ported yet",
  "tools.note":
    "The tool pages come after the install path works end to end. This port covers the " +
    "Apple ID sign-in and the SideStore install so far.",
  "tool.sideBySide": "Side by Side",
  "tool.pairing": "Pairing",
  "tool.certificates": "Certificates",
  "tool.entitlements": "Entitlements",
  "tool.location": "Location spoofing",
  "tool.apps": "Sideloaded apps",

  "about.summary": "Installs SideStore straight onto this iPhone, with no computer involved.",
  "about.links": "Links",
  "about.credits": "Built on",
  "about.credits.note":
    "SideInstaller is by Frizzle; this is a port of it to Scripting.",
  "link.source": "Source code",
  "link.discord": "Discord",
  "link.support": "Support the project",
  "credit.idevice": "Pairing, the tunnel and the install itself. By jkcoxson, MIT.",
  "credit.isideload": "Apple ID sign-in, certificates and signing on the device. By nab138, MIT.",
  "credit.sidestore": "The sideloading app this installs for you.",
  "credit.livecontainer": "Runs sideloaded apps without spending an app slot on each one.",

  "language.system": "System ({name})",
  "language.name.en": "English",
  "language.name.zh-Hant": "繁體中文",
  "language.name.zh-Hans": "简体中文",
} as const

export type TranslationKey = keyof typeof en
export type Catalog = Partial<Record<TranslationKey, string>>
