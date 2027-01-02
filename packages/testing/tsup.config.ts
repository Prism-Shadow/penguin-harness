import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "edges/index": "src/edges/index.ts",
    "vitest-config": "src/vitest-config.ts",
  },
  format: ["esm"],
  target: "node24",
  external: [
    "@prismshadow/penguin-core",
    "@prismshadow/penguin-core/kernel",
    "vitest",
    "vitest/config",
  ],
  dts: true,
  clean: true,
  sourcemap: true,
});
