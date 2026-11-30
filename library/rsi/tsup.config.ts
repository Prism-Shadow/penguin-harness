import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/blob-store.ts", "src/rsi-repo.ts", "src/rsi.ts", "src/index.ts"],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
});
