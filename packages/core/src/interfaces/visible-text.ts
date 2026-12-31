/**
 * Text as a person can check it before allowing a call: a character that takes no room, looks like
 * a blank, acts on a terminal or turns the reading direction becomes a mark with its name, and
 * every other character stays itself. The Web App draws the marks as chips, the CLI in angle
 * brackets.
 */

/** What stands for a character that would not be seen: `ESC`, `U+202E`; `→` before a tab, `·` for a blank that ends a line. */
export interface TextMark {
  readonly mark: string;
  /** Whether nobody would have seen the character: true for all but tabs and ending blanks. */
  readonly hidden: boolean;
}

/** One line of a text, without its line feed. */
export type VisibleLine = readonly (string | TextMark)[];

const C0 =
  "NUL SOH STX ETX EOT ENQ ACK BEL BS TAB LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US".split(
    " ",
  );

/** Controls, format characters, unassigned code points, every blank but the plain space (that one only at a line's end), and U+2800, which is drawn as a blank. */
const UNSEEN = "[\\p{C}\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}\\u2800]|(?! )\\p{Zs}| +$";

/** The same, passing over whole emoji (group 1), whose joiners are part of the picture. */
const PARTS = ((): RegExp => {
  try {
    return new RegExp(`(\\p{RGI_Emoji})|${UNSEEN}`, "gv");
  } catch {
    // An engine without the `v` flag marks the joiners.
    return new RegExp(UNSEEN, "gu");
  }
})();

function nameOf(char: string): string {
  const code = char.codePointAt(0)!;
  if (code === 0x7f) return "DEL";
  return C0[code] ?? `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

function visibleLine(line: string): VisibleLine {
  const pieces: (string | TextMark)[] = [];
  let from = 0;
  for (const { 0: found, 1: emoji, index } of line.matchAll(PARTS)) {
    if (emoji !== undefined) continue;
    if (index > from) pieces.push(line.slice(from, index));
    from = index + found.length;
    if (found === "\t") pieces.push({ mark: "→", hidden: false }, found);
    else if (found[0] === " ") pieces.push({ mark: "·".repeat(found.length), hidden: false });
    else pieces.push({ mark: nameOf(found), hidden: true });
  }
  if (from < line.length) pieces.push(line.slice(from));
  return pieces;
}

/** `text` line by line. Only a line feed ends a line; every other line end is a mark. */
export const visibleLines = (text: string): VisibleLine[] => text.split("\n").map(visibleLine);

/** `text` as one line of plain text, its marks in angle brackets. */
export function visibleText(text: string): string {
  return visibleLines(text)
    .map((line) => line.map((p) => (typeof p === "string" ? p : `<${p.mark}>`)).join(""))
    .join("<LF>");
}

/** A program and its arguments as one line for reading, in which an argument with a blank or a quote in it stands in quotes. */
export function commandLine(command: string, args: readonly unknown[]): string {
  return [command, ...args.map(String)]
    .map((word) => (word === "" || /[\s"']/.test(word) ? JSON.stringify(word) : word))
    .map(visibleText)
    .join(" ");
}
