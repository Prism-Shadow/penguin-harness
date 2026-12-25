import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/repos/users.ts"],
  format: ["esm"],
  target: "node24",
  splitting: true,
  dts: true,
  clean: true,
  sourcemap: true,
});
