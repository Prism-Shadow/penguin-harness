/**
 * The expression language inside `{…}`: literals (JSON, or as JavaScript writes them), state
 * names, arithmetic, comparison, `&& || ! ??`, `a ? b : c`, member and index access, template
 * strings, a fixed list of functions (functions.ts), and `x => …` as the argument of `map` and
 * `filter`. A hand-written precedence parser; nothing here runs anything, and nothing in the
 * package uses `eval` or `Function`.
 *
 * Reading from an unfinished reply: a list that has begun gives its finished items, an object
 * appears once it is complete or once a list inside it has begun, and anything else is withheld.
 */
import type { FloeBinary, FloeExpr } from "./types.js";
import { resolveCall } from "./functions.js";

/** Deepest nesting accepted, in the source and in the tree. */
const MAX_DEPTH = 48;

export class ExprError extends Error {}
/** The text ended before the expression did. */
class Unfinished extends Error {}

export const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const BINARY: Record<string, { power: number; sign: FloeBinary | "**" }> = {
  "??": { power: 1, sign: "??" },
  "||": { power: 2, sign: "||" },
  "&&": { power: 3, sign: "&&" },
  "==": { power: 4, sign: "==" },
  "===": { power: 4, sign: "==" },
  "!=": { power: 4, sign: "!=" },
  "!==": { power: 4, sign: "!=" },
  "<": { power: 5, sign: "<" },
  "<=": { power: 5, sign: "<=" },
  ">": { power: 5, sign: ">" },
  ">=": { power: 5, sign: ">=" },
  "+": { power: 6, sign: "+" },
  "-": { power: 6, sign: "-" },
  "*": { power: 7, sign: "*" },
  "/": { power: 7, sign: "/" },
  "%": { power: 7, sign: "%" },
  "**": { power: 9, sign: "**" },
};

const OPERATOR = /===|!==|\*\*|=>|\?\?|\?\.|&&|\|\||==|!=|<=|>=|[+\-*/%<>!?:.,()[\]{}=;&|^~@#]/y;
const NUMBER = /(?:\d[\d_]*\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT = /[A-Za-z_$][A-Za-z0-9_$]*/y;
const SPACE = /(?:\s+|\/\*[\s\S]*?\*\/)+/y;
const ARROW =
  /(?:([A-Za-z_$][A-Za-z0-9_$]*)|\(\s*([A-Za-z_$][A-Za-z0-9_$]*)?\s*(?:,\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*)?\))\s*=>/y;

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", 0: "\0" };

type Token =
  | { type: "number"; value: number; at: number }
  | { type: "string"; value: string; at: number }
  | { type: "template"; parts: (string | FloeExpr)[]; at: number }
  | { type: "name"; value: string; at: number }
  | { type: "op"; value: string; at: number }
  | { type: "end"; at: number };

class Parser {
  private pos = 0;
  private token: Token;
  private depth = 0;
  /** A list or an object was cut off by the end of the text: only its container may go on. */
  private cut = false;

  constructor(
    private readonly source: string,
    private readonly partial: boolean,
  ) {
    this.token = this.read();
  }

  parse(): FloeExpr {
    if (this.isOver()) {
      if (this.partial) throw new Unfinished();
      throw new ExprError("the braces are empty; write a value or a name inside");
    }
    const expr = this.expression(0);
    if (this.cut) return expr;
    if (!this.isOver()) throw this.unexpected();
    // Whatever stands at the very end may still go on; only a closed list or object is shown early.
    if (this.partial && !/[\]}]\s*$/.test(this.source)) throw new Unfinished();
    return expr;
  }

  // ---------------------------------------------------------------- tokens

  private read(): Token {
    const { source } = this;
    SPACE.lastIndex = this.pos;
    if (SPACE.test(source)) this.pos = SPACE.lastIndex;
    const at = this.pos;
    const char = source[at];
    if (char === undefined) return { type: "end", at };
    if (char === '"' || char === "'") return this.string(char, at);
    if (char === "`") return this.template(at);
    NUMBER.lastIndex = at;
    const number = /[\d.]/.test(char) ? NUMBER.exec(source) : null;
    if (number !== null) {
      this.pos = NUMBER.lastIndex;
      return { type: "number", value: Number(number[0].replaceAll("_", "")), at };
    }
    IDENT.lastIndex = at;
    const ident = IDENT.exec(source);
    if (ident !== null) {
      this.pos = IDENT.lastIndex;
      return { type: "name", value: ident[0], at };
    }
    OPERATOR.lastIndex = at;
    const op = OPERATOR.exec(source);
    if (op !== null) {
      this.pos = OPERATOR.lastIndex;
      return { type: "op", value: op[0], at };
    }
    throw new ExprError(`\`${char}\` is not part of an expression; put text in quotes`);
  }

  private next(): void {
    this.token = this.read();
  }

  private string(quote: string, at: number): Token {
    let out = "";
    let i = at + 1;
    for (;;) {
      const char = this.source[i];
      if (char === undefined) {
        if (this.partial) throw new Unfinished();
        throw new ExprError(`a text that starts with ${quote} has no closing ${quote}`);
      }
      if (char === quote) break;
      if (char === "\\") {
        const [text, end] = this.escape(i);
        out += text;
        i = end;
        continue;
      }
      out += char;
      i++;
    }
    this.pos = i + 1;
    return { type: "string", value: out, at };
  }

  private escape(at: number): [string, number] {
    const char = this.source[at + 1];
    if (char === undefined) {
      if (this.partial) throw new Unfinished();
      return ["\\", at + 1];
    }
    if (char === "u") {
      const hex = /^\\u([0-9a-fA-F]{4})/.exec(this.source.slice(at, at + 6));
      if (hex !== null) return [String.fromCharCode(Number.parseInt(hex[1]!, 16)), at + 6];
    }
    return [ESCAPES[char] ?? char, at + 2];
  }

  private template(at: number): Token {
    const parts: (string | FloeExpr)[] = [];
    let text = "";
    let i = at + 1;
    for (;;) {
      const char = this.source[i];
      if (char === undefined) {
        if (this.partial) throw new Unfinished();
        throw new ExprError("a template string has no closing backtick");
      }
      if (char === "`") break;
      if (char === "\\") {
        const [out, end] = this.escape(i);
        text += out;
        i = end;
        continue;
      }
      if (char === "$" && this.source[i + 1] === "{") {
        const end = closingBrace(this.source, i + 1);
        if (end < 0) {
          if (this.partial) throw new Unfinished();
          throw new ExprError("a `${` in a template string has no closing brace");
        }
        if (text !== "") parts.push(text);
        text = "";
        if (this.depth > MAX_DEPTH) throw new ExprError("the expression is nested too deeply");
        const inner = new Parser(this.source.slice(i + 2, end), false);
        inner.depth = this.depth + 1;
        parts.push(inner.parse());
        i = end + 1;
        continue;
      }
      text += char;
      i++;
    }
    if (text !== "" || parts.length === 0) parts.push(text);
    this.pos = i + 1;
    return { type: "template", parts, at };
  }

  private isOver(): boolean {
    return this.token.type === "end";
  }

  private is(op: string): boolean {
    return this.token.type === "op" && this.token.value === op;
  }

  private take(op: string): boolean {
    if (!this.is(op)) return false;
    this.next();
    return true;
  }

  private expect(op: string): void {
    if (this.take(op)) return;
    if (this.token.type === "end") {
      if (this.partial) throw new Unfinished();
      throw new ExprError(`a \`${op}\` is missing at the end`);
    }
    throw this.unexpected(`expected \`${op}\``);
  }

  private unexpected(why?: string): Error {
    const { token } = this;
    if (token.type === "end") {
      return this.partial ? new Unfinished() : new ExprError("the expression ends too early");
    }
    if (token.type === "op" && token.value === "=") {
      return new ExprError("`=` cannot be used in an expression; compare with `==`");
    }
    if (token.type === "op" && token.value === "=>") {
      return new ExprError(
        "functions are not supported, except as `map(list, x => …)` and `filter(list, x => …)`",
      );
    }
    if (token.type === "op" && token.value === "<") {
      return new ExprError(
        "a component cannot be written inside braces; write each one out, and use `show={condition}` on it to show it only sometimes",
      );
    }
    const text = this.source.slice(token.at, token.at + 12).split("\n")[0]!;
    return new ExprError(`unexpected \`${text}\`${why === undefined ? "" : `, ${why}`}`);
  }

  // ---------------------------------------------------------------- grammar

  /** An operand inside something that needs all of it: a cut one is not usable. */
  private whole(power: number): FloeExpr {
    const expr = this.expression(power);
    if (this.cut) throw new Unfinished();
    return expr;
  }

  private expression(power: number): FloeExpr {
    this.depth++;
    if (this.depth > MAX_DEPTH) throw new ExprError("the expression is nested too deeply");
    try {
      let left = this.unary();
      while (!this.cut && this.token.type === "op") {
        const op = this.token.value;
        if (op === "?" && power === 0) {
          this.next();
          const then = this.whole(0);
          this.expect(":");
          left = { op: "if", test: left, then, else: this.whole(0) };
          continue;
        }
        const binary = BINARY[op];
        if (binary === undefined || binary.power <= power) break;
        this.next();
        const right = this.whole(binary.sign === "**" ? binary.power - 1 : binary.power);
        left =
          binary.sign === "**"
            ? { op: "call", fn: "pow", args: [left, right] }
            : { op: "binary", sign: binary.sign, left, right };
      }
      return left;
    } finally {
      this.depth--;
    }
  }

  private unary(): FloeExpr {
    const { token } = this;
    if (
      token.type === "op" &&
      (token.value === "-" || token.value === "+" || token.value === "!")
    ) {
      this.next();
      this.depth++;
      if (this.depth > MAX_DEPTH) throw new ExprError("the expression is nested too deeply");
      const of = this.unary();
      this.depth--;
      if (this.cut) throw new Unfinished();
      if (token.value === "-" && of.op === "value" && typeof of.value === "number") {
        return { op: "value", value: -of.value };
      }
      return { op: "unary", sign: token.value, of };
    }
    return this.postfix(this.primary());
  }

  private postfix(start: FloeExpr): FloeExpr {
    let left = start;
    while (!this.cut) {
      if (this.take("[")) {
        const key = this.whole(0);
        this.expect("]");
        left = { op: "member", of: left, key };
        continue;
      }
      if (this.is(".") || this.is("?.")) {
        const optional = this.is("?.");
        this.next();
        if (optional && this.is("[")) continue;
        const { token } = this;
        if (token.type !== "name") throw this.unexpected("expected a name after the dot");
        this.next();
        if (this.is("(")) {
          left = this.call(token.value, left);
          continue;
        }
        if (left.op === "name" && left.name === "Math") {
          left = resolveMathConstant(token.value);
          continue;
        }
        left = { op: "member", of: left, key: { op: "value", value: token.value } };
        continue;
      }
      break;
    }
    return left;
  }

  private primary(): FloeExpr {
    const { token } = this;
    switch (token.type) {
      case "number":
      case "string":
        this.next();
        return { op: "value", value: token.value };
      case "template":
        this.next();
        return token.parts.every((part) => typeof part === "string")
          ? { op: "value", value: token.parts.join("") }
          : { op: "template", parts: token.parts };
      case "name":
        this.next();
        if (token.value === "true") return { op: "value", value: true };
        if (token.value === "false") return { op: "value", value: false };
        if (token.value === "null" || token.value === "undefined")
          return { op: "value", value: null };
        if (token.value === "function" || token.value === "new") {
          throw new ExprError(
            `\`${token.value}\` is not supported; an expression only computes a value`,
          );
        }
        if (this.is("(")) return this.call(token.value, null);
        return { op: "name", name: token.value };
      case "op":
        if (token.value === "(") {
          this.next();
          const inner = this.whole(0);
          this.expect(")");
          return inner;
        }
        if (token.value === "[") return this.array();
        if (token.value === "{") return this.object();
        throw this.unexpected();
      case "end":
        throw this.unexpected();
    }
  }

  private array(): FloeExpr {
    this.next();
    const items: FloeExpr[] = [];
    try {
      while (!this.is("]")) {
        const item = this.expression(0);
        if (this.cut) {
          items.push(item);
          return constant({ op: "array", items });
        }
        // An item counts once something follows it: `12` may still become `120`.
        if (this.token.type === "end") throw this.unexpected();
        items.push(item);
        if (!this.is("]")) this.expect(",");
      }
      this.next();
    } catch (error) {
      if (!(error instanceof Unfinished)) throw error;
      this.cut = true;
    }
    return constant({ op: "array", items });
  }

  private object(): FloeExpr {
    this.next();
    const entries: (readonly [string, FloeExpr])[] = [];
    while (!this.is("}")) {
      const { token } = this;
      let key: string;
      if (token.type === "name" || token.type === "string") key = token.value;
      else if (token.type === "number") key = String(token.value);
      else throw this.unexpected("expected a property name");
      this.next();
      // `{name}` is `{name: name}`.
      if (token.type === "name" && (this.is(",") || this.is("}"))) {
        entries.push([key, { op: "name", name: key }]);
      } else {
        this.expect(":");
        const value = this.expression(0);
        entries.push([key, value]);
        if (this.cut) return constant({ op: "object", entries });
      }
      if (!this.is("}")) this.expect(",");
    }
    this.next();
    return constant({ op: "object", entries });
  }

  private call(name: string, target: FloeExpr | null): FloeExpr {
    this.next();
    const args: FloeExpr[] = [];
    while (!this.is(")")) {
      args.push(this.arrow() ?? this.whole(0));
      if (!this.is(")")) this.expect(",");
    }
    this.next();
    const onMath = target?.op === "name" && target.name === "Math";
    const resolved = resolveCall(name, target === null || onMath ? args : [target, ...args], {
      method: target !== null && !onMath,
    });
    if (typeof resolved === "string") throw new ExprError(resolved);
    return resolved;
  }

  /** `x => body` or `(x, i) => body`, or null when the argument is an ordinary expression. */
  private arrow(): FloeExpr | null {
    if (this.token.type === "end") return null;
    ARROW.lastIndex = this.token.at;
    const match = ARROW.exec(this.source);
    if (match === null) return null;
    this.pos = ARROW.lastIndex;
    this.next();
    if (this.is("{")) {
      throw new ExprError("write `x => value`; a function body in braces is not supported");
    }
    const params = [match[1] ?? match[2], match[3]].filter((name) => name !== undefined);
    return { op: "each", params, body: this.whole(0) };
  }
}

function resolveMathConstant(name: string): FloeExpr {
  if (name === "PI") return { op: "value", value: Math.PI };
  if (name === "E") return { op: "value", value: Math.E };
  throw new ExprError(`\`Math.${name}\` is not available`);
}

/** A list or an object of plain values is one value: evaluating it costs nothing. */
function constant(expr: FloeExpr): FloeExpr {
  if (expr.op === "array") {
    if (!expr.items.every((item) => item.op === "value")) return expr;
    return {
      op: "value",
      value: expr.items.map((item) => (item.op === "value" ? item.value : null)),
    };
  }
  if (expr.op === "object") {
    if (!expr.entries.every(([, value]) => value.op === "value")) return expr;
    // Defined, not assigned: a key named `__proto__` is a key like any other.
    return {
      op: "value",
      value: Object.fromEntries(
        expr.entries.map(([key, value]) => [key, value.op === "value" ? value.value : null]),
      ),
    };
  }
  return expr;
}

export type ExprResult = { expr: FloeExpr } | { error: string } | { unfinished: true };

/** Parses the text between two braces. `partial`: the text may go on, so only what is certain counts. */
export function parseExpr(source: string, partial = false): ExprResult {
  try {
    return { expr: new Parser(source, partial).parse() };
  } catch (error) {
    if (error instanceof Unfinished) return { unfinished: true };
    if (error instanceof ExprError) return { error: error.message };
    throw error;
  }
}

/** Index of the brace that closes the one at `open`, strings and comments respected, or -1. */
export function closingBrace(text: string, open: number, nested = 0): number {
  if (nested > MAX_DEPTH) return -1;
  let depth = 0;
  let i = open;
  while (i < text.length) {
    const char = text[i]!;
    if (char === '"' || char === "'") {
      i = skipString(text, i);
      continue;
    }
    if (char === "`") {
      i = skipTemplate(text, i, nested);
      continue;
    }
    if (char === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) return -1;
      i = end + 2;
      continue;
    }
    if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return i;
    i++;
  }
  return -1;
}

/** The index after a quoted text or template that starts at `at`. */
export const skipQuoted = (text: string, at: number): number =>
  text[at] === "`" ? skipTemplate(text, at, 0) : skipString(text, at);

/** The index after a quoted text; the text's end when it is not closed. */
function skipString(text: string, at: number): number {
  const quote = text[at];
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === quote) return i + 1;
  }
  return text.length;
}

function skipTemplate(text: string, at: number, nested: number): number {
  let i = at + 1;
  while (i < text.length) {
    if (text[i] === "\\") i += 2;
    else if (text[i] === "`") return i + 1;
    else if (text[i] === "$" && text[i + 1] === "{") {
      const end = closingBrace(text, i + 1, nested + 1);
      if (end < 0) return text.length;
      i = end + 1;
    } else i++;
  }
  return text.length;
}

/** The state names an expression reads. */
export function namesIn(
  expr: FloeExpr,
  into = new Set<string>(),
  local: readonly string[] = [],
): Set<string> {
  const each = (...parts: readonly FloeExpr[]): void => {
    for (const part of parts) namesIn(part, into, local);
  };
  switch (expr.op) {
    case "value":
      break;
    case "name":
      if (!local.includes(expr.name)) into.add(expr.name);
      break;
    case "array":
      each(...expr.items);
      break;
    case "object":
      each(...expr.entries.map(([, value]) => value));
      break;
    case "template":
      each(...expr.parts.filter((part) => typeof part !== "string"));
      break;
    case "unary":
      each(expr.of);
      break;
    case "binary":
      each(expr.left, expr.right);
      break;
    case "if":
      each(expr.test, expr.then, expr.else);
      break;
    case "member":
      each(expr.of, expr.key);
      break;
    case "call":
      each(...expr.args);
      break;
    case "each":
      namesIn(expr.body, into, [...local, ...expr.params]);
      break;
  }
  return into;
}
