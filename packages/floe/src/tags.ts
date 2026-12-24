/** Finding a tag, and the end of a quoted or braced attribute, in text that may be unfinished. */
import { isFloeName } from "./catalog.js";
import { closingBrace } from "./expr.js";
import type { FloeName } from "./types.js";

export type TagAt =
  | { kind: "none" }
  /** The text ends inside what may become a known tag. */
  | { kind: "maybe" }
  /** `end` is the index after the name (open), or after the `>` (close). */
  | { kind: "open" | "close"; name: FloeName; end: number };

const TAG_NAME = /[A-Za-z][A-Za-z0-9]*/y;
const NONE: TagAt = { kind: "none" };

/** What the `<` at `at` starts. `end`: no more text will come. */
export function tagAt(text: string, at: number, end: boolean): TagAt {
  const closes = text[at + 1] === "/";
  const from = closes ? at + 2 : at + 1;
  if (from >= text.length) return end ? NONE : { kind: "maybe" };
  TAG_NAME.lastIndex = from;
  const name = TAG_NAME.exec(text)?.[0];
  if (name === undefined || !/[A-Z]/.test(name[0]!)) return NONE;
  let after = from + name.length;
  if (after >= text.length && !end) return { kind: "maybe" };
  if (!isFloeName(name)) return NONE;
  if (!closes) {
    return after >= text.length || /[\s/>]/.test(text[after]!)
      ? { kind: "open", name, end: after }
      : NONE;
  }
  while (/\s/.test(text[after] ?? "")) after++;
  if (after >= text.length) return end ? { kind: "close", name, end: after } : { kind: "maybe" };
  return text[after] === ">" ? { kind: "close", name, end: after + 1 } : NONE;
}

/** The name of an unknown component written at `at` (`<Metric …`), or null. */
export function unknownTag(text: string, at: number): string | null {
  const name = /^<([A-Z][A-Za-z0-9]*)(?=[\s/>])/.exec(text.slice(at, at + 40))?.[1];
  return name !== undefined && !isFloeName(name) ? name : null;
}

export type SpanEnd =
  /** `at`: the index of the closing quote or brace. */
  | { kind: "closed"; at: number }
  /** The closing one is missing; the span stops before `at`. */
  | { kind: "broken"; at: number }
  | { kind: "open" };

/** A blank line or a line that starts with a tag: a quoted text never goes on past either. */
const QUOTE_LIMIT = /\n[ \t]*(?:\n|<\/?[A-Z])/g;

export function quoteEnd(text: string, open: number, end: boolean): SpanEnd {
  const quote = text[open];
  let close = open + 1;
  while (close < text.length && text[close] !== quote) close += text[close] === "\\" ? 2 : 1;
  QUOTE_LIMIT.lastIndex = open + 1;
  const limit = QUOTE_LIMIT.exec(text);
  if (limit !== null && limit.index < close) return { kind: "broken", at: limit.index };
  if (close < text.length) return { kind: "closed", at: close };
  if (!end) return { kind: "open" };
  const line = text.indexOf("\n", open);
  return { kind: "broken", at: line < 0 ? text.length : line };
}

/** `/>` never occurs inside an expression, so it also ends one whose brace is missing. */
export function braceEnd(text: string, open: number, end: boolean): SpanEnd {
  const close = closingBrace(text, open);
  const tagEnd = endOfTagInside(text, open, close < 0 ? text.length : close);
  if (tagEnd >= 0) return { kind: "broken", at: tagEnd };
  if (close >= 0) return { kind: "closed", at: close };
  if (!end) return { kind: "open" };
  const slash = text.indexOf("/>", open);
  return { kind: "broken", at: slash < 0 ? text.length : slash };
}

function endOfTagInside(text: string, open: number, close: number): number {
  let i = open + 1;
  while (i < close) {
    const slash = text.indexOf("/>", i);
    if (slash < 0 || slash >= close) return -1;
    if (!insideString(text, open, slash)) return slash;
    i = slash + 2;
  }
  return -1;
}

function insideString(text: string, open: number, at: number): boolean {
  let quote = "";
  for (let i = open; i < at; i++) {
    const char = text[i]!;
    if (char === "\\") i++;
    else if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") quote = char;
  }
  return quote !== "";
}

const ENTITIES: Readonly<Record<string, string>> = {
  quot: '"',
  apos: "'",
  amp: "&",
  lt: "<",
  gt: ">",
  nbsp: " ",
};

/** A quoted attribute's text: the few escapes a model writes there, read as it meant them. */
export function unquote(raw: string): string {
  return raw
    .replace(/\\(n|["'\\])/g, (_, char: string) => (char === "n" ? "\n" : char))
    .replace(/&(quot|apos|amp|lt|gt|nbsp|#39);/g, (_, name: string) => ENTITIES[name] ?? "'");
}
