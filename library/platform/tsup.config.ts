import { defineConfig } from "tsup";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

// Every subpath exported by package.json is built here into dist/ with declarations.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/session-manager.ts",
    "src/scheduler.ts",
    "src/preview-token.ts",
    "src/agent-env.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
});
