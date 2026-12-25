import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node24",
  tsconfig: "tsconfig.server.json",
  dts: true,
  clean: true,
  sourcemap: true,
});
