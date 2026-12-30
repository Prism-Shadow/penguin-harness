import { defineConfig } from "tsup";
import { ESM_CJS_BANNER } from "../../scripts/esm-cjs-banner.mjs";

export default defineConfig({
  entry: { index: "src/index.ts" },
  format: ["esm"],
  target: "node24",
  platform: "node",
  dts: false,
  clean: true,
  sourcemap: true,
  // The builtin plugin cache uses the metafile to track bundled dependencies.
  metafile: true,
  noExternal: [/.*/],
  banner: { js: ESM_CJS_BANNER },
});
