import { defineConfig } from "tsup";
import { ESM_CJS_BANNER } from "../../../scripts/esm-cjs-banner.mjs";

/**
 * Self-contained ESM server payload (`.`) for `@prismshadow/penguin-plugin-setting`.
 *
 * Bundles the real `ServerSettingsRepo` and `UiPrefsRepo` implementations from
 * `library/setting/src/repos/` together with `SettingsModule` and the kernel decorators so the
 * host loads settings as a real packaged code plugin from disk without importing the repo
 * implementations directly.
 */
export default defineConfig({
  entry: { index: "src/index.ts" },
  format: ["esm"],
  target: "node24",
  platform: "node",
  tsconfig: "tsconfig.json",
  dts: false,
  clean: true,
  sourcemap: true,
  metafile: true,
  noExternal: [/.*/],
  banner: { js: ESM_CJS_BANNER },
});
