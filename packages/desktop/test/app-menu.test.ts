/**
 * The macOS menu bar.
 *
 * - Given either language, every entry has words of that language, and both bars have the same
 *   entries in the same places.
 * - Given the page's keys, each of its commands is there once and shows its own key, and none where
 *   it has none.
 * - Reload and the developer tools are nowhere but in the developer submenu.
 * - Given an install that cannot put the `penguin` command on the PATH, there is no entry for it;
 *   given one that cannot update, its entry is disabled.
 * - ⌘W closes a panel's tab while there is one to close and the window otherwise; ⇧⌘W closes the
 *   window at any time. Each key stands beside one entry.
 * - The Dock icon starts a chat or a window, in the menu bar's own words for them.
 */
import { describe, expect, it } from "vitest";
import { appMenu, dockMenu } from "../src/app-menu.js";
import type { AppMenuEntry, AppMenuInput } from "../src/app-menu.js";
import { MENU_COMMANDS } from "../src/menu-channel.js";
import type { MenuCommand } from "../src/menu-channel.js";

const KEYS = new Map<MenuCommand, string | null>([
  ["chat.new", "Command+N"],
  ["settings.open", "Command+,"],
  ["sidebar.toggle", null],
]);

const bar = (over: Partial<AppMenuInput> = {}) =>
  appMenu({
    appName: "PenguinHarness",
    locale: "en",
    keys: KEYS,
    closesTab: true,
    installsCli: true,
    updates: true,
    ...over,
  });

/** Every entry with the labels on the way to it, submenus opened. */
function entries(menus = bar()): Array<{ path: string; entry: AppMenuEntry }> {
  const walk = (path: string, list: AppMenuEntry[]): Array<{ path: string; entry: AppMenuEntry }> =>
    list.flatMap((entry) => {
      const here = "label" in entry ? `${path} > ${entry.label}` : path;
      return [{ path: here, entry }, ...("submenu" in entry ? walk(here, entry.submenu) : [])];
    });
  return menus.flatMap((menu) => walk(menu.label, menu.submenu));
}

/** An entry without its words: what it does and where it stands. */
const shape = (entry: AppMenuEntry): unknown =>
  "submenu" in entry ? entry.submenu.map(shape) : { ...entry, label: undefined };

describe("the macOS menu bar", () => {
  it("is the same bar in both languages, in the words of each", () => {
    const en = bar();
    const zh = bar({ locale: "zh" });
    expect(zh.map((menu) => menu.submenu.map(shape))).toEqual(
      en.map((menu) => menu.submenu.map(shape)),
    );
    for (const { path, entry } of entries(zh))
      if ("label" in entry) expect(entry.label, path).toMatch(/\p{Script=Han}/u);
    for (const { path, entry } of entries(en))
      if ("label" in entry) expect(entry.label, path).not.toMatch(/\p{Script=Han}/u);
  });

  it("has every command of the page once, with the page's key", () => {
    const commands = entries().flatMap(({ entry }) => ("command" in entry ? [entry] : []));
    expect(commands.map((entry) => entry.command).sort()).toEqual(
      Object.keys(MENU_COMMANDS).sort(),
    );
    const key = (id: MenuCommand) => commands.find((entry) => entry.command === id)!.accelerator;
    expect(key("chat.new")).toBe("Command+N");
    expect(key("settings.open")).toBe("Command+,");
    expect(key("sidebar.toggle")).toBeNull();
    // Not reported yet, as before the page has loaded.
    expect(key("find.open")).toBeNull();
  });

  it("closes the tab before the window, and the window always by its own key", () => {
    /** The keys that close, by what they close; Electron's key for the role is ⌘W. */
    const closing = (closesTab: boolean, key = "Command+W") =>
      entries(bar({ closesTab, keys: new Map([["dock.closeTab", key]]) })).flatMap(({ entry }) => {
        if ("command" in entry && entry.command === "dock.closeTab")
          return [`tab ${entry.accelerator}`];
        if (!("role" in entry) || entry.role !== "close") return [];
        return [`window ${entry.accelerator ?? "Command+W"}${entry.hidden ? ", not listed" : ""}`];
      });
    expect(closing(true)).toEqual(["tab Command+W", "window Shift+Command+W"]);
    const window = ["window Command+W", "window Shift+Command+W, not listed"];
    expect(closing(false)).toEqual(window);
    expect(closing(true, "Alt+Command+W")).toEqual(["tab Alt+Command+W", ...window]);
  });

  it("keeps reload and the developer tools in their own submenu", () => {
    const roles = ["reload", "forceReload", "toggleDevTools"];
    const found = entries().filter(({ entry }) => "role" in entry && roles.includes(entry.role));
    expect(found.map(({ path }) => path.split(" > ").slice(0, 2))).toEqual(
      roles.map(() => ["View", "Developer"]),
    );
  });

  it("offers the install and the update only where they can be done", () => {
    const actions = (over: Partial<AppMenuInput>) =>
      entries(bar(over)).flatMap(({ entry }) => ("action" in entry ? [entry] : []));
    expect(actions({}).map((entry) => entry.action)).toContain("install-cli");
    const neither = actions({ installsCli: false, updates: false });
    expect(neither.map((entry) => entry.action)).not.toContain("install-cli");
    expect(neither.find((entry) => entry.action === "check-updates")?.enabled).toBe(false);
  });

  it("offers the Dock icon a new chat and a new window, in the bar's words", () => {
    for (const locale of ["en", "zh"] as const) {
      const inBar = entries(bar({ locale })).flatMap(({ entry }) =>
        "command" in entry || "action" in entry ? [entry.label] : [],
      );
      const dock = dockMenu(locale);
      expect(dock).toHaveLength(2);
      for (const entry of dock) expect(inBar).toContain("label" in entry && entry.label);
    }
  });
});
