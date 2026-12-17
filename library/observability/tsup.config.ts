import { defineConfig } from "tsup";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/observability.ts",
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
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
});
