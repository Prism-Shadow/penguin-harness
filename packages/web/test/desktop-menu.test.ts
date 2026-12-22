// @vitest-environment jsdom
/**
 * The desktop app's menu bar, served by the page (src/web-app/desktop-menu.ts).
 *
 * - Given the desktop app on a Mac, the menu is told every command the page answers with the key it
 *   has now, and null for one without a key or with a key no menu can show.
 * - Given a key changed in Settings › Keyboard, or a keyboard layout that arrives, it is told again.
 * - Given a panel the keyboard is in, the menu closes its tab from the moment one is there, however
 *   it was opened, until the last one is gone, however it was closed.
 * - Given an entry chosen in the menu, the command's own handler runs, once.
 * - Given an open dialog, an entry runs nothing behind it, like its key; the palette still opens.
 * - Given a command the page does not offer the menu, or does not know, nothing runs.
 * - Given the page signed out, the menu is told that nothing answers, and hears no more of keys.
 */
import { createElement as h, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dock, DockHeader, DockTab, DockTabList } from "@prismshadow/penguin-kit";
import * as dock from "@prismshadow/penguin-library-session/web/dock/dock-state";
import { onCommand, setShortcutBlocker } from "../src/lib/shortcuts/dispatcher";
import { setHostForTests, setPlatformForTests } from "../src/lib/shortcuts/platform";
import {
  applyKeyboardLayout,
  configureKeybindingsStoreForTests,
  setBinding,
} from "../src/lib/shortcuts/store";
import { parseChord } from "../src/lib/shortcuts/chord";
import { serveDesktopMenu } from "../src/web-app/desktop-menu";
import { mount, run, unmountAll } from "./helpers/dom";

/** The shell's side: what it was told last, and a menu to choose from. */
function fakeShell() {
  let listener: ((id: string, byKey: boolean) => void) | null = null;
  const shell = {
    told: [] as Array<Record<string, string | null>>,
    keys: () => shell.told.at(-1)!,
    choose: (id: string, byKey = false) => listener?.(id, byKey),
    bridge: {
      setKeys: (keys: Record<string, string | null>) => void shell.told.push(keys),
      onCommand: (next: (id: string, byKey: boolean) => void) => {
        listener = next;
        return () => {
          listener = null;
        };
      },
    },
  };
  return shell;
}

const undo: Array<() => void> = [];

beforeEach(() => {
  setPlatformForTests("mac");
  setHostForTests("desktop");
  const stored = new Map<string, string>();
  configureKeybindingsStoreForTests({
    storage: {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => void stored.set(key, value),
      removeItem: (key) => void stored.delete(key),
    },
    layout: null,
  });
});

afterEach(() => {
  for (const off of undo.splice(0)) off();
  setShortcutBlocker(null);
  setPlatformForTests(null);
  setHostForTests(null);
  configureKeybindingsStoreForTests({ storage: null, layout: null });
});

function serve() {
  const shell = fakeShell();
  const stop = serveDesktopMenu(shell.bridge);
  undo.push(stop);
  return { shell, stop };
}

/** Registers a handler that counts its runs. */
function counted(id: Parameters<typeof onCommand>[0]) {
  const runs = { count: 0 };
  undo.push(onCommand(id, () => void (runs.count += 1)));
  return runs;
}

describe("the keys beside the menu's entries", () => {
  it("are the page's own", () => {
    const { shell } = serve();
    expect(shell.keys()).toMatchObject({
      "chat.new": "Command+N",
      "sidebar.toggle": "Command+B",
      "dock.toggleRight": "Command+Alt+B",
      "terminal.toggle": "Control+`",
      "palette.toggle": "Command+Shift+P",
    });
    // A terminal's or an editor's own keys are no business of a menu.
    expect(shell.keys()).not.toHaveProperty(["terminal.close"]);
    expect(shell.keys()).not.toHaveProperty(["editor.save"]);
    // With no panel in front the menu closes the window.
    expect(shell.keys()).not.toHaveProperty(["dock.closeTab"]);
  });

  it("change with a binding, and go with one that is taken away", () => {
    const { shell } = serve();
    setBinding("chat.new", parseChord("Mod+Ctrl+ArrowUp"));
    expect(shell.keys()["chat.new"]).toBe("Command+Control+Up");
    setBinding("chat.new", null);
    expect(shell.keys()["chat.new"]).toBeNull();
  });

  it("are the characters the keyboard types", () => {
    const { shell } = serve();
    setBinding("sidebar.toggle", parseChord("Mod+Semicolon"));
    setBinding("find.all", parseChord("Mod+BracketLeft"));
    applyKeyboardLayout(
      new Map([
        ["Semicolon", "m"],
        ["BracketLeft", "ü"],
      ]),
    );
    expect(shell.keys()["sidebar.toggle"]).toBe("Command+M");
    expect(shell.keys()["find.all"]).toBeNull();
  });
});

/** The right panel, drawn from the dock's store, with the start page's one tile. */
function Panel() {
  useSyncExternalStore(dock.subscribeDock, dock.dockVersion);
  const keys = dock.dockTabs("right").map(dock.tabKey);
  const tab = (key: string) => h(DockTab, { key, value: key, onClose: () => {} } as never, key);
  return h(
    Dock,
    { value: dock.dockActiveKey("right"), open: true } as never,
    h(DockHeader, null, h(DockTabList, null, keys.map(tab))),
    h("p", { id: "start-page" }),
  );
}

it("offers to close a tab while the panel has one, though neither focus nor press said so", async () => {
  await mount(h(Panel));
  const { shell } = serve();
  const offered = () => "dock.closeTab" in shell.keys();
  const press = new Event("pointerdown", { bubbles: true });
  await run(() => void document.getElementById("start-page")!.dispatchEvent(press));
  expect(offered()).toBe(false);
  await run(() => dock.openNativePanel("workspace"));
  await vi.waitFor(() => expect(offered()).toBe(true));
  await run(() => dock.closePanel("workspace"));
  await vi.waitFor(() => expect(offered()).toBe(false));
  await unmountAll();
});

describe("an entry chosen in the menu", () => {
  it("runs the command's own handler, once", () => {
    const runs = counted("sidebar.toggle");
    const { shell } = serve();
    shell.choose("sidebar.toggle");
    expect(runs.count).toBe(1);
  });

  it("runs nothing behind an open dialog but the palette", () => {
    const sidebar = counted("sidebar.toggle");
    const palette = counted("palette.toggle");
    const { shell } = serve();
    setShortcutBlocker(() => true);
    shell.choose("sidebar.toggle");
    shell.choose("palette.toggle");
    expect([sidebar.count, palette.count]).toEqual([0, 1]);
  });

  it("runs nothing the menu was not told of", () => {
    const close = counted("terminal.close");
    const { shell } = serve();
    shell.choose("terminal.close");
    shell.choose("toString");
    expect(close.count).toBe(0);
  });
});

it("tells the menu nothing answers once the page is signed out", () => {
  const runs = counted("chat.new");
  const { shell, stop } = serve();
  stop();
  expect(shell.keys()).toEqual({});
  const told = shell.told.length;
  setBinding("chat.new", null);
  shell.choose("chat.new");
  expect(shell.told).toHaveLength(told);
  expect(runs.count).toBe(0);
});
