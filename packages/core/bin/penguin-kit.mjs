#!/usr/bin/env node
/**
 * Unified CLI entrypoint for `penguin-kit` (alias: `pek`) — `build` & `docs`.
 *
 * Inside the monorepo checkout (`src/penguin-kit/cli.ts` present), runs the TypeScript sources
 * directly via `tsx` so clean checkouts and source edits never require a prior core build.
 * In published npm installs (`src/` is omitted by `files`), runs the bundled
 * `dist/penguin-kit/cli.js` directly with zero extra runtime dependencies.
 */
import fs from "node:fs";

const srcEntry = new URL("../src/penguin-kit/cli.ts", import.meta.url);
const distEntry = new URL("../dist/penguin-kit/cli.js", import.meta.url);

if (fs.existsSync(srcEntry)) {
  const { register } = await import("tsx/esm/api");
  register();
  await import(srcEntry.href);
} else {
  await import(distEntry.href);
}
