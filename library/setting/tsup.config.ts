import { ESM_CJS_BANNER } from "../../scripts/esm-cjs-banner.mjs";

import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "src/admin-settings-routes.ts",
    "src/app-data.ts",
    "src/app-seeds.ts",
    "src/attachment-limits.ts",
    "src/cli/lang-config.ts",
    "src/command-routes.ts",
    "src/desktop-routes.ts",
    "src/desktop-service.ts",
    "src/desktop-update-port.ts",
    "src/index.ts",
    "src/install-id.ts",
    "src/install-routes.ts",
    "src/keybindings.ts",
    "src/languages-routes.ts",
    "src/languages-service.ts",
    "src/own-table-listing.ts",
    "src/plugin-module-preinstalls.ts",
    "src/plugin-module-requests.ts",
    "src/project-data-migrations.ts",
    "src/remote-routes.ts",
    "src/repos/index.ts",
    "src/repos/plugin-module-preinstalls.ts",
    "src/repos/plugin-module-requests.ts",
    "src/repos/project-data-migrations.ts",
    "src/repos/server-settings.ts",
    "src/repos/ui-prefs.ts",
    "src/resource-limits.ts",
    "src/setting.ts",
    "src/start-page.ts",
    "src/system-app-relist.ts",
    "src/theme-store.ts",
    "src/themes-routes.ts",
    "src/types.ts",
    "src/version-routes.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
  // The moved route groups' source-resolved closures absorb third-party CommonJS (the plugin
  // loader's `which`/`tar`), whose ambient `require` the ESM bundle has to declare — the same
  // banner packages/desktop and scripts/deploy.mjs carry.
  banner: { js: ESM_CJS_BANNER },
});
