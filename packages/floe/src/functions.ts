/**
 * The fixed functions an expression can call, and the few JavaScript spellings that mean one of
 * them. A model writes `Math.round(x)` and `x.toFixed(2)` out of habit; both parse to a plain
 * call here, so the evaluator knows one form only and no value ever has a method.
 */
import { formatValue, plainNumber } from "./format.js";
import type { FloeData } from "./types.js";

type Fn = (args: readonly FloeData[]) => FloeData;

export function toNumber(value: FloeData | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** A value as text in a sentence: no grouping, so a year stays a year. */
export function toText(value: FloeData | undefined): string {
  if (value === undefined || value === null) return "–";
  if (typeof value === "number") return plainNumber(value);
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return value.map((item) => toText(item as FloeData)).join(", ");
  return JSON.stringify(value);
}

/** The numbers of `max(a, b)` or `max(list)`; anything that is not a number is left out. */
function numbers(args: readonly FloeData[]): number[] {
  return args
    .flatMap((arg) => (Array.isArray(arg) ? (arg as readonly FloeData[]) : [arg]))
    .map(toNumber)
    .filter((n): n is number => n !== null);
}

const one =
  (fn: (n: number) => number): Fn =>
  ([value]) => {
    const n = toNumber(value);
    return n === null ? null : fn(n);
  };

function rounded(value: FloeData | undefined, digits: FloeData | undefined): number | null {
  const n = toNumber(value);
  if (n === null) return null;
  const places = Math.min(10, Math.max(0, Math.trunc(toNumber(digits) ?? 0)));
  // Scaling by exponent text keeps 1.005 at 1.01, where 1.005 * 100 is 100.49999999999999.
  const scaled = Math.round(Number(`${Math.abs(n)}e${places}`));
  const result = Number.isFinite(scaled) ? Number(`${scaled}e-${places}`) : Math.abs(n);
  return n < 0 ? -result : result;
}

const FUNCTIONS: ReadonlyMap<string, Fn> = new Map<string, Fn>([
  ["round", ([value, digits]) => rounded(value, digits)],
  ["floor", one(Math.floor)],
  ["ceil", one(Math.ceil)],
  ["abs", one(Math.abs)],
  ["sqrt", one(Math.sqrt)],
  [
    "pow",
    ([base, exponent]) => {
      const a = toNumber(base);
      const b = toNumber(exponent);
      return a === null || b === null ? null : a ** b;
    },
  ],
  ["min", (args) => least(numbers(args), (a, b) => a < b)],
  ["max", (args) => least(numbers(args), (a, b) => a > b)],
  ["sum", (args) => numbers(args).reduce((total, n) => total + n, 0)],
  [
    "avg",
    (args) => {
      const list = numbers(args);
      return list.length === 0 ? null : list.reduce((total, n) => total + n, 0) / list.length;
    },
  ],
  ["count", ([value]) => (Array.isArray(value) || typeof value === "string" ? value.length : null)],
  [
    "format",
    ([value, format]) =>
      typeof value === "number" || typeof value === "string"
        ? formatValue(value, typeof format === "string" ? format : "number")
        : toText(value),
  ],
  [
    "fixed",
    ([value, digits]) => {
      const n = rounded(value, digits);
      const places = Math.min(10, Math.max(0, Math.trunc(toNumber(digits) ?? 0)));
      return n === null ? null : n.toFixed(places);
    },
  ],
  [
    "join",
    ([list, separator]) =>
      Array.isArray(list)
        ? list
            .map((item) => toText(item as FloeData))
            .join(typeof separator === "string" ? separator : ", ")
        : toText(list),
  ],
  [
    "includes",
    ([list, item]) => {
      if (typeof list === "string") return list.includes(toText(item));
      return Array.isArray(list) && list.some((each) => each === item);
    },
  ],
]);

function least(list: readonly number[], before: (a: number, b: number) => boolean): number | null {
  let found: number | null = null;
  for (const n of list) if (found === null || before(n, found)) found = n;
  return found;
}

export function floeFunction(name: string): Fn | undefined {
  return FUNCTIONS.get(name);
}

export function functionNames(): string[] {
  return [...FUNCTIONS.keys()];
}

/** `Math.<name>(…)`, as the function it means. */
const MATH = new Set(["round", "floor", "ceil", "abs", "sqrt", "pow", "min", "max"]);

/** `<value>.<name>(…)`, as the function it means; the value becomes the first argument. */
const METHODS: ReadonlyMap<string, string> = new Map([
  ["toFixed", "fixed"],
  ["toLocaleString", "format"],
  ["join", "join"],
  ["includes", "includes"],
]);

export function mathFunction(name: string): string | undefined {
  return MATH.has(name) ? name : undefined;
}

export function methodFunction(name: string): string | undefined {
  return METHODS.get(name);
}
