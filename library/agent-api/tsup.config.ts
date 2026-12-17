import { defineConfig } from "tsup";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

export default defineConfig({
  entry: ["src/agent-api-repo.ts", "src/agent-api.ts", "src/index.ts"],
  format: ["esm"],
  target: "node24",
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
});
