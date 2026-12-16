import { defineConfig } from "tsup";
import { ESM_CJS_BANNER } from "../../../scripts/esm-cjs-banner.mjs";

/**
 * Self-contained ESM server payload (`.`) for `@prismshadow/penguin-plugin-setting`.
 *
 * Bundles the Setting plugin modules (`SettingsModule`, ledger repositories, `InstallRoutes`,
 * `RemoteRoutes`, `LanguagesModule`, `LanguageRoutes`, and `StartPageModule`) together with the
 * kernel decorators so the host loads them from disk without wiring concrete implementations
 * into host assembly.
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
