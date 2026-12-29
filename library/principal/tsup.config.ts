import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

export default defineConfig({
  entry: ["src/index.ts", "src/types.ts"],
  format: ["esm"],
  ...declarations(),
  sourcemap: true,
  target: "node24",
});
