/**
 * The Keyboard settings page (library/setting/src/web/keyboard-page.tsx), rendered to static
 * markup against an injected keymap.
 *
 * - Every command is listed under its group, in either language.
 * - A chord is drawn the way the platform writes it.
 * - A row can be reset only when overridden, and "Reset all" is enabled only when something is.
 * - No default sits on a chord the browser keeps; a binding on one is marked on either host. A
 *   chord the browser also uses gets a note, and in the desktop app the desktop menu's claim is
 *   named first. A note follows a new binding at once.
 * - A command shadowing a global one is named, and a same-scope clash is reported on both rows.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KeyboardPage as ShortcutsSection } from "@prismshadow/penguin-library-setting/web/keyboard-page";
import { S, setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { parseChord } from "../src/lib/shortcuts/chord";
import { setHostForTests, setPlatformForTests } from "../src/lib/shortcuts/platform";
import { SHORTCUT_COMMANDS, defaultChord } from "../src/lib/shortcuts/registry";
import { browserCommon } from "../src/lib/shortcuts/reserved";
import {
  KEYBINDINGS_KEY,
  configureKeybindingsStoreForTests,
  setBinding,
} from "../src/lib/shortcuts/store";
import { memoryStorage } from "./helpers/storage";

/** A keybindings mirror holding `doc`, or nothing. */
const keybindings = (doc?: object) =>
  memoryStorage(doc === undefined ? {} : { [KEYBINDINGS_KEY]: JSON.stringify(doc) });

const render = (): string => renderToStaticMarkup(createElement(ShortcutsSection));
const count = (html: string, needle: string): number => html.split(needle).length - 1;

beforeEach(() => {
  setPlatformForTests("linux");
  setHostForTests("browser");
  configureKeybindingsStoreForTests({ storage: keybindings(), layout: null });
});

afterEach(() => {
  setActiveStrings(zh);
  setPlatformForTests(null);
  setHostForTests(null);
  configureKeybindingsStoreForTests({ storage: null, layout: null });
});

describe("ShortcutsSection", () => {
  it("lists every command under its group with its icon and what it does, in both dictionaries", () => {
    for (const dict of [zh, en]) {
      setActiveStrings(dict);
      const html = render();
      // A marked command's last word shares an unbreakable span with its mark, so read the text.
      const text = html.replace(/<[^>]*>/g, "").replace(/\u00A0/g, " ");
      for (const cmd of SHORTCUT_COMMANDS) {
        expect(text).toContain(dict.shortcuts.commands[cmd.id]);
        expect(text, `what ${cmd.id} does`).toContain(dict.settingsPage.commandHints[cmd.id]);
      }
      // Every command's row and the reset's carry a drawing, so names start at one place.
      expect(count(html, 'data-slot="item-media"')).toBe(SHORTCUT_COMMANDS.length + 1);
      for (const group of ["general", "panels", "terminal", "editor"] as const) {
        expect(count(html, `>${dict.shortcuts.groups[group]}<`)).toBe(1);
      }
    }
  });

  it("draws the chord the platform writes", () => {
    const linux = render();
    // One kit Kbd per key (its own data-slot and classes on the tag).
    const key = (name: string) => new RegExp(`<kbd[^>]*>${name}</kbd>`);
    expect(linux).toMatch(key("Ctrl"));
    expect(linux).toMatch(key("Alt"));
    expect(linux).toMatch(key("P"));
    setPlatformForTests("mac");
    configureKeybindingsStoreForTests({});
    const mac = render();
    // A square for each, and one shortcut to a screen reader.
    for (const sign of ["⇧", "⌥", "⌘", "P", "S"]) expect(mac).toMatch(key(sign));
    expect(mac).toContain('role="img" aria-label="⇧⌘P"');
    expect(mac).not.toMatch(key("⇧⌘P"));
    expect(mac).not.toContain("Ctrl");
  });

  it("names each key button by its command and its keys, for a screen reader", () => {
    setPlatformForTests("mac");
    configureKeybindingsStoreForTests({
      storage: keybindings({ v: 1, mac: { "editor.save": null } }),
    });
    const html = render();
    const { commands, unbound } = S.shortcuts;
    expect(html).toContain(`aria-label="${commands["palette.toggle"]}: ⇧⌘P"`);
    expect(html).toContain(`aria-label="${commands["editor.save"]}: ${unbound}"`);
  });

  it("offers the per-row reset only on an overridden row, and Reset all only when something is", () => {
    const clean = render();
    expect(count(clean, `aria-label="${S.shortcuts.resetRow}: `)).toBe(0);
    const resetAll = new RegExp(
      `<button(?=[^>]* aria-disabled="true")[^>]* aria-label="${S.shortcuts.resetAll}"`,
    );
    expect(clean).toMatch(resetAll);

    configureKeybindingsStoreForTests({
      storage: keybindings({ v: 1, linux: { "editor.save": null } }),
    });
    const one = render();
    expect(count(one, `aria-label="${S.shortcuts.resetRow}: `)).toBe(1);
    expect(one).toContain(S.shortcuts.unbound);
    expect(one).not.toMatch(resetAll);
  });

  it("puts no default on a chord the browser keeps, and marks a binding on one in the browser and names its desktop menu equivalent", () => {
    expect(render()).not.toContain(S.shortcuts.browserReserved);
    configureKeybindingsStoreForTests({
      storage: keybindings({ v: 1, linux: { "terminal.close": "Mod+KeyW" } }),
    });
    for (const host of ["browser", "desktop"] as const) {
      setHostForTests(host);
      const html = render();
      expect(count(html, S.shortcuts.browserReserved), host).toBe(host === "browser" ? 1 : 0);
      if (host === "desktop") expect(html).toContain(S.shortcuts.desktopMenuReserved);
    }
  });

  it("notes a chord the browser also uses, and names the desktop menu's claim first in the desktop app", () => {
    // Whatever defaults already share a chord with the browser, binding a command whose default
    // shares none onto the browser's Reload adds one note.
    const atDefaults = count(render(), S.shortcuts.browserCommon);
    const quiet = SHORTCUT_COMMANDS.find((cmd) => {
      const chord = defaultChord(cmd, "linux");
      return cmd.scope === "global" && chord !== null && !browserCommon(chord, "linux");
    })!;
    configureKeybindingsStoreForTests({
      storage: keybindings({ v: 1, linux: { [quiet.id]: "Mod+KeyR" } }),
    });
    expect(count(render(), S.shortcuts.browserCommon)).toBe(atDefaults + 1);
    setHostForTests("desktop");
    const desktop = render();
    // A desktop menu shortcut is relevant on this host, while browser-only claims are not.
    expect(count(desktop, S.shortcuts.desktopMenuReserved)).toBe(1);
    expect(count(desktop, S.shortcuts.browserCommon)).toBe(0);
  });

  it("says nothing of the kind of a command that leaves its key alone when it has nothing to do", () => {
    const undo = SHORTCUT_COMMANDS.find((cmd) => cmd.id === "notice.undo")!;
    expect(browserCommon(defaultChord(undo, "linux")!, "linux")).toBe(true);
    const shared = SHORTCUT_COMMANDS.filter((cmd) => {
      const chord = defaultChord(cmd, "linux");
      return chord !== null && browserCommon(chord, "linux");
    });
    expect(count(render(), S.shortcuts.browserCommon)).toBe(shared.length - 1);
  });

  it("shows a binding's note as soon as the binding lands", () => {
    expect(count(render(), S.shortcuts.browserReserved)).toBe(0);
    setBinding("palette.toggle", parseChord("Mod+KeyT"));
    expect(count(render(), S.shortcuts.browserReserved)).toBe(1);
  });

  it("says which command shadows a global one", () => {
    configureKeybindingsStoreForTests({
      storage: keybindings({ v: 1, linux: { "palette.toggle": "Ctrl+Alt+Backquote" } }),
    });
    const html = render();
    expect(
      count(
        html,
        `${S.shortcuts.conflictShadowed(
          S.shortcuts.commands["terminal.close"],
          S.shortcuts.scopes.terminal,
        )}</p>`,
      ),
    ).toBe(1);
  });

  it("keeps the room of the longest warnings in every row, in both dictionaries", () => {
    for (const dict of [zh, en]) {
      setActiveStrings(dict);
      const kept = [
        ...render()
          .replaceAll("&quot;", "”")
          .matchAll(/data-room="([^"]*)"/g),
      ].map((m) => m[1]!.length);
      const { commands, scopes, conflictWins, conflictLoses, conflictShadowed } = dict.shortcuts;
      const names = Object.values(commands);
      const longest = (all: string[]) => Math.max(...all.map((text) => text.length));
      const same = longest(names.flatMap((name) => [conflictWins(name), conflictLoses(name)]));
      const shadowed = longest([
        conflictShadowed(commands["terminal.close"], scopes.terminal),
        conflictShadowed(commands["editor.save"], scopes.editor),
      ]);
      expect(kept).toEqual(SHORTCUT_COMMANDS.flatMap(() => [same, shadowed]));
    }
  });

  it("keeps the place of the browser's mark after every name that has none", () => {
    const html = render();
    // The keys of a row are a picture to a screen reader too.
    const marks = count(html, 'role="img"') - count(html, 'data-slot="kbd-group"');
    expect(marks).toBeGreaterThan(0);
    expect(marks + count(html, "inline-block size-3.5")).toBe(SHORTCUT_COMMANDS.length);
  });

  it("reports a same-scope clash on both rows", () => {
    configureKeybindingsStoreForTests({
      storage: keybindings({ v: 1, linux: { "palette.toggle": "Ctrl+Backquote" } }),
    });
    const html = render();
    // The one a person chose opens, and the other says who has its keys.
    expect(html).toContain(S.shortcuts.conflictWins(S.shortcuts.commands["terminal.toggle"]));
    expect(html).toContain(S.shortcuts.conflictLoses(S.shortcuts.commands["palette.toggle"]));
    // In the place of what each does, which goes on holding it: a line more, or one less, would move
    // every row under the pointer.
    const room = (id: "terminal.toggle" | "palette.toggle" | "chat.new") =>
      `data-room="${S.settingsPage.commandHints[id]}"`;
    expect(html).toContain(room("terminal.toggle"));
    expect(html).toContain(room("palette.toggle"));
    expect(html).not.toContain(room("chat.new"));
  });

  it("on a German keyboard names the keys as they are written there, and marks no default", () => {
    setPlatformForTests("mac");
    setHostForTests("desktop");
    configureKeybindingsStoreForTests({
      storage: keybindings(),
      layout: new Map([
        ["KeyY", "z"],
        ["KeyZ", "y"],
      ]),
    });
    const html = render();
    expect(html).toContain(`aria-label="${S.shortcuts.commands["notice.undo"]}: ⌘Z"`);
    expect(html).not.toContain(S.shortcuts.desktopMenuReserved);
  });

  it("says on a folded group that keys are taken twice only when a row in it says so", () => {
    const { groupConflict } = S.shortcuts;
    const editor = SHORTCUT_COMMANDS.filter((cmd) => cmd.group === "editor").length;
    const terminal = SHORTCUT_COMMANDS.filter((cmd) => cmd.group === "terminal").length;
    // The editor keeps its Save, so the row of New chat says it.
    setBinding("chat.new", parseChord("Mod+KeyS"));
    expect(render()).not.toContain(groupConflict(editor));
    setBinding("chat.new", parseChord("Ctrl+Backquote"));
    expect(render()).toContain(groupConflict(terminal));
  });
});
