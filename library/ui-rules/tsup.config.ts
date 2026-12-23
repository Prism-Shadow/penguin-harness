import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

export default defineConfig({
  // `bin` is whole in one file: a skill carries it as it is.
  entry: ["src/index.ts", "src/files.ts", "src/bin.ts"],
  format: ["esm"],
  target: "node24",
  ...declarations(),
  sourcemap: true,
  splitting: false,
});
