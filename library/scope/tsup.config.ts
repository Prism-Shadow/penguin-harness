import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/base58.ts",
    "src/server-id.ts",
    "src/server-identity.ts",
    "src/instance-id.ts",
    "src/scope.ts",
    "src/qid.ts",
    "src/resource-ref.ts",
    "src/provider.ts",
    "src/registry.ts",
    "src/lifecycle.ts",
    "src/layout.ts",
    "src/errors.ts",
    "src/module.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
});
