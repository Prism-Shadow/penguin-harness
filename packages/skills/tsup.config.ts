import { defineConfig } from "tsup";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

// The workspace imports the TypeScript source (package.json `exports`), and the package is
// private, so no consumer loads this build.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node24",
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
});
