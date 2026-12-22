#!/usr/bin/env node
// Unified Penguin build/docs CLI (`penguin-kit` / `pek`): core's `penguin-kit` bin, reading the
// types of this workspace's packages from their sources (scripts/lib/workspace-types.mjs), so a
// table or a page of docs needs no package built first and never says what an old build said.
import { createRequire } from "node:module";
import path from "node:path";
import { readTypesFromSources } from "./lib/workspace-types.mjs";

// The compilers the CLI may load: the invoking package's own, or else the repository's.
for (const from of [path.join(process.cwd(), "package.json"), import.meta.url]) {
  readTypesFromSources(createRequire(from)("typescript"));
}
await import("../packages/core/bin/penguin-kit.mjs");
