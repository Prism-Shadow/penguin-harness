/**
 * Text that comes from a model, a tool or a file, on its way to a terminal.
 *
 * To a terminal some characters are orders and not text. What this CLI prints of a conversation is
 * text, so it loses its orders here. Colours stay, tools use them, and so do tabs and carriage
 * returns, which reach no other row.
 *
 * Each write is taken by itself: an order that arrives in two pieces loses its beginning, and the
 * rest prints as the letters it is made of.
 */
import type { WriteStream } from "node:tty";

const ORDERS =
  // `ESC [ … letter`; `ESC ]`, `ESC P` and the like with their text up to its end; any other
  // escape, whole or cut off; every other control character.
  /\x1b\[[0-?]*[ -/]*[@-~]|\x1b[\]PX^_][^\x07\x1b\n]*(?:\x07|\x1b\\)|\x1b[ -/]*[0-~]?|[\x00-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f-\x9f]/g;
const COLOUR = /^\x1b\[[\d;:]*m$/;

/** `text` without what a terminal would obey, colours aside. */
export function inertText(text: string): string {
  return text.replace(ORDERS, (order) => (COLOUR.test(order) ? order : ""));
}

/** Where a renderer writes. */
export interface TextOutput {
  write(text: string): unknown;
}

/** `out`, reached only by text without orders. */
export function inertOutput(out: NodeJS.WritableStream): TextOutput {
  return { write: (text) => out.write(inertText(text)) };
}

/**
 * Puts a terminal back to plain letters and wrapped lines, whatever ran in it before. Nothing on a
 * pipe, or on a terminal that knows no escapes.
 */
export function plainLetters(out: NodeJS.WritableStream, env = process.env): void {
  if ((out as Partial<WriteStream>).isTTY !== true || env.TERM === "dumb") return;
  // No colour and no concealment, the ordinary character set (twice: chosen, and in use), wrapping.
  out.write("\x1b[0m\x1b(B\x0f\x1b[?7h");
}
