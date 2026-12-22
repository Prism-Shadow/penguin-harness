/**
 * The functions an expression may call: a fixed list, each pure and total. The spellings a model
 * brings from JavaScript (`Math.round(x)`, `x.toFixed(2)`, `list.map(x => …)`) are other names of
 * the same ones.
 */
import { formatFigure } from "./format.js";
import type { FloeExpr, FloeLang, FloeValue } from "./types.js";

/** Longest list and longest text an expression may produce. */
export const MAX_ITEMS = 1000;
export const MAX_TEXT = 10_000;

/** A number for arithmetic; null for what is not one. Text counts when it is wholly a number. */
export function toNumber(value: FloeValue | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  return null;
}

export function toText(value: FloeValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  // Binary fractions are not what the author computed: 0.1 + 0.2 reads 0.3.
  if (typeof value === "number") return String(Number(value.toPrecision(12)));
  if (typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((item) => toText(item)).join(", ");
  return "";
}

/** The numbers among the arguments, a list argument counting as its items. */
function numbers(args: readonly FloeValue[]): number[] {
  return args
    .flatMap((arg) => (Array.isArray(arg) ? (arg as readonly FloeValue[]) : [arg]))
    .map(toNumber)
    .filter((number) => number !== null);
}

const list = (value: FloeValue | undefined): readonly FloeValue[] =>
  Array.isArray(value) ? (value as readonly FloeValue[]) : [];

const math =
  (run: (x: number) => number) =>
  (args: readonly FloeValue[]): FloeValue => {
    const x = toNumber(args[0]);
    return x === null ? null : run(x);
  };

/** Rounds half away from zero in decimal, so 1.005 to 2 digits is 1.01. */
function round(value: number, digits: number): number {
  const places = Math.max(0, Math.min(12, Math.trunc(digits)));
  const shifted = Number(`${Math.abs(value)}e${places}`);
  if (!Number.isFinite(shifted)) return value;
  return Math.sign(value) * Number(`${Math.round(Number(shifted.toPrecision(15)))}e-${places}`);
}

interface FloeFunction {
  args: [min: number, max: number];
  run(args: readonly FloeValue[], lang: FloeLang): FloeValue;
}

const many: [number, number] = [1, 64];

export const FUNCTIONS: ReadonlyMap<string, FloeFunction> = new Map<string, FloeFunction>([
  [
    "min",
    {
      args: many,
      run: (args) =>
        numbers(args).reduce<number | null>((a, b) => (a === null || b < a ? b : a), null),
    },
  ],
  [
    "max",
    {
      args: many,
      run: (args) =>
        numbers(args).reduce<number | null>((a, b) => (a === null || b > a ? b : a), null),
    },
  ],
  ["sum", { args: many, run: (args) => numbers(args).reduce((a, b) => a + b, 0) }],
  [
    "avg",
    {
      args: many,
      run: (args) => {
        const n = numbers(args);
        return n.length === 0 ? null : n.reduce((a, b) => a + b, 0) / n.length;
      },
    },
  ],
  [
    "round",
    {
      args: [1, 2],
      run: ([value, digits]) => {
        const x = toNumber(value);
        return x === null ? null : round(x, toNumber(digits) ?? 0);
      },
    },
  ],
  ["floor", { args: [1, 1], run: math(Math.floor) }],
  ["ceil", { args: [1, 1], run: math(Math.ceil) }],
  ["abs", { args: [1, 1], run: math(Math.abs) }],
  ["sign", { args: [1, 1], run: math(Math.sign) }],
  ["sqrt", { args: [1, 1], run: math(Math.sqrt) }],
  ["exp", { args: [1, 1], run: math(Math.exp) }],
  ["log", { args: [1, 1], run: math(Math.log) }],
  ["log10", { args: [1, 1], run: math(Math.log10) }],
  ["log2", { args: [1, 1], run: math(Math.log2) }],
  ["sin", { args: [1, 1], run: math(Math.sin) }],
  ["cos", { args: [1, 1], run: math(Math.cos) }],
  ["tan", { args: [1, 1], run: math(Math.tan) }],
  [
    "pow",
    {
      args: [2, 2],
      run: ([a, b]) => {
        const x = toNumber(a);
        const y = toNumber(b);
        return x === null || y === null ? null : x ** y;
      },
    },
  ],
  [
    "length",
    {
      args: [1, 1],
      run: ([value]) => (typeof value === "string" ? value.length : list(value).length),
    },
  ],
  ["number", { args: [1, 2], run: ([value]) => toNumber(value) }],
  ["text", { args: [1, 1], run: ([value]) => toText(value) }],
  [
    "format",
    {
      args: [1, 3],
      run: ([value, format, digits], lang) =>
        formatFigure(
          typeof value === "string" ? value : toNumber(value),
          {
            ...(typeof format === "string" ? { format } : {}),
            ...(typeof digits === "number" ? { digits } : {}),
          },
          lang,
        ),
    },
  ],
  [
    "fixed",
    {
      args: [1, 2],
      run: ([value, digits]) => {
        const x = toNumber(value);
        const places = Math.max(0, Math.min(12, Math.trunc(toNumber(digits) ?? 0)));
        return x === null ? null : round(x, places).toFixed(places);
      },
    },
  ],
  ["upper", { args: [1, 1], run: ([value]) => toText(value).toUpperCase() }],
  ["lower", { args: [1, 1], run: ([value]) => toText(value).toLowerCase() }],
  ["trim", { args: [1, 1], run: ([value]) => toText(value).trim() }],
  [
    "join",
    {
      args: [1, 2],
      run: ([value, separator]) =>
        list(value)
          .map(toText)
          .join(separator === undefined ? ", " : toText(separator)),
    },
  ],
  [
    "includes",
    {
      args: [2, 2],
      run: ([value, item]) =>
        typeof value === "string"
          ? value.includes(toText(item))
          : list(value).includes(item ?? null),
    },
  ],
  [
    "slice",
    {
      args: [1, 3],
      run: ([value, from, to]) => {
        const start = toNumber(from) ?? 0;
        const end = toNumber(to) ?? undefined;
        return typeof value === "string" ? value.slice(start, end) : list(value).slice(start, end);
      },
    },
  ],
  [
    "range",
    {
      args: [1, 3],
      // range(5) is 0…4; range(1, 5) is 1…5, both ends included, as people say it.
      run: ([a, b, c]) => {
        const first = b === undefined ? 0 : toNumber(a);
        const last = b === undefined ? (toNumber(a) ?? 0) - 1 : toNumber(b);
        const step = c === undefined ? 1 : toNumber(c);
        if (first === null || last === null || step === null || step === 0) return [];
        const count = Math.min(MAX_ITEMS, Math.floor((last - first) / step + 1e-9) + 1);
        return Array.from({ length: Math.max(0, count) }, (_, i) => first + i * step);
      },
    },
  ],
]);

const ALIASES: Readonly<Record<string, string>> = {
  average: "avg",
  mean: "avg",
  count: "length",
  len: "length",
  ln: "log",
  toFixed: "fixed",
  toUpperCase: "upper",
  toLowerCase: "lower",
  toString: "text",
  String: "text",
  Number: "number",
  parseFloat: "number",
  parseInt: "floor",
};

/** What an expression calls instead of a JavaScript function it does not have. */
const INSTEAD: Readonly<Record<string, string>> = {
  reduce: "use `sum(…)`, `min(…)` or `max(…)`",
  forEach: "write each component out",
  Date: "write the date as text",
  useState: "declare it with `<State name={value} />`",
};

/** A call by its written name, or what to write instead of it. */
export function resolveCall(
  name: string,
  args: readonly FloeExpr[],
  { method }: { method: boolean },
): FloeExpr | string {
  if (method && name === "toLocaleString") {
    return { op: "call", fn: "format", args: args.slice(0, 1) };
  }
  if (name === "map" || name === "filter") {
    if (args.length !== 2 || args[1]!.op !== "each") {
      return `write \`${name}(list, x => value)\``;
    }
    return { op: "call", fn: name, args };
  }
  if (args.some((arg) => arg.op === "each")) {
    return `\`${name}\` does not take a function; only \`map\` and \`filter\` do`;
  }
  const fn = Object.hasOwn(ALIASES, name) ? ALIASES[name]! : name;
  const known = FUNCTIONS.get(fn);
  if (known === undefined) {
    const instead = Object.hasOwn(INSTEAD, name) ? INSTEAD[name] : null;
    return `\`${name}()\` is not available; ${instead ?? `use one of ${[...FUNCTIONS.keys(), "map", "filter"].join(", ")}`}`;
  }
  const [min, max] = known.args;
  if (args.length < min) return `\`${name}()\` needs ${min === 1 ? "a value" : `${min} values`}`;
  // A method may carry arguments of its own that change nothing here (`parseInt(x, 10)`).
  return { op: "call", fn, args: args.slice(0, max) };
}
