import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", types: "src/types.ts" },
  format: ["esm"],
  // One target for every package here (packages/cli/test/tsup-target.test.ts), matching engines.node.
  target: "node24",
  platform: "node",
  dts: true,
  clean: true,
  sourcemap: true,
});
