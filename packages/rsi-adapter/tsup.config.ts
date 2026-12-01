import { defineConfig } from "tsup";

const shared = {
  format: ["esm"],
  target: "node24",
  platform: "node",
  sourcemap: true,
} as const;

export default defineConfig([
  {
    ...shared,
    entry: { index: "src/index.ts" },
    dts: true,
    clean: true,
  },
  {
    ...shared,
    entry: { bin: "src/bin.ts" },
    dts: false,
    clean: false,
    banner: { js: "#!/usr/bin/env node" },
  },
]);
