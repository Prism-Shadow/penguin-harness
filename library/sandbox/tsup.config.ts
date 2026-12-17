import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "src/contract.ts",
    "src/module.ts",
    "src/settings-store.ts",
    "src/settings-status.ts",
    "src/settings-policy.ts",
    "src/dimensions.ts",
    "src/service.ts",
    "src/policy.ts",
    "src/status.ts",
    "src/ceiling.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
});
