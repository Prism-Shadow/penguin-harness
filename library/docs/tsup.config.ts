import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node24",
  ...declarations(),
  sourcemap: true,
  noExternal: ["@prismshadow/penguin-library-toolchain"],
});
