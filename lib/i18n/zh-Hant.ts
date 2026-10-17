// Traditional Chinese. Typed as a partial catalog, so untranslated keys fall back to English
// instead of showing a raw key.
import type { Catalog } from "./en"

export const zhHant: Catalog = {
  "app.title": "SideInstaller",

  "tab.install": "安裝",
  "tab.tools": "工具",

  "section.advanced": "進階",
  "section.language": "語言",

  "settings.account": "帳號",
  "settings.account.empty": "還沒存 Apple ID。登入之後這台裝置會留著 session，下次直接用。",
  "settings.account.inUse": "使用中",
  "settings.account.forget": "忘掉這個 Apple ID",
  "settings.account.forgetNote": "只是把這台 iPhone 上存的 session 刪掉，你 Apple 帳號那邊不會有任何改變。",
  "settings.account.forgot": "已忘掉儲存的 Apple ID。",
  "settings.log.count": "活動日誌（{count}）",

  "button.close": "關閉",
  "button.settings": "設定",
  "button.done": "完成",
  "button.continue": "繼續 — {title}",
  "button.allDone": "所有步驟已完成",
  "button.copy": "複製",
  "button.clear": "清除",

  "progress.count": "已完成 {done} / {total} 個步驟",

  "log.empty": "尚無活動。",
  "log.busy": "還有另一個步驟正在執行。",
  "log.started": "SideInstaller（Scripting 移植版）",
  "log.stepBegin": "--- {title} ---",
  "log.stepDone": "{title}：完成",
  "log.stepFinishedIn": "{title}：耗時 {seconds} 秒",
  "log.stepFailed": "{title}：{message}",
  "log.stepBlocked": "{title}：{reason}",
  "log.skipDone": "{title}：已完成，略過",
  "log.stoppedAt": "已在「{title}」停止。",
  "log.allDone": "所有步驟已完成。",

  "state.pending": "尚未開始",
  "state.running": "執行中",
  "state.done": "完成",
  "state.failed": "失敗",
  "state.blocked": "尚未提供",
  // "state.skipped" is left untranslated on purpose: nothing sets that state yet, and it
  // keeps the English-fallback path observable (see dev/test-i18n.ts).

  "step.reflection.title": "裝置連線",
  "step.reflection.summary": "開啟本機裝置反射",
  "step.reflection.guide":
    "只有在「本機裝置反射」開啟時，通道才會傳輸流量。\n\n" +
    "1. 如果還沒安裝，請先從 App Store 安裝 LocalDevVPN。\n" +
    "2. 開啟它，然後回到這裡。\n" +
    "3. 點「繼續」——這會啟動 Scripting 的 VPN 並開啟反射。",
  "reflection.vpnWas": "VPN 原本的狀態是 {status}",
  "reflection.vpnStarted": "已啟動 VPN：{status}",
  "reflection.intentOn": "已開啟反射",
  "reflection.activeAt": "反射已於 {address} 生效",
  "reflection.waiting": "正在等待反射…（{status}）",
  "reflection.failed": "反射一直沒有生效。請確認 LocalDevVPN 正在執行。",
  "reflection.noApi": "這個版本的 Scripting 沒有 VPN API。",
  "reflection.permission": "未取得權限：{list}",

  "step.signin.title": "Apple ID",
  "step.signin.summary": "登入並取得開發者工作階段",
  "step.signin.guide":
    "你的 Apple ID 與密碼只會在這台裝置上用於取得簽署工作階段。\n" +
    "它們不會被儲存，除了 Apple 之外也不會傳送給任何人。",
  "step.signin.blocked": "正在等待登入模組。",
  "signin.email.title": "Apple ID",
  "signin.password.title": "Apple ID 密碼",
  "signin.code.title": "雙重認證碼",
  "signin.cancelled": "已取消登入。",
  "signin.reusing": "{email} 的工作階段還有效——正在向 Apple 確認…",
  "signin.staleSession": "已儲存的工作階段被拒（{message}），重新登入。",
  "signin.rejected": "Apple 拒絕了這組 Apple ID 或密碼。請確認地址與密碼後再試一次；如果確定沒錯，可能是 Apple 暫時限制登入次數，過一陣子再試。（{message}）",
  "signin.appleRefused": "Apple 的登入伺服器拒收了這次請求（HTTP 503）。這不是密碼、也不是 anisette 伺服器的問題，換伺服器沒有幫助；它會自己好，稍等一下再試一次就好。（{message}）",
  "signin.connectingAnisette": "Anisette：{server}",
  "signin.anisetteFailed": "這個 anisette 伺服器不能用：{server}",
  "signin.noAnisette": "連不上任何 anisette 伺服器。{message}",
  "signin.noProvisioning": "Apple 的 URL bag 裡沒有 provisioning 端點。",
  "signin.signingIn": "正在登入 Apple…",
  "signin.gotToken": "開發者 token 已簽發，有效期 {seconds} 秒。",
  "signin.verified": "Apple 已接受這個 token（{teams} 個團隊）。",
  "signin.noTeams": "token 可用，但這個帳號沒有團隊——請開一次 Xcode，或先同意免費開發者協議。",
  "signin.saved": "工作階段已儲存，下次執行會重複使用。",

  "step.identity.title": "簽署憑證",
  "step.identity.summary": "取得（或重用）簽署 App 用的憑證",
  "step.identity.guide":
    "Apple 用開發憑證簽署 App，而這張憑證屬於一把只有這台裝置持有的私鑰。\n\n" +
    "這把金鑰每個 Apple ID 只產一次並一直沿用——弄丟它等於浪費免費帳號兩張憑證名額中的一張。\n" +
    "所以只要 Apple 已經發過這把金鑰的憑證就直接重用，真的沒有時才會要求新的一張。",
  "identity.noAccount": "請先登入——這一步會沿用 Apple 給你的工作階段。",
  "identity.noSession": "{email} 沒有可用的工作階段。請重新執行 Apple ID 那一步。",
  "identity.noTeams": "這個帳號沒有團隊。請先開一次 Xcode 或同意免費開發者協議，再執行一次。",
  "identity.team": "團隊：{name}（{teamId}）",
  "identity.team.title": "要用哪個團隊來簽署？",
  "identity.team.message": "這個 Apple ID 屬於多個團隊。",
  "identity.teamCancelled": "沒有選擇團隊，因此也沒有要求憑證。",
  "identity.keyCreated": "{email} 沒有存過簽署金鑰，已產生一把。從現在起 Apple 的憑證都是發給這把金鑰，它不會再被換掉。",
  "identity.keyReused": "使用 {email} 已經存下來的簽署金鑰。",
  "identity.certificateReused": "Apple 已經有這把金鑰的憑證——重用 {name}。沒有耗掉任何名額。",
  "identity.certificateIssued": "Apple 發了一張新憑證：{name}。",
  "identity.revoke.title": "要撤銷一張憑證嗎？",
  "identity.revoke.message": "這個帳號已經達到憑證上限，Apple 在撤銷一張舊憑證之前不會再發。撤銷會讓所有用它簽過的 App 無法開啟——包括這個專案從未簽過的 App。",
  "identity.revoke.confirm": "確定要撤銷 {name}？所有用這張憑證簽過的 App 都會無法開啟。",
  "identity.revoke.button": "撤銷",

  "step.pair.title": "與這台 iPhone 配對",
  "step.pair.summary": "驗證碼會出現在動態島，再在「設定」中確認",
  "step.pair.guide":
    "這台 iPhone 必須先信任這個腳本，才會接受任何操作。\n\n" +
    "1. 點「繼續」——六位數驗證碼會出現在動態島（鎖定畫面也有）。\n" +
    "2. 打開「設定」›「隱私權與安全性」›「開發者模式」。\n" +
    "3. 找到下方的可配對主機並輸入驗證碼。",
  "step.pair.cardSteps":
    "打開「設定」›「隱私權與安全性」›「開發者模式」。\n" +
    "點「與 SideInstaller 配對」。\n" +
    "如果它要密碼，輸入這台 iPhone 的密碼。\n" +
    "把這裡（或動態島上）顯示的六位數密碼輸入「設定」的提示中。",
  "step.pair.loading_identity": "正在載入配對身分…",
  "step.pair.already_paired": "發現舊的配對檔案，已清除。",
  "step.pair.publishing": "正在發布配對主機…",
  "step.pair.published": "配對主機已在 port {port} 上發布。",
  "step.pair.browsing": "正在確認這則廣播是否真的能被搜尋到…",
  "step.pair.browseFound": "這則廣播有回應（同一台自己去搜尋也找得到）。",
  "step.pair.browseMissing":
    "同一台自己去搜尋時沒有任何回應，所以「設定」裡現在還找不到這台主機。可能是廣播沒真的發布出去，" +
    "或 Scripting 沒有「本地網路」權限（設定 › Scripting › 本地網路）。",
  "step.pair.keepAlive": "已請系統在你去「設定」時保持腳本繼續執行。",
  "step.pair.keepAliveMissing":
    "這個版本沒有背景保持執行，你去「設定」時 App 可能被系統暫停。",
  "step.pair.keepAliveFailed": "無法在背景保持腳本執行（{reason}）。",
  "step.pair.waiting_device": "等待裝置連線（識別碼：{identifier}，驗證碼：{pin}）",
  "step.pair.device_connected": "裝置已連線。",
  "step.pair.running_setup": "正在執行配對…",
  "step.pair.pin_displayed": "顯示驗證碼：{pin}",
  "step.pair.paired": "已配對：{deviceName}（{udid}）",
  "step.pair.cancelled": "已取消配對。",
  "step.pair.fileWriteFailed": "寫不出配對檔：{reason}",

  "activity.pair.title": "配對驗證碼",
  "activity.pair.enter": "現在輸入這組驗證碼",
  "activity.pair.where": "設定 › 隱私權與安全性 › 開發者模式",
  "activity.pair.alert.title": "配對驗證碼",
  "activity.pair.alert.body": "在「設定」的提示中輸入這組數字。",
  "activity.pair.paired": "已配對",
  "activity.pair.return": "點一下回到 SideInstaller。",
  "activity.pair.failed": "配對未完成",
  "activity.pair.retry": "詳見 App 的日誌。",
  "activity.pair.disabled":
    "這個 App 的「即時動態」是關閉的，所以驗證碼只在這份日誌裡。請到「設定」›「Scripting」›「即時動態」打開。",
  "activity.pair.notForeground":
    "App 已經在背景時就來不及升起卡片了，所以驗證碼只在這份日誌裡。請再跑一次這個步驟，等動態島出現驗證碼後再去「設定」。",
  "activity.pair.refused": "系統拒絕了這張卡片（{message}），所以驗證碼只在這份日誌裡。",

  "step.install.title": "安裝 SideStore",
  "step.install.summary": "把 IPA 簽好，再從裝置連線裝上去",
  "step.install.guide":
    "目前固定下載 SideStore 的最新版，用你自己的開發憑證簽好，再安裝到這台手機已配對的裝置上。\n" +
    "要換別的 .ipa，改 `Storage` 的 `install.ipaURL` 即可。",

  "install.noReflection": "反射沒有回復，所以連不到裝置。請重新啟動 VPN（或重跑第一個步驟）再試一次。",
  "install.reflectionGone": "反射已經不是 active 了（{status}，先前是 {address}）。連裝置之前先把它重新拉起來。",
  "install.notPaired": "這台手機還沒跟裝置配對。請先跑配對步驟。",
  "install.noTeam": "沒有存下開發團隊。請先跑簽名身分步驟。",
  "install.noFileManager": "這個建置沒有檔案權限，讀不到 IPA。",
  "install.noBundleId": "那個 IPA 的 Info.plist 沒有 CFBundleIdentifier。",
  "install.ipaMissing": "{path} 沒有這個檔案。",
  "install.downloading": "正在下載 {url}…",
  "install.downloaded": "已下載 {megabytes} MB 到 {path}。",
  "install.downloadFailed": "下載失敗，HTTP {status}。",
  "install.downloadedEmpty": "下載回來的檔案是空的。",
  "install.unpacking": "正在解開 {path}…",
  "install.unpacked": "已解開 {identifier} {version}。",
  "install.deviceAdded": "已把這台 iPhone 註冊到你的團隊（{udid}）。",
  "install.deviceKnown": "這台 iPhone 已經註冊過了（{udid}）。",
  "install.appIdAdded": "已建立 App ID {identifier}。",
  "install.appIdKnown": "App ID {identifier} 已經存在。",
  "install.appGroup": "已註冊 App Group {identifier}。",
  "install.appGroupAssigned": "已把它指定給 {appId}，描述檔才會授予。",
  "install.appGroupNotGranted":
    "描述檔回來時沒有 App Group {identifier}（它授予的是：{granted}），資料放在 group 裡的 app 會開不起來。",
  "install.profile": "已取得它的描述檔「{name}」。",
  "install.entitlementsAgree": "簽名宣稱的 entitlements 與描述檔授予的完全一致。",
  "install.certificateChain": "以團隊「{team}」簽名，並帶上描述檔鏈裡的 {count} 張額外憑證。",
  "install.entitlementsDiffer": "簽名宣稱了 {count} 項描述檔沒授予的東西——裝置就是因此拒收簽名（0xe8008016）。",
  "install.profileWithoutDevice":
    "那個描述檔沒有列出這台 iPhone（{udid}）。Apple 不知道這台裝置之前，裝置會拒絕安裝。",
  "install.signedBundle": "已簽署 {path}（識別碼 {identifier}）。",
  "install.signed": "已簽署 {bundles} 個 bundle、{libraries} 支 dylib。",
  "install.connecting": "正在開啟裝置連線（{address}）…",
  "install.progress": "{phase}：{percent}%",
  "install.installed": "{bundle} 已安裝（上傳 {files} 個檔案）。",
  "install.pairingNoTarget": "配對表裡沒有 {app} 讀的檔名，所以沒有寫入任何檔案。",
  "install.pairingMissing": "沒有配對檔可寫。請先跑配對步驟。",
  "install.pairingWriting": "把 {app} 的配對檔寫到 /Documents/{path}…",
  "install.pairingWritten": "{app} 讀回了配對檔：已驗證 {bytes} bytes。",
  "install.pairingFailed": "寫不進 {app} 的配對檔：{reason}",
  "install.pairingSettings":
    "已把 {app} 指向它的 {protocol} 配對檔（{files} 個新格式檔）並寫入 /{preferences}。",
  "install.pairingSettingsNote":
    "{app} 是在安裝時讀這些設定的，所以已經跑過的要在重裝之後、或重開機之後才會拿到。",
  "install.pairingLockdownIncomplete":
    "lockdown 記錄缺 {keys}，所以只交了 RPPairing 那一份。",
  "install.pairingNewerFormatFailed":
    "沒能把配對檔用新格式交給 {app}：{reason}",
  "install.accountWritten":
    "已把簽名憑證交給 {app}：/Documents/{path}（{bytes} bytes）。它會在首次開啟時匯入並刪掉那個檔。",
  "install.accountFailed":
    "沒能把簽名憑證交給 {app}：{reason} 它已經裝好、可以用，但首次登入時會要求重新簽自己。",
  "install.accountNoIdentity":
    "沒有存下已 provision 的 anisette 身分，所以沒有把憑證交給 {app}。",
  "install.accountPromptingImporter":
    "這顆 {app} 在匯入 Account.sideconf 前會先要檔案密碼，而且只吃它自己的加密格式，所以不交接憑證——它首次登入時會自己提議重新簽名。",
  "install.done": "{name} {version} 已經在你手機上了。",
  "install.trust":
    "開啟前要先信任：設定 › 一般 › VPN 與裝置管理 › 你的 Apple ID › 信任，再從主畫面開 {name}。",

  "tools.planned": "尚未移植",
  "tool.pairing": "配對",
  "tool.certificates": "憑證",
  "tool.entitlements": "Entitlements",

  "pairing.file": "配對檔",
  "pairing.fileReady": "配對檔已就緒",
  "pairing.fileNone": "沒有配對檔",
  "pairing.generate": "產生配對檔",
  "pairing.regenerate": "重新產生",
  "pairing.generating": "配對中…",
  "pairing.export": "匯出配對檔",
  "pairing.ready": "配對檔已就緒，可以匯出給會讀它的 app。",
  "pairing.error.title": "出了點問題",

  "pill.tunnelOn": "通道已連線",
  "pill.tunnelOff": "通道未連線",

  "channel.stable": "穩定版",
  "channel.nightly": "Nightly",
  "build.askApi": "那個 release 上沒有 {name}，改問 GitHub 這個資產現在叫什麼。",
  "build.scanReleases": "那個 release 沒有 {name} 的 IPA，改翻 {repo} 其他的 release。",
  "build.fromOtherRelease": "{name} 沒有出在 {channel} 的 release 上，改從 {tag} 拿 {asset}。",
  "build.fromMirror": "{repo} 目前不在 GitHub 上，改從 {mirror} 的副本拿它最後一顆 {channel} 版本。",
  "build.listed": "版本：{name} 除了最新版以外，還有 {stable} 個穩定版與 {nightly} 個 pre-release。",
  "build.listFailed": "列不出 {name} 的 release：{message}",
  "build.noBuild": "沒有 {name} 可以裝：{channel} 的 release 上沒有，{repo} 其他 release 也沒找到。",
  "build.mirrorReplaced": "{url} 上的 {asset} 不是這個專案接受的那個檔案（SHA-256 {sha256}），所以沒有安裝。",

  "install.channel": "發行通道",
  "install.version.title": "{name} 版本",
  "install.version.latest": "最新版",
  "install.version.latestWith": "最新版（{version}）",
  "install.version.failed": "載不到其他版本：{message}",
  "install.version.retry": "重試",
  "install.cta": "安裝 {name}",
  "install.running": "安裝中",
  "install.finished": "已安裝",
  "install.stepOf": "第 {index} 步／共 {total} 步",
  "install.guide.title": "這一步在做什麼",

  "language.system": "系統（{name}）",
  "language.name.en": "English",
  "language.name.zh-Hant": "繁體中文",
  "language.name.zh-Hans": "简体中文",
}
