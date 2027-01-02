import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/files.ts", "src/bootstrap.ts"],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
});
