import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    "docs-schema": "src/docs-schema.ts",
    "gen-ifaces/index": "src/gen-ifaces/index.ts",
    "gen-docs/index": "src/gen-docs/index.ts",
    "penguin-kit": "src/penguin-kit.ts",
    "skills/index": "src/skills/index.ts",
  },
  format: ["esm"],
  target: "node24",
  external: ["typescript"],
  dts: true,
  clean: true,
  sourcemap: true,
});
