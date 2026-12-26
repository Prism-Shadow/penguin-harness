/**
 * Reads a stylesheet into its rules and declarations, each with its offset in the file.
 *
 * Not a validator: it sees blocks, selectors and declarations the way a browser that accepts the
 * sheet does, nesting included, and skips what it cannot place.
 */

export interface CssDeclaration {
  readonly property: string;
  /** The value as written, comments blanked, same length as in the file. */
  readonly value: string;
  readonly at: number;
  readonly valueAt: number;
}

export interface CssRule {
  /** The selector list, whitespace collapsed; empty for an at-rule's own (`@font-face`). */
  readonly selector: string;
  readonly selectors: readonly string[];
  /** Enclosing at-rules, outermost first: `@media (max-width: 40rem)`. */
  readonly atRules: readonly string[];
  /** Selectors of the style rules around a nested one, outermost first. */
  readonly parents: readonly string[];
  readonly declarations: readonly CssDeclaration[];
  /** Utility class lists handed to `@apply`, with where each starts. */
  readonly applied: readonly { readonly text: string; readonly at: number }[];
  readonly at: number;
}

export interface Comment {
  readonly at: number;
  readonly end: number;
  readonly text: string;
}

export interface Stylesheet {
  readonly rules: readonly CssRule[];
  readonly comments: readonly Comment[];
}

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();
export const blank = (text: string) => text.replace(/[^\n]/g, " ");

/** Splits on `separator` outside parentheses, brackets and quotes. */
export function splitTop(text: string, separator: "," | " "): { text: string; at: number }[] {
  const parts: { text: string; at: number }[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  const push = (end: number) => {
    const piece = text.slice(start, end);
    const trimmed = piece.trim();
    if (trimmed !== "") parts.push({ text: trimmed, at: start + piece.indexOf(trimmed) });
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote !== "") {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && (separator === " " ? /\s/.test(c) : c === separator)) {
      push(i);
      start = i + 1;
    }
  }
  push(text.length);
  return parts;
}

/** A string is matched first and passed over: a glob in it may spell the marks of a comment. */
const STRING_OR_COMMENT =
  /"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|\/\*[\s\S]*?(?:\*\/|$)/g;

export function readCss(input: string, base = 0): Stylesheet {
  const comments: Comment[] = [];
  const css = input.replace(STRING_OR_COMMENT, (text, at: number) => {
    if (!text.startsWith("/*")) return text;
    comments.push({ at: base + at, end: base + at + text.length, text });
    return blank(text);
  });
  const rules: CssRule[] = [];
  let i = 0;

  const block = (
    atRules: readonly string[],
    parents: readonly string[],
    selector: string | null,
    at: number,
  ) => {
    const declarations: CssDeclaration[] = [];
    const applied: { text: string; at: number }[] = [];
    let start = i;
    let parens = 0;
    const declare = (end: number) => {
      const text = css.slice(start, end);
      const apply = /^\s*@apply\s+/.exec(text);
      if (apply !== null) {
        applied.push({ text: text.slice(apply[0].length), at: base + start + apply[0].length });
        return;
      }
      const colon = text.indexOf(":");
      const property = colon === -1 ? "" : text.slice(0, colon).trim();
      if (!/^-{0,2}[a-zA-Z_][\w-]*$/.test(property)) return;
      const raw = text.slice(colon + 1);
      const value = raw.trimEnd();
      const lead = value.length - value.trimStart().length;
      declarations.push({
        property: property.startsWith("--") ? property : property.toLowerCase(),
        value: value.slice(lead),
        at: base + start + text.indexOf(property),
        valueAt: base + start + colon + 1 + lead,
      });
    };
    while (i < css.length) {
      const c = css[i]!;
      if (c === '"' || c === "'") {
        i++;
        while (i < css.length && css[i] !== c && css[i] !== "\n") i += css[i] === "\\" ? 2 : 1;
      } else if (c === "(") parens++;
      else if (c === ")") parens = Math.max(0, parens - 1);
      else if (parens === 0 && c === ";") {
        declare(i);
        start = i + 1;
      } else if (parens === 0 && c === "{") {
        const text = css.slice(start, i);
        const prelude = collapse(text);
        const place = base + start + (text.length - text.trimStart().length);
        i++;
        if (prelude.startsWith("@")) block([...atRules, prelude], parents, selector, place);
        else block(atRules, selector ? [...parents, selector] : parents, prelude, place);
        start = i;
        continue;
      } else if (parens === 0 && c === "}") {
        declare(i);
        i++;
        start = css.length;
        break;
      }
      i++;
    }
    if (i >= css.length && start < css.length) declare(css.length);
    if (declarations.length > 0 || applied.length > 0) {
      const name = selector ?? "";
      rules.push({
        selector: name,
        selectors: splitTop(name, ",").flatMap((part) => writtenOut(part.text)),
        atRules,
        parents,
        declarations,
        applied,
        at,
      });
    }
  };

  while (i < css.length) block([], [], null, base);
  rules.sort((a, b) => a.at - b.at);
  return { rules, comments };
}

/** How many selectors one with `:is()` is written out into; the rest of a longer list is left. */
const MOST = 24;

/** `:is(button, a.btn) b` as the selectors it stands for: `button b`, `a.btn b`. */
export function writtenOut(selector: string, most = MOST): string[] {
  const at = selector.indexOf(":is(");
  if (at < 0) return [selector];
  let end = at + 4;
  for (let open = 1; end < selector.length; end++) {
    if (selector[end] === "(") open++;
    else if (selector[end] === ")" && --open === 0) break;
  }
  const before = selector.slice(0, at);
  const after = selector.slice(end + 1);
  const inner = splitTop(selector.slice(at + 4, end), ",").map((part) => part.text);
  // Inside `:not(…)`, or a tag name after a class, it cannot simply be put in place.
  const stuck = /[^\s>+~]$/.test(before) && inner.some((s) => /^[\w*]/.test(s));
  if (stuck || before.split("(").length !== before.split(")").length || inner.length > 12)
    return [selector];
  // Never more than are kept: seven lists of twelve names stand for thirty-five million.
  const all: string[] = [];
  for (const s of inner) {
    if (all.length >= most) break;
    all.push(...writtenOut(before + s + after, most - all.length));
  }
  return all;
}

/** The declarations of a `style="…"` value. */
export function readInlineStyle(text: string, base: number): readonly CssDeclaration[] {
  return readCss(`{${text}}`, base - 1).rules.flatMap((rule) => rule.declarations);
}

/** The value with every `var(--name, fallback)` whose name `isSet` accepts reduced to `var(--name)`, lengths kept. */
export function dropFallbacks(value: string, isSet: (name: string) => boolean): string {
  let out = "";
  let i = 0;
  while (i < value.length) {
    const open = /^var\(\s*(--[\w-]+)\s*(,|\))/.exec(value.slice(i, i + 200));
    if (open === null) {
      out += value[i++];
      continue;
    }
    if (open[2] === ")") {
      out += open[0];
      i += open[0].length;
      continue;
    }
    let depth = 1;
    let end = i + open[0].length;
    while (end < value.length && depth > 0) {
      if (value[end] === "(") depth++;
      else if (value[end] === ")") depth--;
      end++;
    }
    const fallback = value.slice(i + open[0].length, end);
    out += open[0] + (isSet(open[1]!) ? blank(fallback) : dropFallbacks(fallback, isSet));
    i = end;
  }
  return out;
}
