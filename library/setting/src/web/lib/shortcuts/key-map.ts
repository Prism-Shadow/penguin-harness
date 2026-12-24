/**
 * The drawn keyboard, as data: which keys stand where, and what each one is for while some modifiers
 * are held. Pure, so the map from key to command is tested without a page.
 */
import {
  browserCommon,
  browserReserved,
  chordEquals,
  firesFirst,
  isBindableChord,
  keptFor,
  menuItemOn,
  systemReserved,
  type Chord,
  type CommandId,
  type HostKind,
  type Keymap,
  type MenuItem,
  type Platform,
  type ShortcutCommand,
} from "@prismshadow/penguin-web/internal";

/** The modifiers held: a chord without its key. */
export type Layer = Omit<Chord, "code">;
export type Modifier = keyof Layer;

export const NO_MODIFIERS: Layer = { mod: false, ctrl: false, alt: false, shift: false };

export function layerOf({ mod, ctrl, alt, shift }: Layer): Layer {
  return { mod, ctrl, alt, shift };
}

export function sameLayer(a: Layer, b: Layer): boolean {
  return a.mod === b.mod && a.ctrl === b.ctrl && a.alt === b.alt && a.shift === b.shift;
}

/** A layer as one word, for a control's value. */
export function layerKey(layer: Layer): string {
  return (["ctrl", "alt", "shift", "mod"] as const).filter((held) => layer[held]).join("+");
}

/**
 * What a key does with the held modifiers. `menu`: an entry of the desktop app's menu, which gives way
 * to a command. `kept`: an entry that no command may take the keys from. `reserved`: the browser or the system keeps it, no press arrives. `shared`: the
 * browser uses it too, and gives way. `typing`: with these
 * modifiers it writes a character, so it can't be a shortcut.
 */
export type KeyUse =
  | { kind: "command"; id: CommandId }
  | { kind: "menu" | "kept"; item: MenuItem }
  | { kind: "reserved" | "shared" | "free" | "typing" };

export function keyUse(
  chord: Chord,
  {
    keymap,
    commands,
    platform,
    host,
    layout,
    isOverride,
  }: {
    keymap: Keymap;
    commands: readonly ShortcutCommand[];
    platform: Platform;
    host: HostKind;
    /** What the keys type, where the browser tells: the others' keys go by it. */
    layout: ReadonlyMap<string, string> | null;
    isOverride?: (id: CommandId) => boolean;
  },
): KeyUse {
  const bound = commands.filter((cmd) => chordEquals(keymap.get(cmd.id) ?? null, chord));
  const first = firesFirst(bound, isOverride);
  if (first !== undefined) return { kind: "command", id: first.id };
  if (!isBindableChord(chord, platform)) return { kind: "typing" };
  const kept = keptFor(chord, platform, layout);
  if (kept !== null) return { kind: "kept", item: kept };
  if (host === "browser") {
    if (browserReserved(chord, platform, layout)) return { kind: "reserved" };
    return { kind: browserCommon(chord, platform, layout) ? "shared" : "free" };
  }
  if (systemReserved(chord, platform, layout)) return { kind: "reserved" };
  const item = menuItemOn(chord, platform, layout);
  return item === null ? { kind: "free" } : { kind: "menu", item };
}

/**
 * How many keys are taken with each set of modifiers: the fewest modifiers first, ⌘ or Ctrl leading.
 * `menu`: the keys of the desktop app's menu, those that a command has taken over left out.
 */
export function layersInUse(
  keymap: Keymap,
  commands: readonly ShortcutCommand[],
  menu: readonly Chord[] = [],
): { layer: Layer; count: number }[] {
  const out: { layer: Layer; count: number }[] = [];
  const bound = commands.flatMap(({ id }) => keymap.get(id) ?? []);
  const kept = menu.filter((chord) => !bound.some((other) => chordEquals(other, chord)));
  for (const chord of [...bound, ...kept]) {
    const known = out.find(({ layer }) => sameLayer(layer, chord));
    if (known === undefined) out.push({ layer: layerOf(chord), count: 1 });
    else known.count++;
  }
  const weight = (layer: Layer) =>
    2 * Object.values(layer).filter(Boolean).length - (layer.mod ? 1 : 0);
  return out.sort((a, b) => weight(a.layer) - weight(b.layer));
}

/** One key of the drawing. `span` counts quarters of a letter key's width. */
export interface DrawnKey {
  code: string;
  span: number;
  /** The modifier it holds. */
  holds?: Modifier;
  /** Its print, for a key that is never part of a shortcut (Caps Lock, Fn, the Windows key). */
  inert?: string;
  /** Up and down share one key's place. */
  half?: true;
  /** Enter on an ISO keyboard: it reaches into the row below. */
  tall?: true;
}

const key = (code: string, span = 4): DrawnKey => ({ code, span });
const keys = (codes: string): DrawnKey[] => codes.split(" ").map((code) => key(code));
const letters = (row: string): DrawnKey[] => [...row].map((letter) => key(`Key${letter}`));

/** Quarters of a letter key in a row: fifteen keys. */
export const ROW_SPAN = 60;

/** A laptop's keyboard, row by row: the American form (ANSI), or the European one (ISO). */
export function drawnRows(platform: Platform, iso: boolean): DrawnKey[][] {
  const mac = platform === "mac";
  const shift = (code: string, span: number): DrawnKey => ({ code, span, holds: "shift" });
  const alt = (code: string, span: number): DrawnKey => ({ code, span, holds: "alt" });
  // Off a Mac, Control is what the commands' Mod stands for.
  const control = (code: string, span: number): DrawnKey => ({
    code,
    span,
    holds: mac ? "ctrl" : "mod",
  });
  const arrows: DrawnKey[] = [
    key("ArrowLeft"),
    { ...key("ArrowUp"), half: true },
    { ...key("ArrowDown"), half: true },
    key("ArrowRight"),
  ];
  return [
    [key("Escape", 12), ...Array.from({ length: 12 }, (_, index) => key(`F${index + 1}`))],
    [
      key("Backquote"),
      ...[..."1234567890"].map((digit) => key(`Digit${digit}`)),
      ...keys("Minus Equal"),
      key("Backspace", 8),
    ],
    [
      key("Tab", 6),
      ...letters("QWERTYUIOP"),
      ...keys("BracketLeft BracketRight"),
      iso ? { ...key("Enter", 6), tall: true } : key("Backslash", 6),
    ],
    [
      { code: "CapsLock", span: 7, inert: mac ? "⇪" : "Caps" },
      ...letters("ASDFGHJKL"),
      ...keys("Semicolon Quote"),
      ...(iso ? [key("Backslash")] : [key("Enter", 9)]),
    ],
    [
      shift("ShiftLeft", iso ? 5 : 9),
      ...(iso ? [key("IntlBackslash")] : []),
      ...letters("ZXCVBNM"),
      ...keys("Comma Period Slash"),
      shift("ShiftRight", 11),
    ],
    mac
      ? [
          { code: "Fn", span: 4, inert: "fn" },
          { code: "ControlLeft", span: 4, holds: "ctrl" },
          alt("AltLeft", 4),
          { code: "MetaLeft", span: 5, holds: "mod" },
          key("Space", 22),
          { code: "MetaRight", span: 5, holds: "mod" },
          alt("AltRight", 4),
          ...arrows,
        ]
      : [
          control("ControlLeft", 5),
          { code: "MetaLeft", span: 4, inert: platform === "windows" ? "Win" : "Super" },
          alt("AltLeft", 5),
          key("Space", 24),
          alt("AltRight", 5),
          control("ControlRight", 5),
          ...arrows,
        ],
  ];
}

/**
 * Whether the layout belongs to an ISO keyboard, by what the key beside Enter types: a backslash on
 * the American ones (a won sign on the Korean), another character on the European ones.
 */
export function looksIso(layout: ReadonlyMap<string, string> | null): boolean {
  const typed = layout?.get("Backslash");
  return typed !== undefined && !["\\", "|", "₩"].includes(typed);
}
