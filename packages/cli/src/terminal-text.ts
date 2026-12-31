/**
 * Text that a model, a tool or a file wrote, on its way to a terminal. There some characters are
 * orders: move up and write over what is there, scroll only the upper half, turn the line around.
 * Everything the CLI prints of a conversation loses them; colours, tabs and carriage returns,
 * which reach no other row, stay. An order that arrives in two writes prints as its letters.
 */
const ORDERS =
  // `ESC [ … letter`; `ESC ]`, `ESC P` and the like with their text up to its end; any other
  // escape, whole or cut off; every other control character; the marks that turn the direction.
  /\x1b\[[0-?]*[ -/]*[@-~]|\x1b[\]PX^_][^\x07\x1b\n]*(?:\x07|\x1b\\)|\x1b[ -/]*[0-~]?|[\x00-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f-\x9f\p{Bidi_Control}]/gu;
const COLOUR = /^\x1b\[[\d;:]*m$/;

/** `out`, reached only by text without orders. */
export function inertOutput(out: NodeJS.WritableStream): { write(text: string): unknown } {
  return {
    write: (text) => out.write(text.replace(ORDERS, (order) => (COLOUR.test(order) ? order : ""))),
  };
}
