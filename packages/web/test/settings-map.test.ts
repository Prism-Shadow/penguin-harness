// @vitest-environment jsdom
/**
 * The eight pages of Settings (src/lib/settings-map.ts), with the new Settings turned on.
 *
 * - Given any address of the old pages — a page, a sub-page, a row, an old page key — it leads to
 *   its new place in one step, and that place leads to itself.
 * - Given an administrator and a member, each has their pages, in the sidebar's order.
 * - Given any word today's search knows, it finds the same setting, whose result opens where the
 *   table says that setting is now; an old page's name finds its settings too.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_NEW_SETTINGS", "1"));

import {
  LEGACY_SETTINGS_KEYS,
  SETTINGS_CATEGORIES,
  settingsPath,
  settingsRequestPath,
  visibleSettingsGroups,
  type SettingsCategoryKey,
  type SettingsViewer,
} from "../src/lib/settings-categories";
import {
  MOVED,
  NEW_SETTINGS,
  SETTINGS_PAGES,
  isSettingsPage,
  newPlace,
  pageOfPart,
} from "../src/lib/settings-map";
import { zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import {
  SEARCH_ROWS,
  iconOf,
  searchSettings,
  type SearchContext,
} from "@prismshadow/penguin-library-setting/web/settings-search";
import { contributedIn } from "@prismshadow/penguin-library-setting/web/settings-model";
import { contributedRows } from "@prismshadow/penguin-library-setting/web/settings-search-index";
import { rowsFor, section, viewer } from "./helpers/settings-search-rows";

const admin: SettingsViewer = { isAdmin: true, sessionVia: "desktop" };
const member: SettingsViewer = { isAdmin: false, sessionVia: "password" };
const pagesOf = (viewer: SettingsViewer) =>
  visibleSettingsGroups(viewer).flatMap((group) => group.categories);
const context = (viewer: SettingsViewer): SearchContext => ({
  viewer,
  categories: pagesOf(viewer),
  companyMode: true,
  brought: new Set(["conversations", "backup", "device"]),
});

/** An address as `/settings/…` writes it, taken apart. */
function targetOf(address: string) {
  const [path = "", anchor] = address.split("#");
  const [category, ...sub] = path.split("/");
  return {
    category: category as SettingsCategoryKey,
    ...(sub.length > 0 ? { sub } : {}),
    ...(anchor !== undefined ? { anchor } : {}),
  };
}

describe("the table of what moved", () => {
  it("is on in this suite", () => expect(NEW_SETTINGS).toBe(true));

  const expected: Record<string, string> = {
    account: "/settings/account",
    "account#password": "/settings/account#password",
    usage: "/usage",
    "usage#currency": "/usage#currency",
    conversations: "/settings/storage",
    "conversations#storage": "/settings/storage#storage",
    "conversations#import-trace": "/settings/storage#import-trace",
    "conversations/archived": "/settings/storage/archived",
    "conversations/storage/temporary-files": "/settings/storage/storage/temporary-files",
    general: "/settings/general",
    "general#language": "/settings/general#language",
    "general#send-shortcut": "/settings/chat#send-shortcut",
    "general#activity-display": "/settings/chat#activity-display",
    "general#tool-aliases": "/settings/chat#tool-aliases",
    "general#launcher": "/settings/chat#launcher",
    "general#company-mode": "/settings/account#company-mode",
    appearance: "/settings/appearance",
    "appearance/theme-packs": "/settings/appearance/theme-packs",
    "appearance#sidebar-transparency": "/settings/appearance#sidebar-transparency",
    notifications: "/settings/chat#notifications",
    "notifications#notification-permission": "/settings/chat#notification-permission",
    keyboard: "/settings/keyboard",
    device: "/settings/general#tray-icon",
    "device#cli": "/settings/general#cli",
    "device#browserBackend": "/settings/access#browserBackend",
    "device#agent-browser": "/settings/access#agent-browser",
    users: "/settings/account#users",
    "users#company": "/settings/account#company",
    sandbox: "/settings/access",
    "sandbox/@penguinharness/sandbox-bwrap": "/settings/access/@penguinharness/sandbox-bwrap",
    network: "/settings/server",
    "network#uploads": "/settings/server#uploads",
    backup: "/settings/storage#backup",
    plugins: "/plugins",
    "plugins/sources": "/plugins?view=sources",
    "plugins/requests": "/plugins?view=requests",
    "plugins/@penguinharness/browser-automation": "/settings/access#browser",
    "plugins/@penguinharness/browser-automation#browser-links": "/settings/chat#browser-links",
    "plugins/@penguinharness/browser-automation#chromeExtension":
      "/settings/access#chromeExtension",
    "plugins/@penguinharness/task-manager": "/tasks#collect",
    "plugins/@penguinharness/task-manager#field:task-manager.collect": "/tasks#collect",
    "plugins/@penguinharness/computer-use": "/settings/plugins/@penguinharness/computer-use",
    developer: "/settings/server#agent-api",
    "developer#version-engine": "/settings/server#version-engine",
    about: "/settings/general#version",
    "about#updates": "/settings/general#updates",
  };

  it("sends every old address to its new place", () => {
    for (const [address, path] of Object.entries(expected)) {
      expect(settingsPath(targetOf(address)), address).toBe(path);
    }
    for (const category of SETTINGS_CATEGORIES) expect(expected).toHaveProperty(category);
  });

  it("carries a sub-page nobody named here to the page its old one went to", () => {
    const at = (address: string) => settingsPath(targetOf(address));
    expect(at("network/part/review")).toBe("/settings/server/part/review");
    expect(at("notifications/part/review")).toBe("/settings/chat/part/review");
    expect(at("backup/part/review")).toBe("/settings/storage/part/review");
    // Usage & costs is no page of Settings: what a plugin added to it stands on General.
    expect(at("usage/part/review")).toBe("/settings/general/part/review");
    expect(newPlace(targetOf("general/part/review"))).toEqual(targetOf("general/part/review"));
  });

  it("puts a plugin's part on the page its old one went to, or on the one that names it", () => {
    expect(pageOfPart("network", "part")).toBe("server");
    expect(pageOfPart("usage", "part")).toBe("general");
    expect(pageOfPart("device", "part")).toBe("general");
    expect(pageOfPart("device", "browserBackend")).toBe("access");
  });

  it("carries a machine along, outside Settings too", () => {
    expect(settingsRequestPath("sandbox", { machine: "m1" })).toBe("/settings/access?machine=m1");
    expect(settingsRequestPath("plugins", { machine: "m1" })).toBe(
      "/plugins?view=sources&machine=m1",
    );
  });

  it("moves nothing twice", () => {
    const addresses = [
      ...Object.keys(MOVED),
      ...Object.keys(expected),
      ...SETTINGS_PAGES,
      ...Object.values(LEGACY_SETTINGS_KEYS).map((t) =>
        [
          [t.category, ...("sub" in t ? t.sub : [])].join("/"),
          ...("anchor" in t ? [t.anchor] : []),
        ].join("#"),
      ),
    ];
    for (const address of addresses) {
      const place = newPlace(targetOf(address));
      if ("outside" in place) continue;
      expect(isSettingsPage(place.category) || place.category === "plugins", address).toBe(true);
      expect(newPlace(place), address).toEqual(place);
    }
  });
});

describe("a part an unknown plugin adds", () => {
  const Body = () => null;
  const part = (category: string) =>
    section(
      "part",
      {
        label: () => "Gauge",
        Body,
        pages: { review: { label: () => "Review", Body } },
        search: [
          { label: { en: "Gauge", zh: "表盘" } },
          { label: { en: "Dial review", zh: "刻度审阅" }, page: "review" },
        ],
      },
      { category },
    );
  const on = (category: string, viewer: SettingsViewer) =>
    pagesOf(viewer).filter((page) => contributedIn(page, [part(category)], viewer).length > 0);

  it("stands on one page, whichever old page it asked for", () => {
    for (const category of SETTINGS_CATEGORIES) {
      if (category !== "plugins") expect(on(category, admin), category).toHaveLength(1);
    }
    expect(on("usage", admin)).toEqual(["general"]);
  });

  it("is no member's where its old page was not", () => {
    for (const category of ["users", "sandbox", "network", "backup", "device", "developer"]) {
      expect(on(category, member), category).toEqual([]);
    }
    expect(on("conversations", member)).toEqual(["storage"]);
  });

  it("is found with its sub-page, where the page draws it", () => {
    for (const category of ["usage", "network", "notifications", "general"]) {
      const rows = contributedRows({ viewer: admin, contributed: [part(category)] });
      const [page] = on(category, admin);
      const to = (query: string) => searchSettings(query, context(admin), rows).map((r) => r.to);
      expect(to("Gauge"), category).toEqual([`/settings/${page}#part`]);
      expect(to("Dial review"), category).toEqual([`/settings/${page}/part/review`]);
    }
  });
});

describe("the pages a viewer has", () => {
  it("lists all eight to an administrator, and a member's seven", () => {
    expect(visibleSettingsGroups(admin)).toEqual([
      { key: "personal", categories: ["appearance", "chat", "keyboard", "account"] },
      { key: "agent", categories: ["access", "storage"] },
      { key: "server", categories: ["server"] },
      { key: "rest", categories: ["general"] },
    ]);
    expect(pagesOf(member)).toEqual(SETTINGS_PAGES.filter((page) => page !== "server"));
  });
});

describe("the search", () => {
  it("finds every row by its names and by each of its other words", () => {
    // In a window whose sidebar lets the desktop through, so its slider's row counts too.
    const here = { ...context(admin), sidebarMaterial: true };
    const missed: string[] = [];
    for (const row of SEARCH_ROWS) {
      if (row.when !== undefined && !row.when(here)) continue;
      const names = typeof row.label === "function" ? [row.label(zh), row.label(en)] : [];
      for (const word of [...names, ...(row.also ?? [])]) {
        // An old page's name gives way to the page that has its settings now (below).
        const place = row.id.startsWith("category-") ? newPlace({ category: row.category }) : null;
        const now = place === null || "outside" in place ? row.id : `category-${place.category}`;
        if (!searchSettings(word, here).some(({ row: { id } }) => id === row.id || id === now)) {
          missed.push(`${row.id}: ${word}`);
        }
      }
    }
    expect(missed).toEqual([]);
  });

  it("finds an old page by its name, and opens where its settings are", () => {
    const first = (query: string, viewer = admin) => searchSettings(query, context(viewer))[0]?.to;
    expect(first("网络与限制")).toBe("/settings/server");
    expect(first("Developer")).toBe("/settings/server#agent-api");
    expect(first("通知")).toBe("/settings/chat#notifications");
    expect(first("备份")).toBe("/settings/storage");
    expect(first("备份与迁移")).toBe("/settings/storage#backup");
    expect(first("币种")).toBe("/usage#currency");
    expect(first("插件源")).toBe("/plugins?view=sources");
  });

  it("opens what plugins contribute, and their options, where they are now", () => {
    const here = viewer(true, "desktop");
    const at = Object.fromEntries(
      rowsFor(here).flatMap((row) => {
        const label = typeof row.label === "function" ? row.label(zh) : row.label.zh;
        const found = searchSettings(label, here, rowsFor(here)).find((r) => r.row.id === row.id);
        return found === undefined ? [] : [[row.id, found.to]];
      }),
    );
    expect(at).toMatchObject({
      "storage:0": "/settings/storage#storage",
      "storage:temporary-files": "/settings/storage/storage/temporary-files",
      "backup:backup-traces": "/settings/storage#backup-traces",
      "browser:browser-input": "/settings/access#browser-input",
      "chromeExtension:chrome-extension": "/settings/access#chrome-extension",
      "plugin:@penguinharness/browser-automation": "/settings/access#browser",
      "plugin:@penguinharness/computer-use": "/settings/plugins/@penguinharness/computer-use",
      "field:plugin-mirrors.mirrors": "/plugins?view=sources#field:plugin-mirrors.mirrors",
    });
    const stray = Object.entries(at).filter(
      ([, to]) =>
        /^\/settings\//.test(to) &&
        !SETTINGS_PAGES.some((p) => to.startsWith(`/settings/${p}`)) &&
        !to.startsWith("/settings/plugins/@"),
    );
    expect(stray).toEqual([]);
  });

  it("names the plugin only where the setting is on the plugin's own page", () => {
    const here = viewer(true, "desktop");
    const where = (id: string) => {
      const row = rowsFor(here).find((r) => r.id === id)!;
      const label = typeof row.label === "function" ? row.label(zh) : row.label.zh;
      return searchSettings(label, here, rowsFor(here)).find((r) => r.row.id === id)?.where;
    };
    expect(where("browser:browser-input")).toBe(zh.settingsPage.pages.access);
    expect(where("chromeExtension:chrome-extension")).toBe(zh.settingsPage.pages.access);
    expect(where("field:computer-use.capture")).toMatch(/ › 电脑操作$/);
  });

  it("finds the notification's one row by the system permission's words", () => {
    const found = (query: string) => searchSettings(query, context(member)).map((r) => r.to);
    for (const query of ["系统权限", "System permission", "blocked"]) {
      expect(found(query), query).toContain("/settings/chat#notifications");
    }
    expect(SEARCH_ROWS.map((row) => row.id)).not.toContain("notification-permission");
  });

  it("names an old page only where the page that has its settings now is not found", () => {
    const here = viewer(true);
    const pages = (query: string) =>
      searchSettings(query, here, rowsFor(here))
        .map((found) => found.row.id)
        .filter((id) => id.startsWith("category-"));
    expect(pages("备份")).toEqual(["category-storage"]);
    expect(pages("网络与限制")).toEqual(["category-network"]);
  });

  it("marks a result with the icon of the page it opens", () => {
    const marks = searchSettings("备份", viewer(true), rowsFor(viewer(true))).map((r) =>
      iconOf(r.row),
    );
    expect(new Set(marks)).toEqual(new Set(["storage"]));
  });

  it("finds nothing of the server's for a member", () => {
    const found = (query: string) => searchSettings(query, context(member)).map((r) => r.row.id);
    for (const query of ["代理", "备份", "gitoxide", "托盘"]) {
      expect(found(query), query).toEqual([]);
    }
    // What their Agents may do is theirs to read; the sandbox's own settings are not.
    expect(found("沙箱")).toEqual(["access-level"]);
    expect(found("新增用户")).not.toContain("users");
    expect(found("归档")).toContain("archived");
  });
});
