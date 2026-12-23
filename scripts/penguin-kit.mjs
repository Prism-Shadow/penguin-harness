#!/usr/bin/env node
// Unified Penguin build/docs CLI (`penguin-kit` / `pek`): core's `penguin-kit` bin, reading the
// types of this workspace's packages from their sources (scripts/lib/workspace-types.mjs), so a
// table or a page of docs needs no package built first and never says what an old build said.
// A run whose every input is as its last run found it keeps what that one wrote
// (scripts/lib/table-runs.mjs).
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tableRun } from "./lib/table-runs.mjs";
import { readTypesFromSources } from "./lib/workspace-types.mjs";

await tableRun({
  argv: process.argv.slice(2),
  async generate({ packages, trace }) {
    // Loaded before the trace began: this file, and what it imports.
    for (const own of [
      "penguin-kit",
      "lib/table-runs",
      "lib/traced-reads",
      "lib/workspace-types",
    ]) {
      trace.read(fileURLToPath(new URL(`./${own}.mjs`, import.meta.url)));
    }
    // The compilers the CLI may load: the invoking package's own, or else the repository's.
    for (const from of [path.join(process.cwd(), "package.json"), import.meta.url]) {
      const ts = createRequire(from)("typescript");
      trace.follow(ts);
      readTypesFromSources(ts, packages);
    }
    await import("../packages/core/bin/penguin-kit.mjs");
  },
});
