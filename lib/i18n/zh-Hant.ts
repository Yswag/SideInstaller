// Traditional Chinese. Typed as a partial catalog, so untranslated keys fall back to English
// instead of showing a raw key.
import type { Catalog } from "./en"

export const zhHant: Catalog = {
  "app.title": "SideInstaller",

  "tab.install": "安裝",
  "tab.tools": "工具",
  "tab.about": "關於",

  "section.progress": "進度",
  "section.next": "下一步",
  "section.tools": "工具",
  "section.advanced": "進階",
  "section.log": "日誌",
  "section.language": "語言",

  "button.close": "關閉",
  "button.settings": "設定",
  "button.done": "完成",
  "button.continue": "繼續 — {title}",
  "button.allDone": "所有步驟已完成",
  "button.run": "執行：{title}",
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

  "step.pair.title": "與這台 iPhone 配對",
  "step.pair.summary": "顯示驗證碼，然後在「設定」中確認",
  "step.pair.guide":
    "這台 iPhone 必須先信任這個腳本，才會接受任何操作。\n\n" +
    "1. 點「繼續」——畫面會顯示六位數驗證碼並保持在畫面上。\n" +
    "2. 打開「設定」›「隱私權與安全性」›「開發者模式」。\n" +
    "3. 找到下方的可配對主機並輸入驗證碼。",
  "step.pair.blocked": "正在等待配對模組。",

  "step.install.title": "安裝 SideStore",
  "step.install.summary": "下載、簽署，然後安裝",
  "step.install.guide":
    "應用程式會從 SideStore 的發行版下載，用你自己的開發憑證簽署，\n" +
    "再透過裝置連線安裝。",
  "step.install.blocked": "正在等待傳輸與簽署模組。",

  "tools.planned": "尚未移植",
  "tools.note":
    "工具頁要等安裝流程整條跑通之後。這一版先做 Apple ID 登入與 SideStore 安裝。",
  "tool.sideBySide": "並存安裝",
  "tool.pairing": "配對",
  "tool.certificates": "憑證",
  "tool.entitlements": "Entitlements",
  "tool.location": "位置偽裝",
  "tool.apps": "已側載的 App",

  "about.summary": "把 SideStore 直接裝進這台 iPhone，不需要電腦。",
  "about.links": "連結",
  "about.credits": "建立在",
  "about.credits.note": "SideInstaller 由 Frizzle 開發；這是他那個 App 的 Scripting 移植版。",
  "link.source": "原始碼",
  "link.discord": "Discord",
  "link.support": "支持這個專案",
  "credit.idevice": "配對、通道與安裝本身。作者 jkcoxson，MIT。",
  "credit.isideload": "Apple ID 登入、憑證與在裝置上簽署。作者 nab138，MIT。",
  "credit.sidestore": "這個腳本幫你裝上去的側載 App。",
  "credit.livecontainer": "不用為每個 App 花掉一個 App 名額就能跑側載的應用。",

  "language.system": "系統（{name}）",
  "language.name.en": "English",
  "language.name.zh-Hant": "繁體中文",
  "language.name.zh-Hans": "简体中文",
}
