import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/no-proxy.ts",
    "src/proxy.ts",
    "src/fetch-error.ts",
    "src/proxy-probe.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
});
