#!/usr/bin/env node
/**
 * Thin CLI entrypoint for `penguin-gen-ifaces`.
 *
 * Inside the monorepo checkout (`src/gen-ifaces/cli.ts` present), runs the TypeScript
 * sources directly via `tsx` so clean checkouts and source edits never require a prior
 * core build. In published npm installs (`src/` is omitted by `files`), runs the
 * bundled `dist/gen-ifaces/cli.js` directly with zero extra runtime dependencies.
 */
import fs from "node:fs";

const srcEntry = new URL("../src/gen-ifaces/cli.ts", import.meta.url);
const distEntry = new URL("../dist/gen-ifaces/cli.js", import.meta.url);

if (fs.existsSync(srcEntry)) {
  const { register } = await import("tsx/esm/api");
  register();
  await import(srcEntry.href);
} else {
  await import(distEntry.href);
}
