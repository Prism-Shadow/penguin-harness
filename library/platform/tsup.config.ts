import { defineConfig } from "tsup";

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
  dts: true,
  clean: true,
  sourcemap: true,
});
