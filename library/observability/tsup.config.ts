import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/observability.ts",
    "src/types.ts",
    "src/error-recorder.ts",
    "src/usage-service.ts",
    "src/usage-recorder.ts",
    "src/usage-routes.ts",
    "src/dates.ts",
    "src/repos/errors.ts",
    "src/repos/index.ts",
    "src/repos/usage.ts",
    "src/cli/cost.ts",
    "src/cli/cost.messages.ts",
  ],
  format: ["esm"],
  target: "node24",
  ...declarations(),
  sourcemap: true,
});
