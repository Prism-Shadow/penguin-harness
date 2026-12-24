/**
 * Settings search (library/setting/src/web/settings-search.ts): one bilingual row per setting.
 *
 * - Given a Chinese query in the English interface, or an English one in the Chinese interface,
 *   the row is found and named in the interface's language.
 * - Given the pinyin initials of a Chinese name ("zt"), the row is found.
 * - Given a name or synonym written together or apart ("logout", "log out"), or in the plural
 *   ("permissions"), the row is found.
 * - Given a query that says what to do ("修改密码", "check for updates"), what it is about is found,
 *   and never a row that only shares the doing: "delete account" does not find the chats to delete.
 * - Given several words, a row that has them all is found; only when none has, one that has a whole
 *   word of them ("通知声音"), never one that has half of one ("机器人").
 * - Given a mistyped word that finds nothing as it is, the word it is next to is found.
 * - Given a word only a synonym holds ("dark mode", "镜像"), the row is found.
 * - Given a member, no row of a server category is found, nor the password where none can be
 *   changed; an admin finds them.
 * - Given a query for a screen outside Settings (Models), the result opens that screen; Project
 *   settings open over the page Settings was opened from.
 * - Given a result inside Settings, it opens the category at the row's anchor; a category's own
 *   result opens the category; a sub-page's, the sub-page.
 * - Given an empty query, nothing is found.
 * - Given a word for something that is on a page (a user name, a limit, a permission, a link), it is
 *   found; what a contributed page says it holds is found at its row, or at its sub-page.
 * - Given a plugin's name in either language, its page is found; given an option of a plugin, an
 *   admin finds it on that plugin's page, which the result names, and a member does not.
 * - No two results read the same, in either language.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  SEARCH_ROWS,
  pinyinInitials,
  searchSettings,
  type SearchContext,
  type SearchRow,
} from "@prismshadow/penguin-library-setting/web/settings-search";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { visibleSettingsCategories, type SettingsViewer } from "../src/lib/settings-categories";
import {
  contributedRows,
  pluginRows,
} from "@prismshadow/penguin-library-setting/web/settings-search-index";
import { contributionsOf } from "@prismshadow/penguin-library-setting/web/settings-model";
import type { ContributedSection } from "@prismshadow/penguin-library-setting/web/contributed-sections";
import type { SettingsSectionData } from "@prismshadow/penguin-web-plugin";
import type { PluginConfigEntry, PluginItem } from "@prismshadow/penguin-server/api";
import { backupSettingsPage } from "../../../plugins/backup/src/web/settings-page";
import {
  browserSettingsPage,
  chromeExtensionSettingsPage,
} from "../../../plugins/browser-automation/src/web/settings-pages";
import { storageSettingsPage } from "../../../plugins/storage/src/web/settings-page";

const BROWSER = "@penguinharness/browser-automation";
const COMPUTER = "@penguinharness/computer-use";

const section = (
  key: string,
  code: ContributedSection["code"],
  data: Partial<SettingsSectionData>,
): ContributedSection => ({
  from: "Test",
  code,
  data: { key, group: "personal", visibility: "everyone", icon: "appWindow", order: 1, ...data },
});
/** What ships, as its web halves declare it. */
const SHIPPED = [
  section("storage", storageSettingsPage, { category: "conversations" }),
  section("backup", backupSettingsPage, { category: "backup", visibility: "admin" }),
  section("browser", browserSettingsPage, { group: "plugin", plugin: BROWSER }),
  section("chromeExtension", chromeExtensionSettingsPage, {
    group: "plugin",
    plugin: BROWSER,
    visibility: "admin",
  }),
];
const ENTRIES: PluginConfigEntry[] = [
  {
    name: "computer-use",
    plugin: COMPUTER,
    configuration: {
      title: "Computer use",
      titleZh: "电脑操作",
      switch: "enabled",
      properties: {
        enabled: { type: "boolean", title: "Enable", titleZh: "启用" },
        capture: {
          type: "enum",
          options: [
            { value: "window", title: "Window" },
            { value: "screen", title: "Screen" },
          ],
          default: "window",
          title: "Capture",
          titleZh: "采集方式",
        },
      },
    },
    values: { enabled: true, capture: "window" },
  },
  {
    name: "plugin-mirrors",
    configuration: {
      title: "Plugin mirrors",
      properties: { mirrors: { type: "string", title: "Mirrors", titleZh: "插件镜像" } },
    },
    values: {},
  },
];

const viewer = (isAdmin: boolean, sessionVia: SettingsViewer["sessionVia"] = "password") => {
  const v: SettingsViewer = { isAdmin, sessionVia };
  const context: SearchContext = {
    viewer: v,
    categories: visibleSettingsCategories(v, contributionsOf(SHIPPED, v)),
    companyMode: true,
  };
  return context;
};

/** The plugin library, which names each plugin in the language on screen. */
const LIBRARY: PluginItem[] = [
  {
    name: "browser-automation",
    package: BROWSER,
    title: "Browser automation",
    titleZh: "浏览器自动化",
    description: "",
    version: "1.0.0",
    source: "builtin",
    skills: [],
    hooks: [],
    mcpServers: [],
  },
];

const rowsFor = (context: SearchContext) => {
  const model = { viewer: context.viewer, contributed: SHIPPED };
  const { rows, marks } = pluginRows(model, {
    entries: context.viewer.isAdmin ? ENTRIES : [],
    library: LIBRARY,
    machines: [],
    retry: () => Promise.resolve(),
  });
  return [...SEARCH_ROWS, ...contributedRows(model, marks), ...rows];
};
const labelOf = (row: SearchRow) =>
  typeof row.label === "function" ? row.label(zh) : row.label.zh;
const find = (query: string, context = admin) => searchSettings(query, context, rowsFor(context));
const admin = viewer(true);
const member = viewer(false);

afterEach(() => setActiveStrings(zh));

describe("settings search", () => {
  it("finds a row by its Chinese name in the English interface, named in English", () => {
    setActiveStrings(en);
    const [first] = searchSettings("主题", admin);
    expect(first?.label).toBe(en.settings.theme);
    expect(first?.to).toBe("/settings/appearance#theme");
  });

  it("finds a row by its English name in the Chinese interface, named in Chinese", () => {
    const [first] = searchSettings("proxy address", admin);
    expect(first?.label).toBe(zh.settings.proxyAddress);
    expect(first?.where).toBe(zh.settingsPage.categories.network.title);
  });

  it("finds the sidebar's transparency only where its row is, and never as the picture's", () => {
    const ids = (context: SearchContext) =>
      searchSettings("sidebar transparency", context).map((r) => r.row.id);
    expect(ids(admin)).not.toContain("sidebar-transparency");
    expect(ids({ ...admin, sidebarMaterial: true })[0]).toBe("sidebar-transparency");
    expect(en.settings.background.transparency).not.toBe(en.settings.sidebarClarity.title);
    expect(zh.settings.background.transparency).not.toBe(zh.settings.sidebarClarity.title);
  });

  it("finds a row by the pinyin initials of its Chinese name", () => {
    expect(pinyinInitials("公司模式")).toBe("gsms");
    expect(searchSettings("gsms", admin).map((r) => r.row.id)).toContain("company-mode");
  });

  it("finds a row whether its words are written apart, together or in the plural", () => {
    const ids = (query: string) => searchSettings(query, admin).map((r) => r.row.id);
    for (const query of ["logout", "log out", "log-out", "signout", "退出", "退出登录"])
      expect(ids(query)[0], query).toBe("logout");
    for (const query of ["permission", "permissions", "权限", "权限设置"])
      expect(ids(query).slice(0, 2), query).toEqual([
        "notification-permission",
        "project-settings",
      ]);
    expect(ids("外观设置")[0]).toBe("category-appearance");
    // Initials are not looked for across two English words: "archiveD Chats".
    expect(ids("dc")[0]).toBe("logout");
    expect(ids("版本号")[0]).toBe("version");
    expect(ids("proxies")[0]).toBe("proxy-address");
    // "MB" is one of the upload limits' words.
    expect(ids("mbps")).toEqual([]);
  });

  it.each([
    // What to do comes first, or last, or both.
    ["修改密码", "password"],
    ["改密码", "password"],
    ["忘记密码", "password"],
    ["change password", "password"],
    ["change my password", "password"],
    ["forgot password", "password"],
    ["怎么修改密码", "password"],
    ["检查更新", "updates"],
    ["check for updates", "updates"],
    ["切换语言", "language"],
    ["切换到英文", "language"],
    ["切换到深色", "color-mode"],
    ["改成深色", "color-mode"],
    ["调成大字号", "text-size"],
    ["设成大字号", "text-size"],
    ["换头像", "avatar"],
    ["关闭通知", "category-notifications"],
    ["设置代理", "proxy-address"],
    ["http proxy", "proxy-address"],
    ["删除账号", "profile"],
    ["delete account", "category-account"],
    ["删除用户", "users"],
    ["delete user", "category-users"],
    ["添加用户", "users"],
    ["新建用户", "users"],
    ["删除插件", "category-plugins"],
    ["清理聊天记录", "category-conversations"],
    // Several words of one row.
    ["token usage", "cost-center"],
    ["tool names", "tool-aliases"],
    ["外观 主题", "theme"],
    // A whole word of what is asked for, when no row has it all.
    ["通知声音", "category-notifications"],
    ["代理服务器", "proxy-address"],
    ["app language", "language"],
    // Other words for it.
    ["字体大小", "text-size"],
    ["文字大小", "text-size"],
    ["缩放", "text-size"],
    ["放大", "text-size"],
    ["主题色", "accent"],
    ["语言模型", "models"],
    ["language model", "models"],
    ["热键", "category-keyboard"],
    ["键盘", "category-keyboard"],
    ["按键", "category-keyboard"],
    ["侧边栏", "shortcut-sidebar.toggle"],
    ["暗黑模式", "color-mode"],
    ["黑夜模式", "color-mode"],
    ["跟随系统", "color-mode"],
    ["light theme", "color-mode"],
    ["dark theme", "color-mode"],
    ["英文", "language"],
    ["英语", "language"],
    ["chinese", "language"],
    ["聊天", "category-conversations"],
    ["聊天记录", "category-conversations"],
    ["chat history", "category-conversations"],
    ["还原", "category-backup"],
    ["沙盒", "category-sandbox"],
    ["账单", "category-usage"],
    ["计费", "category-usage"],
    ["billing", "category-usage"],
    ["价格", "currency"],
    ["个人资料", "profile"],
    ["profile", "profile"],
    ["preferences", "category-general"],
    ["重置", "reset-shortcuts"],
    ["reset settings", "reset-shortcuts"],
    ["注销", "logout"],
    ["log off", "logout"],
    ["帐号", "profile"],
    ["管理员", "users"],
    ["vpn", "proxy-address"],
    // Mistyped.
    ["pasword", "password"],
    ["langauge", "language"],
    ["shorcut", "category-keyboard"],
    ["notifcation", "category-notifications"],
    ["快捷健", "category-keyboard"],
    ["通之", "category-notifications"],
  ])("finds for %s first %s", (query, id) => {
    expect(find(query)[0]?.row.id).toBe(id);
  });

  it.each([
    ["delete account", /storage|import|archived/],
    ["删除账号", /storage|import|archived/],
    ["model", /color-mode/],
    ["字体大小", /^fonts$/],
    ["token usage", /agent-api/],
    ["语言模型", /^language$/],
  ])("does not find for %s a row that only shares some letters or the doing", (query, not) => {
    const ids = find(query).map((r) => r.row.id);
    expect(ids).not.toEqual([]);
    expect(ids.filter((id) => not.test(id))).toEqual([]);
  });

  it.each(["机器人", "mbps", "信用卡", "weather forecast", "怎么办", "天气"])(
    "finds nothing for %s, which is not here",
    (query) => {
      expect(find(query).map((r) => r.row.id)).toEqual([]);
    },
  );

  it("finds a row by a synonym", () => {
    expect(find("cli", viewer(true, "desktop"))[0]?.row.id).toBe("cli");
    expect(searchSettings("dark mode", admin)[0]?.row.id).toBe("color-mode");
    expect(searchSettings("镜像", admin)[0]?.row.id).toBe("plugin-sources");
  });

  it("keeps the server's rows and an unusable password from a member", () => {
    expect(searchSettings("代理", member)).toEqual([]);
    expect(searchSettings("代理", admin).length).toBeGreaterThan(0);
    const desktop = viewer(false, "desktop");
    expect(searchSettings("密码", desktop).map((r) => r.row.id)).not.toContain("password");
    expect(searchSettings("密码", member).map((r) => r.row.id)).toContain("password");
  });

  it("opens a screen outside Settings for its rows", () => {
    const models = searchSettings("模型库", admin).find((r) => r.row.id === "models");
    expect(models?.to).toBe("/models");
    expect(models?.where).toBe(zh.settingsPage.opensElsewhere);
    const project = searchSettings("Project 设置", admin, undefined, "/chat/abc?x=1").find(
      (r) => r.row.id === "project-settings",
    );
    expect(project?.to).toBe("/chat/abc?projectSettings=general");
    expect(searchSettings("机器", member).map((r) => r.row.id)).not.toContain("machines");
  });

  it("opens a category, a row by its anchor, or a sub-page", () => {
    expect(searchSettings("外观", admin)[0]?.to).toBe("/settings/appearance");
    expect(searchSettings("币种", admin)[0]?.to).toBe("/settings/usage#currency");
    expect(searchSettings("npm", admin)[0]?.to).toBe("/settings/plugins/sources");
  });

  it("finds nothing for an empty query", () => {
    expect(searchSettings("   ", admin)).toEqual([]);
  });

  it.each([
    ["用户名", "/settings/account#profile"],
    ["系统权限", "/settings/notifications#notification-permission"],
    ["终端数", "/settings/network#limit-terminals"],
    ["附件合计", "/settings/network#upload-total"],
    ["导入到 Agent", "/settings/conversations#import-trace"],
    ["GitHub", "/settings/about#links"],
    ["新增用户", "/settings/users#users"],
    ["release notes", "/settings/about#release-notes"],
    ["插件镜像", "/settings/plugins/sources#field:plugin-mirrors.mirrors"],
    ["主页", "/settings/about#links"],
    ["清理临时文件", "/settings/conversations/storage/temporary-files"],
    ["存储空间", "/settings/conversations#storage"],
    ["浏览器自动化", `/settings/plugins/${encodeURIComponent(BROWSER)}`],
    ["Chrome 扩展", `/settings/plugins/${encodeURIComponent(BROWSER)}#chrome-extension`],
    ["采集", `/settings/plugins/${encodeURIComponent(COMPUTER)}#field:computer-use.capture`],
  ])("finds %s", (query, to) => {
    expect(find(query).map((r) => decodeURIComponent(r.to))).toContain(decodeURIComponent(to));
  });

  it("names the plugin whose page a result is on, and finds it by that name", () => {
    const capture = find("采集")[0];
    expect(capture?.where).toBe("插件 › 电脑操作");
    // Each of a plugin's results wears that plugin's icon.
    expect(find("computer use").map((r) => r.row.plugin?.package)).toEqual(Array(3).fill(COMPUTER));
    expect(find("插件镜像")[0]?.where).toBe("插件 › 插件源");
    // A category's own row has no second line, which would only say its name again.
    expect(find("网络与限制")[0]).toMatchObject({ label: "网络与限制", to: "/settings/network" });
    expect(find("网络与限制")[0]?.where).toBeUndefined();
    expect(find("computer use").map((r) => r.label)).toEqual(["电脑操作", "启用", "采集方式"]);
    setActiveStrings(en);
    expect(find("电脑操作")[0]?.label).toBe("Computer use");
  });

  it("keeps the options of plugins and the server's pages from a member", () => {
    expect(find("采集", member)).toEqual([]);
    expect(find("Chrome 扩展", member).map((r) => r.row.id)).not.toContain(
      "chromeExtension:chrome-extension",
    );
    expect(find("备份", member)).toEqual([]);
    expect(find("备份").length).toBeGreaterThan(0);
  });

  it.each([zh, en])("has no two results that read the same (%#)", (dictionary) => {
    setActiveStrings(dictionary);
    const everything: SearchContext = { ...admin, viewer: { ...admin.viewer } };
    const read = rowsFor(everything)
      .flatMap((row) => searchSettings(labelOf(row), everything, [row]))
      .map((r) => `${r.label} — ${r.where}`);
    expect(read.filter((text, i) => read.indexOf(text) !== i)).toEqual([]);
  });
});
