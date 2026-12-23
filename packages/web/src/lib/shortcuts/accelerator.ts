/**
 * Chords as Electron writes them ("Command+Alt+B"), for the desktop app's menu bar. A menu's key is
 * the character it types, not a position on the keyboard, so a known layout decides the character
 * as it does for the labels (format.ts). Pure.
 */
import { usCharacter } from "./format";
import type { Chord, Platform } from "./types";

const NAMED_KEYS: Record<string, string> = {
  Escape: "Escape",
  Enter: "Return",
  NumpadEnter: "Return",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  ArrowLeft: "Left",
  ArrowUp: "Up",
  ArrowRight: "Right",
  ArrowDown: "Down",
  Space: "Space",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
};

function acceleratorKey(code: string, layout: ReadonlyMap<string, string> | null): string | null {
  const named = NAMED_KEYS[code];
  if (named !== undefined) return named;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  const numpad = /^Numpad([0-9])$/.exec(code)?.[1];
  if (numpad !== undefined) return `num${numpad}`;
  const typed = layout?.get(code) ?? usCharacter(code);
  if (typed === null || typed === undefined) return null;
  if (typed === "+") return "Plus";
  // Electron takes a printable ASCII character here and nothing else.
  return /^[!-~]$/.test(typed) ? typed.toUpperCase() : null;
}

/** The chord as an Electron accelerator, or null for one a menu cannot show. */
export function chordAccelerator(
  chord: Chord,
  platform: Platform,
  layout: ReadonlyMap<string, string> | null,
): string | null {
  const key = acceleratorKey(chord.code, layout);
  if (key === null) return null;
  const held: string[] = [];
  if (chord.mod) held.push(platform === "mac" ? "Command" : "Control");
  if (chord.ctrl) held.push("Control");
  if (chord.alt) held.push("Alt");
  if (chord.shift) held.push("Shift");
  return [...held, key].join("+");
}
