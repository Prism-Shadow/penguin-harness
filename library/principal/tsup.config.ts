import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";
import { namedEntries } from "../../scripts/named-entries.mjs";

export default defineConfig({
  entry: namedEntries(["src/index.ts", "src/types.ts"]),
  format: ["esm"],
  ...declarations(),
  sourcemap: true,
  target: "node24",
});
