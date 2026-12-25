import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

export default defineConfig({
  entry: {
    "docs-schema": "src/docs-schema.ts",
    "gen-ifaces/index": "src/gen-ifaces/index.ts",
    "gen-docs/index": "src/gen-docs/index.ts",
    "penguin-kit": "src/penguin-kit.ts",
  },
  format: ["esm"],
  target: "node24",
  external: ["typescript"],
  ...declarations(),
  sourcemap: true,
});
