/**
 * The Shortcuts settings page (features/settings/shortcuts-section.tsx), rendered to static
 * markup against an injected keymap.
 *
 * - Every command is listed under its group, in either language.
 * - A chord is drawn the way the platform writes it; each binding is its own chip with its own
 *   remove button, and a recorded chord joins the command without dropping the default.
 * - A row can be reset only when overridden, and "Reset all" is enabled only when something is.
 * - No default sits on a chord the browser keeps; a binding on one is marked on either host. A
 *   chord the browser also uses gets a note, and in the desktop app the desktop menu's claim is
 *   named first. A note follows a new binding at once.
 * - A command shadowing a global one is named, and a same-scope clash is reported on both rows.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ShortcutsSection } from "@prismshadow/penguin-library-setting/web/shortcuts-section";
import { S, setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { parseChord } from "../src/lib/shortcuts/chord";
import { setHostForTests, setPlatformForTests } from "../src/lib/shortcuts/platform";
import { SHORTCUT_COMMANDS, defaultChord } from "../src/lib/shortcuts/registry";
import { browserCommon } from "../src/lib/shortcuts/reserved";
import {
  KEYBINDINGS_KEY,
  addBinding,
  configureKeybindingsStoreForTests,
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
  it("lists every command under its group, in both dictionaries", () => {
    for (const dict of [zh, en]) {
      setActiveStrings(dict);
      const html = render();
      for (const cmd of SHORTCUT_COMMANDS) expect(html).toContain(dict.shortcuts.commands[cmd.id]);
      for (const group of ["general", "panels", "terminal", "editor"] as const) {
        expect(count(html, `>${dict.shortcuts.groups[group]}<`)).toBe(1);
      }
    }
  });

  it("draws the chord the platform writes", () => {
    const linux = render();
    expect(linux).toContain("<kbd>Ctrl</kbd>");
    expect(linux).toContain("<kbd>Alt</kbd>");
    expect(linux).toContain("<kbd>P</kbd>");
    setPlatformForTests("mac");
    configureKeybindingsStoreForTests({});
    const mac = render();
    expect(mac).toContain("⇧⌘P");
    expect(mac).toContain("⌃⌥`");
    expect(mac).toContain("⌘S");
    expect(mac).not.toContain("Ctrl");
  });

  it("offers the per-row reset only on an overridden row, and Reset all only when something is", () => {
    const clean = render();
    expect(count(clean, `data-tooltip="${S.shortcuts.resetRow}"`)).toBe(0);
    const resetAll = new RegExp(`<button[^>]* disabled=""[^>]*>[^<]*${S.shortcuts.resetAll}`);
    expect(clean).toMatch(resetAll);

    configureKeybindingsStoreForTests({
      storage: keybindings({ v: 1, linux: { "editor.save": null } }),
    });
    const one = render();
    expect(count(one, `data-tooltip="${S.shortcuts.resetRow}"`)).toBe(1);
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

  it("draws each binding as a chip with its own remove button", () => {
    // Clean: every command holds one default binding, one chip and one remove button each.
    const clean = render();
    expect(count(clean, `data-tooltip="${S.shortcuts.removeBinding}"`)).toBe(
      SHORTCUT_COMMANDS.length,
    );
    expect(count(clean, "<kbd>P</kbd>")).toBe(1); // the palette row's default chip
    configureKeybindingsStoreForTests({
      storage: keybindings({ v: 1, linux: { "palette.toggle": ["Mod+Shift+KeyP", "Mod+KeyP"] } }),
    });
    const html = render();
    expect(count(html, `data-tooltip="${S.shortcuts.removeBinding}"`)).toBe(
      SHORTCUT_COMMANDS.length + 1,
    );
    expect(count(html, "<kbd>P</kbd>")).toBe(2); // the default chip and the added Ctrl+P one
  });

  it("adds a recorded chord to the command without dropping the default", () => {
    addBinding("palette.toggle", parseChord("Mod+KeyP")!);
    const html = render();
    expect(count(html, "<kbd>P</kbd>")).toBe(2);
    // The browser's own Print, taken over: the added chord is named on the row.
    expect(html).toContain(S.shortcuts.browserCommon);
  });

  it("shows a binding's note as soon as the binding lands", () => {
    expect(count(render(), S.shortcuts.browserReserved)).toBe(0);
    addBinding("palette.toggle", parseChord("Mod+KeyT")!);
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
        S.shortcuts.conflictShadowed(
          S.shortcuts.commands["terminal.close"],
          S.shortcuts.scopes.terminal,
        ),
      ),
    ).toBe(1);
  });

  it("reports a same-scope clash on both rows", () => {
    configureKeybindingsStoreForTests({
      storage: keybindings({ v: 1, linux: { "palette.toggle": "Ctrl+Backquote" } }),
    });
    const html = render();
    expect(html).toContain(S.shortcuts.conflictSame(S.shortcuts.commands["terminal.toggle"]));
    expect(html).toContain(S.shortcuts.conflictSame(S.shortcuts.commands["palette.toggle"]));
  });
});
