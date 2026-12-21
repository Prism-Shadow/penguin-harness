/**
 * Settings as a route (src/lib/settings-categories.ts): which categories a viewer has, where every
 * old page key lands, and how an address reads.
 *
 * - Given an admin in a browser, every category but This device is listed, in the sidebar's
 *   order and groups; Backup & move only while the backup plugin contributes it.
 * - Given a member, no server category is listed (users, sandbox, network, backup, developer), and
 *   Plugins only while a plugin has a part for every viewer.
 * - Given the desktop app's own window, This device is listed; in a browser it is not.
 * - Given a request for a category the viewer does not have, or an unknown one, it resolves to
 *   their first category, the same either way.
 * - Given every old Settings page key, it lands on its new place; a category name lands on the
 *   category; `plugin:<package>` on that plugin's page under Plugins; a key only a contribution can
 *   place goes to `/settings?section=` for the page to resolve; no key at all opens `/settings`.
 * - Given a request carrying a machine or an anchor, the address carries them.
 * - Given an address, it reads back as its category and sub-page, scoped package names included,
 *   and anything outside `/settings` is not Settings.
 */
import { describe, expect, it } from "vitest";
import {
  LEGACY_SETTINGS_KEYS,
  categoryVisible,
  parseSettingsPath,
  resolveSettingsCategory,
  settingsPath,
  settingsRequestPath,
  visibleSettingsCategories,
  visibleSettingsGroups,
  type SettingsContributions,
  type SettingsViewer,
} from "../src/lib/settings-categories";

const admin: SettingsViewer = { isAdmin: true, sessionVia: "password" };
const member: SettingsViewer = { isAdmin: false, sessionVia: "password" };
const desktopAdmin: SettingsViewer = { isAdmin: true, sessionVia: "desktop" };
const withBackup: SettingsContributions = {
  categories: new Set(["backup", "conversations"]),
  personalPluginParts: true,
};

describe("the categories a viewer has", () => {
  it("lists an admin's in sidebar order and groups, Backup & move only with its plugin", () => {
    expect(visibleSettingsGroups(admin, withBackup)).toEqual([
      { key: "account", categories: ["account", "usage", "conversations"] },
      { key: "app", categories: ["general", "appearance", "notifications", "keyboard"] },
      { key: "admin", categories: ["users", "sandbox", "network", "backup"] },
      { key: "extend", categories: ["plugins", "developer"] },
      { key: "about", categories: ["about"] },
    ]);
    expect(visibleSettingsCategories(admin)).not.toContain("backup");
  });

  it("keeps every server category from a member, and Plugins unless a plugin has a part for them", () => {
    expect(visibleSettingsCategories(member, withBackup)).toEqual([
      "account",
      "usage",
      "conversations",
      "general",
      "appearance",
      "notifications",
      "keyboard",
      "plugins",
      "about",
    ]);
    expect(
      visibleSettingsCategories(member, { categories: new Set(), personalPluginParts: false }),
    ).not.toContain("plugins");
  });

  it("lists This device in the desktop app's own window only", () => {
    expect(categoryVisible("device", desktopAdmin)).toBe(true);
    expect(categoryVisible("device", admin)).toBe(false);
    expect(visibleSettingsGroups(desktopAdmin)[1]).toEqual({
      key: "app",
      categories: ["general", "appearance", "notifications", "keyboard", "device"],
    });
  });

  it("resolves a forbidden and an unknown category alike, to the viewer's first", () => {
    const visible = visibleSettingsCategories(member);
    expect(resolveSettingsCategory("network", visible)).toBe("account");
    expect(resolveSettingsCategory("nonsense", visible)).toBe("account");
    expect(resolveSettingsCategory(null, visible)).toBe("account");
    expect(resolveSettingsCategory("keyboard", visible)).toBe("keyboard");
  });
});

describe("where an old Settings page key lands", () => {
  // Every key the Settings dialog, its contributed pages and old links ever sent.
  const expected: Record<string, string> = {
    profile: "/settings/account",
    account: "/settings/account#password",
    general: "/settings/general",
    appearance: "/settings/appearance",
    shortcuts: "/settings/keyboard",
    archived: "/settings/conversations/archived",
    proxy: "/settings/network#proxy",
    uploads: "/settings/network#uploads",
    resourceLimits: "/settings/network#limits",
    company: "/settings/users#company",
    agentApi: "/settings/developer#agent-api",
    plugins: "/settings/plugins/sources",
    moduleRequests: "/settings/plugins/requests",
    sandbox: "/settings/sandbox",
    users: "/settings/users",
    storage: "/settings/conversations#storage",
    backup: "/settings/backup",
  };

  it("lands every old key on its new place", () => {
    expect(Object.keys(LEGACY_SETTINGS_KEYS).sort()).toEqual(Object.keys(expected).sort());
    for (const [key, path] of Object.entries(expected)) {
      expect(settingsRequestPath(key), key).toBe(path);
    }
  });

  it("lands a category name on the category, and a plugin page on its page under Plugins", () => {
    expect(settingsRequestPath("notifications")).toBe("/settings/notifications");
    expect(settingsRequestPath("about")).toBe("/settings/about");
    expect(settingsRequestPath("plugin:@penguinharness/computer-use")).toBe(
      "/settings/plugins/@penguinharness/computer-use",
    );
    expect(settingsRequestPath("plugin:")).toBe("/settings/plugins");
  });

  it("leaves a key only a contribution can place to the page, and opens Settings for no key", () => {
    expect(settingsRequestPath("browser")).toBe("/settings?section=browser");
    expect(settingsRequestPath(undefined)).toBe("/settings");
    expect(settingsRequestPath("")).toBe("/settings");
  });

  it("carries a machine and an anchor", () => {
    expect(settingsRequestPath("sandbox", { machine: "m1" })).toBe("/settings/sandbox?machine=m1");
    expect(settingsRequestPath("plugins", { machine: "m 2" })).toBe(
      "/settings/plugins/sources?machine=m+2",
    );
    expect(settingsRequestPath("network", { anchor: "proxy" })).toBe("/settings/network#proxy");
    expect(settingsRequestPath("chromeExtension", { machine: null })).toBe(
      "/settings?section=chromeExtension",
    );
  });
});

describe("a Settings address", () => {
  it("reads back as its category and sub-page", () => {
    expect(parseSettingsPath("/settings")).toEqual({ category: null, sub: [] });
    expect(parseSettingsPath("/settings/")).toEqual({ category: null, sub: [] });
    expect(parseSettingsPath("/settings/plugins/@penguinharness/browser-automation")).toEqual({
      category: "plugins",
      sub: ["@penguinharness", "browser-automation"],
    });
    expect(parseSettingsPath("/settingsx")).toBeNull();
    expect(parseSettingsPath("/chat/settings")).toBeNull();
  });

  it("round-trips a sub-page's path", () => {
    const path = settingsPath({ category: "sandbox", sub: ["@penguinharness/sandbox-bwrap"] });
    expect(path).toBe("/settings/sandbox/@penguinharness/sandbox-bwrap");
    expect(parseSettingsPath(path)?.sub.join("/")).toBe("@penguinharness/sandbox-bwrap");
  });
});
