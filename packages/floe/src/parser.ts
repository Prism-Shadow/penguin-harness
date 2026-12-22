/**
 * The incremental parser: reply text in, a tree out, valid at every point of the stream.
 *
 * It reads each character once. What it cannot decide yet it holds back rather than guesses: a
 * line that starts with `<Sli` is neither prose nor a tag until more arrives, and an unfinished
 * attribute is absent (an unfinished list gives the entries it has). What it has decided it never
 * takes back, so a node keeps its id and its place, and a closed node is the same object in every
 * later doc. Two readings of one text give the same tree however it was cut into pieces.
 *
 * A tag is a tag where a block can start: at the start of a line, or right after another tag.
 * Outside every component only that is looked for, and all else is the reply's own Markdown.
 * Inside one, `{expr}` and closing tags are read in the running text too. Code fences and code
 * spans are left alone everywhere.
 */
import { parseExpression, parsePartial } from "./expression.js";
import {
  attributeOf,
  COMPONENT_NAMES,
  IGNORED_ATTRIBUTES,
  isComponentName,
  SCHEMA,
} from "./schema.js";
import type {
  FloeComponentName,
  FloeDoc,
  FloeElement,
  FloeExpr,
  FloeNode,
  FloeProblem,
  FloeText,
  FloeTextPart,
} from "./types.js";

const MAX_DEPTH = 24;
/** An expression in running text longer than this is prose with a brace in it. */
const MAX_INLINE = 1000;

/* ---------------------------------------------------------------- building nodes --- */

interface TextDraft {
  readonly type: "text";
  readonly id: string;
  readonly parts: FloeTextPart[];
  /** Spaces taken from the start of each line; unknown until a line has started. */
  indent: number | undefined;
  frozen: FloeText | undefined;
}

interface ElementDraft {
  readonly type: "element";
  readonly id: string;
  readonly name: FloeComponentName;
  readonly line: number;
  attrs: Record<string, FloeExpr>;
  /** Attributes given under another spelling, which the proper one replaces. */
  readonly aliased: Set<string>;
  readonly children: Draft[];
  readonly problems: FloeProblem[];
  tagDone: boolean;
  frozen: FloeElement | undefined;
}

type Draft = TextDraft | ElementDraft;

function freeze(draft: Draft, open: boolean): FloeNode {
  if (draft.frozen !== undefined) return draft.frozen;
  if (draft.type === "text") {
    const node: FloeText = { type: "text", id: draft.id, parts: [...draft.parts], open };
    if (!open) draft.frozen = node;
    return node;
  }
  const last = draft.children.length - 1;
  const node: FloeElement = {
    type: "element",
    id: draft.id,
    name: draft.name,
    attrs: { ...draft.attrs },
    children: draft.children.map((child, i) => freeze(child, open && i === last && isOpen(child))),
    tagDone: draft.tagDone,
    open,
    problems: [...draft.problems],
    line: draft.line,
  };
  if (!open) draft.frozen = node;
  return node;
}

/** Drafts not closed yet; a closed one is in `frozen` or marked here. */
const closed = new WeakSet<Draft>();

function isOpen(draft: Draft): boolean {
  return !closed.has(draft);
}

/* -------------------------------------------------------------------- the opening tag --- */

/** Where in a tag the reader is, and what of the current value it has scanned. */
interface TagState {
  readonly element: ElementDraft;
  /** The attribute whose value is being read, with where the value starts. */
  value?: { readonly name: string; readonly start: number; scan: ValueScan };
  /** Text length of the unfinished value when it was last read as a partial one. */
  previewed: number;
}

/** Progress through a quoted or braced value, kept so no character is scanned twice. */
interface ValueScan {
  at: number;
  readonly quote: string;
  /** Inside a braced value: open brackets, and the quote or template being read. */
  depth: number;
  inside: string;
  /** Depths at which a template's `${` opened, so its `}` goes back to the template. */
  readonly templates: number[];
}

function startScan(at: number, quote: string): ValueScan {
  return { at, quote, depth: 0, inside: "", templates: [] };
}

/** Moves on to the value's closing mark, no further than `limit`. True when it is at `scan.at`. */
function scanValue(source: string, scan: ValueScan, limit = source.length): boolean {
  for (; scan.at < limit; scan.at++) {
    const char = source[scan.at]!;
    if (scan.quote !== "{") {
      if (char === "\\" && source[scan.at + 1] === scan.quote) scan.at += 1;
      else if (char === "\\" && scan.at + 1 >= source.length) return false;
      else if (char === scan.quote) return true;
      continue;
    }
    if (scan.inside !== "") {
      if (char === "\\") {
        if (scan.at + 1 >= source.length) return false;
        scan.at += 1;
      } else if (char === scan.inside) {
        scan.inside = "";
      } else if (scan.inside === "`" && char === "$") {
        if (scan.at + 1 >= source.length) return false;
        if (source[scan.at + 1] === "{") {
          scan.at += 1;
          scan.depth += 1;
          scan.templates.push(scan.depth);
          scan.inside = "";
        }
      }
      continue;
    }
    if (char === '"' || char === "'" || char === "`") scan.inside = char;
    else if (char === "{") scan.depth += 1;
    else if (char === "}") {
      if (scan.depth === 0) return true;
      if (scan.templates.at(-1) === scan.depth) {
        scan.templates.pop();
        scan.inside = "`";
      }
      scan.depth -= 1;
    }
  }
  return false;
}

const ENTITIES: Readonly<Record<string, string>> = {
  "&quot;": '"',
  "&apos;": "'",
  "&#39;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
};

function unquote(text: string, quote: string): string {
  return text
    .replaceAll(`\\${quote}`, quote)
    .replace(/&(?:quot|apos|#39|lt|gt|amp);/g, (entity) => ENTITIES[entity] ?? entity);
}

/** A quoted State value that is only digits is the number it looks like. */
function literalFor(component: FloeComponentName, text: string): string | number {
  return component === "State" && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text) ? Number(text) : text;
}

/* ------------------------------------------------------------------------- patterns --- */

const SPACE = /\s*/y;
const SAME_LINE_SPACE = /[ \t]*/y;
const LINE = /[^\n]+/y;
/** Running text inside a component, up to what may end or interrupt it. */
const RUN = /[^\n<{`\\]+/y;
const TAG_NAME = /[A-Za-z][A-Za-z0-9]*/y;
const ATTRIBUTE_NAME = /[A-Za-z_$][\w$-]*/y;
const FENCE = /`+|~+/y;
/** An unquoted value: `max=10`. */
const BARE = /[^\s"'{}<>=`/]+/y;

function matchAt(pattern: RegExp, source: string, at: number): string {
  pattern.lastIndex = at;
  return pattern.exec(source)?.[0] ?? "";
}

/** Whether `text` could still become a component's name. */
function startsName(text: string): boolean {
  return COMPONENT_NAMES.some((name) => name.startsWith(text));
}

/* --------------------------------------------------------------------------- parser --- */

export interface FloeParser {
  /** Adds text and returns the tree so far. */
  push(chunk: string): FloeDoc;
  /** The reply is complete: what was held back is settled and every node is closed. */
  end(): FloeDoc;
  /**
   * The whole text so far, for a caller that keeps the message rather than its pieces. Only what
   * was added is parsed; a text that does not continue the last one starts over.
   */
  update(text: string, done?: boolean): FloeDoc;
}

class Reader {
  source = "";
  /** Everything before this is decided. */
  private at = 0;
  private final = false;
  private readonly nodes: Draft[] = [];
  private readonly stack: ElementDraft[] = [];
  private readonly state: Record<string, FloeExpr> = {};
  private readonly problems: FloeProblem[] = [];
  private tag: TagState | undefined;
  /** Nothing but blank space since the last line break or tag: a block can start here. */
  private fresh = true;
  /** The current line is a table row, where a tag cannot be a block. */
  private row = false;
  private fence: { readonly char: string; readonly length: number } | undefined;
  /** Inside a fence, where the current line starts; a closing fence is only known at its end. */
  private fenceLine = -1;
  /** Badges opened in running text: they show as their text, and their closing tags are dropped. */
  private inlineBadges = 0;
  private counted = { at: 0, line: 1 };
  private blank = { from: 0, at: -1, length: 0 };

  /* ---------------------------------------------------------------------- driving --- */

  feed(chunk: string): void {
    this.source += chunk;
    this.run();
  }

  finish(): void {
    this.final = true;
    this.run();
    while (this.stack.length > 0) {
      const element = this.stack.at(-1)!;
      this.problem(
        element,
        "unclosed",
        "error",
        `${element.name} is never closed; end it with </${element.name}>`,
      );
      this.closeTop();
    }
    this.closeText();
  }

  doc(): FloeDoc {
    return {
      nodes: this.nodes.map((node) => freeze(node, isOpen(node))),
      state: { ...this.state },
      problems: [...this.problems],
      done: this.final,
    };
  }

  private run(): void {
    let going = true;
    while (going && this.at < this.source.length) {
      if (this.tag !== undefined) going = this.readTag(this.tag);
      else if (this.fence !== undefined) going = this.readFence(this.fence);
      else going = this.readContent();
    }
    // A tag the reply ended in: keep what it had.
    if (this.final && this.tag !== undefined) this.breakTag(this.tag, this.source.length);
  }

  /** The 1-based line at `at`, counted onwards from the last call. */
  private lineAt(at: number): number {
    if (at < this.counted.at) this.counted = { at: 0, line: 1 };
    let { line } = this.counted;
    for (let i = this.source.indexOf("\n", this.counted.at); i !== -1 && i < at;) {
      line += 1;
      i = this.source.indexOf("\n", i + 1);
    }
    this.counted = { at, line };
    return line;
  }

  private problem(
    element: ElementDraft | undefined,
    code: FloeProblem["code"],
    severity: FloeProblem["severity"],
    message: string,
    extra: { attribute?: string; line?: number } = {},
  ): void {
    const { attribute, line = element?.line ?? 1 } = extra;
    (element?.problems ?? this.problems).push({
      code,
      severity,
      message,
      ...(element === undefined ? {} : { component: element.name }),
      ...(attribute === undefined ? {} : { attribute }),
      line,
    });
  }

  /* ---------------------------------------------------------------------- the tree --- */

  private get top(): ElementDraft | undefined {
    return this.stack.at(-1);
  }

  private siblings(): Draft[] {
    return this.top?.children ?? this.nodes;
  }

  private nextId(): string {
    const place = String(this.siblings().length);
    return this.top === undefined ? place : `${this.top.id}.${place}`;
  }

  /** The text node being written to, made when the first of its text arrives. */
  private textDraft(): TextDraft {
    const last = this.siblings().at(-1);
    if (last?.type === "text" && isOpen(last)) return last;
    const draft: TextDraft = {
      type: "text",
      id: this.nextId(),
      parts: [],
      indent: undefined,
      frozen: undefined,
    };
    this.siblings().push(draft);
    return draft;
  }

  private openText(): TextDraft | undefined {
    const last = this.siblings().at(-1);
    return last?.type === "text" && isOpen(last) ? last : undefined;
  }

  private closeText(): void {
    const draft = this.openText();
    if (draft !== undefined) closed.add(draft);
  }

  private write(part: FloeTextPart): void {
    const { parts } = this.textDraft();
    const last = parts.at(-1);
    if (typeof part === "string" && typeof last === "string") parts[parts.length - 1] = last + part;
    else if (part !== "") parts.push(part);
  }

  /**
   * The blank space before something written: its line breaks, then the line's indentation less
   * what the text as a whole is indented by.
   */
  private writeSpace(space: string): void {
    const breaks = space.lastIndexOf("\n");
    const draft = this.openText();
    if (this.top === undefined) {
      // The reply's own prose keeps its space; only blank lines between blocks are dropped.
      this.write(draft === undefined ? space.slice(breaks + 1) : space);
      return;
    }
    if (draft === undefined) {
      const started = this.textDraft();
      if (breaks !== -1) started.indent = space.length - breaks - 1;
      return;
    }
    if (breaks === -1) {
      this.write(space);
      return;
    }
    const indent = space.slice(breaks + 1);
    draft.indent ??= indent.length;
    const lines = "\n".repeat(space.split("\n").length - 1);
    this.write(lines + indent.slice(Math.min(draft.indent, indent.length)));
  }

  private closeTop(): void {
    this.closeText();
    const element = this.stack.pop();
    if (element === undefined) return;
    element.tagDone = true;
    closed.add(element);
  }

  /* ----------------------------------------------------------------------- content --- */

  /** Reads one piece of content. False when more text is needed to go on. */
  private readContent(): boolean {
    const space = matchAt(SPACE, this.source, this.at);
    const start = this.at + space.length;
    if (start >= this.source.length) {
      // Trailing space is written when something follows it, and dropped at the end.
      if (this.final) this.at = start;
      return false;
    }
    const newLine = space.includes("\n");
    if (newLine) this.row = false;
    if (this.fresh || newLine) {
      const indent = space.slice(space.lastIndexOf("\n") + 1);
      // Outside a component, four spaces make a code block.
      const block = this.top !== undefined || (indent.length < 4 && !indent.includes("\t"));
      if (block) {
        const char = this.source[start]!;
        if (char === "<") {
          const read = this.readBlockTag(start);
          if (read !== undefined) return read;
        } else if (char === "`" || char === "~") {
          const read = this.openFence(start, space);
          if (read !== undefined) return read;
        }
      }
      this.fresh = false;
      this.row = this.source[start] === "|";
    }
    return this.readText(space, start);
  }

  /** Running text from `start`, with the space before it. */
  private readText(space: string, start: number): boolean {
    if (this.top === undefined) {
      const line = matchAt(LINE, this.source, start).trimEnd();
      this.writeSpace(space);
      this.write(line);
      this.at = start + line.length;
      return true;
    }
    const char = this.source[start]!;
    if (char === "<") return this.readInlineTag(space, start);
    if (char === "{") return this.readBrace(space, start);
    if (char === "`") return this.readCodeSpan(space, start);
    if (char === "\\") {
      const next = this.source[start + 1];
      if (next === undefined && !this.final) return false;
      this.writeSpace(space);
      const escaped = next === "{" || next === "}";
      this.write(escaped ? next : `\\${next ?? ""}`);
      this.at = start + (next === undefined ? 1 : 2);
      return true;
    }
    const run = matchAt(RUN, this.source, start).trimEnd();
    this.writeSpace(space);
    this.write(run);
    this.at = start + run.length;
    return true;
  }

  private literal(space: string, start: number, end: number): true {
    this.writeSpace(space);
    this.write(this.source.slice(start, end));
    this.at = end;
    return true;
  }

  /** The next blank line from `from` on, or -1; remembered, so a paragraph is searched once. */
  private blankAfter(from: number): number {
    const { from: known, at, length } = this.blank;
    const holds = from >= known && (at === -1 ? length === this.source.length : from <= at);
    if (!holds) {
      this.blank = {
        from,
        at: this.source.indexOf("\n\n", from),
        length: this.source.length,
      };
    }
    return this.blank.at;
  }

  /** A code span is copied whole: nothing in it is a tag or an expression. */
  private readCodeSpan(space: string, start: number): boolean {
    const ticks = matchAt(/`+/y, this.source, start);
    const from = start + ticks.length;
    if (from >= this.source.length && !this.final) return false;
    const blank = this.blankAfter(from);
    const limit = blank === -1 ? this.source.length : blank;
    for (let at = this.source.indexOf("`", from); at !== -1 && at < limit;) {
      const run = matchAt(/`+/y, this.source, at);
      const end = at + run.length;
      if (end >= this.source.length && !this.final) return false;
      if (run.length === ticks.length) return this.literal(space, start, end);
      at = this.source.indexOf("`", end);
    }
    if (blank === -1 && !this.final) return false;
    return this.literal(space, start, from);
  }

  /** `{expr}` in running text; a brace that is none is left as written. */
  private readBrace(space: string, start: number): boolean {
    const before = space === "" ? (this.source[start - 1] ?? "") : "";
    // LaTeX and the like: `\frac{1}{2}`, `x^{2}`. A second group follows the first.
    const parts = this.openText()?.parts;
    const last = parts?.at(-1);
    const follows = before === "}" && typeof last === "string" && last.endsWith("}");
    if (/[A-Za-z\\^_]/.test(before) || follows) return this.literal(space, start, start + 1);

    const scan = startScan(start + 1, "{");
    const limit = start + MAX_INLINE;
    const closes = scanValue(this.source, scan, Math.min(this.source.length, limit));
    const blank = this.source.slice(start, Math.min(scan.at + 1, limit)).includes("\n\n");
    if (!closes || blank) {
      const waiting = !closes && !this.final && !blank && this.source.length < limit;
      return waiting ? false : this.literal(space, start, start + 1);
    }
    const source = this.source.slice(start + 1, scan.at);
    if (/^\s*(?:\/\*[\s\S]*\*\/)?\s*$/.test(source)) {
      this.at = scan.at + 1;
      return true;
    }
    const parsed = parseExpression(source);
    if ("error" in parsed) {
      const element = this.top;
      this.problem(
        element,
        parsed.tooLarge === true ? "too-large" : "bad-expression",
        "warning",
        `{${source.trim().slice(0, 60)}} is shown as written: ${parsed.error}`,
        { line: this.lineAt(start) },
      );
      return this.literal(space, start, scan.at + 1);
    }
    this.writeSpace(space);
    this.write({ expr: parsed.expr, source });
    this.at = scan.at + 1;
    return true;
  }

  /* ------------------------------------------------------------------------ fences --- */

  /** Opens a code fence at `start`; undefined when the marks there are not one. */
  private openFence(start: number, space: string): boolean | undefined {
    const marks = matchAt(FENCE, this.source, start);
    if (marks.length < 3) {
      const cut = start + marks.length >= this.source.length;
      return cut && !this.final ? false : undefined;
    }
    const end = this.source.indexOf("\n", start);
    if (end === -1 && !this.final) return false;
    const line = this.source.slice(start, end === -1 ? this.source.length : end);
    // Backticks later on the line make it a code span.
    if (marks[0] === "`" && line.slice(marks.length).includes("`")) return undefined;
    this.writeSpace(space);
    this.write(line);
    this.at = start + line.length;
    this.fence = { char: marks[0]!, length: marks.length };
    this.fenceLine = this.at + 1;
    this.fresh = false;
    return true;
  }

  /** One line, or what has come of it. The text of a fence is written as it is. */
  private readFence(fence: { char: string; length: number }): boolean {
    const space = matchAt(SPACE, this.source, this.at);
    if (space.includes("\n")) {
      // The line just ended: was it the closing fence?
      const line = this.source.slice(this.fenceLine, this.at).trim();
      if (line.length >= fence.length && line === fence.char.repeat(line.length)) {
        this.fence = undefined;
        return true;
      }
      this.fenceLine = this.at + space.lastIndexOf("\n") + 1;
    }
    const start = this.at + space.length;
    if (start >= this.source.length) {
      if (this.final) this.at = start;
      return false;
    }
    const line = matchAt(LINE, this.source, start).trimEnd();
    this.writeSpace(space);
    this.write(line);
    this.at = start + line.length;
    return true;
  }

  /* -------------------------------------------------------------------------- tags --- */

  /** What stands at `start`, a `<`: a component's tag, something else, or not known yet. */
  private tagAt(
    start: number,
  ): { closing: boolean; name: FloeComponentName; end: number } | "wait" | undefined {
    const closing = this.source[start + 1] === "/";
    const from = start + (closing ? 2 : 1);
    const name = matchAt(TAG_NAME, this.source, from);
    const end = from + name.length;
    if (end >= this.source.length) return !this.final && startsName(name) ? "wait" : undefined;
    if (!isComponentName(name)) return undefined;
    // `<Event, Error>` and `<Card.Title>` are not tags of ours.
    return /[\s/>]/.test(this.source[end]!) ? { closing, name, end } : undefined;
  }

  /** A tag where a block can start; undefined when the text there is not one. */
  private readBlockTag(start: number): boolean | undefined {
    const found = this.tagAt(start);
    if (found === "wait") return false;
    if (found === undefined) return undefined;
    if (found.closing) return this.readClosing(found, start);
    return this.openTag(found.name, start, found.end) ? true : undefined;
  }

  /** A `<` in a component's running text. */
  private readInlineTag(space: string, start: number): boolean {
    const found = this.tagAt(start);
    if (found === "wait") return false;
    if (found === undefined) return this.literal(space, start, start + 1);
    if (found.closing) {
      if (found.name === "Badge" && this.inlineBadges > 0) {
        const end = this.source.indexOf(">", found.end);
        if (end === -1 && !this.final) return false;
        this.inlineBadges -= 1;
        this.at = end === -1 ? this.source.length : end + 1;
        return true;
      }
      return this.readClosing(found, start);
    }
    if (found.name === "Badge" || this.row) return this.readInText(found, space, start);
    return this.openTag(found.name, start, found.end)
      ? true
      : this.literal(space, start, start + 1);
  }

  /**
   * A tag that is part of a sentence or a table cell. Its text stays where it is and the tag goes,
   * because a block there would tear the line apart.
   */
  private readInText(
    found: { name: FloeComponentName; end: number },
    space: string,
    start: number,
  ): boolean {
    const scan = /(?:"[^"]*"|'[^']*'|[^"'>])*>/y;
    scan.lastIndex = found.end;
    const rest = scan.exec(this.source);
    if (rest === null) {
      const waiting = !this.final && !/\n/.test(this.source.slice(start));
      return waiting ? false : this.literal(space, start, start + 1);
    }
    if (space !== "") this.writeSpace(space);
    if (found.name === "Badge" && !rest[0].endsWith("/>")) this.inlineBadges += 1;
    this.problem(
      this.top,
      "inline-tag",
      "warning",
      `<${found.name}> in the middle of a line shows as plain text; put it at the start of its own line`,
      { line: this.lineAt(start) },
    );
    this.at = scan.lastIndex;
    return true;
  }

  private readClosing(found: { name: FloeComponentName; end: number }, start: number): boolean {
    const space = matchAt(SPACE, this.source, found.end);
    const end = found.end + space.length;
    if (end >= this.source.length && !this.final) return false;
    this.at = this.source[end] === ">" ? end + 1 : found.end;
    const place = this.stack.findLastIndex((element) => element.name === found.name);
    if (place === -1) {
      // `<Stat …></Stat>`: the tag already ended, and closing it again says nothing new.
      if (SCHEMA[found.name].empty !== true) {
        this.problem(
          undefined,
          "stray-close",
          "warning",
          `</${found.name}> closes nothing; remove it`,
          { line: this.lineAt(start) },
        );
      }
      return true;
    }
    this.closeText();
    while (this.stack.length > place + 1) {
      const inner = this.top!;
      // A Step ends with its Steps, as a list item does with its list.
      if (SCHEMA[inner.name].inside === undefined) {
        this.problem(
          inner,
          "unclosed",
          "error",
          `${inner.name} is not closed before </${found.name}>; end it with </${inner.name}>`,
        );
      }
      this.closeTop();
    }
    this.closeTop();
    this.fresh = true;
    return true;
  }

  /** False when the tree is too deep for another element. */
  private openTag(name: FloeComponentName, start: number, end: number): boolean {
    const { inside } = SCHEMA[name];
    if (inside !== undefined) this.closeSibling(name, inside);
    if (this.stack.length >= MAX_DEPTH) {
      this.problem(
        this.top,
        "too-large",
        "error",
        `${name} is nested too deeply; use at most ${MAX_DEPTH} levels`,
      );
      return false;
    }
    this.closeText();
    const element: ElementDraft = {
      type: "element",
      id: this.nextId(),
      name,
      line: this.lineAt(start),
      attrs: {},
      aliased: new Set(),
      children: [],
      problems: [],
      tagDone: false,
      frozen: undefined,
    };
    if (inside !== undefined && !this.stack.some((each) => each.name === inside)) {
      this.problem(
        element,
        "misplaced",
        "warning",
        `${name} belongs inside <${inside}>…</${inside}>`,
      );
    }
    this.siblings().push(element);
    this.stack.push(element);
    this.inlineBadges = 0;
    this.tag = { element, previewed: 0 };
    this.at = end;
    return true;
  }

  /** `<Step>` while a Step is open means the next one, as `<li>` does. */
  private closeSibling(name: FloeComponentName, inside: FloeComponentName): void {
    const holder = this.stack.findLastIndex((element) => element.name === inside);
    const open = this.stack.findLastIndex((element) => element.name === name);
    if (open === -1 || open < holder) return;
    while (this.stack.length > open) this.closeTop();
  }

  /* -------------------------------------------------------------- inside an opening tag --- */

  private readTag(tag: TagState): boolean {
    if (tag.value !== undefined) return this.readValue(tag, tag.value);
    const space = matchAt(SPACE, this.source, this.at);
    if (/\n[ \t]*\n/.test(space)) {
      this.breakTag(tag, this.at);
      return true;
    }
    const start = this.at + space.length;
    if (start >= this.source.length) return false;
    const char = this.source[start]!;
    if (char === ">") return this.endTag(tag, start + 1, false);
    if (char === "/") {
      if (start + 1 >= this.source.length && !this.final) return false;
      const slash = this.source[start + 1] === ">";
      if (slash) return this.endTag(tag, start + 2, true);
      this.at = start + 1;
      return true;
    }
    const name = matchAt(ATTRIBUTE_NAME, this.source, start);
    if (name === "") return this.skipInTag(tag, start);
    const after = start + name.length;
    const gap = matchAt(SAME_LINE_SPACE, this.source, after);
    const next = this.source[after + gap.length];
    if (next === undefined && !this.final) return false;
    if (next !== "=") {
      this.setAttribute(tag.element, name, { kind: "literal", value: true });
      this.at = after;
      return true;
    }
    const equals = after + gap.length + 1;
    const from = equals + matchAt(SAME_LINE_SPACE, this.source, equals).length;
    const mark = this.source[from];
    if (mark === undefined) return this.final ? this.skipInTag(tag, from - 1) : false;
    if (mark === '"' || mark === "'" || mark === "{") {
      tag.value = { name, start: from + 1, scan: startScan(from + 1, mark) };
      tag.previewed = 0;
      this.at = from + 1;
      return true;
    }
    const bare = matchAt(BARE, this.source, from);
    if (bare === "") return this.skipInTag(tag, from);
    if (from + bare.length >= this.source.length && !this.final) return false;
    const parsed = parseExpression(bare);
    const literal = "expr" in parsed && parsed.expr.kind === "literal";
    this.setAttribute(tag.element, name, literal ? parsed.expr : { kind: "literal", value: bare });
    this.at = from + bare.length;
    return true;
  }

  /** Something in a tag that is no attribute: named once, then passed over. */
  private skipInTag(tag: TagState, start: number): true {
    if (!tag.element.problems.some((each) => each.code === "bad-tag")) {
      this.problem(
        tag.element,
        "bad-tag",
        "error",
        `\`${this.source[start] ?? ""}\` in the <${tag.element.name}> tag is no attribute; write name="text" or name={value}`,
      );
    }
    // `{...props}` and the like go as one piece.
    const scan = startScan(start + 1, "{");
    if (this.source[start] === "{" && scanValue(this.source, scan)) this.at = scan.at + 1;
    else this.at = start + 1;
    return true;
  }

  private readValue(tag: TagState, value: NonNullable<TagState["value"]>): boolean {
    const { scan, name, start } = value;
    // A blank line ends a tag, closing mark or not, so one lost quote cannot swallow the reply.
    const from = Math.max(start, this.source.lastIndexOf("\n", scan.at - 1));
    const closes = scanValue(this.source, scan);
    const gap = this.source.slice(from, scan.at).search(/\n[ \t]*\n/);
    if (gap !== -1) {
      this.breakTag(tag, from + gap);
      return true;
    }
    if (closes) {
      this.setValue(tag, name, this.source.slice(start, scan.at), scan.quote);
      tag.value = undefined;
      this.at = scan.at + 1;
      return true;
    }
    if (this.final) {
      this.breakTag(tag, this.source.length);
      return true;
    }
    if (scan.quote === "{") this.preview(tag, name, start);
    return false;
  }

  /**
   * An unfinished list, as far as it goes. A long one is read again only after growing by a
   * twentieth, which keeps the work in proportion to its length.
   */
  private preview(tag: TagState, name: string, start: number): void {
    const length = this.source.length - start;
    if (length < tag.previewed + Math.max(1, length > 2000 ? length / 20 : 1)) return;
    tag.previewed = length;
    const partial = parsePartial(this.source.slice(start));
    if (partial !== undefined) this.setAttribute(tag.element, name, partial, true);
  }

  private setValue(tag: TagState, name: string, text: string, quote: string): void {
    const { element } = tag;
    if (quote !== "{") {
      const value = literalFor(element.name, unquote(text, quote));
      this.setAttribute(element, name, { kind: "literal", value });
      return;
    }
    const parsed = parseExpression(text);
    if ("expr" in parsed) {
      this.setAttribute(element, name, parsed.expr);
      return;
    }
    const known = attributeOf(element.name, name);
    if (known !== undefined) delete element.attrs[known.name];
    // `onClick={() => …}` is refused by name; its value need not be explained as well.
    if (known === undefined && element.name !== "State") {
      this.setAttribute(element, name, { kind: "literal", value: null });
      return;
    }
    this.problem(
      element,
      parsed.tooLarge === true ? "too-large" : "bad-expression",
      "error",
      `\`${name}\` of ${element.name}: ${parsed.error}`,
      { attribute: name },
    );
  }

  private setAttribute(
    element: ElementDraft,
    spelling: string,
    expr: FloeExpr,
    partial = false,
  ): void {
    if (element.name === "State") {
      element.attrs = { ...element.attrs, [spelling]: expr };
      // Declared only when whole: a value that grows would change what the reader set.
      if (!partial && !Object.hasOwn(this.state, spelling)) this.state[spelling] = expr;
      return;
    }
    const known = attributeOf(element.name, spelling);
    if (known === undefined) {
      if (partial || IGNORED_ATTRIBUTES.has(spelling)) return;
      const names = Object.keys(SCHEMA[element.name].attributes);
      this.problem(
        element,
        "unknown-attribute",
        "warning",
        names.length === 0
          ? `${element.name} takes no attributes; \`${spelling}\` is ignored`
          : `${element.name} has no \`${spelling}\`; it has ${names.join(", ")}`,
        { attribute: spelling },
      );
      return;
    }
    const alias = known.name !== spelling;
    const taken = Object.hasOwn(element.attrs, known.name);
    if (alias && taken && !element.aliased.has(known.name)) return;
    if (alias) element.aliased.add(known.name);
    else element.aliased.delete(known.name);
    element.attrs = { ...element.attrs, [known.name]: expr };
  }

  private endTag(tag: TagState, end: number, slash: boolean): true {
    tag.element.tagDone = true;
    this.tag = undefined;
    this.at = end;
    this.fresh = true;
    if (slash || SCHEMA[tag.element.name].empty === true) this.closeTop();
    return true;
  }

  /**
   * A tag whose end never came properly. The attributes read so far stay; the tag is taken to end
   * where one plausibly does, at a `>` that ends a line, and else at `limit`.
   */
  private breakTag(tag: TagState, limit: number): void {
    const { element } = tag;
    const from = tag.value?.start ?? this.at;
    const close = /\/?>[ \t]*(?=\n|$)/g;
    const found = close.exec(this.source.slice(from, limit));
    const end = found === null ? limit : from + found.index;
    if (tag.value !== undefined && tag.value.scan.quote === "{") {
      const partial = parsePartial(this.source.slice(from, end));
      if (partial !== undefined) this.setAttribute(element, tag.value.name, partial, true);
    }
    const what =
      tag.value === undefined
        ? `the <${element.name}> tag has no closing >`
        : `\`${tag.value.name}\` of ${element.name} has no closing ${tag.value.scan.quote === "{" ? "}" : tag.value.scan.quote}`;
    this.problem(element, "bad-tag", "error", what);
    this.endTag(tag, found === null ? limit : end + found[0].length, found?.[0][0] === "/");
  }
}

export function createFloeParser(): FloeParser {
  let reader = new Reader();
  let ended = false;
  const push = (chunk: string): FloeDoc => {
    if (!ended) reader.feed(chunk);
    return reader.doc();
  };
  const end = (): FloeDoc => {
    if (!ended) reader.finish();
    ended = true;
    return reader.doc();
  };
  return {
    push,
    end,
    update(text, done = false) {
      const continues = text.startsWith(reader.source) && (!ended || text === reader.source);
      if (!continues || (ended && !done)) {
        reader = new Reader();
        ended = false;
      }
      const doc = push(text.slice(reader.source.length));
      return done ? end() : doc;
    },
  };
}

/** The tree of a whole text; with `done: false`, of a reply that is still arriving. */
export function parseFloe(text: string, options: { done?: boolean } = {}): FloeDoc {
  return createFloeParser().update(text, options.done ?? true);
}

/** Whether a text has a Floe block at all, for a caller that wants to leave plain replies alone. */
export function hasFloe(text: string): boolean {
  return (
    /(?:^|\n) {0,3}<[A-Z]/.test(text) && parseFloe(text).nodes.some((n) => n.type === "element")
  );
}
