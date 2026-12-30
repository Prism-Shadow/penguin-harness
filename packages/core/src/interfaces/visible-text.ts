/**
 * Text as a person can check it: nothing in it goes unseen, and nothing rearranges it.
 *
 * What a person is asked to approve is shown to them first, and a text can hold characters that
 * take up no room, look like a blank, end the line for the terminal, or turn the reading direction
 * around. Each of those becomes a mark carrying its name, and every other character stays itself.
 * The Web App draws the marks as chips, the CLI in angle brackets; both ask this module, so both
 * show the same thing.
 */

/** A character shown by its name, where the character itself would not be seen. */
export interface TextMark {
  /** What stands for it: `ESC`, `CR`, `U+202E`; `→` for a tab, `·` for a blank that ends a line. */
  readonly mark: string;
  /** The character itself. */
  readonly char: string;
  /** Whether it is one nobody would have seen: true for all but tabs and blanks at the end of a line. */
  readonly hidden: boolean;
}

/** One stretch of a line: characters as they are, or one mark. */
export type VisiblePiece = string | TextMark;

/** One line of a text, without its line feed. */
export type VisibleLine = readonly VisiblePiece[];

/** The C0 controls by name, in code order. */
const C0 =
  "NUL SOH STX ETX EOT ENQ ACK BEL BS TAB LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US".split(
    " ",
  );

/**
 * What would not be seen as itself: controls, format characters (zero width and bidi among them),
 * lone surrogates, private use and unassigned code points, everything a font is told to ignore,
 * every blank but the plain space, and what is drawn as one (U+2800; the Hangul fillers are among
 * the ignorable ones). A plain space counts only at the end of a line.
 */
const UNSEEN = /[\p{C}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u2800]|(?! )\p{Zs}| +$/gu;

/**
 * Emoji as Unicode recommends them, joiners and variation selectors included: those are part of
 * the picture and are left alone. Null where the engine cannot match them (then each is marked).
 * Made for the first line that needs it: making it takes milliseconds, and the app's start has none.
 */
let emoji: RegExp | null | undefined;

function emojiPattern(): RegExp | null {
  if (emoji !== undefined) return emoji;
  try {
    return (emoji = new RegExp("\\p{RGI_Emoji}", "gv"));
  } catch {
    return (emoji = null);
  }
}

function nameOf(char: string): string {
  const code = char.codePointAt(0)!;
  return (
    C0[code] ?? (code === 0x7f ? "DEL" : `U+${code.toString(16).toUpperCase().padStart(4, "0")}`)
  );
}

/** Where `line` holds emoji made with characters that alone would be marked: those stay whole. */
function pictures(line: string): Array<readonly [start: number, end: number]> {
  const pattern = emojiPattern();
  if (pattern === null) return [];
  return [...line.matchAll(pattern)]
    .filter((m) => /[\p{C}\p{Default_Ignorable_Code_Point}]/u.test(m[0]))
    .map((m) => [m.index, m.index + m[0].length] as const);
}

/** One line (no line feed in it) as the pieces a person can check. */
export function visibleLine(line: string): VisibleLine {
  const unseen = [...line.matchAll(UNSEEN)];
  if (unseen.length === 0) return line === "" ? [] : [line];
  const whole = pictures(line);
  const pieces: VisiblePiece[] = [];
  let from = 0;
  for (const { 0: found, index } of unseen) {
    if (whole.some(([start, end]) => index >= start && index < end)) continue;
    if (index > from) pieces.push(line.slice(from, index));
    from = index + found.length;
    if (found === "\t") pieces.push({ mark: "→", char: found, hidden: false });
    else if (found.startsWith(" ")) {
      for (const char of found) pieces.push({ mark: "·", char, hidden: false });
    } else pieces.push({ mark: nameOf(found), char: found, hidden: true });
  }
  if (from < line.length) pieces.push(line.slice(from));
  return pieces;
}

/** `text` line by line. Only a line feed ends a line; every other line end is a mark. */
export function visibleLines(text: string): VisibleLine[] {
  return text.split("\n").map(visibleLine);
}

/** How many characters of `lines` nobody would have seen without their marks. */
export function hiddenCount(lines: readonly VisibleLine[]): number {
  let count = 0;
  for (const line of lines) {
    for (const piece of line) if (typeof piece !== "string" && piece.hidden) count += 1;
  }
  return count;
}

/**
 * `text` as a one-line label: runs of white space become one blank, and what would act on the
 * line it stands in (controls, direction marks) shows its name. A label may be cut and is never
 * what a person approves. Appending to `text` only appends to the label, so a stream can print it
 * as it grows; a joiner or half a character at its end is therefore left as it is.
 */
export function textLabel(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, (char) => `<${nameOf(char)}>`);
}

/** `text` as one line of plain text, its marks in angle brackets: a name, or an argument in a line. */
export function visibleText(text: string): string {
  return visibleLines(text)
    .map((line) =>
      line.map((p) => (typeof p === "string" ? p : p.char === " " ? " " : `<${p.mark}>`)).join(""),
    )
    .join("<LF>");
}

/**
 * A program and its arguments as one line in which each stays one: an argument with a blank or a
 * quote in it, or with nothing in it, stands in quotes, and what would not be seen shows its name.
 * For reading, not for a shell.
 */
export function commandLine(command: string, args: readonly string[]): string {
  return [command, ...args]
    .map((word) => {
      const shown = visibleText(word);
      return word !== "" && shown === word && !/[\s"']/.test(word)
        ? word
        : `"${shown.replaceAll('"', '\\"')}"`;
    })
    .join(" ");
}
