/**
 * The composer's Markdown highlight: cuts a draft into runs, each tagged with the marks the
 * highlight layer draws it in. It only reads the draft. The runs, joined, are the draft itself,
 * character for character, so the layer lines up with the textarea under it and nothing here can
 * change what is sent.
 *
 * Recognition errs on the side of plain text, because a draft is as often code, a path or a sum
 * as it is prose:
 * - Blocks, per line: an ATX heading (`# `), quote markers (`> `), a list marker (`- `, `* `,
 *   `+ `, `1. `, `1) `) with an optional task box (`[ ]`, `[x]`), and fenced code (three or more
 *   backticks or tildes) up to its closing fence.
 * - Inline: code spans (a backtick run closed by a run of the same length), `**strong**`,
 *   `*emphasis*`, `***both***` and `[label](url)`. A `*` run counts only when the characters
 *   outside it are not letters or digits, so `2*3*4` and `x**2 + y**2` stay plain. `_` never
 *   marks emphasis (`snake_case`, `__init__`). A backslash escape stays plain.
 * - Tildes inline are always plain: the Web App draws no strikethrough anywhere, because a tilde
 *   writes a range or "about" (`1~3`, `~5 min`), so `~~old~~` stays as typed.
 */

export type MarkdownMark =
  "marker" | "heading" | "quote" | "strong" | "emphasis" | "code" | "codeBlock" | "link";

export interface MarkdownRun {
  text: string;
  marks: readonly MarkdownMark[];
}

const NONE: readonly MarkdownMark[] = [];
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const HEADING = /^( {0,3})(#{1,6})(?=[ \t]|$)/;
const QUOTE = /^( {0,3})(>[ \t]?)/;
const LIST = /^([ \t]*)([-*+]|\d{1,9}[.)])(?=[ \t])/;
const TASK = /^([ \t]+)(\[[ xX]\])(?=[ \t]|$)/;
const LINK = /\[([^\]\n]+)\]\(([^)\s]*)\)/y;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;

/** The draft as runs of marked text; joining the runs' text gives back `text` exactly. */
export function markdownRuns(text: string): MarkdownRun[] {
  const runs: MarkdownRun[] = [];
  const push = (part: string, marks: readonly MarkdownMark[]): void => {
    if (part === "") return;
    const last = runs.at(-1);
    if (last !== undefined && sameMarks(last.marks, marks)) last.text += part;
    else runs.push({ text: part, marks });
  };
  let fence: string | null = null;
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    if (fence !== null) {
      const close = FENCE.exec(line);
      if (close && close[2]!.startsWith(fence) && close[3]!.trim() === "") {
        push(close[1]!, NONE);
        push(close[2]!, ["marker"]);
        push(close[3]!, NONE);
        fence = null;
      } else push(line, ["codeBlock"]);
    } else {
      const open = FENCE.exec(line);
      if (open && !(open[2]!.startsWith("`") && open[3]!.includes("`"))) {
        push(open[1]!, NONE);
        push(open[2]!, ["marker"]);
        push(open[3]!, ["codeBlock"]);
        fence = open[2]!;
      } else blockLine(line, push);
    }
    if (index < lines.length - 1) push("\n", NONE);
  });
  return runs;
}

function blockLine(line: string, push: (part: string, marks: readonly MarkdownMark[]) => void) {
  let rest = line;
  const heading = HEADING.exec(rest);
  if (heading) {
    push(heading[1]!, NONE);
    push(heading[2]!, ["marker"]);
    inline(rest.slice(heading[0].length), ["heading"], push);
    return;
  }
  let base: readonly MarkdownMark[] = NONE;
  for (let quote = QUOTE.exec(rest); quote; quote = QUOTE.exec(rest)) {
    push(quote[1]!, base);
    push(quote[2]!, ["marker"]);
    base = ["quote"];
    rest = rest.slice(quote[0].length);
  }
  const list = LIST.exec(rest);
  if (list) {
    push(list[1]!, base);
    push(list[2]!, ["marker"]);
    rest = rest.slice(list[0].length);
    const task = TASK.exec(rest);
    if (task) {
      push(task[1]!, base);
      push(task[2]!, ["marker"]);
      rest = rest.slice(task[0].length);
    }
  }
  inline(rest, base, push);
}

function inline(
  text: string,
  base: readonly MarkdownMark[],
  push: (part: string, marks: readonly MarkdownMark[]) => void,
): void {
  let plainFrom = 0;
  let i = 0;
  // Whether a closer exists depends only on the closing run itself, so a search that found
  // none for a run kind finds none from any later point either: remember it, which keeps a line
  // full of unclosed openers linear.
  const missing = new Set<string>();
  const closer = (from: number, ch: string, width: number): number => {
    const kind = ch + width;
    if (missing.has(kind)) return -1;
    const found = findCloser(text, from, ch, width);
    if (found < 0) missing.add(kind);
    return found;
  };
  // A link needs a `](` after its `[`; past the last one, no `[` is worth matching.
  const lastLinkMiddle = text.lastIndexOf("](");
  const flush = (to: number) => {
    push(text.slice(plainFrom, to), base);
  };
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\\" && i + 1 < text.length && ESCAPABLE.test(text[i + 1]!)) {
      i += 2;
      continue;
    }
    if (ch === "`" || ch === "*") {
      const width = runLength(text, i, ch);
      const close = opens(text, i, width) ? closer(i + width, ch, width) : -1;
      if (close > i + width) {
        flush(i);
        push(text.slice(i, i + width), [...base, "marker"]);
        if (ch === "`") push(text.slice(i + width, close), [...base, "code"]);
        else inline(text.slice(i + width, close), [...base, ...spanMarks(ch, width)], push);
        push(text.slice(close, close + width), [...base, "marker"]);
        i = plainFrom = close + width;
      } else i += width;
      continue;
    }
    if (ch === "[" && i < lastLinkMiddle) {
      LINK.lastIndex = i;
      const link = LINK.exec(text);
      if (link) {
        flush(i);
        push("[", [...base, "marker"]);
        push(link[1]!, [...base, "link"]);
        push(`](${link[2]!})`, [...base, "marker"]);
        i = plainFrom = i + link[0].length;
        continue;
      }
    }
    i += 1;
  }
  flush(text.length);
}

function spanMarks(ch: string, width: number): MarkdownMark[] {
  if (width === 1) return ["emphasis"];
  if (width === 2) return ["strong"];
  return ["strong", "emphasis"];
}

/** Whether the run of `width` at `at` can open a span: code always, emphasis when flanked. */
function opens(text: string, at: number, width: number): boolean {
  const ch = text[at];
  if (ch === "`") return true;
  if (isSpace(text[at + width])) return false;
  return width <= 3 && !isWord(text[at - 1]);
}

/**
 * The start of the first run of exactly `width` `ch`s at or after `from` that can close a span,
 * or -1. A closing `*` run follows a character that is neither a space nor a backslash, and is
 * not followed by a letter or digit.
 */
function findCloser(text: string, from: number, ch: string, width: number): number {
  for (let j = from; j < text.length; j++) {
    if (text[j] !== ch) continue;
    const run = runLength(text, j, ch);
    if (run === width && closes(text, j, ch, width)) return j;
    j += run - 1;
  }
  return -1;
}

function closes(text: string, at: number, ch: string, width: number): boolean {
  if (ch === "`") return true;
  const before = text[at - 1];
  if (isSpace(before) || before === "\\") return false;
  return !isWord(text[at + width]);
}

function runLength(text: string, at: number, ch: string): number {
  let end = at;
  while (text[end] === ch) end++;
  return end - at;
}

function isWord(ch: string | undefined): boolean {
  return ch !== undefined && WORD.test(ch);
}

function isSpace(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch);
}

function sameMarks(a: readonly MarkdownMark[], b: readonly MarkdownMark[]): boolean {
  return a.length === b.length && a.every((mark, i) => mark === b[i]);
}
