import { describe, expect, it } from "vitest";
import { evaluate, parseExpression, parseFloe, scopeOf, type FloeData } from "../src/index.js";

function run(text: string, state: Record<string, FloeData> = {}): FloeData | undefined {
  const parsed = parseExpression(text);
  if ("error" in parsed) throw new Error(parsed.error);
  return evaluate(parsed.expr, scopeOf(parseFloe(""), state)).value;
}

function refused(text: string): string {
  const parsed = parseExpression(text);
  return "error" in parsed ? parsed.error : "";
}

describe("what an expression can say", () => {
  it.each<[string, FloeData]>([
    ["1 + 2 * 3", 7],
    ["(1 + 2) * -3", -9],
    ["10 - 4 - 3", 3],
    ["2 ** 10", 1024],
    ["7 % 4", 3],
    ["nights > 2 ? 'long' : 'short'", "long"],
    ["nights >= 3 && rate < 200", true],
    ["!nights || rate === 180", true],
    ["missing ?? 'none'", "none"],
    ["`${nights} nights, ${format(nights * rate, 'usd')}`", "3 nights, $540"],
    ["plan.stops[1].name", "Hangzhou"],
    ["plan.stops.length", 2],
    ["{a: 1, 'b c': [2, 3,],}", { a: 1, "b c": [2, 3] }],
    ["round(10 / 3, 2)", 3.33],
    ["round(1.005, 2)", 1.01],
    ["max(1, 5, 3) + min([4, 2])", 7],
    ["sum([1, 2, 3]) / count([1, 2, 3])", 2],
    ["Math.round(2.5)", 3],
    ["(10 / 3).toFixed(1)", "3.3"],
    ["['a', 'b'].includes('b')", true],
  ])("%s", (text, value) => {
    expect(
      run(text, {
        nights: 3,
        rate: 180,
        plan: { stops: [{ name: "Suzhou" }, { name: "Hangzhou" }] },
      }),
    ).toEqual(value);
  });

  it("counts a switch as one or nothing, and typed digits as a number", () => {
    expect(run("total + breakfast * 20", { total: 100, breakfast: true })).toBe(120);
    expect(run("guests * 2", { guests: "3" })).toBe(6);
  });

  it("has no value where the arithmetic has none", () => {
    expect(run("1 / 0")).toBeUndefined();
    expect(run("missing * 2")).toBeUndefined();
    expect(run("'three' * 2")).toBeUndefined();
  });
});

describe("what an expression cannot do", () => {
  it.each([
    "x = 1",
    "() => 1",
    "items.map(i => i * 2)",
    "function f() {}",
    "[...list]",
    "fetch('/x')",
    "eval('1')",
    "new Date()",
    "a; b",
    "'x'.constructor('return 1')()",
    "[].constructor",
    "{__proto__: {a: 1}}",
    "x.__proto__",
    "<Badge>hi</Badge>",
  ])("%s is refused with a reason", (text) => {
    expect(refused(text)).not.toBe("");
  });

  it.each([
    "x['constructor']",
    "x['__proto__']",
    "x['toString']",
    "'text'['constructor']",
    "[1]['push']",
    "globalThis",
    "window",
    "process.env",
    "this",
  ])("%s reaches nothing", (text) => {
    expect(run(text, { x: {} })).toBeUndefined();
  });

  it("gives up on work without a bound instead of doing it", () => {
    const deep = "(".repeat(5000) + "1" + ")".repeat(5000);
    expect(refused(deep)).not.toBe("");
    expect(refused(Array(5000).fill("1").join("+"))).not.toBe("");
    expect(refused("-".repeat(5000) + "1")).not.toBe("");
    expect(refused("a" + ".b".repeat(5000))).not.toBe("");
    // Each name doubles the one before: 2^40 entries if they were copied out.
    const tags = Array.from({ length: 40 }, (_, i) => `<State s${i + 1}={[s${i}, s${i}]} />`);
    const scope = scopeOf(parseFloe(`<State s0="x" />\n${tags.join("\n")}`));
    expect(JSON.stringify(scope.get("s40") ?? null).length).toBeLessThan(1_000_000);
    const texts = Array.from({ length: 40 }, (_, i) => `<State t${i + 1}={t${i} + t${i}} />`);
    expect(
      scopeOf(parseFloe(`<State t0="xxxx" />\n${texts.join("\n")}`)).get("t40"),
    ).toBeUndefined();
  });
});
