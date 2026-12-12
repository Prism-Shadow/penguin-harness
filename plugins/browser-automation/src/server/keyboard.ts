/**
 * Typing per character, as a keyboard does: for each character a keyDown carrying its text and a
 * keyUp, with the `key`, `code` and key code a US keyboard gives it, Shift pressed around the
 * characters that need it, and 35–110 ms between keystrokes. The page sees trusted keydown,
 * keypress, beforeinput, input and keyup events, which autocompletes, masked inputs and
 * key-driven editors listen for.
 *
 * Only short plain text goes this way: at most {@link MAX_KEYED_LENGTH} characters, every one of
 * them on a US keyboard. Longer text, IME/CJK text, other scripts and emoji keep CDP's
 * `Input.insertText` (one trusted input event), which a person's paste or IME commit also gives.
 */
import type { Rng } from "./pointer-path.js";

/** The longest text typed key by key; longer text is inserted at once. */
export const MAX_KEYED_LENGTH = 64;

/** One character's key on a US keyboard. */
export interface Keystroke {
  key: string;
  code: string;
  /** The Windows virtual key code (DOM `keyCode`). */
  keyCode: number;
  /** What the key gives without Shift. */
  unshifted: string;
  shift: boolean;
}

/** Shifted symbol → its unshifted key's character, for the keys that are not letters. */
const SHIFTED: Record<string, string> = {
  "!": "1",
  "@": "2",
  "#": "3",
  $: "4",
  "%": "5",
  "^": "6",
  "&": "7",
  "*": "8",
  "(": "9",
  ")": "0",
  _: "-",
  "+": "=",
  "{": "[",
  "}": "]",
  "|": "\\",
  ":": ";",
  '"': "'",
  "<": ",",
  ">": ".",
  "?": "/",
  "~": "`",
};

/** The unshifted symbol keys: their `code` and key code. */
const SYMBOLS: Record<string, { code: string; keyCode: number }> = {
  " ": { code: "Space", keyCode: 32 },
  "-": { code: "Minus", keyCode: 189 },
  "=": { code: "Equal", keyCode: 187 },
  "[": { code: "BracketLeft", keyCode: 219 },
  "]": { code: "BracketRight", keyCode: 221 },
  "\\": { code: "Backslash", keyCode: 220 },
  ";": { code: "Semicolon", keyCode: 186 },
  "'": { code: "Quote", keyCode: 222 },
  ",": { code: "Comma", keyCode: 188 },
  ".": { code: "Period", keyCode: 190 },
  "/": { code: "Slash", keyCode: 191 },
  "`": { code: "Backquote", keyCode: 192 },
};

/** The key that types `char` on a US keyboard, or null when there is none. */
export function keystrokeFor(char: string): Keystroke | null {
  if (char.length !== 1) return null;
  if (/^[a-z]$/.test(char)) {
    const upper = char.toUpperCase();
    return {
      key: char,
      code: `Key${upper}`,
      keyCode: upper.charCodeAt(0),
      unshifted: char,
      shift: false,
    };
  }
  if (/^[A-Z]$/.test(char)) {
    return {
      key: char,
      code: `Key${char}`,
      keyCode: char.charCodeAt(0),
      unshifted: char.toLowerCase(),
      shift: true,
    };
  }
  if (/^[0-9]$/.test(char)) {
    return {
      key: char,
      code: `Digit${char}`,
      keyCode: char.charCodeAt(0),
      unshifted: char,
      shift: false,
    };
  }
  const symbol = SYMBOLS[char];
  if (symbol !== undefined) return { key: char, ...symbol, unshifted: char, shift: false };
  const base = SHIFTED[char];
  if (base !== undefined) {
    const baseKey = keystrokeFor(base)!;
    return {
      key: char,
      code: baseKey.code,
      keyCode: baseKey.keyCode,
      unshifted: base,
      shift: true,
    };
  }
  return null;
}

/** Whether `text` is typed key by key: short, and every character on a US keyboard. */
export function typesByKeys(text: string): boolean {
  if (text.length === 0 || text.length > MAX_KEYED_LENGTH) return false;
  for (const char of text) if (keystrokeFor(char) === null) return false;
  return true;
}

/** One `Input.dispatchKeyEvent`, and the pause before it is sent. */
export interface KeyEvent {
  params: Record<string, unknown>;
  delayMs: number;
}

const SHIFT_MODIFIER = 8;
const between = (rng: Rng, min: number, max: number): number => min + (max - min) * rng();

/** The pause between one keystroke and the next: 35–110 ms. */
export function keystrokeGap(rng: Rng): number {
  return between(rng, 35, 110);
}

const shiftKey = (type: "rawKeyDown" | "keyUp"): Record<string, unknown> => ({
  type,
  key: "Shift",
  code: "ShiftLeft",
  windowsVirtualKeyCode: 16,
  location: 1,
  modifiers: type === "keyUp" ? 0 : SHIFT_MODIFIER,
});

/**
 * The key events that type `text` (which {@link typesByKeys} accepts), paced: keyDowns 35–110 ms
 * apart, each key released 30–60 % of the way to the next, Shift held over each run of shifted
 * characters. Throws on a character no key types.
 */
export function keyEventsFor(text: string, rng: Rng): KeyEvent[] {
  const strokes = [...text].map((char) => {
    const stroke = keystrokeFor(char);
    if (stroke === null) throw new Error(`No key types ${JSON.stringify(char)}.`);
    return { char, stroke };
  });
  // When each key goes down: 35–110 ms apart, the first after Shift when it needs Shift.
  const start = strokes[0]?.stroke.shift === true ? between(rng, 15, 35) : 0;
  const downAt: number[] = [];
  for (let i = 0; i < strokes.length; i++) {
    downAt.push(i === 0 ? start : downAt[i - 1]! + keystrokeGap(rng));
  }
  const timed: { at: number; params: Record<string, unknown> }[] = [];
  let shiftHeld = false;
  let lastUpAt = 0;
  strokes.forEach(({ char, stroke }, i) => {
    const at = downAt[i]!;
    if (stroke.shift !== shiftHeld) {
      // Shift goes down (or up) shortly before the key, after the previous key is up.
      const room = Math.max(0, at - lastUpAt);
      const lead = i === 0 ? start : Math.min(between(rng, 15, 35), room / 2);
      timed.push({ at: at - lead, params: shiftKey(stroke.shift ? "rawKeyDown" : "keyUp") });
      shiftHeld = stroke.shift;
    }
    const modifiers = stroke.shift ? SHIFT_MODIFIER : 0;
    const key = {
      key: stroke.key,
      code: stroke.code,
      windowsVirtualKeyCode: stroke.keyCode,
      modifiers,
    };
    timed.push({
      at,
      params: { type: "keyDown", ...key, text: char, unmodifiedText: stroke.unshifted },
    });
    // Released 30–60 % of the way to the next keystroke.
    const next = downAt[i + 1] ?? at + keystrokeGap(rng);
    lastUpAt = at + Math.max(1, (next - at) * between(rng, 0.3, 0.6));
    timed.push({ at: lastUpAt, params: { type: "keyUp", ...key } });
  });
  if (shiftHeld) timed.push({ at: lastUpAt + between(rng, 10, 30), params: shiftKey("keyUp") });
  let previous = 0;
  return timed.map(({ at, params }) => {
    const delayMs = Math.max(0, at - previous);
    previous = Math.max(previous, at);
    return { params, delayMs };
  });
}
