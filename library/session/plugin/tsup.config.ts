import { defineConfig } from "tsup";
import { ESM_CJS_BANNER } from "../../../scripts/esm-cjs-banner.mjs";

/**
 * Self-contained ESM server payload (`.`) for `@prismshadow/penguin-plugin-sdk-agent`.
 *
 * Bundles the L2 SDK Agent acquisition module (`SdkAgentModule` / `CoreSdkAgentAcquisition`)
 * with `@prismshadow/penguin-core` so the full host obtains fresh SDK `Agent` instances through
 * the staged code plugin rather than a static opener import.
 */
export default defineConfig({
  entry: { index: "src/index.ts" },
  format: ["esm"],
  target: "node24",
  platform: "node",
  tsconfig: "tsconfig.json",
  dts: false,
  clean: true,
  splitting: false,
  sourcemap: true,
  metafile: true,
  noExternal: [/.*/],
  banner: { js: ESM_CJS_BANNER },
});
