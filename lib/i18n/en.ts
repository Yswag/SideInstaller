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

  "step.identity.title": "Signing certificate",
  "step.identity.summary": "Issue or reuse the certificate that signs the app",
  "step.identity.guide":
    "Apple signs an app with a development certificate, and that certificate belongs to a private\n" +
    "key only this device holds.\n\n" +
    "The key is made once for this Apple ID and then kept — losing it would waste one of a free\n" +
    "account's two certificate slots. So a certificate Apple already issued for this key is reused,\n" +
    "and a new one is asked for only when there is none.",
  "identity.noAccount": "Sign in first — this step reuses the session Apple gave you.",
  "identity.noSession": "There is no usable session for {email}. Run the Apple ID step again.",
  "identity.noTeams": "This account is on no team. Open Xcode once, or accept the free developer agreement, then run this again.",
  "identity.team": "Team: {name} ({teamId})",
  "identity.team.title": "Which team should sign the app?",
  "identity.team.message": "This Apple ID belongs to more than one team.",
  "identity.teamCancelled": "No team was chosen, so no certificate was asked for.",
  "identity.keyCreated": "No signing key was stored for {email}, so one was generated. Apple issues certificates for this key from now on, and it is never replaced.",
  "identity.keyReused": "Using the signing key already stored for {email}.",
  "identity.certificateReused": "Apple already holds a certificate for this key — reusing {name}. No slot was spent.",
  "identity.certificateIssued": "Apple issued a new certificate: {name}.",
  "identity.revoke.title": "Revoke a certificate?",
  "identity.revoke.message": "This account is at its certificate limit, so Apple will not issue another one until an old certificate is revoked. Revoking stops every app already signed with it from launching — including apps this project never signed.",
  "identity.revoke.confirm": "Revoke {name}? Every app signed with this certificate stops launching.",
  "identity.revoke.button": "Revoke",

  "step.pair.title": "Pair with this iPhone",
  "step.pair.summary": "Show a code, then confirm it in Settings",
  "step.pair.guide":
    "This iPhone has to trust this script before it will accept anything.\n\n" +
    "1. Tap Continue — a six-digit code appears here and stays on screen.\n" +
    "2. Open Settings › Privacy & Security › Developer Mode.\n" +
    "3. Find the pairable host below and enter the code.",
  "step.pair.loading_identity": "Loading pairing identity…",
  "step.pair.already_paired": "Found an old pairing file, removed it.",
  "step.pair.publishing": "Publishing pairing host…",
  "step.pair.published": "Pairing host published on port {port}.",
  "step.pair.waiting_device": "Waiting for device (ID: {identifier}, PIN: {pin})",
  "step.pair.device_connected": "Device connected.",
  "step.pair.running_setup": "Running pair-setup…",
  "step.pair.pin_displayed": "PIN displayed: {pin}",
  "step.pair.paired": "Paired: {deviceName} ({udid})",

  "step.install.title": "Install SideStore",
  "step.install.summary": "Sign the IPA, then install it over the device link",
  "step.install.guide":
    "The .ipa you point at is signed with your own development certificate and installed on the\n" +
    "device this phone is paired with. Nothing is downloaded for you: bring the .ipa yourself.",

  "install.noReflection":
    "The reflected address is missing, so there is nothing to reach the device at. Run the first " +
    "step again.",
  "install.notPaired": "This phone is not paired with the device yet. Run the pairing step first.",
  "install.noTeam": "No developer team is stored. Run the signing-identity step first.",
  "install.noFileManager": "This build has no file access, so the IPA cannot be read.",
  "install.noBundleId": "That IPA's Info.plist has no CFBundleIdentifier.",
  "install.ipa.title": "Path of the .ipa to install",
  "install.cancelled": "Cancelled: no IPA was given.",
  "install.ipaMissing": "There is no file at {path}.",
  "install.unpacking": "Unpacking {path}…",
  "install.unpacked": "Unpacked {identifier} {version}.",
  "install.deviceAdded": "Registered this iPhone with your team ({udid}).",
  "install.deviceKnown": "This iPhone was already registered ({udid}).",
  "install.appIdAdded": "Created the App ID {identifier}.",
  "install.appIdKnown": "The App ID {identifier} already exists.",
  "install.profile": "Took the profile “{name}” for it.",
  "install.profileWithoutDevice":
    "That profile does not list this iPhone ({udid}). The device will refuse the install unless " +
    "Apple has been told about it.",
  "install.signedBundle": "Signed {path} as {identifier}.",
  "install.signed": "Signed {bundles} bundle(s) and {libraries} dylib(s).",
  "install.connecting": "Opening the device link at {address}…",
  "install.progress": "{phase}: {percent}%",
  "install.installed": "{bundle} is installed ({files} files uploaded).",
  "install.done": "{name} {version} is on your iPhone.",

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
