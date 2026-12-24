/**
 * What the Settings search looks through once the shipped plugins are in: their contributed pages as
 * their web halves declare them, a plugin's options, and the plugin library that names them.
 */
import {
  SEARCH_ROWS,
  type SearchContext,
} from "@prismshadow/penguin-library-setting/web/settings-search";
import { visibleSettingsCategories, type SettingsViewer } from "../../src/lib/settings-categories";
import {
  contributedRows,
  pluginRows,
} from "@prismshadow/penguin-library-setting/web/settings-search-index";
import { broughtBy } from "@prismshadow/penguin-library-setting/web/settings-model";
import type { ContributedSection } from "@prismshadow/penguin-library-setting/web/contributed-sections";
import type { SettingsSectionData } from "@prismshadow/penguin-web-plugin";
import type { PluginConfigEntry, PluginItem } from "@prismshadow/penguin-server/api";
import { backupSettingsPage } from "../../../../plugins/backup/src/web/settings-page";
import {
  browserBackendSettingsPage,
  browserLinksSettingsPage,
  browserSettingsPage,
  chromeExtensionSettingsPage,
} from "../../../../plugins/browser-automation/src/web/settings-pages";
import { storageSettingsPage } from "../../../../plugins/storage/src/web/settings-page";

export const BROWSER = "@penguinharness/browser-automation";
export const COMPUTER = "@penguinharness/computer-use";

/** A contributed page as a plugin's web half declares it. */
export const section = (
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
  section("browserBackend", browserBackendSettingsPage, { category: "device" }),
  section("browserLinks", browserLinksSettingsPage, { category: "chat" }),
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

/** The sandbox's own group while it is off: its card shows the switch alone. */
export const SANDBOX_OFF: PluginConfigEntry = {
  name: "sandbox",
  configuration: {
    title: "Agent Sandbox",
    titleZh: "Agent 运行沙箱",
    switch: "enabled",
    properties: {
      enabled: { type: "boolean", title: "Enable", titleZh: "启用" },
      maskedPaths: { type: "string", title: "Masked paths", titleZh: "屏蔽路径" },
    },
  },
  values: { enabled: false },
};

/** The search as this viewer has it. */
export const viewer = (isAdmin: boolean, sessionVia: SettingsViewer["sessionVia"] = "password") => {
  const v: SettingsViewer = { isAdmin, sessionVia };
  const context: SearchContext = {
    viewer: v,
    categories: visibleSettingsCategories(v),
    brought: broughtBy(SHIPPED, v),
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

/** Every row this viewer's search looks through, before it asks who a row is for. */
export const rowsFor = (context: SearchContext, more: PluginConfigEntry[] = []) => {
  const model = { viewer: context.viewer, contributed: SHIPPED };
  const { rows, marks } = pluginRows(model, {
    entries: context.viewer.isAdmin ? [...ENTRIES, ...more] : [],
    library: LIBRARY,
    machines: [],
    waiting: false,
    retry: () => Promise.resolve(),
  });
  return [...SEARCH_ROWS, ...contributedRows(model, marks), ...rows];
};
