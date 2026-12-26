/**
 * Reads JavaScript, TypeScript and JSX far enough for a rule to trust what it sees: comments and
 * regular expressions are gone, a string is a string wherever its quotes are, a template's holes
 * are code, and a JSX tag is one element however many lines its attributes take.
 *
 * It is a lexer with a JSX reader, not a parser of the language: TypeScript's compiler is not
 * available to a script that travels alone. Where `<` could start a tag or a type parameter it
 * tries the tag and takes it back when no closing tag follows.
 */
import { blank, type Comment } from "./css.js";
import { HOLE, type Attribute, type Child, type Element, type Range } from "./markup.js";

export interface StringLiteral {
  /** The text between the quotes, escapes as written, a template's holes as {@link HOLE}s. */
  readonly text: string;
  readonly at: number;
  readonly end: number;
  readonly quote: "'" | '"' | "`";
  /** A quoted JSX attribute value rather than a string in code. */
  readonly attribute: boolean;
}

export interface Script {
  /**
   * The code with comments, string contents, regular expressions and JSX text blanked, same
   * length as the source: a word found here is code.
   */
  readonly code: string;
  readonly strings: readonly StringLiteral[];
  readonly elements: readonly Element[];
  readonly comments: readonly Comment[];
}

/** After these words an expression starts, so `/` opens a regular expression and `<` a tag. */
const BEFORE_EXPRESSION = new Set(
  "return typeof case in of delete void throw new else do instanceof yield await default extends".split(
    " ",
  ),
);
const NAME_START = /[A-Za-z_$\u0080-\uffff]/;
const NAME = /[\w$\u0080-\uffff]/;
/** Tags tried and taken back before `<` is only ever an operator in this file. */
const MOST_RETRIES = 200;

export function readScript(source: string, base = 0, jsx = true): Script {
  const size = source.length;
  let strings: StringLiteral[] = [];
  let elements: Element[] = [];
  let comments: Comment[] = [];
  let blanks: Range[] = [];
  let parent: Element | null = null;
  let retries = 0;

  const string = (i: number, attributeValue: boolean): number => {
    const quote = source[i] as "'" | '"';
    let end = i + 1;
    while (end < size && source[end] !== quote && (attributeValue || source[end] !== "\n"))
      end += source[end] === "\\" && !attributeValue ? 2 : 1;
    end = Math.min(end, size);
    strings.push({
      text: source.slice(i + 1, end),
      at: base + i + 1,
      end: base + end,
      quote,
      attribute: attributeValue,
    });
    blanks.push({ at: i + 1, end });
    return source[end] === quote ? end + 1 : end;
  };

  const template = (i: number): number => {
    const start = i + 1;
    let at = start;
    let text = "";
    let from = start;
    while (at < size && source[at] !== "`") {
      if (source[at] === "\\") at += 2;
      else if (source[at] === "$" && source[at + 1] === "{") {
        text += source.slice(from, at);
        blanks.push({ at: from, end: at });
        const close = code(at + 2, true);
        const next = Math.min(close + 1, size);
        text += HOLE.repeat(next - at);
        at = from = next;
      } else at++;
    }
    at = Math.min(at, size);
    text += source.slice(from, at);
    blanks.push({ at: from, end: at });
    strings.push({ text, at: base + start, end: base + at, quote: "`", attribute: false });
    return at + 1;
  };

  /** Reads a comment at `i`, or answers `i` when there is none. */
  const comment = (i: number): number => {
    if (source[i] !== "/") return i;
    let end: number;
    if (source[i + 1] === "/") {
      end = source.indexOf("\n", i);
      if (end === -1) end = size;
    } else if (source[i + 1] === "*") {
      end = source.indexOf("*/", i + 2);
      end = end === -1 ? size : end + 2;
    } else return i;
    comments.push({ at: base + i, end: base + end, text: source.slice(i, end) });
    blanks.push({ at: i, end });
    return end;
  };

  const regex = (i: number): number => {
    let at = i + 1;
    let set = false;
    while (at < size && source[at] !== "\n") {
      const c = source[at]!;
      if (c === "\\") at++;
      else if (c === "[") set = true;
      else if (c === "]") set = false;
      else if (c === "/" && !set) {
        blanks.push({ at: i + 1, end: at });
        at++;
        while (/[a-z]/.test(source[at] ?? "")) at++;
        return at;
      }
      at++;
    }
    return i + 1;
  };

  /** Reads code from `i` to the brace that closes it (or the end), and answers where that is. */
  const code = (i: number, nested: boolean): number => {
    let depth = 0;
    let value = false;
    while (i < size) {
      const c = source[i]!;
      if (c === " " || c === "\n" || c === "\t" || c === "\r") {
        i++;
        continue;
      }
      if (NAME_START.test(c)) {
        const start = i;
        while (i < size && NAME.test(source[i]!)) i++;
        value = source[start - 1] === "." || !BEFORE_EXPRESSION.has(source.slice(start, i));
        continue;
      }
      if (c >= "0" && c <= "9") {
        while (i < size && /[\w.]/.test(source[i]!)) i++;
        value = true;
        continue;
      }
      if (c === '"' || c === "'") {
        i = string(i, false);
        value = true;
        continue;
      }
      if (c === "`") {
        i = template(i);
        value = true;
        continue;
      }
      if (c === "/") {
        const after = comment(i);
        if (after !== i) {
          i = after;
          continue;
        }
        if (value) {
          i++;
          value = false;
        } else {
          i = regex(i);
          value = true;
        }
        continue;
      }
      if (c === "<" && jsx && !value && /[A-Za-z_$>]/.test(source[i + 1] ?? "")) {
        const after = tag(i);
        if (after !== -1) {
          i = after;
          value = true;
          continue;
        }
      }
      if (c === "}") {
        if (depth === 0 && nested) return i;
        depth--;
        value = true;
      } else if (c === "{") {
        depth++;
        value = false;
      } else value = c === ")" || c === "]";
      i++;
    }
    return size;
  };

  /** Reads the element at `i`; -1, with everything it noted taken back, when it is none. */
  const tag = (i: number): number => {
    if (retries > MOST_RETRIES) return -1;
    const before = [strings.length, elements.length, comments.length, blanks.length] as const;
    const outer = parent;
    const end = element(i);
    parent = outer;
    if (end === -1) {
      retries++;
      strings = strings.slice(0, before[0]);
      elements = elements.slice(0, before[1]);
      comments = comments.slice(0, before[2]);
      blanks = blanks.slice(0, before[3]);
    }
    return end;
  };

  const element = (start: number): number => {
    let i = start + 1;
    const from = i;
    while (i < size && /[\w$.:-]/.test(source[i]!)) i++;
    const name = source.slice(from, i);
    // `<List<Row> items={…}>`: a component's type arguments.
    if (source[i] === "<") {
      let depth = 0;
      do {
        if (source[i] === "<") depth++;
        else if (source[i] === ">") depth--;
        i++;
      } while (depth > 0 && i < size);
    }
    const attributes: Attribute[] = [];
    const children: Child[] = [];
    let spread = false;
    const self: { -readonly [K in keyof Element]: Element[K] } = {
      tag: name,
      language: "jsx",
      attributes,
      spread,
      at: base + start,
      open: base + size,
      parent,
      children,
    };
    elements.push(self);
    parent = self;
    while (true) {
      while (/\s/.test(source[i] ?? "")) i++;
      if (i >= size) return -1;
      const after = comment(i);
      if (after !== i) {
        i = after;
        continue;
      }
      const c = source[i]!;
      if (c === "/" && source[i + 1] === ">") {
        self.open = base + i + 2;
        return i + 2;
      }
      if (c === ">") {
        i++;
        self.open = base + i;
        break;
      }
      if (c === "{") {
        spread = self.spread = true;
        i = code(i + 1, true) + 1;
        continue;
      }
      if (!/[A-Za-z_$]/.test(c) || name === "") return -1;
      const at = i;
      while (i < size && /[\w$:-]/.test(source[i]!)) i++;
      const label = source.slice(at, i);
      let next = i;
      while (/\s/.test(source[next] ?? "")) next++;
      if (source[next] !== "=") {
        attributes.push({
          name: label,
          value: true,
          at: base + at,
          range: { at: base + i, end: base + i },
          code: false,
        });
        continue;
      }
      i = next + 1;
      while (/\s/.test(source[i] ?? "")) i++;
      const open = source[i];
      if (open === '"' || open === "'") {
        const end = string(i, true);
        const range = { at: base + i + 1, end: base + end - 1 };
        attributes.push({
          name: label,
          value: source.slice(i + 1, end - 1),
          at: base + at,
          range,
          code: false,
        });
        i = end;
      } else if (open === "{") {
        const known = strings.length;
        const end = code(i + 1, true);
        const inner = source.slice(i + 1, end).trim();
        const only = strings[known];
        const literal =
          strings.length === known + 1 &&
          only !== undefined &&
          only.text.length === inner.length - 2 &&
          !only.text.includes(HOLE);
        attributes.push({
          name: label,
          value: literal ? only.text : null,
          at: base + at,
          range: { at: base + i + 1, end: base + end },
          code: true,
        });
        i = end + 1;
      } else return -1;
    }
    // Children, up to the closing tag.
    let text = i;
    const words = (end: number) => {
      if (end > text) {
        blanks.push({ at: text, end });
        const piece = source.slice(text, end);
        if (piece.trim() !== "") children.push({ kind: "text", at: base + text, text: piece });
      }
    };
    while (i < size) {
      const c = source[i]!;
      if (c === "{") {
        words(i);
        const end = code(i + 1, true);
        children.push({ kind: "code", range: { at: base + i + 1, end: base + end } });
        i = text = end + 1;
      } else if (c === "<") {
        words(i);
        if (source[i + 1] === "/") {
          let end = i + 2;
          while (/\s/.test(source[end] ?? "")) end++;
          const closes = end;
          while (end < size && /[\w$.:-]/.test(source[end]!)) end++;
          if (source.slice(closes, end) !== name) return -1;
          while (/\s/.test(source[end] ?? "")) end++;
          return source[end] === ">" ? end + 1 : -1;
        }
        const index = elements.length;
        const outer: Element | null = parent;
        const end = element(i);
        parent = outer;
        if (end === -1) return -1;
        children.push({ kind: "element", element: elements[index]! });
        i = text = end;
      } else i++;
    }
    return -1;
  };

  code(0, false);
  blanks.sort((a, b) => a.at - b.at);
  let masked = "";
  let from = 0;
  for (const range of blanks) {
    if (range.at < from) continue;
    masked += source.slice(from, range.at) + blank(source.slice(range.at, range.end));
    from = range.end;
  }
  masked += source.slice(from);
  strings.sort((a, b) => a.at - b.at);
  return { code: masked, strings, elements, comments };
}
