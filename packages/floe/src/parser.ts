/**
 * The parser: any prefix of a reply gives a valid tree.
 *
 * It keeps one committed state and reads forward from it. Everything whose meaning can no longer
 * change is committed; what is left over at the end of the text (half a tag, half an attribute, an
 * open code fence line) is read onto a copy, shown as far as it is certain, and read again with
 * the next update. So each update costs what the new text costs, not what the reply costs, and a
 * committed node is one object for the rest of the stream.
 *
 * A mistake never costs more than its own place: a missing quote ends at its line, a missing brace
 * at the end of its tag, a missing closing tag at its parent's, and an unknown tag stays text.
 */
import { closest, FLOE_NAMES, holdsNothing } from "./catalog.js";
import { factsOf } from "./facts.js";
import { closingBrace, parseExpr, skipQuoted } from "./expr.js";
import { braceEnd, quoteEnd, tagAt, unknownTag, unquote } from "./tags.js";
import type {
  FloeDoc,
  FloeElement,
  FloeExpr,
  FloeIssue,
  FloeMarkdown,
  FloeName,
  FloeNode,
} from "./types.js";

export interface FloeParser {
  /** The reply so far. Cheap when it only grew since the last call. */
  update(text: string): FloeDoc;
  /** The reply is complete: what is still open is closed, and reported. */
  finish(): FloeDoc;
}

interface Text {
  id: string;
  line: number;
  parts: readonly (string | FloeExpr)[];
  /** The last run of text, still growing. */
  run: string;
  /** Whitespace held back: it is written once something follows it. */
  space: string;
  /** Inside a component: the indentation taken off each line. */
  indent: number | null;
}

/** `{condition && <Callout>…}`, read as `show={condition}` on what is inside. */
interface Guard {
  depth: number;
  show: FloeExpr;
  /** The guarded component has closed; the `}` (or the `:` of a ternary) is next. */
  closed: boolean;
}

interface Tag {
  name: FloeName;
  id: string;
  line: number;
  attrs: Readonly<Record<string, FloeExpr>>;
  issues: readonly FloeIssue[];
}

interface Frame extends Tag {
  children: readonly FloeNode[];
}

export interface State {
  pos: number;
  line: number;
  /** Only whitespace, or a closed block, since the line began: a block may open here. */
  atStart: boolean;
  fence: { char: string; length: number } | null;
  root: readonly FloeNode[];
  stack: readonly Frame[];
  text: Text | null;
  tag: Tag | null;
  guards: readonly Guard[];
  issues: readonly FloeIssue[];
  /** Indentation of a first line on the page, which may make it code. */
  leading: string;
  /** Inside a component: the indentation of the line being read, null right after a tag. */
  lineIndent: number | null;
}

/** An open brace in text is given up on after this much: it was only a brace. */
const BRACE_LIMIT = 2000;

export const START: State = {
  pos: 0,
  line: 1,
  atStart: true,
  fence: null,
  root: [],
  stack: [],
  text: null,
  tag: null,
  guards: [],
  issues: [],
  leading: "",
  lineIndent: null,
};

export function createFloeParser(): FloeParser {
  let source = "";
  let state: State = { ...START };
  let doc: FloeDoc | null = null;

  const show = (done: boolean): FloeDoc => {
    doc = snapshot(state, source, done, doc);
    return doc;
  };

  return {
    update(text) {
      const grew = continues(text, source);
      const next = text.includes("\r", grew ? source.length : 0)
        ? text.replace(/\r\n?/g, "\n")
        : text;
      if (doc !== null && !doc.done && next === source) return doc;
      if (doc?.done || !(grew || continues(next, source))) {
        state = { ...START };
        if (doc?.done) doc = null;
      }
      source = next;
      const reader = new Reader(state, source, false);
      reader.run();
      state = reader.state;
      return show(false);
    },
    finish() {
      return doc?.done ? doc : show(true);
    },
  };
}

/** `startsWith`, many times faster on a long reply: engines compare two whole texts at once. */
const continues = (text: string, start: string): boolean => text.slice(0, start.length) === start;

/** Parses a whole reply at once, or a prefix of one with `done: false`. */
export function parseFloe(text: string, options: { done?: boolean } = {}): FloeDoc {
  const parser = createFloeParser();
  const doc = parser.update(text);
  return options.done === false ? doc : parser.finish();
}

/** The tree for a state: the open nodes built, each one kept from the last tree when it is equal. */
function snapshot(committed: State, source: string, done: boolean, last: FloeDoc | null): FloeDoc {
  const reader = new Reader({ ...committed }, source, done);
  if (done) {
    reader.run();
    reader.closeAll();
  } else {
    reader.showTail();
  }
  const { state } = reader;
  let nodes = state.root;
  // From the innermost open element outwards: each one is the last child of the one around it.
  let inner: FloeNode | null = state.tag !== null ? element(state.tag, [], false, true) : null;
  const text = state.text !== null ? markdown(state.text, !done && state.tag === null) : null;
  for (let i = state.stack.length; i >= 0; i--) {
    const siblings = i === 0 ? state.root : state.stack[i - 1]!.children;
    const own = [
      ...siblings,
      ...(i === state.stack.length && text !== null ? [text] : []),
      ...(inner !== null ? [inner] : []),
    ];
    if (i === 0) nodes = own;
    else inner = element(state.stack[i - 1]!, own, true, true);
  }
  nodes = reuse(nodes, last?.nodes ?? []);
  const facts = factsOf(state.root, nodes.slice(state.root.length));
  const issues =
    state.issues.length === 0
      ? facts.issues
      : [...facts.issues, ...state.issues].sort((a, b) => a.line - b.line);
  if (
    last !== null &&
    last.done === done &&
    last.nodes === nodes &&
    last.issues.length === issues.length
  ) {
    return last;
  }
  return { nodes, state: facts.state, done, issues };
}

function reuse(nodes: readonly FloeNode[], last: readonly FloeNode[]): readonly FloeNode[] {
  let same = nodes.length === last.length;
  const out = nodes.map((node, i) => {
    const kept = last[i] === undefined ? node : reuseNode(node, last[i]);
    if (kept !== last[i]) same = false;
    return kept;
  });
  return same ? last : out;
}

function reuseNode(node: FloeNode, last: FloeNode): FloeNode {
  if (node === last) return last;
  if (node.kind !== last.kind || node.id !== last.id || node.open !== last.open) return node;
  if (node.kind === "markdown") {
    return last.kind === "markdown" &&
      node.parts.length === last.parts.length &&
      node.parts.every((part, i) => part === last.parts[i])
      ? last
      : node;
  }
  if (last.kind !== "element" || node.name !== last.name) return node;
  const children = reuse(node.children, last.children);
  const names = Object.keys(node.attrs);
  const equal =
    children === last.children &&
    node.tagDone === last.tagDone &&
    node.issues.length === last.issues.length &&
    names.length === Object.keys(last.attrs).length &&
    names.every((name) => node.attrs[name] === last.attrs[name]);
  return equal ? last : { ...node, children };
}

function markdown(text: Text, open: boolean): FloeMarkdown {
  const parts = text.run === "" ? text.parts : [...text.parts, text.run];
  return { kind: "markdown", id: text.id, line: text.line, open, parts };
}

function element(
  tag: Tag,
  children: readonly FloeNode[],
  tagDone: boolean,
  open: boolean,
): FloeElement {
  const { name, id, line, attrs, issues } = tag;
  return { kind: "element", id, line, open, name, attrs, children, tagDone, issues };
}

export class Reader {
  constructor(
    readonly state: State,
    private readonly source: string,
    /** No more text will come: whatever is undecided is decided now. */
    private readonly end: boolean,
  ) {}

  /** Between blocks: no component is open or being written. */
  get outside(): boolean {
    const { state } = this;
    return state.tag === null && state.stack.length === 0 && state.guards.length === 0;
  }

  /** Commits everything that is certain. */
  run(): void {
    while (this.step()) {
      // Each step moves forward or settles something.
    }
  }

  // ---------------------------------------------------------------- moving

  private to(pos: number): void {
    const { state, source } = this;
    for (
      let i = source.indexOf("\n", state.pos);
      i >= 0 && i < pos;
      i = source.indexOf("\n", i + 1)
    ) {
      state.line++;
    }
    state.pos = pos;
  }

  step(): boolean {
    const { state, source } = this;
    if (state.tag !== null) return this.inTag(state.tag);
    const guard = state.guards.at(-1);
    if (guard?.closed) return this.afterGuarded(guard);
    if (state.pos >= source.length) return false;
    if (state.atStart) return this.lineStart();
    if (state.fence !== null || state.stack.length === 0) return this.restOfLine();
    return this.inline();
  }

  // ---------------------------------------------------------------- text

  private lineStart(): boolean {
    const { state, source } = this;
    let at = state.pos;
    while (source[at] === " " || source[at] === "\t") at++;
    const char = source[at];
    if (char === undefined) {
      if (!this.end) return false;
      this.to(at);
      return true;
    }
    if (char === "\n") {
      const blank = this.fromMargin();
      this.write("\n");
      this.to(at + 1);
      // A tag that holds nothing and was not closed ends with its paragraph at the latest.
      if (blank && this.top !== undefined && holdsNothing(this.top.name)) this.popLoose();
      return true;
    }
    if (state.fence !== null) {
      const { char: mark, length } = state.fence;
      if (char === mark) {
        const newline = source.indexOf("\n", at);
        if (newline < 0 && !this.end) return false;
        const line = source.slice(at, newline < 0 ? source.length : newline).trimEnd();
        if (line.length >= length && line === mark.repeat(line.length)) state.fence = null;
      }
      return this.beginText(at);
    }
    if (char === "`" || char === "~") {
      let run = at;
      while (source[run] === char) run++;
      if (run - at < 3 && run < source.length) return this.beginText(at);
      const newline = source.indexOf("\n", run);
      if (newline < 0 && !this.end) return false;
      const info = source.slice(run, newline < 0 ? source.length : newline);
      if (run - at >= 3 && !(char === "`" && info.includes("`"))) {
        const opened = { char, length: run - at };
        this.beginText(at);
        this.writeRaw(source.slice(at, run) + info);
        this.to(run + info.length);
        state.fence = opened;
        return true;
      }
      return this.beginText(at);
    }
    if (char === "<") {
      const known = this.tag(at);
      if (known !== null) return known;
      this.reportUnknown(at);
    }
    return this.beginText(at);
  }

  /** The line's own text begins at `at`; its indentation is written as far as it is the author's. */
  private beginText(at: number): boolean {
    const { state, source } = this;
    const spaces = source.slice(state.pos, at);
    if (state.stack.length === 0) this.write(spaces);
    else {
      state.lineIndent = this.fromMargin() ? spaces.length : null;
      if (state.text !== null) {
        const indent = state.text.indent ?? spaces.length;
        if (state.text.indent === null) this.setText({ indent });
        this.write(" ".repeat(Math.max(0, spaces.length - indent)));
      }
    }
    this.to(at);
    state.atStart = false;
    return true;
  }

  /** The text to read next is the beginning of a line, not what follows a block on one. */
  private fromMargin(): boolean {
    return this.state.pos === 0 || this.source[this.state.pos - 1] === "\n";
  }

  private restOfLine(): boolean {
    const { state, source } = this;
    const newline = source.indexOf("\n", state.pos);
    const stop = newline < 0 ? source.length : newline + 1;
    this.write(source.slice(state.pos, stop));
    this.to(stop);
    if (newline >= 0) state.atStart = true;
    return true;
  }

  /** Text inside a component, where a tag, an expression or a code span may start anywhere. */
  private inline(): boolean {
    const { state, source } = this;
    const from = state.pos;
    let at = from;
    while (at < source.length && !"\n<{`".includes(source[at]!)) at++;
    if (at > from) {
      this.write(source.slice(from, at));
      this.to(at);
      return true;
    }
    switch (source[at]) {
      case "\n":
        this.write("\n");
        this.to(at + 1);
        state.atStart = true;
        return true;
      case "`":
        return this.codeSpan(at);
      case "{":
        return this.braces(at);
      default: {
        const known = this.tag(at);
        if (known !== null) return known;
        this.reportUnknown(at);
        this.write("<");
        this.to(at + 1);
        return true;
      }
    }
  }

  private codeSpan(at: number): boolean {
    const { source } = this;
    let run = at;
    while (source[run] === "`") run++;
    const ticks = source.slice(at, run);
    const newline = source.indexOf("\n", run);
    const line = source.slice(run, newline < 0 ? source.length : newline);
    const close = new RegExp(`(?<!\`)${ticks}(?!\`)`).exec(line);
    const undecided =
      close === null || (newline < 0 && close.index + ticks.length === line.length && !this.end);
    if (undecided && newline < 0 && !this.end) return false;
    const stop = close === null ? run : run + close.index + ticks.length;
    this.writeRaw(source.slice(at, stop));
    this.to(stop);
    return true;
  }

  private braces(at: number): boolean {
    const { state, source } = this;
    if (this.isMath()) {
      const close = closingBrace(source, at);
      const stop = close < 0 ? at + 1 : close + 1;
      if (close < 0 && !this.end && source.length - at < BRACE_LIMIT) return false;
      this.writeRaw(source.slice(at, stop));
      this.to(stop);
      return true;
    }
    const close = closingBrace(source, at);
    const tag = firstTag(source, at + 1, close < 0 ? source.length : close);
    if (tag >= 0) return this.guard(at, tag);
    if (close < 0) {
      const paragraph = source.indexOf("\n\n", at);
      if (!this.end && paragraph < 0 && source.length - at < BRACE_LIMIT) return false;
      this.write("{");
      this.to(at + 1);
      return true;
    }
    const inner = source.slice(at + 1, close);
    if (/^\s*(\/\*[\s\S]*\*\/\s*)?$/.test(inner)) {
      if (inner.trim() === "") this.write(source.slice(at, close + 1));
      this.to(close + 1);
      return true;
    }
    const result = parseExpr(inner);
    if ("expr" in result) this.writeExpr(result.expr);
    else {
      this.write(source.slice(at, close + 1));
      this.report({
        level: "warning",
        code: "bad_expression",
        message: `\`{${clip(inner)}}\` is shown as text: ${"error" in result ? result.error : "it is not complete"}.`,
        line: state.line,
      });
    }
    this.to(close + 1);
    return true;
  }

  /** A brace that belongs to LaTeX: `x_{1}`, `\frac{a}{b}`. */
  private isMath(): boolean {
    const before = this.state.text;
    if (before === null || before.space !== "") return false;
    return /(?:[_^]|\\[A-Za-z]+(?:\{[^{}]*\}|\[[^[\]]*\])*)$/.test(before.run.slice(-200));
  }

  /** `{condition && <Name …>}` and `{condition ? <A … /> : <B … />}`. */
  private guard(open: number, tag: number): boolean {
    const { state, source } = this;
    const before = source.slice(open + 1, tag);
    const shape = /^([\s\S]*?)(&&|\?)\s*\(?\s*$/.exec(before);
    const condition = shape === null ? null : parseExpr(shape[1]!);
    if (condition !== null && "expr" in condition) {
      state.guards = [
        ...state.guards,
        { depth: state.stack.length, show: condition.expr, closed: false },
      ];
      this.to(tag);
      return true;
    }
    // A loop, or something else that would have to run: all of it is left out, and said so.
    const close = closingBrace(source, open);
    if (close < 0 && !this.end) return false;
    this.report({
      level: "error",
      code: "jsx_in_braces",
      message:
        "Components inside braces are not drawn: write each one out, and use `show={condition}` on a component to show it only sometimes.",
      line: state.line,
    });
    this.to(close < 0 ? source.length : close + 1);
    return true;
  }

  private afterGuarded(guard: Guard): boolean {
    const { state, source } = this;
    const rest = /^[\s)]*/.exec(source.slice(state.pos, state.pos + 200))![0].length;
    const at = state.pos + rest;
    const char = source[at];
    if (char === undefined && !this.end) return false;
    if (char === ":") {
      const other = /^:[\s(]*/.exec(source.slice(at, at + 200))![0].length + at;
      if (other >= source.length && !this.end) return false;
      const next = source[other] === "<" ? tagAt(source, other, this.end) : null;
      if (next?.kind === "maybe") return false;
      if (next?.kind === "open") {
        const show: FloeExpr = { op: "unary", sign: "!", of: guard.show };
        state.guards = [...state.guards.slice(0, -1), { ...guard, show, closed: false }];
        this.to(other);
        return true;
      }
      const close = source.indexOf("}", at);
      if (close < 0 && !this.end) return false;
      if (close >= 0) this.to(close + 1);
    } else if (char === "}") this.to(at + 1);
    state.guards = state.guards.slice(0, -1);
    return true;
  }

  private reportUnknown(at: number): void {
    const name = unknownTag(this.source, at);
    if (name === null) return;
    const near = closest(name, FLOE_NAMES);
    this.report({
      level: "error",
      code: "unknown_component",
      message: `<${name}> is not a component, so it is shown as text; ${near !== undefined ? `use <${near}>` : `the components are ${FLOE_NAMES.join(", ")}`}.`,
      line: this.state.line,
    });
  }

  // ---------------------------------------------------------------- writing text

  private setText(change: Partial<Text>): void {
    this.state.text = { ...this.state.text!, ...change };
  }

  /** Adds text; whitespace at its end waits until something follows. */
  private write(added: string): void {
    const { state } = this;
    let stop = added.length;
    while (stop > 0 && /\s/.test(added[stop - 1]!)) stop--;
    if (stop === 0) {
      if (state.text !== null) this.setText({ space: state.text.space + added });
      else if (state.stack.length === 0 && !added.includes("\n")) state.leading += added;
      return;
    }
    this.openText();
    const text = state.text!;
    this.setText({
      run: text.run + text.space + added.slice(0, stop),
      space: added.slice(stop),
    });
  }

  /** As `write`, for text that is code: nothing in it is held back. */
  private writeRaw(added: string): void {
    if (added === "") return;
    this.openText();
    const text = this.state.text!;
    this.setText({ run: text.run + text.space + added, space: "" });
  }

  private writeExpr(expr: FloeExpr): void {
    this.openText();
    const text = this.state.text!;
    const run = text.run + text.space;
    this.setText({
      parts: [...text.parts, ...(run === "" ? [] : [run]), expr],
      run: "",
      space: "",
    });
  }

  private openText(): void {
    const { state } = this;
    if (state.text !== null) return;
    state.text = {
      id: this.childId(),
      line: state.line,
      parts: [],
      run: state.leading,
      space: "",
      indent: state.lineIndent,
    };
    state.leading = "";
  }

  private endText(): void {
    const { state } = this;
    state.leading = "";
    if (state.text === null) return;
    const node = markdown(state.text, false);
    state.text = null;
    this.append(node);
  }

  // ---------------------------------------------------------------- the tree

  private get top(): Frame | undefined {
    return this.state.stack.at(-1);
  }

  private childId(): string {
    const { state } = this;
    const count = this.top === undefined ? state.root.length : this.top.children.length;
    return this.top === undefined ? String(count) : `${this.top.id}.${count}`;
  }

  private append(node: FloeNode): void {
    const { state } = this;
    const { top } = this;
    if (top === undefined) state.root = [...state.root, node];
    else state.stack = [...state.stack.slice(0, -1), { ...top, children: [...top.children, node] }];
  }

  private pop(issue?: FloeIssue): void {
    const { state } = this;
    this.endText();
    const top = this.top!;
    state.stack = state.stack.slice(0, -1);
    this.append(
      element(
        issue === undefined ? top : { ...top, issues: [...top.issues, issue] },
        top.children,
        true,
        false,
      ),
    );
    this.closed();
  }

  /** A block has closed: another may open on the same line, and a guard may end. */
  private closed(): void {
    const { state } = this;
    state.atStart = true;
    const guard = state.guards.at(-1);
    if (guard !== undefined && state.stack.length <= guard.depth) {
      state.guards = [...state.guards.slice(0, -1), { ...guard, closed: true }];
    }
  }

  /** Closes an element that holds nothing and lacks its `/>`; what followed it stands beside it. */
  private popLoose(): void {
    const { state } = this;
    this.endText();
    const { children } = this.top!;
    state.stack = [...state.stack.slice(0, -1), { ...this.top!, children: [] }];
    this.pop();
    for (const child of children) this.append({ ...child, id: this.childId() });
  }

  private notClosed(name: FloeName, line: number): FloeIssue {
    return {
      level: "error",
      code: "not_closed",
      message: `<${name}> on line ${line} is never closed; add </${name}> where it ends.`,
      line,
      component: name,
    };
  }

  /** The reply is over. */
  closeAll(): void {
    while (this.top !== undefined) {
      if (holdsNothing(this.top.name)) this.popLoose();
      else this.pop(this.notClosed(this.top.name, this.top.line));
    }
    this.endText();
  }

  private report(issue: FloeIssue): void {
    this.state.issues = [...this.state.issues, issue];
  }

  // ---------------------------------------------------------------- tags

  /** Reads a tag at `at`: true when it did, false when the text ends first, null when it is none. */
  private tag(at: number): boolean | null {
    const { state, source } = this;
    const found = tagAt(source, at, this.end);
    if (found.kind === "none") return null;
    if (found.kind === "maybe") return false;
    const { top } = this;
    if (
      top !== undefined &&
      holdsNothing(top.name) &&
      !(found.kind === "close" && found.name === top.name)
    ) {
      this.popLoose();
    }
    if (found.kind === "close") {
      this.close(found.name);
      this.to(found.end);
      return true;
    }
    this.endText();
    const guard = state.guards.at(-1);
    state.tag = {
      name: found.name,
      id: this.childId(),
      line: state.line,
      attrs:
        guard !== undefined && !guard.closed && guard.depth === state.stack.length
          ? { show: guard.show }
          : {},
      issues: [],
    };
    this.to(found.end);
    return true;
  }

  private close(name: FloeName): void {
    const { state } = this;
    const depth = state.stack.findLastIndex((frame) => frame.name === name);
    if (depth < 0) {
      this.endText();
      state.atStart = true;
      // `<Stat … /></Stat>`: closed twice, which costs nothing.
      if (holdsNothing(name)) return;
      this.report({
        level: "warning",
        code: "stray_close",
        message: `</${name}> closes nothing; remove it.`,
        line: state.line,
        component: name,
      });
      return;
    }
    while (state.stack.length > depth + 1) {
      this.pop(this.notClosed(this.top!.name, this.top!.line));
    }
    this.pop();
  }

  private endTag(pos: number, selfClosed: boolean): void {
    const { state } = this;
    const tag = state.tag!;
    this.to(pos);
    state.tag = null;
    if (selfClosed) {
      this.append(element(tag, [], true, false));
      this.closed();
      return;
    }
    state.stack = [...state.stack, { ...tag, children: [] }];
    state.atStart = true;
  }

  private tagIssue(code: string, message: string, level: FloeIssue["level"] = "error"): void {
    const tag = this.state.tag!;
    const issue: FloeIssue = { level, code, message, line: this.state.line, component: tag.name };
    this.state.tag = { ...tag, issues: [...tag.issues, issue] };
  }

  private setAttr(name: string, expr: FloeExpr): void {
    const tag = this.state.tag!;
    if (name === "show" && Object.hasOwn(tag.attrs, "show")) {
      const both: FloeExpr = { op: "binary", sign: "&&", left: tag.attrs.show!, right: expr };
      this.state.tag = { ...tag, attrs: { ...tag.attrs, show: both } };
      return;
    }
    this.state.tag = { ...tag, attrs: withKey(tag.attrs, name, expr) };
  }

  private inTag(tag: Tag): boolean {
    const { state, source } = this;
    let at = state.pos;
    while (/\s/.test(source[at] ?? "")) at++;
    const char = source[at];
    if (char === undefined) {
      if (!this.end) return false;
      this.tagIssue("tag_not_ended", `<${tag.name}> has no \`>\`; end it with \`${endOf(tag)}\`.`);
      this.endTag(at, true);
      return true;
    }
    if (char === ">") {
      this.endTag(at + 1, false);
      return true;
    }
    if (char === "/") {
      if (source[at + 1] === undefined && !this.end) return false;
      if (source[at + 1] === ">") this.endTag(at + 2, true);
      else this.to(at + 1);
      return true;
    }
    if (char === "<") {
      this.tagIssue("tag_not_ended", `<${tag.name}> has no \`>\`; end it with \`${endOf(tag)}\`.`);
      this.endTag(at, holdsNothing(tag.name));
      return true;
    }
    if (char === "{") {
      const close = closingBrace(source, at);
      if (close < 0 && !this.end) return false;
      if (!source.startsWith("{/*", at)) {
        this.tagIssue(
          "spread",
          `<${tag.name}> cannot take \`{…}\` here; write each attribute as name={value}.`,
        );
      }
      this.to(close < 0 ? source.length : close + 1);
      return true;
    }
    const name = /^[A-Za-z_][\w:.-]*/.exec(source.slice(at, at + 80))?.[0];
    if (name === undefined) {
      // A comma or another stray sign between attributes.
      this.to(at + 1);
      return true;
    }
    return this.attribute(name, at + name.length);
  }

  private attribute(name: string, after: number): boolean {
    const { source } = this;
    let at = after;
    while (/\s/.test(source[at] ?? "")) at++;
    if (at >= source.length && !this.end) return false;
    if (source[at] !== "=") {
      this.setAttr(name, { op: "value", value: true });
      this.to(after);
      return true;
    }
    at++;
    while (/\s/.test(source[at] ?? "")) at++;
    const char = source[at];
    if (char === undefined) {
      if (this.end) this.to(at);
      return this.end;
    }
    if (char === '"' || char === "'") {
      const close = quoteEnd(source, at, this.end);
      if (close.kind === "open") return false;
      let text = source.slice(at + 1, close.at);
      let next = close.at + 1;
      if (close.kind === "broken") {
        // The end of the tag was read as text too: `<Card title="Budget>`.
        text = text.replace(/\s*\/?>\s*$/, "");
        next = at + 1 + text.length;
        this.tagIssue("quote_not_closed", `The text of \`${name}\` has no closing ${char}.`);
      }
      this.setAttr(name, { op: "value", value: unquote(text) });
      this.to(next);
      return true;
    }
    if (char === "{") {
      const close = braceEnd(source, at, this.end);
      if (close.kind === "open") return false;
      this.braced(name, source.slice(at + 1, close.at), close.kind === "broken");
      this.to(close.kind === "closed" ? close.at + 1 : close.at);
      return true;
    }
    // `min=1`, `open=true`: the quotes or braces were left out.
    const bare = /^[^\s>]*/.exec(source.slice(at, at + 200))![0].replace(/\/$/, "");
    if (at + bare.length >= source.length && !this.end) return false;
    const number = bare === "" ? Number.NaN : Number(bare);
    this.setAttr(name, {
      op: "value",
      value: Number.isNaN(number)
        ? bare === "true"
          ? true
          : bare === "false"
            ? false
            : bare
        : number,
    });
    this.to(at + bare.length);
    return true;
  }

  private braced(name: string, inner: string, broken: boolean): void {
    const result = parseExpr(inner);
    const repaired = "expr" in result ? result : parseExpr(balance(inner));
    if ("expr" in repaired) this.setAttr(name, repaired.expr);
    if ("expr" in repaired && (broken || repaired !== result)) {
      this.tagIssue(
        "brace_not_closed",
        `The value of \`${name}\` has a bracket that is not closed; check its [ ] and { }.`,
        "warning",
      );
    } else if (!("expr" in result)) {
      const why = "error" in result ? result.error : "it is not complete";
      this.tagIssue("bad_expression", `\`${name}={${clip(inner)}}\` cannot be read: ${why}.`);
    }
  }

  // ---------------------------------------------------------------- the unfinished end

  /** Shows what can be shown of the text after the committed part, without deciding it. */
  showTail(): void {
    const { state, source } = this;
    if (state.pos >= source.length) return;
    if (state.tag !== null) {
      const open = /^\s*([A-Za-z_][\w:.-]*)\s*=\s*\{/.exec(
        source.slice(state.pos, state.pos + 120),
      );
      if (open === null) return;
      const value = parseExpr(source.slice(state.pos + open[0].length), true);
      if ("expr" in value) this.setAttr(open[1]!, value.expr);
      return;
    }
    if (state.guards.at(-1)?.closed) return;
    // A fence line or a code span on its way: its text is certain, only its end is not.
    const tail = source.slice(state.pos);
    const mark = tail.trimStart();
    if (/^(```|~~~)/.test(mark) || (!state.atStart && mark.startsWith("`"))) {
      if (state.atStart) this.beginText(state.pos + tail.length - mark.length);
      this.write(mark);
    }
  }
}

/** The text with every bracket closed: a missing one added, one that closes nothing left out. */
function balance(text: string): string {
  const closers: Readonly<Record<string, string>> = { "[": "]", "{": "}", "(": ")" };
  const open: string[] = [];
  let out = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (char === '"' || char === "'" || char === "`") {
      const end = skipQuoted(text, i);
      out += text.slice(i, end);
      i = end;
      continue;
    }
    if (Object.hasOwn(closers, char)) open.push(closers[char]!);
    if (char === "]" || char === "}" || char === ")") {
      if (!open.includes(char)) {
        i++;
        continue;
      }
      while (open.at(-1) !== char) out += open.pop();
      open.pop();
    }
    out += char;
    i++;
  }
  return out + open.reverse().join("");
}

const endOf = (tag: Tag): string => (holdsNothing(tag.name) ? "/>" : ">");

const clip = (text: string): string => {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length > 40 ? `${line.slice(0, 40)}…` : line;
};

/** A copy with one more key; defined, so a name like `__proto__` is only a name. */
function withKey(
  attrs: Readonly<Record<string, FloeExpr>>,
  name: string,
  expr: FloeExpr,
): Record<string, FloeExpr> {
  return Object.fromEntries([
    ...Object.entries(attrs).filter(([key]) => key !== name),
    [name, expr],
  ]);
}

/** Index of the first known tag between two positions, outside quoted text, or -1. */
function firstTag(text: string, from: number, to: number): number {
  let i = from;
  while (i < to) {
    const char = text[i]!;
    if (char === '"' || char === "'" || char === "`") i = skipQuoted(text, i);
    else if (char === "<" && tagAt(text, i, false).kind === "open") return i;
    else i++;
  }
  return -1;
}
