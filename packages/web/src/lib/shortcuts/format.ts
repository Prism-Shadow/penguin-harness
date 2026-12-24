/**
 * Chords as the platform writes them: Apple's glyph run on macOS (`⌘W`, `⌃⇧\``, `⌥⌘I` — the
 * order Apple's menus use, no separators), `Ctrl+Alt+Shift+W` elsewhere. Pure; the layout map,
 * when the browser exposes one, turns a physical letter code into the character the key types.
 */
import type { Chord, CommandId, Keymap, Platform } from "./types";

const MAC_KEY_GLYPHS: Record<string, string> = {
  Escape: "⎋",
  Enter: "↩",
  NumpadEnter: "↩",
  Tab: "⇥",
  Backspace: "⌫",
  Delete: "⌦",
  ArrowLeft: "←",
  ArrowUp: "↑",
  ArrowRight: "→",
  ArrowDown: "↓",
  Space: "Space",
  Home: "↖",
  End: "↘",
  PageUp: "⇞",
  PageDown: "⇟",
};

const OTHER_KEY_NAMES: Record<string, string> = {
  Escape: "Esc",
  Enter: "Enter",
  NumpadEnter: "Enter",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  ArrowLeft: "←",
  ArrowUp: "↑",
  ArrowRight: "→",
  ArrowDown: "↓",
  Space: "Space",
  Home: "Home",
  End: "End",
  PageUp: "PgUp",
  PageDown: "PgDn",
};

const PUNCTUATION: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  IntlBackslash: "\\",
};

/**
 * The character a code types on the US layout, lower-case, or null for a key that types none
 * (Escape, F5, the arrows). What layout relocation looks for on another layout.
 */
export function usCharacter(code: string): string | null {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter !== undefined) return letter.toLowerCase();
  const digit = /^Digit([0-9])$/.exec(code)?.[1];
  if (digit !== undefined) return digit;
  return PUNCTUATION[code] ?? null;
}

/**
 * The text for the non-modifier key: what the key types on the current layout when the browser
 * exposes one (a relocated `Semicolon` on Dvorak reads "S"), else its US character or name; the
 * code itself when nothing better is known.
 */
export function keyLabel(
  code: string,
  platform: Platform,
  layout?: ReadonlyMap<string, string>,
): string {
  const typed = layout?.get(code);
  if (typed !== undefined && typed.length === 1 && typed.trim() !== "") {
    // ß has no capital on its key: toUpperCase would print SS.
    const capital = typed.toUpperCase();
    return capital.length === 1 ? capital : typed;
  }
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter !== undefined) return letter;
  const digit = /^Digit([0-9])$/.exec(code)?.[1];
  if (digit !== undefined) return digit;
  const numpad = /^Numpad([0-9])$/.exec(code)?.[1];
  if (numpad !== undefined) return `Num ${numpad}`;
  const punct = PUNCTUATION[code];
  if (punct !== undefined) return punct;
  const named = platform === "mac" ? MAC_KEY_GLYPHS[code] : OTHER_KEY_NAMES[code];
  return named ?? code;
}

/** The chord's keys one by one, in the order the platform writes them; without a code, the held ones. */
export function chordKeys(
  chord: Chord,
  platform: Platform,
  layout?: ReadonlyMap<string, string>,
): string[] {
  const mac = platform === "mac";
  const keys = [
    mac ? chord.ctrl && "⌃" : (chord.mod || chord.ctrl) && "Ctrl",
    chord.alt && (mac ? "⌥" : "Alt"),
    chord.shift && (mac ? "⇧" : "Shift"),
    mac && chord.mod && "⌘",
    keyLabel(chord.code, platform, layout),
  ];
  return keys.filter((key) => key !== false && key !== "") as string[];
}

export function formatChord(
  chord: Chord,
  platform: Platform,
  layout?: ReadonlyMap<string, string>,
): string {
  return chordKeys(chord, platform, layout).join(platform === "mac" ? "" : "+");
}

/** The chord as `aria-keyshortcuts` writes it: `Control+Meta+Y`. */
export function ariaChord(
  chord: Chord,
  platform: Platform,
  layout?: ReadonlyMap<string, string>,
): string {
  const control = chord.ctrl || (chord.mod && platform !== "mac");
  return [
    control && "Control",
    chord.alt && "Alt",
    chord.shift && "Shift",
    chord.mod && platform === "mac" && "Meta",
    keyLabel(chord.code, platform, layout),
  ]
    .filter(Boolean)
    .join("+");
}

/** The command's current chord as text, or null when it is unbound. */
export function formatBinding(
  id: CommandId,
  keymap: Keymap,
  platform: Platform,
  layout?: ReadonlyMap<string, string>,
): string | null {
  const chord = keymap.get(id) ?? null;
  return chord === null ? null : formatChord(chord, platform, layout);
}
