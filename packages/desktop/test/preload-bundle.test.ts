/**
 * What the main window's preload may import. It runs sandboxed, where `require` knows Electron's
 * renderer modules and nothing else: one Node module anywhere in what it imports stops the whole
 * preload, and the page is left without its window bridge.
 *
 * - Given the preload and every module of ours it reaches, the only package they import is
 *   `electron`. Type-only imports are erased, so they do not count.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

/** The packages the module at `file` reaches at run time, each with the module that imports it. */
function packagesReached(file: string, seen = new Set<string>()): string[] {
  if (seen.has(file)) return [];
  seen.add(file);
  const text = fs.readFileSync(file, "utf8");
  const reached: string[] = [];
  for (const [, specifier] of text.matchAll(
    /^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?"([^"]+)"/gm,
  )) {
    if (specifier!.startsWith(".")) {
      const next = path.resolve(path.dirname(file), specifier!.replace(/\.js$/, ".ts"));
      reached.push(...packagesReached(next, seen));
    } else {
      reached.push(`${specifier} (${path.basename(file)})`);
    }
  }
  return reached;
}

it("the preload reaches no module a sandboxed preload cannot load", () => {
  expect(packagesReached(path.join(SRC, "preload.ts"))).toEqual(["electron (preload.ts)"]);
});
