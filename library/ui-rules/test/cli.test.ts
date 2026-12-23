import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { main } from "../src/cli.js";
import { NothingScanned } from "../src/index.js";

let folder: string;
let lines: string[];
const run = (...args: string[]) => main(args, (line) => lines.push(line));

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "ui-rules-"));
  lines = [];
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("scans a folder as a standalone page and fails while a problem is left", () => {
  writeFileSync(join(folder, "index.html"), '<img src="a.png">');
  expect(run(folder)).toBe(1);
  expect(lines.join("\n")).toContain("[image-alt]");
  writeFileSync(join(folder, "index.html"), '<img src="a.png" alt="A map">');
  expect(run(folder)).toBe(0);
});

it("fixes in place what needs no judgement", () => {
  const file = join(folder, "style.css");
  writeFileSync(file, ".a { font-size: 13px }");
  expect(run(folder, "--surface", "app-plain", "--fix")).toBe(0);
  expect(readFileSync(file, "utf8")).toBe(".a { font-size: 0.8125rem }");
});

it("says which files it left out", () => {
  writeFileSync(join(folder, "index.html"), "<p>Hello</p>");
  writeFileSync(join(folder, "d3.umd.js"), "var a = 1;");
  expect(run(folder)).toBe(0);
  expect(lines.join("\n")).toMatch(/Not read, a library: .*d3\.umd\.js/);
});

it("says that an exception names no rule", () => {
  writeFileSync(join(folder, "index.html"), "<!-- ui-allow: it is fine --><p>Hello</p>");
  expect(run(folder)).toBe(0);
  expect(lines.join("\n")).toMatch(/Not needed: .*index\.html:1 ui-allow that names no rule/);
});

it("prints the rules of a surface", () => {
  expect(run("--rules", "--surface", "app-tsx")).toBe(0);
  expect(lines[0]).toContain("**fixed-color**");
});

it("refuses an empty folder, an unknown option and an unknown surface", () => {
  expect(() => run(folder)).toThrow(NothingScanned);
  expect(() => run(folder, "--fixx")).toThrow(/--fixx/);
  expect(() => run(folder, "--surface", "phone")).toThrow(/phone/);
});
