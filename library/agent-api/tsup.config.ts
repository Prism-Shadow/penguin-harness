import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

export default defineConfig({
  entry: ["src/agent-api-repo.ts", "src/agent-api.ts", "src/index.ts", "src/types.ts"],
  format: ["esm"],
  target: "node24",
  ...declarations(),
  sourcemap: true,
});
