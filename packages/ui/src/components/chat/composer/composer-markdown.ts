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
 *   `*emphasis*`, `***both***`, `~~strike~~` and `[label](url)`. A `*` run counts only when the
 *   characters outside it are not letters or digits, so `2*3*4` and `x**2 + y**2` stay plain.
 *   `_` never marks emphasis (`snake_case`, `__init__`). A backslash escape stays plain.
 */

export type MarkdownMark =
  "marker" | "heading" | "quote" | "strong" | "emphasis" | "strike" | "code" | "codeBlock" | "link";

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
  const flush = (to: number) => {
    push(text.slice(plainFrom, to), base);
  };
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\\" && i + 1 < text.length && ESCAPABLE.test(text[i + 1]!)) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      const width = runLength(text, i, "`");
      const close = findRun(text, i + width, "`", width);
      if (close > i + width) {
        flush(i);
        push(text.slice(i, i + width), [...base, "marker"]);
        push(text.slice(i + width, close), [...base, "code"]);
        push(text.slice(close, close + width), [...base, "marker"]);
        i = plainFrom = close + width;
      } else i += width;
      continue;
    }
    if (ch === "*" || ch === "~") {
      const width = runLength(text, i, ch);
      const span = ch === "~" ? strikeSpan(text, i, width) : starSpan(text, i, width);
      if (span !== null) {
        flush(i);
        push(text.slice(i, i + width), [...base, "marker"]);
        inline(text.slice(i + width, span), [...base, ...spanMarks(ch, width)], push);
        push(text.slice(span, span + width), [...base, "marker"]);
        i = plainFrom = span + width;
      } else i += width;
      continue;
    }
    if (ch === "[") {
      const link = /^\[([^\]\n]+)\]\(([^)\s]*)\)/.exec(text.slice(i));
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
  if (ch === "~") return ["strike"];
  if (width === 1) return ["emphasis"];
  if (width === 2) return ["strong"];
  return ["strong", "emphasis"];
}

/** Where a `*` run opened at `at` closes, or null when it does not open a span. */
function starSpan(text: string, at: number, width: number): number | null {
  if (width > 3 || isWord(text[at - 1]) || isSpace(text[at + width])) return null;
  for (let j = at + width; j < text.length; j++) {
    if (text[j] === "\\") {
      j += 1;
      continue;
    }
    if (text[j] !== "*") continue;
    const run = runLength(text, j, "*");
    if (run === width && !isSpace(text[j - 1]) && !isWord(text[j + run])) return j;
    j += run - 1;
  }
  return null;
}

/** Where a `~~` run opened at `at` closes, or null when it does not open a span. */
function strikeSpan(text: string, at: number, width: number): number | null {
  if (width !== 2 || isSpace(text[at + width])) return null;
  const close = findRun(text, at + width, "~", 2);
  return close > at + width && !isSpace(text[close - 1]) ? close : null;
}

function runLength(text: string, at: number, ch: string): number {
  let end = at;
  while (text[end] === ch) end++;
  return end - at;
}

/** The start of the next run of exactly `width` `ch`s at or after `from`, or -1. */
function findRun(text: string, from: number, ch: string, width: number): number {
  for (let j = from; j < text.length; j++) {
    if (text[j] !== ch) continue;
    const run = runLength(text, j, ch);
    if (run === width) return j;
    j += run - 1;
  }
  return -1;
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
