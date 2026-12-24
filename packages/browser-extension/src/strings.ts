/**
 * The extension's copy in English and Chinese. The pages and the toolbar title follow Chrome's
 * own language (Chinese for any zh-* locale, English otherwise) until the user picks one with the
 * switch on the options page or in the popup; storage.ts keeps the choice. The two dictionaries
 * are typed against each other, so a key missing from one fails the typecheck.
 */

export type UiLanguage = "en" | "zh";

/** What the user picked: a language, or "system" to follow Chrome's. */
export type LanguagePref = UiLanguage | "system";

export const UI_LANGUAGES: readonly UiLanguage[] = ["en", "zh"];

/** What the switch shows for each language, each in its own language. */
export const LANGUAGE_NAMES: Record<UiLanguage, string> = { en: "English", zh: "中文" };

/** The `lang` attribute a page takes in each language. */
export const LANGUAGE_TAGS: Record<UiLanguage, string> = { en: "en", zh: "zh-CN" };

/**
 * Chrome's UI language, the one it picks the manifest's `_locales` by, so the pages read in the
 * same language as the extension's name and description.
 */
export function deviceLanguage(): UiLanguage {
  const tag = chrome.i18n?.getUILanguage?.() ?? navigator.language;
  return tag.toLowerCase().startsWith("zh") ? "zh" : "en";
}

export function resolveLanguage(pref: LanguagePref): UiLanguage {
  return pref === "system" ? deviceLanguage() : pref;
}

const en = {
  appName: "PenguinHarness Browser",
  titleConnected: (labels: string) => `PenguinHarness Browser — connected to ${labels}`,
  titleNotConnected: "PenguinHarness Browser — not connected",
  titlePaused: "PenguinHarness Browser — paused",
  groupTitle: "Penguin",
  languageLabel: "Language",
  languageSystem: "System",
  themeLabel: "Theme",
  themeLight: "Light",
  themeDark: "Dark",
  themeSystem: "System",
  /** A switch's tooltip: what it sets, and to what. */
  choice: (setting: string, value: string) => `${setting}: ${value}`,

  pairHeading: "PenguinHarness Browser",
  pairIntro:
    "Lets the agents of a PenguinHarness server drive the Chrome tabs you hand them: the tabs they open in the Penguin group, and tabs you add with the toolbar icon. Those tabs keep your sign-ins, but agents cannot see your other tabs or your browsing history, or read and change Chrome's cookies directly.",
  pairedTitle: "Paired servers",
  pairedNone: "No server is paired yet.",
  pairedBy: (user: string) => `paired by ${user}`,
  remove: "Remove",
  removeHint:
    "Forgets the server here. Revoke it in the Web App too, under Settings › Agent access.",
  addTitle: "Add a server",
  serverUrlLabel: "Server address",
  serverUrlPlaceholder: "https://penguin.example.com",
  codeLabel: "Pairing code",
  codePlaceholder: "Paste the code from the Web App",
  connect: "Connect",
  connecting: "Connecting…",
  stepsTitle: "How to pair",
  step1: "In the PenguinHarness Web App, open the Browser panel and choose Connect your Chrome.",
  step2:
    "Copy the server address and the pairing code it shows. The code works once, for 10 minutes.",
  step3: "Paste both here and choose Connect.",
  docsLink: "Using your own Chrome",
  docsUrl: "https://penguin.ooo/docs/builtin-browser",
  updateAvailable: (version: string) =>
    `The server runs ${version}; update this extension to match.`,

  statusConnected: "Connected",
  statusConnecting: "Connecting",
  statusWaiting: "Not reachable; retrying",
  statusReplaced: "Another Chrome took over this pairing",
  statusRevoked: "Revoked in the Web App",
  statusProtocolMismatch: "This extension is too old or too new for the server; update it",
  statusDisabled: "Turned off by the server's administrator; retrying hourly",
  statusStopped: "Not connected",
  reconnect: "Reconnect",

  errorUrlEmpty: "Enter the server's address.",
  errorUrlInvalid: "That is not a web address.",
  errorUrlScheme: "The address must start with http:// or https://.",
  errorCode: "Paste the whole pairing code: 43 letters, digits, - or _.",
  errorUnreachable: (origin: string) =>
    `${origin} did not answer. Check the address, and that the server is running.`,
  errorRefused: (message: string) => `The server refused the code: ${message}`,
  errorBadResponse: "The server's answer is not a pairing. Is this a PenguinHarness server?",
  paired: (label: string) => `Paired with ${label}.`,

  popupTabs: (count: number) =>
    count === 0
      ? "No tabs handed over"
      : count === 1
        ? "1 tab handed over"
        : `${count} tabs handed over`,
  popupAdd: "Add this tab",
  popupAddTo: (label: string) => `Add this tab to ${label}`,
  popupRelease: "Release this tab",
  popupDriven: (label: string) => `${label} may drive this tab.`,
  popupReleased: "You stopped the agent on this tab. Add it again to hand it back.",
  popupAgentDriving: "The agent is using this tab; your clicks and keys are paused.",
  popupTakeControl: "Take control",
  popupUserControl: "You have control of this tab; the agent is waiting.",
  popupHandBack: "Hand back to Agent",
  popupRestricted: "Chrome does not let extensions drive this page.",
  popupPause: "Pause",
  popupResume: "Resume",
  popupPaused: "Paused: agents cannot act in any tab until you resume.",
  popupSettings: "Settings",
  popupNotPaired: "No server is paired. Open Settings to pair one.",

  /** The consent page a server's cookie import opens: who asks, what it means, Allow or Deny. */
  consentTitle: "Copy this Chrome profile's cookies?",
  consentBody: (origin: string) =>
    `${origin} asks for the cookies of this Chrome profile, to sign its built-in browser in to the same sites. They go to that server only; Chrome keeps its own.`,
  consentCaution:
    "Cookies hold your sign-ins: whoever has them can act as you on those sites. Allow only if you just started an import in PenguinHarness.",
  consentAllow: "Allow",
  consentDeny: "Deny",
  consentAllowed: "Allowed. The cookies are on their way; you can close this tab.",
  consentDenied: "Denied. Nothing was sent.",
  consentNoAccess:
    "Chrome did not give this extension access to cookies, so nothing was sent. Start the import again and allow Chrome's request to import.",
  consentGone:
    "This request is no longer open. Start the import again in PenguinHarness if you still want it.",
};

export type Strings = typeof en;

const zh: Strings = {
  appName: "PenguinHarness Browser",
  titleConnected: (labels) => `PenguinHarness Browser — 已连接 ${labels}`,
  titleNotConnected: "PenguinHarness Browser — 未连接",
  titlePaused: "PenguinHarness Browser — 已暂停",
  groupTitle: "Penguin",
  languageLabel: "界面语言",
  languageSystem: "跟随系统",
  themeLabel: "主题",
  themeLight: "浅色",
  themeDark: "深色",
  themeSystem: "跟随系统",
  choice: (setting, value) => `${setting}：${value}`,

  pairHeading: "PenguinHarness Browser",
  pairIntro:
    "让 PenguinHarness 服务器上的 Agent 操作你交给它的 Chrome 标签页：它在 Penguin 标签组里打开的，以及你用工具栏图标添加的。这些标签页沿用你的登录状态，但 Agent 看不到你的其他标签页和浏览历史，也不能直接读取或修改 Chrome 的 Cookie。",
  pairedTitle: "已配对的服务器",
  pairedNone: "还没有配对任何服务器。",
  pairedBy: (user) => `由 ${user} 配对`,
  remove: "移除",
  removeHint: "只在这里忘记该服务器。请同时在 Web App 的「设置 › Agent 权限」中撤销。",
  addTitle: "添加服务器",
  serverUrlLabel: "服务器地址",
  serverUrlPlaceholder: "https://penguin.example.com",
  codeLabel: "配对码",
  codePlaceholder: "粘贴 Web App 给出的配对码",
  connect: "连接",
  connecting: "正在连接…",
  stepsTitle: "如何配对",
  step1: "在 PenguinHarness Web App 中打开浏览器面板，选择「连接你的 Chrome」。",
  step2: "复制面板给出的服务器地址和配对码。配对码只能用一次，10 分钟内有效。",
  step3: "把两者粘贴到这里，选择「连接」。",
  docsLink: "使用你自己的 Chrome",
  docsUrl: "https://penguin.ooo/docs/builtin-browser",
  updateAvailable: (version) => `服务器版本为 ${version}，请更新本扩展。`,

  statusConnected: "已连接",
  statusConnecting: "正在连接",
  statusWaiting: "无法访问，稍后重试",
  statusReplaced: "另一个 Chrome 接管了此配对",
  statusRevoked: "已在 Web App 中撤销",
  statusProtocolMismatch: "扩展版本与服务器不匹配，请更新扩展",
  statusDisabled: "服务器管理员已关闭此功能，每小时重试一次",
  statusStopped: "未连接",
  reconnect: "重新连接",

  errorUrlEmpty: "请输入服务器地址。",
  errorUrlInvalid: "这不是一个网址。",
  errorUrlScheme: "地址必须以 http:// 或 https:// 开头。",
  errorCode: "请粘贴完整的配对码：43 个字母、数字、- 或 _。",
  errorUnreachable: (origin) => `${origin} 没有响应。请检查地址，并确认服务器正在运行。`,
  errorRefused: (message) => `服务器拒绝了配对码：${message}`,
  errorBadResponse: "服务器的回应不是配对结果。这是 PenguinHarness 服务器吗？",
  paired: (label) => `已与 ${label} 配对。`,

  popupTabs: (count) => (count === 0 ? "没有交出的标签页" : `已交出 ${count} 个标签页`),
  popupAdd: "添加此标签页",
  popupAddTo: (label) => `将此标签页交给 ${label}`,
  popupRelease: "收回此标签页",
  popupDriven: (label) => `${label} 可以操作此标签页。`,
  popupReleased: "你已停止 Agent 操作此标签页。再次添加即可交还。",
  popupAgentDriving: "Agent 正在使用此标签页，你的点击与按键暂不生效。",
  popupTakeControl: "接管",
  popupUserControl: "此标签页由你操作，Agent 正在等待。",
  popupHandBack: "交还给 Agent",
  popupRestricted: "Chrome 不允许扩展操作此页面。",
  popupPause: "暂停",
  popupResume: "继续",
  popupPaused: "已暂停：恢复之前，Agent 无法在任何标签页中操作。",
  popupSettings: "设置",
  popupNotPaired: "还没有配对服务器。打开「设置」进行配对。",

  consentTitle: "复制这个 Chrome 个人资料的 Cookie？",
  consentBody: (origin) =>
    `${origin} 请求读取这个 Chrome 个人资料的 Cookie，让它的内置浏览器登录同样的网站。Cookie 只发给这台服务器，Chrome 中的数据不变。`,
  consentCaution:
    "Cookie 保存着你的登录状态，拿到它的人可以在这些网站上以你的身份操作。只有在你刚刚从 PenguinHarness 发起导入时才选择允许。",
  consentAllow: "允许",
  consentDeny: "拒绝",
  consentAllowed: "已允许，Cookie 正在发送，可以关闭此标签页。",
  consentDenied: "已拒绝，没有发送任何内容。",
  consentNoAccess:
    "Chrome 没有授予此扩展读取 Cookie 的权限，因此没有发送任何内容。如需导入，请重新发起，并在 Chrome 询问时允许。",
  consentGone: "这次请求已经结束。如果仍要导入，请在 PenguinHarness 中重新发起。",
};

export function stringsFor(language: UiLanguage): Strings {
  return language === "zh" ? zh : en;
}
