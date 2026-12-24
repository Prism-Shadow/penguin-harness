/**
 * The drawn keyboard's data (library/setting/src/web/lib/shortcuts/key-map.ts).
 *
 * - A key names the command that fires on it with the held modifiers, and else whether it is free,
 *   shared, kept or only types, by who really has it on this host.
 * - The keys of a row fill the same width in every form, and a layout says which form it needs.
 * - The sets of modifiers in use come with their counts, the simplest first; in the desktop app the
 *   keys of its menu are taken as well.
 */
import { describe, expect, it } from "vitest";
import {
  NO_MODIFIERS,
  ROW_SPAN,
  drawnRows,
  keyUse,
  layerKey,
  layersInUse,
  looksIso,
} from "@prismshadow/penguin-library-setting/web/lib/shortcuts/key-map";
import { S, setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { isBindableChord, normalizeChord, parseChord } from "../src/lib/shortcuts/chord";
import { relocateChord } from "../src/lib/shortcuts/match";
import { SHORTCUT_COMMANDS, defaultChord } from "../src/lib/shortcuts/registry";
import { browserReserved, keptFor, systemReserved } from "../src/lib/shortcuts/reserved";
import type { Chord, CommandId, HostKind, Platform } from "../src/lib/shortcuts/types";

const PLATFORMS: Platform[] = ["mac", "windows", "linux"];

function use(
  chord: string,
  platform: Platform = "mac",
  host: HostKind = "browser",
  own: Partial<Record<CommandId, string | null>> = {},
  layout: ReadonlyMap<string, string> | null = null,
) {
  const keymap = new Map<CommandId, Chord | null>(
    SHORTCUT_COMMANDS.map((cmd) => {
      const chord = defaultChord(cmd, platform, host);
      return [cmd.id, chord === null || layout === null ? chord : relocateChord(chord, layout)];
    }),
  );
  for (const [id, text] of Object.entries(own)) {
    keymap.set(id as CommandId, text === null ? null : parseChord(text));
  }
  return keyUse(normalizeChord(parseChord(chord)!, platform), {
    keymap,
    commands: SHORTCUT_COMMANDS,
    platform,
    host,
    layout,
    isOverride: (id) => id in own,
  });
}

describe("what a key does", () => {
  it("is the command bound to it with exactly the held modifiers", () => {
    expect(use("Mod+KeyK")).toEqual({ kind: "command", id: "search.open" });
    expect(use("Mod+KeyK", "windows")).toEqual({ kind: "command", id: "search.open" });
    expect(use("Mod+Alt+Shift+KeyK").kind).toBe("free");
    expect(use("Mod+Slash", "mac", "browser", { "search.open": "Mod+Slash" })).toEqual({
      kind: "command",
      id: "search.open",
    });
    expect(use("Mod+KeyK", "mac", "browser", { "search.open": null }).kind).toBe("shared");
  });

  it("of two commands is the one that fires, the person's own", () => {
    expect(use("Mod+KeyB", "mac", "browser", { "chat.new": "Mod+KeyB" })).toEqual({
      kind: "command",
      id: "chat.new",
    });
  });

  it("names only who has the key on this host", () => {
    // A tab never receives it; in the desktop app nobody else has it.
    expect(use("Mod+KeyT", "mac", "browser").kind).toBe("reserved");
    expect(use("Mod+KeyT", "mac", "desktop").kind).toBe("free");
    // The menu's Reload gives way to the page; the system's Spotlight never does.
    expect(use("Mod+KeyR", "mac", "desktop")).toEqual({ kind: "menu", item: "reload" });
    for (const host of ["browser", "desktop"] as const) {
      expect(use("Mod+Space", "mac", host).kind, host).toBe("reserved");
    }
    expect(use("Mod+KeyD", "mac", "browser").kind).toBe("shared");
    expect(use("Mod+KeyD", "mac", "desktop").kind).toBe("free");
  });

  it("goes by what the keys type: on a French keyboard Q, W and M stand elsewhere", () => {
    const french = new Map(
      Object.entries({
        ...{ KeyQ: "a", KeyA: "q", KeyW: "z", KeyZ: "w", Semicolon: "m", KeyM: "," },
        ...{ Comma: ";", Digit1: "&", Digit2: "é", KeyT: "t", KeyP: "p" },
      }),
    );
    const on = (chord: string, host: HostKind = "browser") =>
      use(chord, "mac", host, {}, french).kind;
    for (const kept of ["Mod+KeyZ", "Mod+Semicolon", "Mod+KeyT"]) {
      expect(on(kept), kept).toBe("reserved");
    }
    expect(on("Mod+KeyQ")).toBe("kept"); // select all
    expect(on("Mod+KeyM")).toBe("shared"); // the browser's settings, on the comma
    expect(on("Mod+KeyA", "desktop")).toBe("kept"); // Quit
    expect(on("Mod+Shift+KeyA", "desktop")).toBe("reserved"); // the system's Log Out
    // Tabs are chosen by the digit's place, whatever it types without Shift.
    expect(on("Mod+Digit1")).toBe("reserved");
  });

  it("calls no key free that the system takes as it comes", () => {
    const taken: [Platform, string[]][] = [
      ["mac", ["Mod+Shift+Digit3", "Mod+Shift+Digit4", "Mod+Shift+Digit5", "Mod+Shift+KeyQ"]],
      ["mac", ["Mod+Alt+Escape", "Mod+Ctrl+KeyQ", "Mod+Ctrl+Space", "Mod+Alt+KeyD", "Mod+Tab"]],
      ["windows", ["Alt+Tab", "Alt+Escape", "Alt+Space", "Ctrl+Escape", "Ctrl+Shift+Escape"]],
      ["linux", ["Alt+Tab", "Alt+Space"]],
    ];
    for (const [platform, chords] of taken) {
      for (const chord of chords) {
        for (const host of ["browser", "desktop"] as const) {
          expect(use(chord, platform, host).kind, `${platform} ${host} ${chord}`).toBe("reserved");
        }
      }
    }
  });

  it("in the desktop app is taken, free or the system's, and never the browser's", () => {
    for (const platform of PLATFORMS) {
      const kinds = new Set<string>();
      for (const { code } of drawnRows(platform, true).flat()) {
        for (const held of ["Mod", "Mod+Shift", "Mod+Alt", "Ctrl+Alt", "Alt"]) {
          const chord = parseChord(`${held}+${code}`);
          if (chord !== null && isBindableChord(normalizeChord(chord, platform), platform))
            kinds.add(use(`${held}+${code}`, platform, "desktop").kind);
        }
      }
      expect([...kinds].sort(), platform).toEqual(["command", "free", "kept", "menu", "reserved"]);
    }
  });

  it("is kept for copying, cutting, pasting, selecting all and quitting, a key set before aside", () => {
    for (const platform of PLATFORMS) {
      for (const host of ["browser", "desktop"] as const) {
        for (const [key, item] of [
          ["KeyC", "copy"],
          ["KeyX", "cut"],
          ["KeyV", "paste"],
          ["KeyA", "selectAll"],
        ]) {
          expect(use(`Mod+${key}`, platform, host), `${platform} ${key}`).toEqual({
            kind: "kept",
            item,
          });
        }
        for (const cmd of SHORTCUT_COMMANDS) {
          const chord = defaultChord(cmd, platform, host);
          if (chord !== null) expect(keptFor(chord, platform), cmd.id).toBeNull();
        }
      }
    }
    expect(use("Mod+KeyQ", "mac", "desktop")).toEqual({ kind: "kept", item: "quit" });
    expect(use("Mod+KeyC", "mac", "desktop", { "chat.new": "Mod+KeyC" })).toEqual({
      kind: "command",
      id: "chat.new",
    });
  });

  it("is typing without a modifier that a shortcut needs, a function key aside", () => {
    for (const chord of ["KeyA", "Shift+KeyA", "Alt+KeyA"]) {
      expect(use(chord).kind, chord).toBe("typing");
    }
    expect(use("F2").kind).toBe("free");
  });

  it("calls kept by the system nothing that a browser tab could take", () => {
    for (const platform of PLATFORMS) {
      for (const text of ["Alt+F4", "Mod+Space", "Mod+Tab", "Ctrl+ArrowUp"]) {
        const chord = parseChord(text)!;
        if (systemReserved(chord, platform)) {
          expect(browserReserved(chord, platform), `${platform} ${text}`).toBe(true);
        }
      }
    }
    expect(systemReserved(parseChord("Mod+KeyW")!, "mac")).toBe(false);
  });
});

describe("the keys drawn", () => {
  it("fill every row, each key once, in both forms", () => {
    for (const platform of PLATFORMS) {
      for (const iso of [false, true]) {
        const rows = drawnRows(platform, iso);
        const codes = rows.flat().map((key) => key.code);
        expect(new Set(codes).size).toBe(codes.length);
        expect(codes.includes("IntlBackslash")).toBe(iso);
        rows.forEach((row, index) => {
          let width = row.reduce((sum, key) => sum + (key.code === "ArrowUp" ? 0 : key.span), 0);
          // The ISO Enter's foot stands in the row below it.
          if (iso && index === 3) width += 5;
          expect(width, `${platform} ${iso ? "ISO" : "ANSI"} row ${index}`).toBe(ROW_SPAN);
        });
      }
    }
  });

  it("have a place for every key a command has by default", () => {
    for (const platform of PLATFORMS) {
      const codes = drawnRows(platform, false)
        .flat()
        .map((key) => key.code);
      for (const host of ["browser", "desktop"] as const) {
        for (const cmd of SHORTCUT_COMMANDS) {
          const chord = defaultChord(cmd, platform, host);
          if (chord !== null) expect(codes, cmd.id).toContain(chord.code);
        }
      }
    }
  });

  it("take the European form from what the key beside Enter types", () => {
    expect(looksIso(null)).toBe(false);
    expect(looksIso(new Map([["KeyA", "a"]]))).toBe(false);
    expect(looksIso(new Map([["Backslash", "\\"]]))).toBe(false);
    expect(looksIso(new Map([["Backslash", "#"]]))).toBe(true);
  });

  it("carry a short name for every command, in both languages", () => {
    for (const dict of [zh, en]) {
      setActiveStrings(dict);
      const names = SHORTCUT_COMMANDS.map(({ id }) => S.shortcuts.keyNames[id]);
      expect(new Set(names).size).toBe(names.length);
      const menu = Object.values(S.shortcuts.menuNames);
      expect(new Set(menu).size).toBe(menu.length);
      for (const name of [...names, ...menu])
        expect(name.length).toBeLessThanOrEqual(dict === zh ? 3 : 8);
    }
    setActiveStrings(zh);
  });
});

describe("the modifiers in use", () => {
  it("come with how many commands they hold, one modifier before two", () => {
    const keymap = new Map<CommandId, Chord | null>([
      ["palette.toggle", parseChord("Mod+Shift+KeyP")],
      ["search.open", parseChord("Mod+KeyK")],
      ["find.open", parseChord("Mod+KeyF")],
      ["chat.new", parseChord("F2")],
    ]);
    const layers = layersInUse(keymap, SHORTCUT_COMMANDS);
    expect(layers.map(({ layer, count }) => [layerKey(layer), count])).toEqual([
      [layerKey(NO_MODIFIERS), 1],
      ["mod", 2],
      ["shift+mod", 1],
    ]);
  });

  it("count the menu's keys too, once where a command has taken one over", () => {
    const keymap = new Map<CommandId, Chord | null>([["search.open", parseChord("Mod+KeyR")]]);
    const menu = ["Mod+KeyR", "Mod+KeyC", "Mod+Shift+KeyZ"].map((text) => parseChord(text)!);
    const layers = layersInUse(keymap, SHORTCUT_COMMANDS, menu);
    expect(layers.map(({ layer, count }) => [layerKey(layer), count])).toEqual([
      ["mod", 2],
      ["shift+mod", 1],
    ]);
  });
});
