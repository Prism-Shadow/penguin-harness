/**
 * Settings search: one row per setting, in both languages, so a Chinese query finds it in the
 * English interface and the reverse. A row is found by its name in either dictionary, by its
 * synonyms (the words someone would type instead: "dark mode", "镜像", "hotkey"), by the pinyin
 * initials of its Chinese name ("zt" finds 主题), and by a query that says what to do with it
 * ("修改密码"; settings-search-words.ts reads those). A result is a place: the category, a sub-page and the row's anchor, which the
 * page scrolls to and lights.
 *
 * Project, Agent, Model and Machine settings live on their own screens; they are rows here too, and
 * choosing one opens that screen rather than a Settings page.
 *
 * The index holds only what this viewer may open: a row of a category they do not have, or one
 * whose own rule says no (the password where none can be changed), is never matched.
 */
import {
  NEW_SETTINGS,
  S,
  SETTINGS_PAGES,
  isDesktopShellWindow,
  isSettingsPage,
  newPlace,
  offersChangePassword,
  oldPageOpen,
  settingsPath,
  type PluginIconSource,
  type SettingsCategoryKey,
  type SettingsPlace,
  type SettingsViewer,
  type Strings,
  en,
  zh,
} from "@prismshadow/penguin-web/internal";
import {
  aboutOf,
  fold,
  isAbout,
  looselyAbout,
  mistyped,
  phraseHolds,
  phraseOf,
  vocabularyOf,
  type Phrase,
  type Vocabulary,
} from "./settings-search-words";
import { oldTitle, pageTitle } from "./page-title";
import { ROWS as ACCESS } from "./pages/access/search";
import { ROWS as ACCOUNT } from "./pages/account/search";
import { ROWS as APPEARANCE } from "./pages/appearance/search";
import { ROWS as CHAT } from "./pages/chat/search";
import { ROWS as GENERAL } from "./pages/general/search";
import { ROWS as KEYBOARD } from "./pages/keyboard/search";
import { ROWS as SERVER } from "./pages/server/search";
import { ROWS as STORAGE } from "./pages/storage/search";

/** Who is searching: the viewer, the categories they have, and what decides a row on its page. */
export interface SearchContext {
  viewer: SettingsViewer;
  categories: readonly SettingsCategoryKey[];
  /** The server has company mode on, so General offers it. */
  companyMode?: boolean;
  /** The macOS material lies behind the sidebar, so Appearance has its slider. */
  sidebarMaterial?: boolean;
  /** The categories contributed pages ask to join (`SettingsModel.brought`). */
  brought?: ReadonlySet<string>;
}

/** A name in both languages. */
export interface Named {
  en: string;
  zh: string;
}

export interface SearchRow {
  /** Unique; the anchor too on a category's page, unless `anchor` says otherwise. */
  id: string;
  /**
   * The page it is on: one of the eight, or the old page it was on, whose place now (and whose
   * title, as one more word for it) the table in settings-map.ts knows.
   */
  category: SettingsCategoryKey;
  /** The row's `data-settings-anchor`; null opens the page at its top. */
  anchor?: string | null;
  sub?: readonly string[];
  /** The row's name: in a dictionary, or a contribution's own two. */
  label: ((d: Strings) => string) | Named;
  /** The page it is on, where that is not the category's own: a plugin's name. */
  within?: Named;
  /** Its drawing in the results, where it is not the category's. */
  icon?: string;
  /** The plugin it belongs to, whose icon it wears. */
  plugin?: PluginIconSource;
  /** Other words for it, in either language. */
  also?: readonly string[];
  /** The row's own rule, beyond its category's. */
  when?: (c: SearchContext) => boolean;
  /** A screen outside Settings: its address. The row opens it instead. */
  outside?: string;
}

const admin = (c: SearchContext) => c.viewer.isAdmin;

/** The shortcut commands, one row each on the Keyboard page. */
const COMMANDS = [
  "palette.toggle",
  "search.open",
  "sessions.search",
  "chat.new",
  "find.open",
  "find.all",
  "approval.allow",
  "approval.deny",
  "notice.undo",
  "sidebar.toggle",
  "dock.toggleRight",
  "dock.toggleBottom",
  "dock.closeTab",
  "terminal.toggle",
  "terminal.new",
  "terminal.close",
  "editor.save",
  "settings.open",
  "appearance.reset",
] as const;

/** What else a command is called. */
const COMMAND_WORDS: Partial<Record<(typeof COMMANDS)[number], readonly string[]>> = {
  "sidebar.toggle": ["侧边栏"],
};

/** Every category, as a result that opens its page, with the other words for what is on it. */
const CATEGORY_WORDS: Partial<Record<SettingsCategoryKey, readonly string[]>> = {
  usage: ["账单", "计费", "费用", "billing", "bill"],
  conversations: [
    "存储",
    "磁盘",
    "空间",
    "清理",
    "聊天",
    "聊天记录",
    "disk",
    "space",
    "storage",
    "cleanup",
    "chat history",
  ],
  general: ["偏好", "preferences"],
  keyboard: ["键盘", "按键", "热键", "shortcuts"],
  sandbox: ["沙箱", "沙盒", "隔离", "sandbox", "bwrap", "seatbelt", "wsl", "dsh"],
  backup: ["备份", "恢复", "还原", "迁移", "导出", "export", "restore", "migrate"],
};

const OLD_CATEGORY_ROWS: readonly SearchRow[] = (
  [
    "account",
    "usage",
    "conversations",
    "general",
    "appearance",
    "notifications",
    "keyboard",
    "device",
    "users",
    "sandbox",
    "network",
    "backup",
    "plugins",
    "developer",
    "about",
  ] as const
).map((category) => ({
  id: `category-${category}`,
  category,
  anchor: null,
  label: (d: Strings) => d.settingsPage.categories[category].title,
  also: CATEGORY_WORDS[category] ?? [],
}));

/**
 * The eight pages, then every old page whose name is no page's now: someone who knows it by that
 * name finds it, and lands where its settings are.
 */
const CATEGORY_ROWS: readonly SearchRow[] = NEW_SETTINGS
  ? [
      // A page a member has under another name is a row for each of the two.
      ...SETTINGS_PAGES.flatMap((page): SearchRow[] => {
        const row = { category: page, anchor: null, also: CATEGORY_WORDS[page] ?? [] };
        const named = (isAdmin: boolean) => (d: Strings) => pageTitle(d, page, isAdmin);
        if (named(true)(en) === named(false)(en)) {
          return [{ ...row, id: `category-${page}`, label: named(true) }];
        }
        return [
          { ...row, id: `category-${page}`, label: named(true), when: admin },
          { ...row, id: `category-${page}-member`, label: named(false), when: (c) => !admin(c) },
        ];
      }),
      ...OLD_CATEGORY_ROWS.filter((row) => !isSettingsPage(row.category)).map((row) => ({
        ...row,
        ...(row.category === "backup"
          ? { when: (c: SearchContext) => c.brought?.has("backup") === true }
          : {}),
      })),
    ]
  : OLD_CATEGORY_ROWS;

/** What the system's permission to notify is looked for by. */
const PERMISSION_WORDS: readonly string[] = ["权限", "允许", "allow", "permission", "blocked"];

/** Every row but the pages' own (pages/<page>/search.ts). */
const COMMON_ROWS: readonly SearchRow[] = [
  ...CATEGORY_ROWS,
  // Account
  {
    id: "profile",
    category: "account",
    label: (d) => d.common.username,
    also: ["账号", "个人资料", "account", "profile", "user name", "login name"],
  },
  {
    id: "avatar",
    category: "account",
    label: (d) => d.profile.avatar,
    also: ["头像", "picture", "photo"],
  },
  {
    id: "nickname",
    category: "account",
    label: (d) => d.profile.displayName,
    also: ["名字", "name", "display name"],
  },
  {
    id: "password",
    category: "account",
    label: (d) => d.account.password,
    also: ["登录", "login", "sign in"],
    when: (c) => offersChangePassword(c.viewer),
  },
  {
    id: "logout",
    category: "account",
    label: (d) => d.auth.logout,
    also: ["退出", "退出登录", "登出", "注销", "sign out", "log out", "log off"],
    when: (c) => !isDesktopShellWindow(c.viewer),
  },
  // Usage & costs
  {
    id: "currency",
    category: "usage",
    label: (d) => d.models.currency,
    also: ["货币", "人民币", "美元", "价格", "CNY", "USD", "price"],
  },
  {
    // The page's row for it only leads to the app, so the result opens that: one Cost Center in all.
    id: "cost-center",
    category: "usage",
    label: (d) => d.nav.usage,
    also: ["用量", "费用", "花费", "usage", "cost", "spend", "tokens"],
    outside: "/usage",
  },
  // Conversations & storage
  {
    id: "archived",
    category: "conversations",
    label: (d) => d.settings.archivedTitle,
    also: ["归档", "历史", "archive", "history"],
  },
  {
    id: "import-trace",
    category: "conversations",
    label: (d) => d.settings.importTrace,
    also: ["trace", "导入到 Project", "导入到 Agent", "import into", "jsonl"],
  },
  // General
  {
    id: "language",
    category: "general",
    label: (d) => d.settings.language,
    also: ["中文", "英文", "英语", "English", "Chinese", "语言", "language", "locale"],
  },
  {
    id: "activity-display",
    category: "general",
    label: (d) => d.settings.activityDisplayMode,
    also: ["思考", "reasoning", "thinking"],
  },
  {
    id: "send-shortcut",
    category: "general",
    label: (d) => d.settings.sendShortcut,
    also: ["回车", "换行", "发送键", "快捷键", "enter", "return", "newline", "shortcut"],
  },
  {
    id: "tool-aliases",
    category: "general",
    label: (d) => d.settings.toolAliases,
    also: ["工具", "tools"],
  },
  {
    id: "launcher",
    category: "general",
    label: (d) => d.settings.launcher,
    also: ["悬浮球", "launcher", "floating"],
  },
  {
    id: "company-mode",
    category: "general",
    label: (d) => d.settings.companyModePersonal,
    also: ["公司", "组织", "company", "organization"],
    when: (c) => c.companyMode === true,
  },
  // Appearance
  {
    id: "theme",
    category: "appearance",
    label: (d) => d.settings.theme,
    also: ["主题", "皮肤", "theme", "skin"],
  },
  {
    id: "customize",
    category: "appearance",
    label: (d) => d.settings.customize.title,
    also: [
      ...["自定义", "主题", "颜色", "圆角", "间距", "导入主题"],
      ...["custom theme", "customize", "import theme", "colors", "corners", "spacing"],
    ],
  },
  {
    id: "color-mode",
    category: "appearance",
    label: (d) => d.settings.colorMode,
    also: [
      "深色",
      "暗色",
      "暗黑",
      "黑夜",
      "夜间",
      "浅色",
      "亮色",
      "跟随系统",
      "dark mode",
      "light mode",
      "dark theme",
      "light theme",
      "night",
    ],
  },
  {
    id: "accent",
    category: "appearance",
    label: (d) => d.settings.accent,
    also: ["颜色", "主题色", "color", "colour", "theme color"],
  },
  {
    id: "sidebar-transparency",
    category: "appearance",
    label: (d) => d.settings.sidebarClarity.title,
    also: ["侧栏", "半透明", "毛玻璃", "opacity", "translucent", "vibrancy", "material"],
    when: (c) => c.sidebarMaterial === true,
  },
  {
    id: "background",
    category: "appearance",
    label: (d) => d.settings.background.title,
    also: ["壁纸", "wallpaper", "image"],
  },
  {
    id: "text-size",
    category: "appearance",
    label: (d) => d.settings.fontSize,
    also: [
      "字号",
      "大字号",
      "小字号",
      "大字体",
      "小字体",
      "字体大小",
      "文字大小",
      "缩放",
      "放大",
      "缩小",
      "text size",
      "zoom",
    ],
  },
  {
    id: "fonts",
    category: "appearance",
    label: (d) => d.settings.fonts,
    also: ["字体", "font", "typeface"],
  },
  { id: "latin-font", category: "appearance", label: (d) => d.settings.fontLatin },
  { id: "cjk-font", category: "appearance", label: (d) => d.settings.fontCjk },
  {
    id: "code-font",
    category: "appearance",
    label: (d) => d.settings.fontMono,
    also: ["等宽", "编程字体", "monospace", "code font"],
  },
  {
    id: "terminal-theme",
    category: "appearance",
    label: (d) => d.settings.terminalTheme,
    also: ["终端", "terminal"],
  },
  {
    id: "theme-packs",
    category: "appearance",
    label: (d) => d.settings.themePacks.title,
    also: ["主题包", "theme pack"],
  },
  // Notifications
  {
    id: "notifications",
    category: "notifications",
    label: (d) => d.settings.notifications,
    also: [
      ...["提醒", "弹窗", "通知", "alert", "notify"],
      ...(NEW_SETTINGS
        ? [zh.settingsPage.permission, en.settingsPage.permission, ...PERMISSION_WORDS]
        : []),
    ],
  },
  // On the eight pages the notification's own row says what the system allows.
  ...(NEW_SETTINGS
    ? []
    : [
        {
          id: "notification-permission",
          category: "notifications" as const,
          label: (d: Strings) => d.settingsPage.permission,
          also: PERMISSION_WORDS,
        },
      ]),
  // Keyboard
  ...COMMANDS.map((id): SearchRow => ({
    id: `shortcut-${id}`,
    category: "keyboard",
    label: (d) => d.shortcuts.commands[id],
    also: ["快捷键", "hotkey", "keybinding", "shortcut", ...(COMMAND_WORDS[id] ?? [])],
  })),
  {
    id: "reset-shortcuts",
    category: "keyboard",
    label: (d) => d.shortcuts.resetAll,
    also: ["快捷键", "恢复", "默认", "重置", "restore", "default", "reset", "hotkey"],
  },
  // This device
  {
    id: "tray-icon",
    category: "device",
    label: (d) => d.settings.trayIcon,
    also: ["托盘", "菜单栏", "tray", "menu bar"],
  },
  {
    id: "cli",
    category: "device",
    label: (d) => d.settingsPage.cli,
    also: ["penguin", "命令行", "cli", "command line", "terminal"],
    // Installing it is a host command, an administrator's.
    when: admin,
  },
  // Users & organization
  {
    id: "users",
    category: "users",
    label: (d) => d.admin.users,
    also: [
      "用户",
      "账号",
      "成员",
      "管理员",
      "新增用户",
      "创建用户",
      "users",
      "accounts",
      "members",
      "administrators",
      "add user",
      "create user",
    ],
    when: admin,
  },
  {
    id: "company",
    category: "users",
    label: (d) => d.settings.companyModeServer,
    also: ["公司", "组织", "company"],
    when: admin,
  },
  // Network & limits
  {
    id: "proxy-address",
    category: "network",
    label: (d) => d.settings.proxyAddress,
    also: ["代理", "proxy", "proxies", "http_proxy", "vpn", "网络"],
    when: admin,
  },
  {
    id: "proxy-app",
    category: "network",
    label: (d) => d.settings.proxyForApp,
    also: ["代理", "proxy", "proxies"],
    when: admin,
  },
  {
    id: "proxy-agent",
    category: "network",
    label: (d) => d.settings.proxyForAgent,
    also: ["代理", "proxy", "proxies"],
    when: admin,
  },
  {
    id: "proxy-probe",
    category: "network",
    label: (d) => d.settings.proxyProbe,
    also: ["测速", "连通", "latency", "ping"],
    when: admin,
  },
  {
    id: "uploads",
    category: "network",
    label: (d) => d.settings.uploadLimitsTitle,
    also: ["附件", "上传", "attachment", "upload", "MB"],
    when: admin,
  },
  {
    id: "upload-max",
    category: "network",
    label: (d) => d.settings.attachmentMaxMb,
    also: ["附件", "上传", "大小", "attachment", "upload", "MB"],
    when: admin,
  },
  {
    id: "upload-total",
    category: "network",
    label: (d) => d.settings.attachmentTotalMb,
    also: ["附件", "上传", "attachment", "upload", "MB"],
    when: admin,
  },
  {
    id: "limits",
    category: "network",
    label: (d) => d.settings.resourceLimits.title,
    also: ["终端", "浏览器", "terminal", "browser", "limit"],
    when: admin,
  },
  {
    id: "limit-terminals",
    category: "network",
    label: (d) => d.settings.resourceLimits.terminalMaxOpen,
    also: ["终端数", "terminals", "limit"],
    when: admin,
  },
  {
    id: "limit-browsers",
    category: "network",
    label: (d) => d.settings.resourceLimits.browserMaxOpen,
    also: ["浏览器", "browsers", "tabs", "limit"],
    when: admin,
  },
  // Plugins
  {
    id: "plugin-sources",
    category: "plugins",
    sub: ["sources"],
    label: (d) => d.settings.pluginsTitle,
    also: ["npm", "registry", "镜像", "mirror", "源"],
    when: admin,
  },
  {
    id: "module-requests",
    category: "plugins",
    sub: ["requests"],
    label: (d) => d.settings.moduleRequests.title,
    also: ["请求", "批准", "approve", "requests"],
    when: admin,
  },
  // Developer
  {
    id: "agent-api",
    category: "developer",
    label: (d) => d.settings.agentApiToggle,
    also: ["API", "API key", "密钥", "token", "接口"],
    when: admin,
  },
  {
    id: "version-engine",
    category: "developer",
    label: (d) => d.settings.versionEngine.label,
    also: ["git", "gitoxide", "引擎", "历史版本", "engine", "version history", "Agent State"],
    when: admin,
  },
  // About
  {
    id: "version",
    category: "about",
    label: (d) => d.appInfo.current,
    also: ["版本", "版本号", "version"],
  },
  {
    id: "updates",
    category: "about",
    label: (d) => d.settingsPage.updates,
    also: ["更新", "升级", "update", "upgrade"],
  },
  {
    id: "links",
    category: "about",
    label: (d) => d.appInfo.homepage,
    also: ["GitHub", "官网", "文档", "website", "docs", "source code"],
  },
  {
    id: "release-notes",
    category: "about",
    label: (d) => d.appInfo.releaseNotes,
    also: ["更新日志", "版本说明", "release notes", "changelog", "what's new"],
  },
  {
    id: "licenses",
    category: "about",
    label: (d) => d.appInfo.credits,
    also: ["许可", "版权", "license", "credits"],
  },
  // Elsewhere: their own screens.
  {
    id: "project-settings",
    category: "general",
    label: (d) => d.project.settingsTitle,
    also: [
      "项目",
      "project",
      "成员",
      "默认模型",
      "安全策略",
      "审批",
      "权限",
      "approval",
      "permission",
    ],
    outside: "?projectSettings=general",
  },
  {
    id: "agent-settings",
    category: "general",
    label: (d) => d.nav.agents,
    also: ["Agent 设置", "系统提示词", "prompt", "tools", "MCP", "memory"],
    outside: "/agents",
  },
  {
    id: "models",
    category: "general",
    label: (d) => d.models.title,
    also: [
      "模型",
      "语言模型",
      "大模型",
      "model",
      "language model",
      "LLM",
      "provider",
      "API key",
      "密钥",
    ],
    outside: "/models",
  },
  {
    id: "machines",
    category: "general",
    label: (d) => d.machines.pageTitle,
    also: ["机器", "machine", "ssh", "server"],
    outside: "/machines",
    when: admin,
  },
];

const PAGE_ROWS: readonly SearchRow[] = NEW_SETTINGS
  ? [APPEARANCE, CHAT, KEYBOARD, ACCOUNT, ACCESS, STORAGE, SERVER, GENERAL].flat()
  : [];

/** The app's own rows; a page's row with the id of a common one is that row, said better. */
export const SEARCH_ROWS: readonly SearchRow[] = [
  ...COMMON_ROWS.map((row) => PAGE_ROWS.find((own) => own.id === row.id) ?? row),
  ...PAGE_ROWS.filter((own) => !COMMON_ROWS.some((row) => row.id === own.id)),
];

// ---------------------------------------------------------------------------------------------
// Matching

/** The letters each pinyin initial starts at, in the pinyin collation's order (no i, u, v). */
const PINYIN_BOUNDS = "阿八嚓哒妸发旮哈讥咔垃妈拏噢妑七呥仨他屲夕丫帀";
const PINYIN_LETTERS = "abcdefghjklmnopqrstwxyz";
let collator: Intl.Collator | null = null;

/** A Han character's pinyin initial ("主" → "z"); any other character lower-cased, unchanged. */
export function pinyinInitial(ch: string): string {
  if (!/[一-鿿]/.test(ch)) return ch.toLowerCase();
  collator ??= new Intl.Collator("zh-Hans-CN-u-co-pinyin");
  for (let i = PINYIN_BOUNDS.length - 1; i >= 0; i--) {
    if (collator.compare(ch, PINYIN_BOUNDS[i]!) >= 0) return PINYIN_LETTERS[i]!;
  }
  return ch;
}

/** The initials of a Chinese name's Han characters: "公司模式" → "gsms". */
export function pinyinInitials(text: string): string {
  return [...text]
    .filter((ch) => /[一-鿿]/.test(ch))
    .map(pinyinInitial)
    .join("");
}

export interface SearchResult {
  row: SearchRow;
  /** The row's name in the interface's language. */
  label: string;
  /** Its category's name, or "opens its own page" for a screen outside Settings; a category has none. */
  where?: string;
  /** The address choosing it opens. */
  to: string;
}

/** The row's name in both languages. */
function namesOf(row: SearchRow): Named {
  return typeof row.label === "function" ? { en: row.label(en), zh: row.label(zh) } : row.label;
}

/** The titles of the page a row is on, and of the one it was on, in both languages. */
function pageNames(row: SearchRow, isAdmin: boolean): string[] {
  const place = placeOf(row);
  const now = "outside" in place ? [] : [zh, en].map((d) => pageTitle(d, place.category, isAdmin));
  const before = [zh, en].map((d) => oldTitle(d, row.category)).filter((t) => t !== null);
  return [...now, ...before];
}

const vocabularies = { admin: new WeakMap(), member: new WeakMap() } as Record<
  "admin" | "member",
  WeakMap<SearchRow, Vocabulary>
>;
/** The row's words in both languages, and those of the page it is on, as this viewer has it. */
function wordsOf(row: SearchRow, isAdmin: boolean): Vocabulary {
  const known = vocabularies[isAdmin ? "admin" : "member"];
  let words = known.get(row);
  if (words === undefined) {
    const { zh: name, en: english } = namesOf(row);
    const pages = pageNames(row, isAdmin);
    const place = row.within ? [row.within.zh, row.within.en, ...pages] : pages;
    words = vocabularyOf(
      [name, english, ...(row.also ?? [])],
      row.outside === undefined ? place : [],
    );
    known.set(row, words);
  }
  return words;
}

/** How well `query`, as it is written, names a row; 0 for not at all. */
function scoreOf(row: SearchRow, query: string, isAdmin: boolean): number {
  const [name, english, ...also] = wordsOf(row, isAdmin).phrases;
  const names = [name!, english!];
  const whole = (phrase: Phrase) => phrase.join("");
  const holds = (phrase: Phrase) => phraseHolds(phrase, query);
  if (names.some((n) => whole(n) === query)) return 100;
  if (also.some((w) => whole(w) === query)) return 90;
  if (names.some((n) => whole(n).startsWith(query))) return 80;
  if (names.some(holds)) return 60;
  if (also.some(holds)) return 40;
  if (/^[a-z]+$/.test(query) && pinyinInitials(namesOf(row).zh).startsWith(query)) return 30;
  // The page it is on: a plugin's settings by the plugin's name, a category's by the category's.
  if (row.within !== undefined) {
    return [row.within.zh, row.within.en].map(phraseOf).some(holds) ? 20 : 0;
  }
  if (row.outside === undefined && pageNames(row, isAdmin).map(phraseOf).some(holds)) return 10;
  return 0;
}

/** The ways to read a query, the plainest first (settings-search-words.ts). */
function readingsOf(query: string, isAdmin: boolean): readonly ((row: SearchRow) => number)[] {
  const about = aboutOf(query);
  const joined = about.join("");
  return [
    (row) => scoreOf(row, fold(query), isAdmin),
    (row) =>
      joined === ""
        ? 0
        : scoreOf(row, joined, isAdmin) || (isAbout(wordsOf(row, isAdmin), about) ? 5 : 0),
    (row) => looselyAbout(wordsOf(row, isAdmin), about),
    (row) => (mistyped(wordsOf(row, isAdmin), about, pinyinInitials) ? 1 : 0),
  ];
}

/**
 * The rows `query` names that this viewer may open, best first (a row's order in the index breaks
 * ties, so a category's rows stay together). An empty query names none.
 */
export function searchSettings(
  query: string,
  context: SearchContext,
  rows: readonly SearchRow[] = SEARCH_ROWS,
  /** Where a screen outside Settings is opened from: the page Settings was opened on. */
  returnPath = "/",
): SearchResult[] {
  if (fold(query) === "") return [];
  const lang = S === en ? "en" : "zh";
  const open = rows.filter((row) => opens(row, context) && (row.when?.(context) ?? true));
  let found: { row: SearchRow; index: number; score: number }[] = [];
  for (const score of readingsOf(query, context.viewer.isAdmin)) {
    found = open
      .map((row, index) => ({ row, index, score: score(row) }))
      .filter((hit) => hit.score > 0);
    if (found.length > 0) break;
  }
  return withoutOldNames(found)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ row }) => {
      const label = namesOf(row)[lang];
      const where = whereOf(row, lang, context.viewer.isAdmin);
      return { row, label, to: addressOf(row, returnPath), ...(where === label ? {} : { where }) };
    });
}

/**
 * An old page's name is for who still looks for it: where the page that has its settings now is
 * found too, that one says it all.
 */
function withoutOldNames<T extends { row: SearchRow }>(found: T[]): T[] {
  if (!NEW_SETTINGS) return found;
  const pages = new Set(
    found
      .filter(({ row }) => isPageRow(row) && isSettingsPage(row.category))
      .map((hit) => hit.row.category),
  );
  return found.filter(({ row }) => {
    if (!isPageRow(row) || isSettingsPage(row.category)) return true;
    const place = placeOf(row);
    return "outside" in place || !pages.has(place.category);
  });
}

/** Whether a row is a page of Settings itself, by its present or its old name. */
const isPageRow = (row: SearchRow): boolean => row.id.startsWith("category-");

/** The icon of the page a row is on, by its registry name (settings-kit.tsx). */
export function iconOf(row: SearchRow): string {
  if (row.outside !== undefined) return "appWindow";
  const place = placeOf(row);
  return row.icon ?? ("outside" in place ? row.category : place.category);
}

/** Whether this viewer has the page a row is on. */
function opens(row: SearchRow, { viewer, categories }: SearchContext): boolean {
  if (row.outside !== undefined) return true;
  if (!NEW_SETTINGS) return categories.includes(row.category);
  if (!oldPageOpen(row.category, viewer)) return false;
  const place = placeOf(row);
  // A plugin's own page is in no list of pages: whoever its row is for may open it.
  return "outside" in place || place.category === "plugins" || categories.includes(place.category);
}

/** Where the row is, as the result's second line says it. */
function whereOf(row: SearchRow, lang: keyof Named, isAdmin: boolean): string {
  const place = placeOf(row);
  if (row.outside !== undefined || "outside" in place) return S.settingsPage.opensElsewhere;
  const category = pageTitle(S, place.category, isAdmin);
  // A plugin's setting that stands on a page of the app is on no page named after the plugin.
  return row.within === undefined || place.sub === undefined
    ? category
    : `${category} › ${row.within[lang]}`;
}

function addressOf(row: SearchRow, returnPath: string): string {
  if (row.outside !== undefined) {
    return row.outside.startsWith("?")
      ? `${returnPath.split(/[?#]/)[0]}${row.outside}`
      : row.outside;
  }
  return settingsPath(targetOf(row));
}

/** The row's address as it is written in the index. */
function targetOf(row: SearchRow) {
  const anchor = row.anchor === undefined && row.sub === undefined ? row.id : row.anchor;
  return {
    category: row.category,
    ...(row.sub !== undefined ? { sub: row.sub } : {}),
    ...(typeof anchor === "string" ? { anchor } : {}),
  };
}

/** Where the row is now. */
function placeOf(row: SearchRow): SettingsPlace {
  return NEW_SETTINGS ? newPlace(targetOf(row)) : targetOf(row);
}
