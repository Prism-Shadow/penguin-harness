/**
 * The application menu and the App's pages (menu-bridge.ts on the page's side, menu-commands.ts on
 * the shell's), over one fake IPC.
 *
 * - Given a page that says which commands it has, a chosen entry reaches that page alone, and an
 *   entry that would do nothing there reaches nobody.
 * - Given a page that is still loading, the entry waits for it and runs once when it is ready; if
 *   that takes longer than anyone would wait, it does not run any more.
 * - Given a page that was reloaded, nothing is handed to it until it has reported again.
 * - Given a message from a page that is not the App's, nothing it says is taken.
 * - Given keys that are no accelerators, or commands the menu does not have, they are dropped, and
 *   the command stays without a key.
 * - Given a page that signed out, its entries answer nothing, and the keys drawn stay; so does the
 *   key of a command that would do nothing just now.
 */
import { describe, expect, it } from "vitest";
import { menuBridge } from "../src/menu-bridge.js";
import type { MenuBridge } from "../src/menu-bridge.js";
import { MENU_WAIT_MS, installMenuCommands } from "../src/menu-commands.js";
import type { MenuPage } from "../src/menu-commands.js";

type Listener = (event: unknown, ...args: unknown[]) => void;

function shell() {
  const main = new Map<string, Listener>();
  const state = { now: 0, changes: 0, strangers: new Set<MenuPage>() };
  const commands = installMenuCommands<{ page: MenuPage }>(
    { on: (channel, listener) => main.set(channel, listener as Listener) },
    {
      ownPage: ({ page }) => (state.strangers.has(page) ? null : page),
      changed: () => void (state.changes += 1),
      now: () => state.now,
    },
  );
  /** A window's page with its bridge, and what it was asked to run. */
  const page = () => {
    const renderer = new Map<string, Listener>();
    const contents: MenuPage = {
      send: (channel, ...args) => renderer.get(channel)?.({}, ...args),
    };
    const bridge: MenuBridge = menuBridge({
      on: (channel, listener) => renderer.set(channel, listener),
      send: (channel, ...args) => main.get(channel)?.({ page: contents }, ...args),
    });
    const ran: Array<[string, boolean]> = [];
    const stop = bridge.onCommand((id, byKey) => ran.push([id, byKey]));
    return { contents, bridge, ran, stop };
  };
  return { commands, state, page };
}

describe("a chosen entry", () => {
  it("reaches the page it was chosen over, and no other", () => {
    const { commands, page } = shell();
    const [one, two] = [page(), page()];
    one.bridge.setKeys({ "chat.new": "Command+N" });
    two.bridge.setKeys({ "chat.new": "Command+N" });
    commands.run(two.contents, "chat.new", true);
    commands.run(two.contents, "find.open", false);
    expect(one.ran).toEqual([]);
    expect(two.ran).toEqual([["chat.new", true]]);
    two.stop();
    commands.run(two.contents, "chat.new", false);
    expect(two.ran).toHaveLength(1);
  });

  it("waits for a page that is loading, and runs once", () => {
    const { commands, page } = shell();
    const loading = page();
    expect(commands.answers(loading.contents, "settings.open")).toBeNull();
    commands.run(loading.contents, "settings.open", false);
    commands.navigated(loading.contents);
    expect(loading.ran).toEqual([]);
    loading.bridge.setKeys({ "settings.open": "Command+," });
    loading.bridge.setKeys({ "settings.open": "Command+," });
    expect(loading.ran).toEqual([["settings.open", false]]);
  });

  it("is forgotten when the page takes too long", () => {
    const { commands, state, page } = shell();
    const slow = page();
    commands.run(slow.contents, "settings.open", false);
    state.now = MENU_WAIT_MS + 1;
    slow.bridge.setKeys({ "settings.open": "Command+," });
    expect(slow.ran).toEqual([]);
  });

  it("is not handed to a page that was replaced", () => {
    const { commands, page } = shell();
    const reloaded = page();
    reloaded.bridge.setKeys({ "sidebar.toggle": "Command+B" });
    commands.navigated(reloaded.contents);
    expect(commands.answers(reloaded.contents, "sidebar.toggle")).toBeNull();
  });
});

describe("what a page says", () => {
  it("counts only from the App's own pages", () => {
    const { commands, state, page } = shell();
    const stranger = page();
    state.strangers.add(stranger.contents);
    stranger.bridge.setKeys({ "chat.new": "Command+Q" });
    expect(commands.keys().size).toBe(0);
    expect(commands.answers(stranger.contents, "chat.new")).toBeNull();
    expect(state.changes).toBe(0);
  });

  it("gives a key only where Electron can read it", () => {
    const { commands, page } = shell();
    const { bridge } = page();
    bridge.setKeys({
      "chat.new": "Command+Shift+N",
      "terminal.toggle": "Control+`",
      "palette.toggle": "Command+F12",
      "find.open": "Command+",
      "find.all": "Hyper+F",
      "sidebar.toggle": "Command+ü",
      "sessions.search": 7 as unknown as string,
      "made.up": "Command+Y",
    });
    expect(Object.fromEntries(commands.keys())).toEqual({
      "chat.new": "Command+Shift+N",
      "terminal.toggle": "Control+`",
      "palette.toggle": "Command+F12",
      "find.open": null,
      "find.all": null,
      "sidebar.toggle": null,
      "sessions.search": null,
    });
  });

  it("keeps the key of a command that would do nothing just now", () => {
    const { commands, page } = shell();
    const [one, two] = [page(), page()];
    const keys = { "chat.new": "Command+N", "find.open": "Command+F" };
    one.bridge.setKeys(keys);
    two.bridge.setKeys(keys, ["find.open"]);
    expect(commands.answers(one.contents, "find.open")).toBe(true);
    expect(commands.answers(two.contents, "find.open")).toBe(false);
    expect(commands.answers(two.contents, "chat.new")).toBe(true);
    expect(commands.keys().get("find.open")).toBe("Command+F");
    commands.run(two.contents, "find.open", false);
    expect(two.ran).toEqual([]);
    two.bridge.setKeys(keys);
    commands.run(two.contents, "find.open", false);
    expect(two.ran).toEqual([["find.open", false]]);
  });

  it("leaves the keys drawn when it signs out, with nothing answering", () => {
    const { commands, page } = shell();
    const { bridge, contents, ran } = page();
    bridge.setKeys({ "chat.new": "Command+N" });
    bridge.setKeys({});
    expect(commands.answers(contents, "chat.new")).toBe(false);
    commands.run(contents, "chat.new", false);
    expect(ran).toEqual([]);
    expect(commands.keys().get("chat.new")).toBe("Command+N");
  });
});
