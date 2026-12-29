/**
 * Where the old Settings' addresses lead, and which pages a viewer has (src/lib/settings-map.ts,
 * src/lib/settings-categories.ts).
 *
 * - Any address of the old pages, and any key of the old dialog, leads to its new place in one
 *   step, and that place leads to itself.
 * - An administrator has eight pages, a member seven; a page the viewer doesn't have opens their
 *   first one.
 */
import { describe, expect, it } from "vitest";

import {
  LEGACY_SETTINGS_KEYS,
  SETTINGS_CATEGORIES,
  parseSettingsPath,
  resolveSettingsCategory,
  settingsPath,
  settingsRequestPath,
  visibleSettingsGroups,
  type SettingsCategoryKey,
  type SettingsViewer,
} from "../src/lib/settings-categories";
import { MOVED, SETTINGS_PAGES, isSettingsPage, newPlace } from "../src/lib/settings-map";
const admin: SettingsViewer = { isAdmin: true, sessionVia: "desktop" };
const member: SettingsViewer = { isAdmin: false, sessionVia: "password" };
const pagesOf = (viewer: SettingsViewer) =>
  visibleSettingsGroups(viewer).flatMap((group) => group.categories);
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
  const expected: Record<string, string> = {
    account: "/settings/account",
    "account#password": "/settings/account#password",
    usage: "/usage",
    "usage#currency": "/usage#currency",
    conversations: "/settings/storage",
    "conversations#storage": "/settings/storage#storage",
    "conversations#import-trace": "/settings/storage#import-trace",
    "conversations/archived": "/settings/storage/archived",
    "conversations/storage/temporary-files": "/settings/storage/temporary-files",
    "storage/storage/all-chats": "/settings/storage/all-chats",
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

  it("sends every old key, and what plugins ever linked to, to its new place", () => {
    const keys: Record<string, string> = {
      profile: "/settings/account",
      account: "/settings/account#password",
      general: "/settings/general",
      appearance: "/settings/appearance",
      shortcuts: "/settings/keyboard",
      archived: "/settings/storage/archived",
      proxy: "/settings/server#proxy",
      uploads: "/settings/server#uploads",
      resourceLimits: "/settings/server#limits",
      company: "/settings/account#company",
      agentApi: "/settings/server#agent-api",
      plugins: "/plugins?view=sources",
      moduleRequests: "/plugins?view=requests",
      sandbox: "/settings/access",
      users: "/settings/account#users",
      storage: "/settings/storage#storage",
      backup: "/settings/storage#backup",
      browser: "/settings/access#browser",
    };
    expect(Object.keys(LEGACY_SETTINGS_KEYS).sort()).toEqual(Object.keys(keys).sort());
    const others = {
      "plugin:@penguinharness/computer-use": "/settings/plugins/@penguinharness/computer-use",
      unknown: "/settings?section=unknown",
      "": "/settings",
    };
    for (const [key, path] of Object.entries({ ...keys, ...others })) {
      expect(settingsRequestPath(key), key).toBe(path);
    }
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

  it("opens a viewer's first page for one they don't have and one nobody has", () => {
    for (const asked of ["server", "nonsense", null]) {
      expect(resolveSettingsCategory(asked, pagesOf(member))).toBe("appearance");
    }
    expect(resolveSettingsCategory("keyboard", pagesOf(member))).toBe("keyboard");
  });
});

it("reads an address back as its page and sub-page, and nothing outside Settings", () => {
  const path = settingsPath({ category: "access", sub: ["@penguinharness/sandbox-bwrap"] });
  expect(path).toBe("/settings/access/@penguinharness/sandbox-bwrap");
  expect(parseSettingsPath(path)).toEqual({
    category: "access",
    sub: ["@penguinharness", "sandbox-bwrap"],
  });
  expect(parseSettingsPath("/settings/")).toEqual({ category: null, sub: [] });
  expect(parseSettingsPath("/settingsx")).toBeNull();
});
