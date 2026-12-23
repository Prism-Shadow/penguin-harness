/**
 * Declaration files parsed once per process (src/declaration-files.ts), on programs over a temp
 * folder holding one declaration and one source that uses it.
 *
 * - Given two programs under the same settings, the second is handed the declaration the first
 *   parsed, and checks the same as a program that parsed it afresh.
 * - Given a declaration written a moment ago, every program parses it afresh: a second write in
 *   the same clock tick could leave its times as they were.
 * - Given the declaration rewritten on disk between two programs, the second checks against what
 *   the file says now: an error the old declaration caused is gone, and one the new one causes
 *   is reported.
 * - Given programs under settings that change how a file is read, none of them shares a tree.
 * - Given two compilers of the same version in one process, each checks the same files as it would
 *   alone, and neither is handed a tree the other parsed.
 * - A program's own sources are always read afresh: an edit to one is checked at once.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keepDeclarationFiles } from "../src/declaration-files.js";

let dir: string;
const decl = () => path.join(dir, "values.d.ts");
const source = () => path.join(dir, "main.ts");

const OPTIONS: ts.CompilerOptions = {
  strict: true,
  noEmit: true,
  types: [],
  target: ts.ScriptTarget.ES2022,
  lib: ["lib.es2022.d.ts"],
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
};

/** A program over the folder's two files, through a host that keeps declarations. */
function program(options: ts.CompilerOptions = OPTIONS, compiler: typeof ts = ts) {
  const host = compiler.createCompilerHost(options);
  keepDeclarationFiles(compiler, host, options);
  return compiler.createProgram([source(), decl()], options, host);
}

/** The installed compiler evaluated once more, as a push's copy of the same version is. */
function anotherCompiler(): typeof ts {
  const require = createRequire(import.meta.url);
  delete require.cache[require.resolve("typescript")];
  return require("typescript") as typeof ts;
}

/** The program's diagnostics, as their codes. */
const codes = (p: ts.Program) => ts.getPreEmitDiagnostics(p).map((d) => d.code);

/** Dates a file an hour back: settled, as a declaration that ships with the server is. */
const settle = (file: string) => {
  const hourAgo = new Date(Date.now() - 3_600_000);
  fs.utimesSync(file, hourAgo, hourAgo);
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-declarations-"));
  fs.writeFileSync(decl(), "declare const count: number;\n");
  fs.writeFileSync(source(), "export const doubled: number = count * 2;\n");
  settle(decl());
  settle(source());
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("declaration files kept between programs", () => {
  it("hands the next program the declaration the last one parsed, and it checks the same", () => {
    const first = program();
    const second = program();
    expect(second.getSourceFile(decl())).toBe(first.getSourceFile(decl()));
    expect(codes(second)).toEqual([]);
    expect(codes(second)).toEqual(codes(first));
  });

  it("parses a declaration written a moment ago afresh for every program", () => {
    fs.writeFileSync(decl(), "declare const count: number;\n");
    const first = program();
    const second = program();
    expect(second.getSourceFile(decl())).not.toBe(first.getSourceFile(decl()));
    expect(codes(second)).toEqual([]);
  });

  it("checks against a declaration rewritten on disk since the last program", () => {
    const before = program();
    expect(codes(before)).toEqual([]);

    fs.writeFileSync(decl(), "declare const count: string;\n");
    const after = program();
    expect(after.getSourceFile(decl())).not.toBe(before.getSourceFile(decl()));
    // `count * 2` on a string, and a string where a number was declared.
    expect(codes(after).length).toBeGreaterThan(0);

    fs.writeFileSync(decl(), "declare const count: number;\n");
    expect(codes(program())).toEqual([]);
  });

  it("shares no tree between settings that read a file differently", () => {
    const es2022 = program();
    const jsx = program({ ...OPTIONS, jsx: ts.JsxEmit.ReactJSX });
    const es5 = program({ ...OPTIONS, target: ts.ScriptTarget.ES5 });
    expect(jsx.getSourceFile(decl())).not.toBe(es2022.getSourceFile(decl()));
    expect(es5.getSourceFile(decl())).not.toBe(es2022.getSourceFile(decl()));
  });

  it("shares no tree between two compilers of the same version", () => {
    fs.writeFileSync(
      source(),
      `const names: string[] = [String(count)];
       export const lengths = new Map(names.map((name) => [name, name.length * count]));
       export const wrong: string = lengths.get("a");\n`,
    );
    const other = anotherCompiler();
    expect(other.version).toBe(ts.version);
    expect(other).not.toBe(ts);

    const first = program();
    expect(codes(first)).toEqual([2322]);
    const second = program(OPTIONS, other);
    expect(other.getPreEmitDiagnostics(second).map((d) => d.code)).toEqual([2322]);
    expect(second.getSourceFile(decl())).not.toBe(first.getSourceFile(decl()));
  });

  it("reads a program's own source afresh every time", () => {
    const first = program();
    fs.writeFileSync(source(), 'export const doubled: number = "two";\n');
    const second = program();
    expect(second.getSourceFile(source())).not.toBe(first.getSourceFile(source()));
    expect(codes(second)).toEqual([2322]);
  });
});
