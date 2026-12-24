/**
 * The keys a command can't have, or only at a price (src/lib/shortcuts/reserved.ts).
 *
 * - Copy, Cut, Paste, Select all and Quit keep theirs on every platform, and no default is on one.
 * - What the system takes is dead in a browser tab as well.
 * - The tables go by what the keys type, as the layout tells it; digits stay at their place.
 */
import { describe, expect, it } from "vitest";
import { parseChord } from "../src/lib/shortcuts/chord";
import { SHORTCUT_COMMANDS, defaultChord } from "../src/lib/shortcuts/registry";
import {
  browserReserved,
  desktopReserved,
  keptFor,
  systemReserved,
} from "../src/lib/shortcuts/reserved";
import type { Chord, Platform } from "../src/lib/shortcuts/types";

const PLATFORMS: Platform[] = ["mac", "windows", "linux"];
const chord = (text: string): Chord => parseChord(text)!;
/** Off a Mac a chord is written with Mod for Ctrl. */
const pressed = (text: string, platform: Platform): Chord =>
  chord(platform === "mac" ? text : text.replace("Ctrl+", "Mod+"));

describe("the keys kept for what every app does", () => {
  it("are those of Copy, Cut, Paste, Select all and Quit", () => {
    for (const platform of PLATFORMS) {
      expect(keptFor(chord("Mod+KeyC"), platform)).toBe("copy");
      expect(keptFor(chord("Mod+KeyX"), platform)).toBe("cut");
      expect(keptFor(chord("Mod+KeyV"), platform)).toBe("paste");
      expect(keptFor(chord("Mod+KeyA"), platform)).toBe("selectAll");
      // Windows closes with Alt+F4 and has no key for Quit.
      expect(keptFor(chord("Mod+KeyQ"), platform)).toBe(platform === "windows" ? null : "quit");
      expect(keptFor(chord("Mod+Shift+KeyC"), platform)).toBeNull();
      expect(keptFor(chord("Mod+KeyR"), platform)).toBeNull();
    }
  });

  it("are no command's by default", () => {
    for (const platform of PLATFORMS) {
      for (const host of ["browser", "desktop"] as const) {
        for (const cmd of SHORTCUT_COMMANDS) {
          const own = defaultChord(cmd, platform, host);
          if (own !== null) expect(keptFor(own, platform), cmd.id).toBeNull();
        }
      }
    }
  });
});

describe("the system's keys", () => {
  it("reach no app, and so no browser tab", () => {
    const taken: [Platform, string[]][] = [
      ["mac", ["Mod+Shift+Digit4", "Mod+Shift+KeyQ", "Mod+Alt+Escape", "Mod+Tab", "Mod+Space"]],
      ["windows", ["Alt+Tab", "Alt+F4", "Ctrl+Escape", "Ctrl+Shift+Escape"]],
      ["linux", ["Alt+Tab", "Alt+Space"]],
    ];
    for (const [platform, texts] of taken) {
      for (const text of texts) {
        expect(systemReserved(pressed(text, platform), platform), `${platform} ${text}`).toBe(true);
        expect(browserReserved(pressed(text, platform), platform), `${platform} ${text}`).toBe(
          true,
        );
      }
    }
    // The browser's own, which the desktop app does receive.
    expect(systemReserved(chord("Mod+KeyT"), "mac")).toBe(false);
    expect(browserReserved(chord("Mod+KeyT"), "mac")).toBe(true);
  });
});

it("goes by what the keys type: on a French keyboard Q and W stand elsewhere", () => {
  const french = new Map(
    Object.entries({ KeyQ: "a", KeyA: "q", KeyW: "z", KeyZ: "w", Digit1: "&", KeyT: "t" }),
  );
  expect(keptFor(chord("Mod+KeyQ"), "mac", french)).toBe("selectAll");
  expect(keptFor(chord("Mod+KeyA"), "mac", french)).toBe("quit");
  expect(browserReserved(chord("Mod+KeyZ"), "mac", french)).toBe(true); // closes the tab
  expect(desktopReserved(chord("Mod+KeyW"), "mac", french)).toBe("menu"); // Undo
  expect(browserReserved(chord("Mod+Digit1"), "mac", french)).toBe(true);
});

it("believes the press before the layout, which not every browser tells", () => {
  const typed = (code: string, key: string, layout: ReadonlyMap<string, string> | null = null) =>
    keptFor(chord(`Mod+${code}`), "mac", layout, key);
  // Dvorak in Firefox: C is typed on the I key's place, and J on the C key's.
  expect(typed("KeyI", "c")).toBe("copy");
  expect(typed("Period", "v")).toBe("paste");
  expect(typed("KeyC", "j")).toBeNull();
  // French: the key that types A is Select all, not Quit.
  expect(typed("KeyQ", "a")).toBe("selectAll");
  // "Dvorak – QWERTY ⌘" tells Dvorak's letters and types the other ones with ⌘.
  const dvorak = new Map(Object.entries({ KeyC: "j", KeyI: "c", KeyV: "k", Period: "v" }));
  expect(typed("KeyC", "c", dvorak)).toBe("copy");
  expect(typed("KeyV", "v", dvorak)).toBe("paste");
  // A Cyrillic letter says nothing: the place decides.
  expect(typed("KeyC", "\u0441")).toBe("copy");
});
