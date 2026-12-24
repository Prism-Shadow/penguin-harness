import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  // One target for every package here (packages/cli/test/tsup-target.test.ts), matching
  // engines.node. Current browsers parse the syntax Node 24 does.
  target: "node24",
  // The language runs in Node (the CLI, messaging) and in browsers (the Web App bundles it):
  // nothing Node-specific is resolved or injected, and there is no runtime dependency to bundle.
  platform: "neutral",
  dts: true,
  clean: true,
  sourcemap: true,
});
