import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

// Everything the bundle carries is a devDependency of the package: a builtin plugin bundles
// what it runs (scripts/build-plugins.mjs).
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node24",
  ...declarations({ ships: true }),
  sourcemap: true,
  // Which files the bundle read, for the packs kept of it (scripts/lib/plugin-packs.mjs).
  metafile: true,
});
