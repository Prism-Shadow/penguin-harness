import { defineConfig } from "tsup";

export default defineConfig({
  // `bin` is whole in one file: a skill carries it as it is.
  entry: ["src/index.ts", "src/files.ts", "src/bin.ts"],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
  splitting: false,
});
