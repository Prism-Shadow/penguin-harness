/**
 * Walks a parsed expression. Pure: it reads the scope and returns a value, and the only things it
 * can touch are values it made itself. Work is bounded: every node visited and every entry of a
 * list read by name costs a step, and an expression that runs out of steps has no value.
 */
import { floeFunction, toNumber, toText } from "./functions.js";
import type { FloeData, FloeExpr, FloeProblemCode, FloeScope } from "./types.js";

const MAX_STEPS = 50_000;
const MAX_TEXT = 20_000;

export interface Evaluated {
  /** Undefined when there is no value: a name still to come, a sum with a missing part. */
  readonly value: FloeData | undefined;
  readonly problem?: { readonly code: FloeProblemCode; readonly message: string };
}

class TooLarge extends Error {}

interface Run {
  readonly scope: FloeScope;
  steps: number;
  unknown: string | undefined;
}

function charge(run: Run, steps: number): void {
  run.steps += steps;
  if (run.steps > MAX_STEPS) throw new TooLarge();
}

/** Counts a value's entries, so that lists of lists named by state cannot grow without a cost. */
function chargeValue(run: Run, value: FloeData | undefined): void {
  charge(run, 1);
  if (value === null || typeof value !== "object") return;
  const items = Array.isArray(value) ? (value as readonly FloeData[]) : Object.values(value);
  for (const item of items) chargeValue(run, item);
}

function capped(text: string): string {
  if (text.length > MAX_TEXT) throw new TooLarge();
  return text;
}

function finite(value: number): number | undefined {
  return Number.isFinite(value) ? value : undefined;
}

function truthy(value: FloeData | undefined): boolean {
  return value !== undefined && Boolean(value);
}

/** Negative when a comes first; undefined when the two cannot be ordered. */
function order(a: FloeData | undefined, b: FloeData | undefined): number | undefined {
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  const left = toNumber(a);
  const right = toNumber(b);
  return left === null || right === null ? undefined : left - right;
}

function arithmetic(
  op: "+" | "-" | "*" | "/" | "%",
  a: FloeData | undefined,
  b: FloeData | undefined,
): FloeData | undefined {
  if (a === undefined || b === undefined) return undefined;
  if (op === "+" && (typeof a === "string" || typeof b === "string")) {
    return capped(toText(a) + toText(b));
  }
  const left = toNumber(a);
  const right = toNumber(b);
  if (left === null || right === null) return undefined;
  switch (op) {
    case "+":
      return finite(left + right);
    case "-":
      return finite(left - right);
    case "*":
      return finite(left * right);
    case "/":
      return finite(left / right);
    case "%":
      return finite(left % right);
  }
}

function binary(expr: Extract<FloeExpr, { kind: "binary" }>, run: Run): FloeData | undefined {
  const left = walk(expr.left, run);
  if (expr.op === "&&") return truthy(left) ? walk(expr.right, run) : left;
  if (expr.op === "||") return truthy(left) ? left : walk(expr.right, run);
  if (expr.op === "??") return left ?? walk(expr.right, run);
  const right = walk(expr.right, run);
  switch (expr.op) {
    case "==":
      return (left ?? null) === (right ?? null);
    case "!=":
      return (left ?? null) !== (right ?? null);
    case "<":
    case "<=":
    case ">":
    case ">=": {
      const found = order(left, right);
      if (found === undefined) return false;
      if (expr.op === "<") return found < 0;
      if (expr.op === "<=") return found <= 0;
      return expr.op === ">" ? found > 0 : found >= 0;
    }
    default:
      return arithmetic(expr.op, left, right);
  }
}

/** An own entry of a list or an object, a text's character, or `length`. Never an inherited one. */
function member(object: FloeData | undefined, key: FloeData | undefined): FloeData | undefined {
  if (object === undefined || object === null || key === undefined || key === null)
    return undefined;
  if (typeof object === "string" || Array.isArray(object)) {
    const list = object as string | readonly FloeData[];
    if (key === "length") return list.length;
    const index = toNumber(key);
    return index !== null && Number.isInteger(index) && index >= 0 ? list[index] : undefined;
  }
  if (typeof object !== "object") return undefined;
  const name = String(key);
  return Object.hasOwn(object, name)
    ? (object as { readonly [key: string]: FloeData })[name]
    : undefined;
}

function walk(expr: FloeExpr, run: Run): FloeData | undefined {
  charge(run, 1);
  switch (expr.kind) {
    case "literal":
      return expr.value;
    case "name": {
      const value = run.scope.get(expr.name);
      if (value === undefined && !run.scope.has(expr.name)) run.unknown ??= expr.name;
      chargeValue(run, value);
      return value;
    }
    case "array":
      return expr.items.map((item) => walk(item, run) ?? null);
    case "object":
      return Object.fromEntries(
        expr.entries.map(([key, value]) => [key, walk(value, run) ?? null] as const),
      );
    case "template":
      return capped(
        expr.parts
          .map((part) => (typeof part === "string" ? part : toText(walk(part, run))))
          .join(""),
      );
    case "member":
      return member(walk(expr.object, run), walk(expr.key, run));
    case "unary": {
      const value = walk(expr.operand, run);
      if (expr.op === "!") return !truthy(value);
      const n = toNumber(value);
      return n === null ? undefined : expr.op === "-" ? -n : n;
    }
    case "binary":
      return binary(expr, run);
    case "conditional":
      return walk(truthy(walk(expr.test, run)) ? expr.then : expr.else, run);
    case "call": {
      const args = expr.args.map((arg) => walk(arg, run) ?? null);
      const result = floeFunction(expr.name)?.(args);
      if (typeof result === "string") return capped(result);
      if (typeof result === "number") return finite(result);
      return result ?? undefined;
    }
  }
}

export function evaluate(expr: FloeExpr, scope: FloeScope): Evaluated {
  const run: Run = { scope, steps: 0, unknown: undefined };
  try {
    const value = walk(expr, run);
    if (run.unknown === undefined || !scope.done) return { value };
    return {
      value,
      problem: {
        code: "unknown-name",
        message: `\`${run.unknown}\` has no value; declare it with <State ${run.unknown}={…} /> or bind a control to it`,
      },
    };
  } catch (error) {
    if (!(error instanceof TooLarge)) throw error;
    return {
      value: undefined,
      problem: { code: "too-large", message: "the expression takes too much work" },
    };
  }
}
