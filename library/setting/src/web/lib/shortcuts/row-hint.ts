/**
 * What the Keyboard page says about a command's keys, in the list and under the drawn keyboard.
 */
import {
  S,
  SHORTCUT_COMMANDS,
  browserCommon,
  browserReserved,
  chordEquals,
  commandById,
  currentHost,
  currentPlatform,
  defaultChord,
  desktopReserved,
  firesFirst,
  isOverridden,
  keyboardLayout,
  systemReserved,
  type Chord,
  type CommandId,
  type MenuItem,
  type ShortcutCommand,
} from "@prismshadow/penguin-web/internal";
import { conflictsOf, type Conflict } from "./conflicts";

export interface RowHint {
  text: string;
  tone?: "attention";
  /**
   * A claim from outside the page, the same sentence on every row it applies to: drawn as a mark
   * after the command instead of a line under it.
   */
  mark?: "browserCommon" | "reserved";
}

/**
 * The one line under a row, in priority order: a conflict (the row may not fire), then a chord a
 * browser or the system keeps for itself (dead here), then one the host also uses (the binding
 * takes that function over). Both rows of a same-scope clash say it, the one that fires and the one
 * that does not; of a shadowed one only the global row does — the focus-scoped command wins
 * there. Browser bindings name the browser's own commands. The desktop app names its native menu
 * shortcuts.
 */
export function rowHint(
  cmd: ShortcutCommand,
  chord: Chord | null,
  conflicts: readonly Conflict[],
): RowHint | null {
  const mine = conflictsOf(cmd.id, conflicts);
  const other = (c: Conflict): CommandId => (c.a === cmd.id ? c.b : c.a);
  const same = mine.filter((c) => c.kind === "same-scope").map(other);
  if (same.length > 0) {
    const first = firesFirst(
      SHORTCUT_COMMANDS.filter((c) => c.id === cmd.id || same.includes(c.id)),
      isOverridden,
    )!;
    return {
      text:
        first.id === cmd.id
          ? S.shortcuts.conflictWins(S.shortcuts.commands[same[0]!])
          : S.shortcuts.conflictLoses(S.shortcuts.commands[first.id]),
      tone: "attention",
    };
  }
  const shadowed = mine.find((c) => c.kind === "shadowed" && cmd.scope === "global");
  if (shadowed !== undefined) {
    const winner = commandById(other(shadowed));
    const surface = winner.scope === "global" ? "" : S.shortcuts.scopes[winner.scope];
    return {
      text: S.shortcuts.conflictShadowed(S.shortcuts.commands[winner.id], surface),
      tone: "attention",
    };
  }
  if (chord === null) return null;
  // A default that shares a menu's key does so on purpose: the menu was made for it.
  if (currentHost() === "desktop") {
    const own = defaultChord(cmd, currentPlatform(), "desktop");
    if (own !== null && chordEquals(own, chord)) return null;
  }
  const claim = claimOn(chord);
  return claim?.mark === "browserCommon" && cmd.sharesKey ? null : claim;
}

/** What the system, the browser or the desktop menu does with a chord, whoever it is bound to. */
export function claimOn(chord: Chord): RowHint | null {
  const platform = currentPlatform();
  const layout = keyboardLayout();
  if (systemReserved(chord, platform, layout)) {
    return { text: S.shortcuts.systemReserved, tone: "attention", mark: "reserved" };
  }
  if (currentHost() === "desktop") {
    return desktopReserved(chord, platform, layout) === "menu"
      ? { text: S.shortcuts.desktopMenuReserved, mark: "reserved" }
      : null;
  }
  if (browserReserved(chord, platform, layout)) {
    return { text: S.shortcuts.browserReserved, tone: "attention", mark: "reserved" };
  }
  return browserCommon(chord, platform, layout)
    ? { text: S.shortcuts.browserCommon, mark: "browserCommon" }
    : null;
}

/** An entry of the app's menu by its whole name. */
export const menuEntry = (item: MenuItem): string =>
  S.shortcuts.menuEntries[item] ?? S.shortcuts.menuNames[item];

/** The longest warnings a row can carry (rowHint): one of each wording, which wrap differently. */
export function longestWarnings(): string[] {
  const { commands, scopes, conflictWins, conflictLoses, conflictShadowed } = S.shortcuts;
  const longest = (all: string[]) => all.reduce((a, b) => (b.length > a.length ? b : a));
  return [
    longest(
      SHORTCUT_COMMANDS.flatMap(({ id }) => [
        conflictWins(commands[id]),
        conflictLoses(commands[id]),
      ]),
    ),
    longest(
      SHORTCUT_COMMANDS.flatMap(({ id, scope }) =>
        scope === "global" ? [] : [conflictShadowed(commands[id], scopes[scope])],
      ),
    ),
  ];
}
