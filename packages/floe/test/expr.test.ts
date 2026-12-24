import { describe, expect, it } from "vitest";
import { createScope, evaluate, parseFloe, type FloeScope, type FloeValue } from "../src/index.js";
import { parseExpr } from "../src/expr.js";

const scopeOf = (values: Record<string, FloeValue>): FloeScope => ({
  get: (name) => (Object.hasOwn(values, name) ? values[name] : undefined),
});

const run = (source: string, values: Record<string, FloeValue> = {}): FloeValue => {
  const parsed = parseExpr(source);
  if (!("expr" in parsed)) throw new Error("error" in parsed ? parsed.error : "unfinished");
  return evaluate(parsed.expr, scopeOf(values)).value;
};

const refused = (source: string): string => {
  const parsed = parseExpr(source);
  return "error" in parsed ? parsed.error : "";
};

describe("computing", () => {
  it.each<[string, FloeValue]>([
    ["1 + 2 * 3", 7],
    ["(1 + 2) * 3", 9],
    ["2 ** 3 ** 2", 512],
    ["-2 + 5 % 3", 0],
    ["10 / 4", 2.5],
    ["1 < 2 && 'yes' || 'no'", "yes"],
    ["nights > 2 ? 'long' : nights == 1 ? 'one' : 'short'", "long"],
    ["'a' + nights", "a3"],
    ["`${nights} nights`", "3 nights"],
    ["plans[1].price", 20],
    ["plans.length", 2],
    ["{a: 1, 'b': [true, null,],}", { a: 1, b: [true, null] }],
    ["max(3, nights, [9, 1])", 9],
    ["Math.round(2.5) + Math.max(1, 2)", 5],
    ["round(1.005, 2)", 1.01],
    ["(12.5).toFixed(2)", "12.50"],
    ["sum(plans.map(p => p.price))", 30],
    ["filter(range(1, 6), (n, i) => n % 2 == 0)", [2, 4, 6]],
    ["range(3)", [0, 1, 2]],
    ["missing ?? 4", 4],
  ])("%s", (source, value) => {
    expect(
      run(source, { nights: 3, plans: [{ price: 10 }, { price: 20 }], missing: null }),
    ).toEqual(value);
  });

  it("takes a number the reader typed as a number", () => {
    expect(run("people * 12 + 1", { people: "4" })).toBe(49);
    expect(run("people + 1", { people: "4" })).toBe(5);
    expect(run("people == 4", { people: "4" })).toBe(true);
  });

  it("keeps an unknown figure unknown", () => {
    expect(run("price * 3", { price: null })).toBeNull();
    expect(run("1 / 0")).toBeNull();
  });
});

describe("what an expression cannot do", () => {
  it("reaches nothing but the values it is given", () => {
    const tries = [
      "constructor",
      "globalThis",
      "process",
      "window",
      "'a'.constructor",
      "[].constructor",
      "list.__proto__",
      "row.constructor",
      "row['__proto__']",
      "row.toString",
      "list['constructor']['constructor']",
      "({}).valueOf",
    ];
    for (const source of tries) {
      const parsed = parseExpr(source);
      if (!("expr" in parsed)) continue;
      expect(evaluate(parsed.expr, scopeOf({ list: [1], row: { a: 1 } })).value).toBeNull();
    }
  });

  it("calls nothing but its own functions", () => {
    for (const source of [
      "eval('1')",
      "Function('return 1')()",
      "constructor('x')",
      "toString()",
      "hasOwnProperty('a')",
      "row.constructor('x')",
      "'a'.repeat(1e9)",
      "fetch('https://example.com')",
      "a = 1",
      "() => 1",
      "function () {}",
      "new Date()",
      "import('fs')",
      "x => x",
    ]) {
      expect(refused(source), source).not.toBe("");
    }
  });

  it("keeps a key named like a prototype an ordinary key", () => {
    const value = run("{__proto__: {polluted: 1}, constructor: 2}") as Record<string, FloeValue>;
    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect(value.constructor).toBe(2);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("stops work that would not end soon", () => {
    const parsed = parseExpr(
      "map(range(1000), a => map(range(1000), b => map(range(1000), c => a * b * c)))",
    );
    if (!("expr" in parsed)) throw new Error("not parsed");
    const from = performance.now();
    const { value, problem } = evaluate(parsed.expr, scopeOf({}));
    expect(value).toBeNull();
    expect(problem?.code).toBe("too_much_work");
    expect(performance.now() - from).toBeLessThan(500);
  });

  it("cannot grow a text without end", () => {
    const doubling = Array.from({ length: 40 }, (_, i) => `a${i + 1}={a${i} + a${i}}`).join(" ");
    const doc = parseFloe(`<State a0="xxxxxxxxxxxxxxxx" ${doubling} />`);
    const value = createScope(doc).get("a40");
    expect(typeof value === "string" ? value.length : 0).toBeLessThanOrEqual(10_000);
  });

  it("refuses nesting that would exhaust the stack", () => {
    for (const source of [
      "[".repeat(20_000),
      `${"(".repeat(20_000)}1${")".repeat(20_000)}`,
      `${"-".repeat(20_000)}1`,
      `${"!".repeat(20_000)}1`,
      "`${".repeat(20_000),
    ]) {
      expect(refused(source)).not.toBe("");
      expect(() => parseFloe(`<Card>{${source}}</Card>`)).not.toThrow();
      expect(() => parseFloe(`<Stat value={${source}} />`)).not.toThrow();
    }
  });
});

describe("state", () => {
  const doc = parseFloe(
    '<State nights={3} total={nights * price} price={180} a={b} b={a} />\n<Slider label="Guests" bind="guests" min={1} max={9} />',
  );

  it("starts at what the reply says and follows what the reader changes", () => {
    expect(createScope(doc).get("total")).toBe(540);
    expect(createScope(doc, { nights: 5 }).get("total")).toBe(900);
  });

  it("declares a control's name by itself", () => {
    expect(createScope(doc).get("guests")).toBe(1);
  });

  it("does not let a change replace a computed value", () => {
    expect(createScope(doc, { total: 1 }).get("total")).toBe(540);
  });

  it("gives names that are computed from each other no value", () => {
    expect(createScope(doc).get("a")).toBeNull();
  });
});
