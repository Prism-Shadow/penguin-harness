/**
 * What an app window's preload may import. It runs sandboxed, where `require` knows Electron's
 * renderer modules and nothing else: one Node module anywhere in what it imports stops the whole
 * preload, and the page is left without its window bridge.
 *
 * - Given the preload and every module of ours it reaches, the only package they load is
 *   `electron`, whichever way they load it: an import, a re-export, `import()` or `require()`.
 *   Type-only imports are erased, so they do not count.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

/** Every module `source` still loads once its types are erased, in any of the ways it could. */
function modulesLoaded(source: string): string[] {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
  });
  return ts.preProcessFile(outputText, true, true).importedFiles.map(({ fileName }) => fileName);
}

/** The packages the module at `file` reaches at run time, each with the module that loads it. */
function packagesReached(file: string, seen = new Set<string>()): string[] {
  if (seen.has(file)) return [];
  seen.add(file);
  return modulesLoaded(fs.readFileSync(file, "utf8")).flatMap((specifier) =>
    specifier.startsWith(".")
      ? packagesReached(path.resolve(path.dirname(file), specifier.replace(/\.js$/, ".ts")), seen)
      : [`${specifier} (${path.basename(file)})`],
  );
}

describe("the sandboxed preload", () => {
  it("reaches no module it cannot load", () => {
    expect(packagesReached(path.join(SRC, "preload.ts"))).toEqual(["electron (preload.ts)"]);
  });

  it.each([
    [`import fs from "node:fs"; fs.read;`, ["node:fs"]],
    [`import {\n  read,\n} from "node:fs";\nread();`, ["node:fs"]],
    [`import "node:fs";`, ["node:fs"]],
    [`export * from "node:fs";`, ["node:fs"]],
    [`const fs = await import("node:fs");`, ["node:fs"]],
    [`const fs = require("node:fs");`, ["node:fs"]],
    [`import type { Stats } from "node:fs";`, []],
    [`import { type Stats } from "node:fs"; let s: Stats;`, []],
  ])("is read whichever way a module is loaded: %s", (source, loaded) => {
    expect(modulesLoaded(source)).toEqual(loaded);
  });
});
