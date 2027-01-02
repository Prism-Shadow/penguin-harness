import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/harness-history.ts", "src/types.ts"],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
});
