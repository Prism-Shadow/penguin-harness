/**
 * Settings as a route (src/lib/settings-categories.ts): which pages a viewer has, where every old
 * page key lands, and how an address reads. What moved where is settings-map.test.ts's.
 *
 * - Given a request for a page the viewer does not have, or an unknown one, it resolves to their
 *   first page, the same either way.
 * - Given every old Settings page key, it lands on its new place; `plugin:<package>` on that
 *   plugin's page; a key only a contribution can place goes to `/settings?section=` for the page to
 *   resolve; no key at all opens `/settings`.
 * - Given a request carrying a machine or an anchor, the address carries them.
 * - Given an address, it reads back as its page and sub-page, scoped package names included, and
 *   anything outside `/settings` is not Settings.
 */
import { describe, expect, it } from "vitest";
import {
  LEGACY_SETTINGS_KEYS,
  parseSettingsPath,
  resolveSettingsCategory,
  settingsPath,
  settingsRequestPath,
  visibleSettingsCategories,
  type SettingsViewer,
} from "../src/lib/settings-categories";

const member: SettingsViewer = { isAdmin: false, sessionVia: "password" };

it("resolves a forbidden and an unknown page alike, to the viewer's first", () => {
  const visible = visibleSettingsCategories(member);
  expect(resolveSettingsCategory("server", visible)).toBe("appearance");
  expect(resolveSettingsCategory("nonsense", visible)).toBe("appearance");
  expect(resolveSettingsCategory(null, visible)).toBe("appearance");
  expect(resolveSettingsCategory("keyboard", visible)).toBe("keyboard");
});

describe("where an old Settings page key lands", () => {
  // Every key the Settings dialog, its contributed pages and old links ever sent.
  const expected: Record<string, string> = {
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
  };

  it("lands every old key on its new place", () => {
    expect(Object.keys(LEGACY_SETTINGS_KEYS).sort()).toEqual(Object.keys(expected).sort());
    for (const [key, path] of Object.entries(expected)) {
      expect(settingsRequestPath(key), key).toBe(path);
    }
  });

  it("lands an old category name where its settings are, and a plugin page on its page", () => {
    expect(settingsRequestPath("notifications")).toBe("/settings/chat#notifications");
    expect(settingsRequestPath("about")).toBe("/settings/general#version");
    expect(settingsRequestPath("plugin:@penguinharness/computer-use")).toBe(
      "/settings/plugins/@penguinharness/computer-use",
    );
    expect(settingsRequestPath("plugin:")).toBe("/plugins");
  });

  it("leaves a key only a contribution can place to the page, and opens Settings for no key", () => {
    expect(settingsRequestPath("browser")).toBe("/settings?section=browser");
    expect(settingsRequestPath(undefined)).toBe("/settings");
    expect(settingsRequestPath("")).toBe("/settings");
  });

  it("carries a machine and an anchor", () => {
    expect(settingsRequestPath("sandbox", { machine: "m1" })).toBe("/settings/access?machine=m1");
    expect(settingsRequestPath("plugins", { machine: "m 2" })).toBe(
      "/plugins?view=sources&machine=m+2",
    );
    expect(settingsRequestPath("network", { anchor: "proxy" })).toBe("/settings/server#proxy");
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
    const path = settingsPath({ category: "access", sub: ["@penguinharness/sandbox-bwrap"] });
    expect(path).toBe("/settings/access/@penguinharness/sandbox-bwrap");
    expect(parseSettingsPath(path)?.sub.join("/")).toBe("@penguinharness/sandbox-bwrap");
  });
});
