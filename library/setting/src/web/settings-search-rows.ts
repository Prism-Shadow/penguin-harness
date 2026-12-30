/**
 * What the Settings search finds of the app's own: one row per setting, with its name in both
 * languages and the other words someone would type for it. Rows for what is installed come from
 * settings-search-index.ts. A row says the page it is on, or the old page it was on: the table in
 * settings-map.ts knows its place now, and the old page's name is one more word for it.
 */
import {
  SETTINGS_PAGES,
  en,
  isDesktopShellWindow,
  isSettingsPage,
  offersChangePassword,
  zh,
  type PluginIconSource,
  type SettingsCategoryKey,
  type SettingsPageKey,
  type SettingsViewer,
  type Strings,
} from "@prismshadow/penguin-web/internal";
import { pageTitle } from "./page-title";
import * as access from "./pages/access/strings";
import { TEXTS as ACCOUNT } from "./pages/account/strings";
import * as chat from "./pages/chat/strings";
import { TEXTS as SERVER } from "./pages/server/strings";

/** Who is searching: the viewer, the pages they have, and what decides a row on its page. */
export interface SearchContext {
  viewer: SettingsViewer;
  categories: readonly SettingsPageKey[];
  /** The server has company mode on. */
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
/** Several words in one string, a bar between two. */
const words = (list: string) => (list === "" ? [] : list.split("|"));

/** The rows of one page: each its id, its name, and the other words for it. */
const on = (
  category: SettingsCategoryKey,
  rows: readonly (readonly [
    id: string,
    label: SearchRow["label"],
    also?: string,
    more?: Partial<SearchRow>,
  ])[],
  when?: SearchRow["when"],
): SearchRow[] =>
  rows.map(([id, label, also = "", more]) => ({
    id,
    category,
    label,
    also: words(also),
    ...(when && { when }),
    ...more,
  }));

const texts = <T>(both: { zh: T; en: T }, pick: (t: T) => string): Named => ({
  zh: pick(both.zh),
  en: pick(both.en),
});

/** Other words for a page, by its name now or before. */
const PAGE_WORDS: Partial<Record<SettingsCategoryKey, string>> = {
  usage: "账单|计费|费用|billing|bill",
  conversations: "存储|磁盘|空间|清理|聊天|聊天记录|disk|space|storage|cleanup|chat history",
  general: "偏好|preferences",
  keyboard: "键盘|按键|热键|shortcuts",
  sandbox: "沙箱|沙盒|隔离|sandbox|bwrap|seatbelt|wsl|dsh",
  backup: "备份|恢复|还原|迁移|导出|export|restore|migrate",
};

const pageRow = (
  category: SettingsCategoryKey,
  label: (d: Strings) => string,
  more?: Partial<SearchRow>,
): SearchRow => ({
  id: `category-${category}`,
  category,
  anchor: null,
  label,
  also: words(PAGE_WORDS[category] ?? ""),
  ...more,
});

const OLD_PAGES = [
  "usage",
  "conversations",
  "notifications",
  "device",
  "users",
  "sandbox",
  "network",
  "backup",
  "plugins",
  "developer",
  "about",
] as const;

/** The eight pages, then the old ones by the names someone may still know them by. */
const PAGE_ROWS: readonly SearchRow[] = [
  ...SETTINGS_PAGES.flatMap((page): SearchRow[] => {
    const named = (isAdmin: boolean) => (d: Strings) => pageTitle(d, page, isAdmin);
    if (named(true)(en) === named(false)(en)) return [pageRow(page, named(true))];
    // A page a member has under another name is a row for each of the two.
    return [
      pageRow(page, named(true), { when: admin }),
      pageRow(page, named(false), { id: `category-${page}-member`, when: (c) => !admin(c) }),
    ];
  }),
  ...OLD_PAGES.map((page) =>
    pageRow(
      page,
      (d) => d.settingsPage.categories[page].title,
      page === "backup" ? { when: (c) => c.brought?.has("backup") === true } : {},
    ),
  ),
];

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

const PROXY = "代理|proxy|proxies";
const PROXY_USE = `${PROXY}|直连|direct`;
const COMPANY = "公司|组织|company|organization";

/** In the order that decides between two results as good as each other. */
export const SEARCH_ROWS: readonly SearchRow[] = [
  ...PAGE_ROWS,
  ...on("account", [
    ["profile", (d) => d.common.username, "账号|个人资料|account|profile|user name|login name"],
    ["avatar", (d) => d.profile.avatar, "头像|picture|photo"],
    ["nickname", (d) => d.profile.displayName, "名字|name|display name"],
    [
      "password",
      (d) => d.account.password,
      "登录|login|sign in",
      { when: (c) => offersChangePassword(c.viewer) },
    ],
    [
      "logout",
      (d) => d.auth.logout,
      "退出|退出登录|登出|注销|sign out|log out|log off",
      { when: (c) => !isDesktopShellWindow(c.viewer) },
    ],
  ]),
  ...on("usage", [
    ["currency", (d) => d.models.currency, "货币|人民币|美元|价格|CNY|USD|price"],
    [
      "cost-center",
      (d) => d.nav.usage,
      "用量|费用|花费|usage|cost|spend|tokens",
      { outside: "/usage" },
    ],
  ]),
  ...on("conversations", [
    ["archived", (d) => d.settings.archivedTitle, "归档|历史|archive|history"],
    [
      "import-trace",
      (d) => d.settings.importTrace,
      "trace|导入到 Project|导入到 Agent|import into|jsonl",
    ],
  ]),
  ...on("general", [
    ["language", (d) => d.settings.language, "中文|英文|英语|English|Chinese|语言|language|locale"],
    [
      "activity-display",
      texts(chat, (t) => t.process),
      // Its name before, and the three choices.
      "思考显示方式|Reasoning display|思考|reasoning|thinking|紧凑|标准|展开|compact|standard|expanded|steps|步骤|工具调用",
    ],
    [
      "send-shortcut",
      (d) => d.settings.sendShortcut,
      "回车|换行|发送键|快捷键|enter|return|newline|shortcut",
    ],
    ["tool-aliases", (d) => d.settings.toolAliases, "工具|短工具名|tools"],
    ["launcher", (d) => d.settings.launcher, "悬浮球|launcher|floating"],
  ]),
  ...on("account", [
    [
      "company-mode",
      {
        zh: `公司模式：${ACCOUNT.zh.company.mine}`,
        en: `Company mode: ${ACCOUNT.en.company.mine}`,
      },
      COMPANY,
      { when: (c) => c.companyMode === true },
    ],
  ]),
  ...on("appearance", [
    ["theme", (d) => d.settings.theme, "主题|皮肤|theme|skin"],
    [
      "customize",
      (d) => d.settings.customize.title,
      "自定义|主题|颜色|圆角|间距|导入主题|custom theme|customize|import theme|colors|corners|spacing",
    ],
    [
      "color-mode",
      (d) => d.settings.colorMode,
      "深色|暗色|暗黑|黑夜|夜间|浅色|亮色|跟随系统|dark mode|light mode|dark theme|light theme|night",
    ],
    ["accent", (d) => d.settings.accent, "颜色|主题色|color|colour|theme color"],
    [
      "sidebar-transparency",
      (d) => d.settings.sidebarClarity.title,
      "侧栏|半透明|毛玻璃|opacity|translucent|vibrancy|material",
      { when: (c) => c.sidebarMaterial === true },
    ],
    ["background", (d) => d.settings.background.title, "壁纸|wallpaper|image"],
    [
      "text-size",
      (d) => d.settings.fontSize,
      "字号|大字号|小字号|大字体|小字体|字体大小|文字大小|缩放|放大|缩小|text size|zoom",
    ],
    ["fonts", (d) => d.settings.fonts, "字体|font|typeface"],
    ["latin-font", (d) => d.settings.fontLatin],
    ["cjk-font", (d) => d.settings.fontCjk],
    ["code-font", (d) => d.settings.fontMono, "等宽|编程字体|monospace|code font"],
    ["terminal-theme", (d) => d.settings.terminalTheme, "终端|terminal"],
    ["theme-packs", (d) => d.settings.themePacks.title, "主题包|theme pack"],
  ]),
  ...on("notifications", [
    [
      "notifications",
      (d) => d.settings.notifications,
      // The system's permission too; "permission" alone is the Agents'.
      `提醒|弹窗|通知|alert|notify|${zh.settingsPage.permission}|${en.settingsPage.permission}|允许通知|allow notifications|blocked`,
    ],
  ]),
  ...on("keyboard", [
    ...COMMANDS.map(
      (id) =>
        [
          `shortcut-${id}`,
          (d: Strings) => d.shortcuts.commands[id],
          `快捷键|hotkey|keybinding|shortcut${id === "sidebar.toggle" ? "|侧边栏" : ""}`,
        ] as const,
    ),
    [
      "reset-shortcuts",
      (d) => d.shortcuts.resetAll,
      "快捷键|恢复|默认|重置|restore|default|reset|hotkey",
    ],
  ]),
  ...on("device", [
    ["tray-icon", (d) => d.settings.trayIcon, "托盘|菜单栏|tray|menu bar"],
    // Installing it is a host command, an administrator's.
    ["cli", (d) => d.settingsPage.cli, "penguin|命令行|cli|command line|terminal", { when: admin }],
  ]),
  ...on(
    "users",
    [
      [
        "users",
        (d) => d.admin.users,
        "用户|账号|成员|管理员|新增用户|创建用户|users|accounts|members|administrators|add user|create user|delete user",
      ],
      [
        "company",
        {
          zh: `公司模式：${ACCOUNT.zh.company.everyone}`,
          en: `Company mode: ${ACCOUNT.en.company.everyone}`,
        },
        `${COMPANY}|启用公司模式|Enable company mode`,
        { category: "account" },
      ],
    ],
    admin,
  ),
  ...on(
    "network",
    [
      ["proxy-address", (d) => d.settings.proxyAddress, `${PROXY}|http_proxy|vpn|网络`],
      [
        "proxy-app",
        texts(SERVER, (t) => t.proxy.forApp),
        `${PROXY_USE}|应用程序使用代理|Application uses the proxy`,
        { category: "server" },
      ],
      [
        "proxy-agent",
        texts(SERVER, (t) => t.proxy.forAgent),
        `${PROXY_USE}|Agent 环境使用代理|Agent environment uses the proxy|HTTP_PROXY`,
        { category: "server" },
      ],
      [
        "proxy-probe",
        texts(SERVER, (t) => t.probe.label),
        "连通性测速|测速|连通|延迟|Reachability test|latency|ping|OpenAI|Anthropic|Gemini|DeepSeek",
        { category: "server" },
      ],
      ["uploads", (d) => d.settings.uploadLimitsTitle, "附件|上传|attachment|upload|MB"],
      ["upload-max", (d) => d.settings.attachmentMaxMb, "附件|上传|大小|attachment|upload|MB"],
      ["upload-total", (d) => d.settings.attachmentTotalMb, "附件|上传|attachment|upload|MB"],
      ["limits", (d) => d.settings.resourceLimits.title, "终端|浏览器|terminal|browser|limit"],
      [
        "limit-terminals",
        (d) => d.settings.resourceLimits.terminalMaxOpen,
        "终端数|terminals|limit",
      ],
      [
        "limit-browsers",
        (d) => d.settings.resourceLimits.browserMaxOpen,
        "浏览器|browsers|tabs|limit",
      ],
    ],
    admin,
  ),
  ...on(
    "plugins",
    [
      [
        "plugin-sources",
        (d) => d.settings.pluginsTitle,
        "npm|registry|镜像|mirror|源",
        { sub: ["sources"] },
      ],
      [
        "module-requests",
        (d) => d.settings.moduleRequests.title,
        "请求|批准|approve|requests",
        { sub: ["requests"] },
      ],
    ],
    admin,
  ),
  ...on(
    "developer",
    [
      ["agent-api", (d) => d.settings.agentApiToggle, "API|API key|密钥|token|接口"],
      [
        "version-engine",
        (d) => d.settings.versionEngine.label,
        "git|gitoxide|引擎|历史版本|engine|version history|Agent State",
      ],
    ],
    admin,
  ),
  ...on("about", [
    ["version", (d) => d.appInfo.current, "版本|版本号|version"],
    ["updates", (d) => d.settingsPage.updates, "更新|升级|update|upgrade"],
    ["links", (d) => d.appInfo.homepage, "GitHub|官网|文档|website|docs|source code"],
    [
      "release-notes",
      (d) => d.appInfo.releaseNotes,
      "更新日志|版本说明|release notes|changelog|what's new",
    ],
    ["licenses", (d) => d.appInfo.credits, "许可|版权|license|credits"],
  ]),
  // Screens of their own, outside Settings.
  ...on("general", [
    [
      "project-settings",
      (d) => d.project.settingsTitle,
      "项目|project|成员|默认模型|安全策略|审批|Project 权限|approval|project permissions",
      { outside: "?projectSettings=general" },
    ],
    [
      "agent-settings",
      (d) => d.nav.agents,
      "Agent 设置|系统提示词|prompt|tools|MCP|memory",
      { outside: "/agents" },
    ],
    [
      "models",
      (d) => d.models.title,
      "模型|语言模型|大模型|model|language model|LLM|provider|API key|密钥",
      { outside: "/models" },
    ],
    [
      "machines",
      (d) => d.machines.pageTitle,
      "机器|machine|ssh|server",
      { outside: "/machines", when: admin },
    ],
    [
      "send-mode",
      (d) => d.chat.steerModeLabel,
      "引导|追加|排队|打断|运行中|steer|follow-up|queue|interrupt|mid-run",
    ],
    [
      "upload-original",
      (d) => d.chat.uploadOriginal,
      "原图|图片|压缩|画质|original|images|photos|compress|quality",
    ],
  ]),
  ...on("access", [
    [
      "access-permissions",
      texts(access, (t) => t.title),
      [
        ...Object.values(access.zh.may),
        ...Object.values(access.en.may),
        "权限|文件|读写|上网|命令|permission|permissions|files|online|command",
      ].join("|"),
    ],
    [
      "access-level",
      texts(access, (t) => t.level),
      "完全访问|每次询问|仅工作区可写|只读|审批|沙箱|沙盒|full access|always ask|workspace write|read only|approval|sandbox",
    ],
  ]),
];
