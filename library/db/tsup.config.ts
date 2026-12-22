import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

export default defineConfig({
  entry: [
    "src/database.ts",
    "src/index.ts",
    "src/migrations/index.ts",
    "src/migrations/runner.ts",
    "src/schema.ts",
  ],
  format: ["esm"],
  target: "node24",
  ...declarations(),
  sourcemap: true,
});
