#!/usr/bin/env node
/**
 * Unified CLI entrypoint for `pec` (`pec build` / `pec docs`).
 *
 * Inside the monorepo checkout (`src/pec/cli.ts` present), runs the TypeScript sources
 * directly via `tsx` so clean checkouts and source edits never require a prior core build.
 * In published npm installs (`src/` is omitted by `files`), runs the bundled
 * `dist/pec/cli.js` directly with zero extra runtime dependencies.
 */
import fs from "node:fs";

const srcEntry = new URL("../src/pec/cli.ts", import.meta.url);
const distEntry = new URL("../dist/pec/cli.js", import.meta.url);

if (fs.existsSync(srcEntry)) {
  const { register } = await import("tsx/esm/api");
  register();
  await import(srcEntry.href);
} else {
  await import(distEntry.href);
}
