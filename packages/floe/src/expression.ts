/**
 * The expression language: what stands between braces in an attribute or a component's text.
 * Literals, names, arithmetic, comparison, logic, a conditional, member access and the fixed
 * functions; nothing assigns, loops, defines or reaches outside. It is parsed here and walked by
 * evaluate.ts, so no reply text is ever handed to JavaScript.
 *
 * `partial` parses text that is still arriving. An array or an object gives what is complete in
 * it; any other value is not a value until its end has been seen (`12` may become `120`).
 */
import { floeFunction, functionNames, mathFunction, methodFunction } from "./functions.js";
import type { FloeBinaryOp, FloeExpr } from "./types.js";

/** What makes a reply's expression too large: nesting, a chain of operators, and all its nodes. */
const MAX_DEPTH = 48;
const MAX_CHAIN = 256;
const MAX_NODES = 20_000;

/** Never a key, so no object here can reach a prototype by assignment or by name. */
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export type ExpressionResult =
  { readonly expr: FloeExpr } | { readonly error: string; readonly tooLarge?: boolean };

class ExpressionError extends Error {
  constructor(
    message: string,
    readonly tooLarge = false,
  ) {
    super(message);
  }
}

/** The text ended inside a value. Only ever thrown while parsing `partial` text. */
class CutOff extends Error {}

type Token =
  | { kind: "number"; value: number; end: number }
  | { kind: "string"; value: string; end: number }
  | { kind: "name"; value: string; end: number }
  | { kind: "op"; value: string; end: number }
  | { kind: "template"; end: number }
  | { kind: "end"; end: number };

const SPACE = /(?:\s|\/\*[\s\S]*?\*\/)*/y;
const NUMBER = /(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
const OPERATOR =
  /===|!==|\*\*|=>|\?\.|\?\?|&&|\|\||==|!=|<=|>=|\.\.\.|[-+*/%<>!?:.,()[\]{}=;&|^~]/y;

/** Binding strength; higher binds tighter. */
const BINARY: Readonly<Record<string, { power: number; op: FloeBinaryOp }>> = {
  "??": { power: 1, op: "??" },
  "||": { power: 1, op: "||" },
  "&&": { power: 2, op: "&&" },
  "==": { power: 3, op: "==" },
  "===": { power: 3, op: "==" },
  "!=": { power: 3, op: "!=" },
  "!==": { power: 3, op: "!=" },
  "<": { power: 4, op: "<" },
  "<=": { power: 4, op: "<=" },
  ">": { power: 4, op: ">" },
  ">=": { power: 4, op: ">=" },
  "+": { power: 5, op: "+" },
  "-": { power: 5, op: "-" },
  "*": { power: 6, op: "*" },
  "/": { power: 6, op: "/" },
  "%": { power: 6, op: "%" },
};

const ESCAPES: Readonly<Record<string, string>> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" };

const WRITE_OUT =
  "expressions here are plain values, arithmetic, comparisons, `a ? b : c` and the functions " +
  `${functionNames().join(", ")}`;

class Parser {
  private at = 0;
  private depth = 0;
  private nodes = 0;
  private token: Token | undefined;
  /** An array or object was given up to the point where the text ends. */
  cut = false;

  constructor(
    private readonly text: string,
    private readonly partial: boolean,
  ) {}

  parse(): FloeExpr {
    const value = this.expression();
    if (this.cut) return value;
    const rest = this.peek();
    if (rest.kind !== "end") throw this.unexpected(rest);
    return value;
  }

  /* ------------------------------------------------------------------- tokens --- */

  private peek(): Token {
    this.token ??= this.read();
    return this.token;
  }

  private next(): Token {
    const token = this.peek();
    this.at = token.end;
    this.token = undefined;
    return token;
  }

  private isOp(value: string): boolean {
    const token = this.peek();
    return token.kind === "op" && token.value === value;
  }

  private take(value: string): boolean {
    if (!this.isOp(value)) return false;
    this.next();
    return true;
  }

  private expect(value: string, what: string): void {
    if (this.take(value)) return;
    const token = this.peek();
    if (token.kind === "end") throw this.ended(`\`${value}\` is missing ${what}`);
    throw this.unexpected(token);
  }

  private read(): Token {
    SPACE.lastIndex = this.at;
    SPACE.exec(this.text);
    const start = SPACE.lastIndex;
    if (start >= this.text.length) return { kind: "end", end: start };
    const first = this.text[start]!;
    if (first === '"' || first === "'") return this.readString(start, first);
    if (first === "`") return { kind: "template", end: start + 1 };
    NUMBER.lastIndex = start;
    const number = NUMBER.exec(this.text);
    if (number !== null) {
      const end = NUMBER.lastIndex;
      if (end === this.text.length && this.partial) throw new CutOff();
      return { kind: "number", value: Number(number[0].replaceAll("_", "")), end };
    }
    NAME.lastIndex = start;
    const name = NAME.exec(this.text);
    if (name !== null) {
      const end = NAME.lastIndex;
      if (end === this.text.length && this.partial) throw new CutOff();
      return { kind: "name", value: name[0], end };
    }
    OPERATOR.lastIndex = start;
    const op = OPERATOR.exec(this.text);
    if (op === null) throw new ExpressionError(`\`${first}\` is not part of an expression`);
    return { kind: "op", value: op[0], end: OPERATOR.lastIndex };
  }

  private readString(start: number, quote: string): Token {
    let value = "";
    for (let i = start + 1; i < this.text.length; i++) {
      const char = this.text[i]!;
      if (char === quote) return { kind: "string", value, end: i + 1 };
      if (char !== "\\") {
        value += char;
        continue;
      }
      const [text, end] = this.readEscape(i + 1);
      value += text;
      i = end;
    }
    throw this.ended(`a string has no closing ${quote}`);
  }

  /** The character an escape stands for, and the index of its last character. */
  private readEscape(at: number): [string, number] {
    const char = this.text[at];
    if (char === undefined) throw this.ended("a string ends in a backslash");
    if (char !== "u") return [ESCAPES[char] ?? char, at];
    const hex = this.text.slice(at + 1, at + 5);
    if (!/^[0-9a-fA-F]{4}$/.test(hex)) return [char, at];
    return [String.fromCharCode(Number.parseInt(hex, 16)), at + 4];
  }

  /* -------------------------------------------------------------------- errors --- */

  private ended(message: string): Error {
    return this.partial ? new CutOff() : new ExpressionError(message);
  }

  private unexpected(token: Token): Error {
    if (token.kind === "end") return this.ended("the expression ends too early");
    const text = token.kind === "template" ? "`" : String(token.value);
    if (text === "=>" || text === "=" || text === "..." || text === ";") {
      return new ExpressionError(
        `\`${text}\` is not available: ${WRITE_OUT}; write the values out`,
      );
    }
    if (text === "<") return new ExpressionError("a tag cannot stand inside an expression");
    return new ExpressionError(`\`${text}\` was not expected here`);
  }

  private node(expr: FloeExpr): FloeExpr {
    this.nodes += 1;
    if (this.nodes > MAX_NODES) throw new ExpressionError("the expression is too long", true);
    return expr;
  }

  /* ------------------------------------------------------------------- grammar --- */

  /** `seed` is a value already read, which the expression goes on from. */
  private expression(seed?: FloeExpr): FloeExpr {
    this.depth += 1;
    if (this.depth > MAX_DEPTH) throw new ExpressionError("the expression nests too deeply", true);
    const test = this.binary(0, seed);
    let result = test;
    if (!this.cut && this.take("?")) {
      const then = this.expression();
      this.expect(":", "in `a ? b : c`");
      result = this.node({ kind: "conditional", test, then, else: this.expression() });
    }
    this.depth -= 1;
    return result;
  }

  private binary(power: number, seed?: FloeExpr): FloeExpr {
    let left = seed === undefined ? this.unary() : this.postfix(seed);
    for (let links = 0; !this.cut; links++) {
      const token = this.peek();
      const found =
        token.kind === "op" && Object.hasOwn(BINARY, token.value) ? BINARY[token.value] : undefined;
      if (found === undefined || found.power <= power) return left;
      if (links >= MAX_CHAIN) throw new ExpressionError("the expression is too long", true);
      this.next();
      left = this.node({ kind: "binary", op: found.op, left, right: this.binary(found.power) });
    }
    return left;
  }

  private unary(): FloeExpr {
    const token = this.peek();
    if (
      token.kind === "op" &&
      (token.value === "-" || token.value === "+" || token.value === "!")
    ) {
      this.depth += 1;
      if (this.depth > MAX_DEPTH)
        throw new ExpressionError("the expression nests too deeply", true);
      this.next();
      const operand = this.unary();
      this.depth -= 1;
      return this.node({ kind: "unary", op: token.value, operand });
    }
    const value = this.postfix(this.primary());
    if (this.cut || !this.take("**")) return value;
    return this.node({ kind: "call", name: "pow", args: [value, this.unary()] });
  }

  private postfix(start: FloeExpr): FloeExpr {
    let value = start;
    for (let links = 0; !this.cut; links++) {
      if (links >= MAX_CHAIN) throw new ExpressionError("the expression is too long", true);
      if (this.take("[")) {
        const key = this.expression();
        this.expect("]", "after an index");
        value = this.node({ kind: "member", object: value, key });
      } else if (this.isOp(".") || this.isOp("?.")) {
        this.next();
        value = this.member(value);
      } else {
        return value;
      }
    }
    return value;
  }

  private member(object: FloeExpr): FloeExpr {
    const token = this.next();
    if (token.kind !== "name") throw this.unexpected(token);
    const key = token.value;
    if (this.isOp("(")) {
      const math = object.kind === "name" && object.name === "Math" ? mathFunction(key) : undefined;
      if (math !== undefined) return this.node({ kind: "call", name: math, args: this.args() });
      const method = methodFunction(key);
      if (method === undefined) {
        throw new ExpressionError(
          `\`.${key}()\` is not available: ${WRITE_OUT}; write the values out`,
        );
      }
      const args = this.args();
      // toLocaleString takes a locale, which means nothing here.
      return this.node({
        kind: "call",
        name: method,
        args: method === "format" ? [object] : [object, ...args],
      });
    }
    checkKey(key);
    return this.node({ kind: "member", object, key: { kind: "literal", value: key } });
  }

  private args(): FloeExpr[] {
    this.expect("(", "after a function's name");
    const args: FloeExpr[] = [];
    while (!this.take(")")) {
      if (args.length > 0) {
        this.expect(",", "between arguments");
        if (this.take(")")) break;
      }
      args.push(this.whole());
    }
    return args;
  }

  /** A value that must be complete: a half-read array is no argument. */
  private whole(): FloeExpr {
    const value = this.expression();
    if (this.cut) throw new CutOff();
    return value;
  }

  private primary(): FloeExpr {
    const token = this.next();
    switch (token.kind) {
      case "number":
      case "string":
        return this.node({ kind: "literal", value: token.value });
      case "template":
        return this.template();
      case "name":
        return this.named(token.value);
      case "op":
        if (token.value === "[") return this.array();
        if (token.value === "{") return this.object();
        if (token.value === "(") {
          const value = this.whole();
          this.expect(")", "to close a parenthesis");
          return value;
        }
        this.at -= token.value.length;
        this.token = undefined;
        throw this.unexpected(this.peek());
      default:
        throw this.unexpected(token);
    }
  }

  private named(name: string): FloeExpr {
    switch (name) {
      case "true":
        return this.node({ kind: "literal", value: true });
      case "false":
        return this.node({ kind: "literal", value: false });
      case "null":
      case "undefined":
        return this.node({ kind: "literal", value: null });
      default:
    }
    if (!this.isOp("(")) return this.node({ kind: "name", name });
    if (floeFunction(name) === undefined) {
      throw new ExpressionError(
        `there is no function \`${name}\`; the functions are ${functionNames().join(", ")}`,
      );
    }
    return this.node({ kind: "call", name, args: this.args() });
  }

  /**
   * One value of a list. Partial text ends a list in three ways: between values, inside a nested
   * list (which gives what it has), and inside any other value (which is left out).
   */
  private item(): FloeExpr | undefined {
    if (!this.partial) return this.expression();
    try {
      if (this.isOp("[") || this.isOp("{")) {
        const opener = this.next();
        const nested = opener.kind === "op" && opener.value === "[" ? this.array() : this.object();
        if (this.cut || this.peek().kind === "end") {
          this.cut = true;
          return nested;
        }
        return this.expression(nested);
      }
      const value = this.expression();
      if (this.peek().kind === "end") throw new CutOff();
      return value;
    } catch (error) {
      if (!(error instanceof CutOff)) throw error;
      this.cut = true;
      return undefined;
    }
  }

  /** The list ended, at its closing mark or where partial text does. */
  private listEnds(close: string): boolean {
    if (this.partial) {
      try {
        if (this.peek().kind === "end") this.cut = true;
      } catch (error) {
        if (!(error instanceof CutOff)) throw error;
        this.cut = true;
      }
    }
    return this.cut || this.take(close);
  }

  private nested(read: () => FloeExpr): FloeExpr {
    this.depth += 1;
    if (this.depth > MAX_DEPTH) throw new ExpressionError("the expression nests too deeply", true);
    const value = read();
    this.depth -= 1;
    return this.node(value);
  }

  private array(): FloeExpr {
    return this.nested(() => {
      const items: FloeExpr[] = [];
      while (!this.listEnds("]")) {
        if (items.length > 0) {
          this.expect(",", "between values");
          if (this.listEnds("]")) break;
        }
        const item = this.item();
        if (item !== undefined) items.push(item);
      }
      return { kind: "array", items };
    });
  }

  private object(): FloeExpr {
    return this.nested(() => {
      const entries: [string, FloeExpr][] = [];
      let first = true;
      while (!this.listEnds("}")) {
        if (!first) {
          this.expect(",", "between fields");
          if (this.listEnds("}")) break;
        }
        first = false;
        const entry = this.entry();
        if (entry !== undefined) entries.push(entry);
      }
      return { kind: "object", entries };
    });
  }

  private entry(): [string, FloeExpr] | undefined {
    let token: Token;
    try {
      token = this.next();
      if (this.partial && this.peek().kind === "end") throw new CutOff();
    } catch (error) {
      if (!(error instanceof CutOff)) throw error;
      this.cut = true;
      return undefined;
    }
    if (token.kind !== "name" && token.kind !== "string" && token.kind !== "number") {
      this.at -= token.kind === "op" ? token.value.length : 0;
      this.token = undefined;
      throw this.unexpected(this.peek());
    }
    const key = String(token.value);
    checkKey(key);
    if (token.kind === "name" && (this.isOp(",") || this.isOp("}"))) {
      return [key, this.node({ kind: "name", name: key })];
    }
    this.expect(":", `after \`${key}\``);
    const value = this.item();
    return value === undefined ? undefined : [key, value];
  }

  /** `\`Total ${price}\``, from just after the opening backtick. */
  private template(): FloeExpr {
    const parts: (string | FloeExpr)[] = [];
    let text = "";
    let i = this.at;
    for (;;) {
      const char = this.text[i];
      if (char === undefined) throw this.ended("a template has no closing backtick");
      if (char === "`") break;
      if (char === "\\") {
        const [escaped, end] = this.readEscape(i + 1);
        text += escaped;
        i = end + 1;
      } else if (char === "$" && this.text[i + 1] === "{") {
        if (text !== "") parts.push(text);
        text = "";
        this.at = i + 2;
        this.token = undefined;
        parts.push(this.whole());
        this.expect("}", "after a value in a template");
        i = this.at;
      } else {
        text += char;
        i += 1;
      }
    }
    if (text !== "") parts.push(text);
    this.at = i + 1;
    this.token = undefined;
    return this.node({ kind: "template", parts });
  }
}

function checkKey(key: string): void {
  if (FORBIDDEN_KEYS.has(key)) throw new ExpressionError(`\`${key}\` cannot be a field's name`);
}

export function parseExpression(text: string): ExpressionResult {
  try {
    return { expr: new Parser(text, false).parse() };
  } catch (error) {
    if (error instanceof ExpressionError) {
      return { error: error.message, ...(error.tooLarge ? { tooLarge: true } : {}) };
    }
    throw error;
  }
}

/** What an unfinished array or object holds so far; undefined for any other unfinished value. */
export function parsePartial(text: string): FloeExpr | undefined {
  const start = text.trimStart()[0];
  if (start !== "[" && start !== "{") return undefined;
  try {
    return new Parser(text, true).parse();
  } catch (error) {
    if (error instanceof CutOff || error instanceof ExpressionError) return undefined;
    throw error;
  }
}

/** The names an expression reads. */
export function namesIn(expr: FloeExpr, found: Set<string> = new Set()): Set<string> {
  switch (expr.kind) {
    case "name":
      found.add(expr.name);
      break;
    case "array":
      expr.items.forEach((item) => namesIn(item, found));
      break;
    case "object":
      expr.entries.forEach(([, value]) => namesIn(value, found));
      break;
    case "template":
      expr.parts.forEach((part) => typeof part !== "string" && namesIn(part, found));
      break;
    case "member":
      namesIn(expr.object, found);
      namesIn(expr.key, found);
      break;
    case "unary":
      namesIn(expr.operand, found);
      break;
    case "binary":
      namesIn(expr.left, found);
      namesIn(expr.right, found);
      break;
    case "conditional":
      namesIn(expr.test, found);
      namesIn(expr.then, found);
      namesIn(expr.else, found);
      break;
    case "call":
      expr.args.forEach((arg) => namesIn(arg, found));
      break;
    default:
  }
  return found;
}
