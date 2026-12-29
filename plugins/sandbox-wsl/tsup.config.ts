import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";
import { namedEntries } from "../../scripts/named-entries.mjs";

export default defineConfig({
  // Two entries: the plugin the harness loads, and the launcher each confined command becomes —
  // a small Node process that runs wsl.exe and keeps WSL's own console warnings out of the
  // command's stderr.
  entry: namedEntries(["src/index.ts", "src/launch.ts"]),
  format: ["esm"],
  target: "node24",
  ...declarations({ ships: true }),
  sourcemap: true,
  // Which files the bundle read, for the packs kept of it (scripts/lib/plugin-packs.mjs).
  metafile: true,
});
