/**
 * The composer's Markdown highlight: cuts a draft into lines, and each line into runs tagged with
 * the marks the highlight layer draws it in. It only reads the draft. The runs of a line, joined,
 * are that line, and the lines joined with `\n` are the draft itself, character for character, so
 * the layer lines up with the textarea it lies under and nothing here can change what is sent.
 *
 * Recognition errs on the side of plain text, because a draft is as often code, a path or a sum
 * as it is prose:
 * - Blocks, per line: an ATX heading (`# `), quote markers (`> `), a list marker (`- `, `* `,
 *   `+ `, `1. `, `1) `) with an optional task box (`[ ]`, `[x]`), a thematic break (`---`,
 *   `***`, `___`), and fenced code (three or more backticks or tildes) up to its closing fence or,
 *   as CommonMark has it, to the end of the draft.
 * - Inline: code spans (a backtick run closed by a run of the same length), `**strong**`,
 *   `*emphasis*`, `***both***`, `[label](url)` and `![alt](src)`, `<https://…>`, and bare
 *   `http://` / `https://` URLs. A `*` run counts only when the characters outside it are not
 *   letters or digits, so `2*3*4` and `x**2 + y**2` stay plain; Han, kana and Hangul do not count
 *   as letters there, because Chinese and Japanese put no space around bold (`这是**粗体**文字`).
 *   A `**` run straight after closing punctuation also closes whatever follows it
 *   (`**端口：**7364`), as in the transcript's Markdown. `_` never marks emphasis (`snake_case`,
 *   `__init__`). A backslash escape stays plain. A code span or a URL is never searched for an
 *   emphasis closer, so `*` inside one cannot pair with a `*` outside it.
 * - A bare URL is the transcript's (markdown/bare-url.ts) in short: ASCII URL characters only, so
 *   it stops at CJK text, and the trailing `. , : ; ! ? ' ) * _ ~` of a sentence or a bold span is
 *   left out, except a `)` the URL opened.
 * - Tildes inline are always plain: the Web App draws no strikethrough anywhere, because a tilde
 *   writes a range or "about" (`1~3`, `~5 min`), so `~~old~~` stays as typed.
 *
 * Typing must stay smooth on a long draft, so a line's result is remembered by its text and the
 * fence it opens in: an edit recognises the line it touches again, not the whole draft, and the
 * unchanged lines come back as the same objects, which the layer uses to skip redrawing them.
 */

export type MarkdownMark = "marker" | "heading" | "quote" | "strong" | "emphasis" | "code" | "link";

/** What a line is as a whole, for the looks that span the line rather than its characters. */
export type MarkdownLineKind = "text" | "code";

export interface MarkdownRun {
  readonly text: string;
  readonly marks: readonly MarkdownMark[];
}

export interface MarkdownLine {
  /** The line's runs; joined, they are the line without its line break. */
  readonly runs: readonly MarkdownRun[];
  readonly kind: MarkdownLineKind;
}

type Push = (part: string, marks: readonly MarkdownMark[]) => void;

const NONE: readonly MarkdownMark[] = [];
const MARKER: readonly MarkdownMark[] = ["marker"];
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const HEADING = /^( {0,3})(#{1,6})(?=[ \t]|$)/;
const QUOTE = /^( {0,3})(>[ \t]?)/;
const BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const LIST = /^([ \t]*)([-*+]|\d{1,9}[.)])(?=[ \t])/;
const TASK = /^([ \t]+)(\[[ xX]\])(?=[ \t]|$)/;
/** `[label](url)`; the URL may hold one level of balanced parentheses (`…/x_(y)`). */
const LINK = /\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))*)\)/y;
const AUTOLINK = /<(https?:\/\/[^\s<>]*)>/iy;
const PROTOCOL = /https?:\/\/(?=[A-Za-z0-9])/iy;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const ASCII_LETTER = /[A-Za-z]/;
/** RFC 3986's characters, ASCII only: anything else ends a bare URL. */
const URL_CHARACTER = /[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/;
/** What a bare URL leaves out at its end (GFM's trail), so a sentence's `.` stays text. */
const URL_TRAIL = new Set("!')*,.:;?_~");
/** Punctuation that ends what stands before it, after which a `**` run closes a span. */
const CLOSING_PUNCTUATION = new Set(".,:;!?)]}，。：；！？）】」』");

/** Each line's result by the fence it opens in and its text; cleared when it grows past this. */
const REMEMBERED_LINES = 20_000;
const remembered = new Map<string, { line: MarkdownLine; fence: string | null }>();

/** The draft as lines of marked runs; see the module comment for what is recognised. */
export function markdownLines(text: string): MarkdownLine[] {
  const lines: MarkdownLine[] = [];
  let fence: string | null = null;
  for (const source of text.split("\n")) {
    // A line holds no `\n`, so the key cannot be read two ways.
    const key = `${fence ?? ""}\n${source}`;
    let result = remembered.get(key);
    if (result === undefined) {
      result = recognise(source, fence);
      if (remembered.size >= REMEMBERED_LINES) remembered.clear();
      remembered.set(key, result);
    }
    lines.push(result.line);
    fence = result.fence;
  }
  return lines;
}

/** One line, inside the fence `fence` opened (null: outside code), and the fence after it. */
function recognise(
  source: string,
  fence: string | null,
): { line: MarkdownLine; fence: string | null } {
  const runs: MarkdownRun[] = [];
  const push: Push = (part, marks) => {
    if (part === "") return;
    const last = runs.at(-1);
    if (last !== undefined && sameMarks(last.marks, marks))
      runs[runs.length - 1] = { text: last.text + part, marks };
    else runs.push({ text: part, marks });
  };
  if (fence !== null) {
    const close = FENCE.exec(source);
    if (close && close[2]!.startsWith(fence) && close[3]!.trim() === "") {
      push(close[1]!, NONE);
      push(close[2]!, MARKER);
      push(close[3]!, NONE);
      return { line: { runs, kind: "code" }, fence: null };
    }
    push(source, NONE);
    return { line: { runs, kind: "code" }, fence };
  }
  const open = FENCE.exec(source);
  if (open && !(open[2]!.startsWith("`") && open[3]!.includes("`"))) {
    push(open[1]!, NONE);
    push(open[2]!, MARKER);
    push(open[3]!, MARKER);
    return { line: { runs, kind: "code" }, fence: open[2]! };
  }
  blockLine(source, push);
  return { line: { runs, kind: "text" }, fence: null };
}

function blockLine(line: string, push: Push): void {
  let rest = line;
  const heading = HEADING.exec(rest);
  if (heading) {
    push(heading[1]!, NONE);
    push(heading[2]!, MARKER);
    inline(rest.slice(heading[0].length), ["heading"], push);
    return;
  }
  let base: readonly MarkdownMark[] = NONE;
  for (let quote = QUOTE.exec(rest); quote; quote = QUOTE.exec(rest)) {
    push(quote[1]!, base);
    push(quote[2]!, MARKER);
    base = ["quote"];
    rest = rest.slice(quote[0].length);
  }
  if (BREAK.test(rest)) {
    push(rest, [...base, "marker"]);
    return;
  }
  const list = LIST.exec(rest);
  if (list) {
    push(list[1]!, base);
    push(list[2]!, [...base, "marker"]);
    rest = rest.slice(list[0].length);
    const task = TASK.exec(rest);
    if (task) {
      push(task[1]!, base);
      push(task[2]!, [...base, "marker"]);
      rest = rest.slice(task[0].length);
    }
  }
  inline(rest, base, push);
}

function inline(text: string, base: readonly MarkdownMark[], push: Push): void {
  let plainFrom = 0;
  let i = 0;
  // Whether a closer exists past a point depends only on the runs after it, so a search that
  // found none for a run kind finds none from any later point either: remember it, which keeps a
  // line full of unclosed openers linear.
  const missing = new Set<string>();
  const closer = (from: number, ch: string, width: number): number => {
    const kind = ch + width;
    if (missing.has(kind)) return -1;
    const found = ch === "`" ? codeCloser(text, from, width) : emphasisCloser(text, from, width);
    if (found < 0) missing.add(kind);
    return found;
  };
  // A link needs a `](` after its `[`; past the last one, no `[` is worth matching.
  const lastLinkMiddle = text.lastIndexOf("](");
  const flush = (to: number) => push(text.slice(plainFrom, to), base);
  const marked = (mark: MarkdownMark): readonly MarkdownMark[] => [...base, mark];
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
        // A code span's backticks share its fill, so the span reads as one piece.
        const delimiter: readonly MarkdownMark[] =
          ch === "`" ? [...base, "marker", "code"] : marked("marker");
        flush(i);
        push(text.slice(i, i + width), delimiter);
        if (ch === "`") push(text.slice(i + width, close), marked("code"));
        else inline(text.slice(i + width, close), [...base, ...spanMarks(width)], push);
        push(text.slice(close, close + width), delimiter);
        i = plainFrom = close + width;
      } else i += width;
      continue;
    }
    const image = ch === "!" && text[i + 1] === "[";
    if ((ch === "[" || image) && i < lastLinkMiddle) {
      LINK.lastIndex = image ? i + 1 : i;
      const link = LINK.exec(text);
      if (link) {
        flush(i);
        push(image ? "![" : "[", marked("marker"));
        push(link[1]!, marked("link"));
        push(`](${link[2]!})`, marked("marker"));
        i = plainFrom = LINK.lastIndex;
        continue;
      }
    }
    if (ch === "<") {
      AUTOLINK.lastIndex = i;
      const link = AUTOLINK.exec(text);
      if (link) {
        flush(i);
        push("<", marked("marker"));
        push(link[1]!, marked("link"));
        push(">", marked("marker"));
        i = plainFrom = AUTOLINK.lastIndex;
        continue;
      }
    }
    if ((ch === "h" || ch === "H") && !isAsciiLetter(text[i - 1])) {
      const end = bareUrlEnd(text, i);
      if (end > i) {
        flush(i);
        push(text.slice(i, end), marked("link"));
        i = plainFrom = end;
        continue;
      }
    }
    i += 1;
  }
  flush(text.length);
}

function spanMarks(width: number): MarkdownMark[] {
  if (width === 1) return ["emphasis"];
  if (width === 2) return ["strong"];
  return ["strong", "emphasis"];
}

/** Whether the run of `width` at `at` can open a span: code always, emphasis when flanked. */
function opens(text: string, at: number, width: number): boolean {
  if (text[at] === "`") return true;
  if (isSpace(text[at + width])) return false;
  return width <= 3 && !isWord(text[at - 1]);
}

/** The start of the first run of exactly `width` backticks at or after `from`, or -1. */
function codeCloser(text: string, from: number, width: number): number {
  for (let j = from; j < text.length; j++) {
    if (text[j] !== "`") continue;
    const run = runLength(text, j, "`");
    if (run === width) return j;
    j += run - 1;
  }
  return -1;
}

/**
 * The start of the first run of exactly `width` `*`s at or after `from` that can close a span,
 * or -1. A closing run follows a character that is neither a space nor a backslash, and is not
 * followed by a letter or digit, unless it is a `**` run straight after closing punctuation.
 * Escapes, code spans and bare URLs are stepped over whole.
 */
function emphasisCloser(text: string, from: number, width: number): number {
  for (let j = from; j < text.length; j++) {
    const ch = text[j]!;
    if (ch === "\\") {
      j += 1;
      continue;
    }
    if (ch === "`") {
      const run = runLength(text, j, "`");
      const end = codeCloser(text, j + run, run);
      j = end < 0 ? j + run - 1 : end + run - 1;
      continue;
    }
    if ((ch === "h" || ch === "H") && !isAsciiLetter(text[j - 1])) {
      const end = bareUrlEnd(text, j);
      if (end > j) {
        j = end - 1;
        continue;
      }
    }
    if (ch !== "*") continue;
    const run = runLength(text, j, "*");
    if (run === width && closes(text, j, width)) return j;
    j += run - 1;
  }
  return -1;
}

function closes(text: string, at: number, width: number): boolean {
  const before = text[at - 1];
  if (isSpace(before) || before === "\\") return false;
  if (width >= 2 && CLOSING_PUNCTUATION.has(before!)) return true;
  return !isWord(text[at + width]);
}

/** The end of the bare URL starting at `at`, or -1 when none starts there. */
function bareUrlEnd(text: string, at: number): number {
  PROTOCOL.lastIndex = at;
  if (!PROTOCOL.test(text)) return -1;
  let end = PROTOCOL.lastIndex;
  let brackets = 0;
  for (; end < text.length && URL_CHARACTER.test(text[end]!); end++) {
    if (text[end] === "[") brackets++;
    else if (text[end] === "]" && --brackets < 0) break;
  }
  while (end > PROTOCOL.lastIndex && URL_TRAIL.has(text[end - 1]!)) {
    if (text[end - 1] === ")" && opensParenthesis(text.slice(at, end))) break;
    end--;
  }
  return end;
}

/** Whether `url`'s last `)` closes a `(` the URL itself opened. */
function opensParenthesis(url: string): boolean {
  let depth = 0;
  for (const ch of url) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
  }
  return depth >= 0;
}

function runLength(text: string, at: number, ch: string): number {
  let end = at;
  while (text[end] === ch) end++;
  return end - at;
}

/** A letter or digit, for the `*` flanking test; Han, kana and Hangul are not counted. */
function isWord(ch: string | undefined): boolean {
  return ch !== undefined && LETTER_OR_DIGIT.test(ch) && !CJK.test(ch);
}

function isAsciiLetter(ch: string | undefined): boolean {
  return ch !== undefined && ASCII_LETTER.test(ch);
}

function isSpace(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch);
}

function sameMarks(a: readonly MarkdownMark[], b: readonly MarkdownMark[]): boolean {
  return a.length === b.length && a.every((mark, i) => mark === b[i]);
}
