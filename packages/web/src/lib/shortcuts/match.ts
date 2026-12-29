/**
 * Matching an event against the resolved keymap. Pure: the caller supplies the keymap, the
 * scopes that currently hold focus and the platform, and gets back a command id or null.
 */
import type { SendShortcut } from "../send-shortcut-pref";
import { chordEquals, chordOf } from "./chord";
import { usCharacter } from "./format";
import { SHORTCUT_COMMANDS } from "./registry";
import type {
  Chord,
  CommandId,
  KeyLike,
  Keymap,
  Platform,
  ShortcutCommand,
  ShortcutScope,
} from "./types";

/**
 * The command the event runs among the commands whose scope is in `scopes`: a focus scope
 * (terminal, editor) beats global. Among competing global bindings, an explicit user choice
 * takes precedence over a host default. Remaining ties follow registry order.
 */
export function matchShortcut(
  e: KeyLike,
  keymap: Keymap,
  scopes: readonly ShortcutScope[],
  platform: Platform,
  isOverride?: (id: CommandId) => boolean,
): CommandId | null {
  const chord = chordOf(e, platform);
  if (chord === null) return null;
  const bound = SHORTCUT_COMMANDS.filter(
    (cmd) => scopes.includes(cmd.scope) && chordEquals(keymap.get(cmd.id) ?? null, chord),
  );
  return firesFirst(bound, isOverride)?.id ?? null;
}

/** The one of several commands with the same keys, in registry order, that they run. */
export function firesFirst(
  bound: readonly ShortcutCommand[],
  isOverride?: (id: CommandId) => boolean,
): ShortcutCommand | undefined {
  return (
    bound.find((cmd) => cmd.scope !== "global") ??
    bound.find((cmd) => isOverride?.(cmd.id)) ??
    bound[0]
  );
}

/** One command's own test, for a surface that owns the action (the editors' save). */
export function isShortcut(e: KeyLike, keymap: Keymap, id: CommandId, platform: Platform): boolean {
  const bound = keymap.get(id) ?? null;
  if (bound === null) return false;
  return chordEquals(chordOf(e, platform), bound);
}

/**
 * Both message boxes use Enter by key so virtual keyboards and the number pad work too.
 * The default accepts Enter with or without Mod. Opting into Mod requires that exact modifier.
 */
export function isSendShortcut(e: KeyLike, shortcut: SendShortcut, platform: Platform): boolean {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return false;
  if (shortcut === "enter") return true;
  const chord = chordOf(e, platform);
  return chord?.mod === true && !chord.alt && !chord.ctrl;
}

/**
 * Defaults are authored in US key positions. Where the browser exposes the keyboard layout
 * (`navigator.keyboard.getLayoutMap()`, a `code → character` map), a default whose key types a
 * different character than it does on US is moved to the key that types the US character, so
 * "the S key" means the key that types S: `KeyZ` on AZERTY for W, `Semicolon` on US-Dvorak for
 * S. Every code in the map is a candidate — Dvorak puts letters on the punctuation positions.
 * User-recorded chords are physical and are never relocated.
 *
 * One layout the map cannot describe: macOS's "Dvorak – QWERTY ⌘" input source types Dvorak
 * but switches to QWERTY while ⌘ is held, so relocation moves ⌘S to `Semicolon` there while the
 * user's ⌘S arrives on `KeyS`. That source wants relocation off for Mod chords; nothing exposes
 * it, so it is not handled.
 */
export function relocateChord(chord: Chord, layout: ReadonlyMap<string, string>): Chord {
  const wanted = usCharacter(chord.code);
  if (wanted === null) return chord;
  const produced = layout.get(chord.code);
  if (produced === undefined || produced.toLowerCase() === wanted) return chord;
  for (const [code, char] of layout) {
    if (char.toLowerCase() === wanted) return { ...chord, code };
  }
  return chord;
}
