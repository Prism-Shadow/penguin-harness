import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

// Every subpath exported by package.json is built here into dist/ with declarations.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/session-manager.ts",
    "src/scheduler.ts",
    "src/preview-token.ts",
    "src/agent-env.ts",
    "src/app-initializers.ts",
  ],
  format: ["esm"],
  target: "node24",
  ...declarations(),
  sourcemap: true,
});
