/**
 * Evaluates a parsed expression against a scope. Pure and total: it returns a value for every
 * input, does a bounded amount of work, and can reach nothing but the values it is given — a
 * member is read only when it is an item of a list or an own property of a plain object, so there
 * is no way to a prototype, a constructor or a global.
 */
import { FUNCTIONS, MAX_ITEMS, MAX_TEXT, toNumber, toText } from "./functions.js";
import type { FloeExpr, FloeLang, FloeScope, FloeValue } from "./types.js";

/** Steps one evaluation may take: far above any reply's needs, far below what a reader would notice. */
const MAX_STEPS = 50_000;

class Stop extends Error {}

export interface Evaluated {
  value: FloeValue;
  /** What went wrong; the value is then null or the best that could be made of it. */
  problem?: { code: string; message: string };
}

export function evaluate(expr: FloeExpr, scope: FloeScope, lang: FloeLang = "en"): Evaluated {
  if (expr.op === "value") return { value: expr.value };
  const run = new Run(scope, lang);
  try {
    const value = run.value(expr);
    return run.problem === undefined ? { value } : { value, problem: run.problem };
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return { value: null, problem: { code: "too_much_work", message: error.message } };
  }
}

export function isTruthy(value: FloeValue | undefined): boolean {
  return Boolean(value);
}

class Run {
  problem: { code: string; message: string } | undefined;
  private steps = 0;
  private locals: Record<string, FloeValue> | null = null;

  constructor(
    private readonly scope: FloeScope,
    private readonly lang: FloeLang,
  ) {}

  private spend(cost: number): void {
    this.steps += cost;
    if (this.steps > MAX_STEPS) {
      throw new Stop("the expression takes too many steps; use a shorter list");
    }
  }

  value(expr: FloeExpr): FloeValue {
    this.spend(1);
    switch (expr.op) {
      case "value":
        return expr.value;
      case "name":
        return this.name(expr.name);
      case "array":
        return expr.items.map((item) => this.value(item));
      case "object":
        return Object.fromEntries(expr.entries.map(([key, value]) => [key, this.value(value)]));
      case "template":
        return this.text(
          expr.parts
            .map((part) => (typeof part === "string" ? part : toText(this.value(part))))
            .join(""),
        );
      case "unary": {
        const of = this.value(expr.of);
        if (expr.sign === "!") return !isTruthy(of);
        const number = toNumber(of);
        return number === null ? null : expr.sign === "-" ? -number : number;
      }
      case "if":
        return this.value(isTruthy(this.value(expr.test)) ? expr.then : expr.else);
      case "member":
        return member(this.value(expr.of), this.value(expr.key));
      case "binary":
        return this.binary(expr);
      case "call":
        return this.call(expr);
      case "each":
        return null;
    }
  }

  private name(name: string): FloeValue {
    if (this.locals !== null && Object.hasOwn(this.locals, name)) return this.locals[name]!;
    const value = this.scope.get(name);
    if (value !== undefined) return value;
    this.problem ??= {
      code: "unknown_name",
      message: `\`${name}\` is not declared; add \`<State ${name}={…} />\` before it is used, or put text in quotes`,
    };
    return null;
  }

  private binary(expr: Extract<FloeExpr, { op: "binary" }>): FloeValue {
    const left = this.value(expr.left);
    if (expr.sign === "&&") return isTruthy(left) ? this.value(expr.right) : left;
    if (expr.sign === "||") return isTruthy(left) ? left : this.value(expr.right);
    if (expr.sign === "??") return left ?? this.value(expr.right);
    const right = this.value(expr.right);
    switch (expr.sign) {
      case "==":
        return same(left, right);
      case "!=":
        return !same(left, right);
      case "<":
      case "<=":
      case ">":
      case ">=":
        return compare(expr.sign, left, right);
      case "+":
        // What a reader typed is text: "5" + 1 is 6 when both read as numbers and one is a number.
        if (isText(left) || isText(right)) return this.text(toText(left) + toText(right));
        break;
    }
    const a = toNumber(left);
    const b = toNumber(right);
    // An unknown figure stays unknown; it never counts as zero.
    if (a === null || b === null) return null;
    return finite(arithmetic(expr.sign, a, b));
  }

  private call(expr: Extract<FloeExpr, { op: "call" }>): FloeValue {
    if (expr.fn === "map" || expr.fn === "filter") {
      const items = this.value(expr.args[0]!);
      const each = expr.args[1];
      if (!Array.isArray(items) || each?.op !== "each") return [];
      const source = (items as readonly FloeValue[]).slice(0, MAX_ITEMS);
      const outer = this.locals;
      const out: FloeValue[] = [];
      source.forEach((item, index) => {
        this.locals = { ...outer };
        const [first, second] = each.params;
        if (first !== undefined) this.locals[first] = item;
        if (second !== undefined) this.locals[second] = index;
        const value = this.value(each.body);
        if (expr.fn === "map") out.push(value);
        else if (isTruthy(value)) out.push(item);
      });
      this.locals = outer;
      return out;
    }
    const args = expr.args.map((arg) => this.value(arg));
    this.spend(args.reduce<number>((n, arg) => n + (Array.isArray(arg) ? arg.length : 1), 0));
    const result = FUNCTIONS.get(expr.fn)?.run(args, this.lang) ?? null;
    if (Array.isArray(result)) this.spend(result.length);
    if (typeof result === "number") return finite(result);
    return typeof result === "string" ? this.text(result) : result;
  }

  private text(value: string): string {
    this.spend(value.length >> 6);
    return value.length > MAX_TEXT ? value.slice(0, MAX_TEXT) : value;
  }
}

const isText = (value: FloeValue): boolean => typeof value === "string" && toNumber(value) === null;

const finite = (value: number): number | null => (Number.isFinite(value) ? value : null);

function arithmetic(sign: string, a: number, b: number): number {
  switch (sign) {
    case "+":
      return a + b;
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
      return a / b;
    default:
      return a % b;
  }
}

/** Equal as the reader sees it: the number 3 and the text "3" are the same answer. */
function same(a: FloeValue, b: FloeValue): boolean {
  if (a === b) return true;
  if (typeof a === "number" || typeof b === "number") {
    const x = toNumber(a);
    return x !== null && x === toNumber(b);
  }
  return false;
}

function compare(sign: "<" | "<=" | ">" | ">=", left: FloeValue, right: FloeValue): boolean {
  let a: number | string | null = toNumber(left);
  let b: number | string | null = toNumber(right);
  if ((a === null || b === null) && typeof left === "string" && typeof right === "string") {
    [a, b] = [left, right];
  }
  if (a === null || b === null) return false;
  if (sign === "<") return a < b;
  if (sign === "<=") return a <= b;
  return sign === ">" ? a > b : a >= b;
}

function member(of: FloeValue, key: FloeValue): FloeValue {
  if (typeof of === "string" || Array.isArray(of)) {
    const items = of as string | readonly FloeValue[];
    if (key === "length") return items.length;
    const index = toNumber(key);
    return index === null ? null : (items[index < 0 ? items.length + index : index] ?? null);
  }
  if (of === null || typeof of !== "object") return null;
  const name = toText(key);
  return Object.hasOwn(of, name) ? ((of as Record<string, FloeValue>)[name] ?? null) : null;
}
