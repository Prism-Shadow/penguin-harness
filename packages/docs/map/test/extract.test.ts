import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ExtractedData } from "../../references/src/types";
import { FactResolver } from "../src/extract/facts";
import { importsOf, layersOf } from "../src/extract/workspaces";
import type { FactRef } from "../src/types";

describe("reading a value from the code", () => {
  let repo: string;
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-"));
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };
  const resolver = () =>
    new FactResolver({
      repo,
      data: { httpContribs: [] } as unknown as ExtractedData,
      workspaces: [],
      counts: { libraries: 3 } as never,
      nodes: [],
    });
  const read = (from: string, text?: FactRef["text"]) =>
    resolver().fact({ label: { zh: "值", en: "Value" }, from, text });

  it("reads a constant with the line it stands on", () => {
    write("a.ts", "\nexport const LIMIT = 128_000;\n");
    expect(read("value:a.ts#LIMIT")).toMatchObject({
      value: { zh: "128000", en: "128000" },
      path: "a.ts",
      line: 2,
    });
  });

  it("follows arithmetic, a fallback, a schema's default and a relative import", () => {
    write("base.ts", "export const MINUTE = 60 * 1000;\n");
    write(
      "a.ts",
      `import { MINUTE } from "./base.js";
export const WAIT = 5 * MINUTE;
export const PORT = Number.NaN || 7364;
export const schema = { turns: z.number().int().default(20) };
export class Store { static readonly keep = WAIT; }
export function run(limit = 3) {
  if (limit > 9) return { model: { tokens: 1 } };
  return { model: { tokens: WAIT } };
}`,
    );
    expect(
      read("value:a.ts#WAIT", { zh: "{minutes} 分钟", en: "{minutes} minutes" }).value,
    ).toEqual({
      zh: "5 分钟",
      en: "5 minutes",
    });
    expect(read("value:a.ts#PORT").value.en).toBe("7364");
    expect(read("value:a.ts#schema.turns").value.en).toBe("20");
    expect(read("value:a.ts#Store.keep").value.en).toBe("300000");
    expect(read("value:a.ts#run.limit").value.en).toBe("3");
    expect(read("value:a.ts#run.model.tokens").value.en).toBe("300000");
  });

  it("refuses what is not there or cannot be read, and says which key", () => {
    write("a.ts", "export const NOW = Date.now();\n");
    expect(() => read("value:a.ts#GONE")).toThrow("value:a.ts#GONE is not declared there");
    expect(() => read("value:a.ts#NOW")).toThrow("not a constant");
    expect(() => read("value:b.ts#NOW")).toThrow("b.ts does not exist");
  });

  it("refuses wording that leaves the value out", () => {
    write("a.ts", "export const LIMIT = 5;\n");
    expect(() => read("value:a.ts#LIMIT", { zh: "五", en: "five" })).toThrow("without a {}");
  });

  it("finds the line an environment variable is read on", () => {
    write("packages/x/src/a.ts", "// PENGUIN_X\nexport const on = process.env.PENGUIN_X;\n");
    expect(read("env:PENGUIN_X")).toMatchObject({ path: "packages/x/src/a.ts", line: 2 });
  });
});

describe("layers of a dependency graph", () => {
  it("puts each node one above the highest it depends on", () => {
    const { layers, cycles } = layersOf(
      new Map([
        ["top", ["middle", "bottom"]],
        ["middle", ["bottom"]],
        ["bottom", []],
      ]),
    );
    expect(Object.fromEntries(layers)).toEqual({ bottom: 0, middle: 1, top: 2 });
    expect(cycles).toEqual([]);
  });

  it("gives a circle one height and names it", () => {
    const { layers, cycles } = layersOf(
      new Map([
        ["above", ["a"]],
        ["a", ["b"]],
        ["b", ["a", "below"]],
        ["below", []],
      ]),
    );
    expect(Object.fromEntries(layers)).toEqual({ below: 0, a: 1, b: 1, above: 2 });
    expect(cycles).toEqual([["a", "b"]]);
  });
});

describe("what a file imports", () => {
  it("tells code from types", () => {
    const text = `import "side-effect";
import type { A } from "types-only";
import { type B, type C } from "inline-types";
import { type D, e } from "mixed";
export { f } from "re-exported";
const lazy = () => import("lazy");
type G = import("type-position").G;`;
    expect(Object.fromEntries(importsOf(text))).toEqual({
      "side-effect": true,
      "types-only": false,
      "inline-types": false,
      mixed: true,
      "re-exported": true,
      lazy: true,
    });
  });
});
