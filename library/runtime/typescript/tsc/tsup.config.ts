import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/payload.ts", "src/types-compat.ts"],
  format: ["esm"],
  target: "node24",
  platform: "node",
  dts: true,
  clean: true,
  sourcemap: true,
  external: ["typescript"],
});
