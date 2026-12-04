import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

/**
 * Default TypeScript standard libraries required by PenguinHarness's server interface checker
 * and workbench TSX compiler (`library/plugin/src/typescript.ts`).
 */
export const DEFAULT_LIBRARIES = [
  "lib.es2022.d.ts",
  "lib.es2022.full.d.ts",
  "lib.dom.d.ts",
  "lib.dom.iterable.d.ts",
] as const;

export interface TscPayloadEntry {
  rel: string;
  abs: string;
}

/**
 * Returns the minimal runtime files for `typescript` (`package.json`, `lib/typescript.js`, and
 * `lib/lib.*.d.ts`) — omitting `tsserver`, `tsc` CLI, locales, and compiler API declarations.
 */
export function tscPayload(resolveFrom?: string): TscPayloadEntry[] {
  const req = resolveFrom
    ? createRequire(path.resolve(resolveFrom, "package.json"))
    : createRequire(import.meta.url);
  const dir = path.dirname(req.resolve("typescript/package.json"));
  const libDir = path.join(dir, "lib");
  const lib = fs
    .readdirSync(libDir)
    .filter((name) => name === "typescript.js" || /^lib\..*\.d\.ts$/.test(name))
    .sort();
  if (!lib.includes("typescript.js")) {
    throw new Error(`${dir}: missing lib/typescript.js`);
  }
  return ["package.json", ...lib.map((name) => `lib/${name}`)].map((rel) => ({
    rel,
    abs: path.join(dir, rel),
  }));
}
