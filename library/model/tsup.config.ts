import { defineConfig } from "tsup";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/model.ts",
    "src/origins.ts",
    "src/platform-auth-flow.ts",
    "src/model-oauth-service.ts",
    "src/modelscope-auth-service.ts",
    "src/platform-auth-service.ts",
    "src/tool-model-test.ts",
    "src/model-catalog/index.ts",
    "src/model-catalog/catalog.ts",
    "src/model-catalog/client-protocols.ts",
    "src/model-catalog/env-keys.ts",
    "src/model-catalog/seed.ts",
    "src/repos/model-promotions.ts",
    "src/repos/model-off-peak.ts",
    "src/repos/model-provider-auth-tokens.ts",
    "src/model-balance.ts",
    "src/tool-binding-key.ts",
    "src/model-modalities.ts",
    "src/model-thinking-levels.ts",
    "src/tool-model-bindings.ts",
    "src/models-routes.ts",
    "src/model-oauth-routes.ts",
    "src/platform-auth-routes.ts",
    "src/modelscope-auth-routes.ts",
    "src/tool-model-bindings-routes.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
});
