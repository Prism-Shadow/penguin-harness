/**
 * Settings as a packaged code plugin (`@prismshadow/penguin-plugin-setting`):
 * provides `SettingsModule` (`ServerSettingsRepo` and `UiPrefsRepo`), the setting ledger repos
 * (`PluginModuleRequestsRepo`, `PluginModulePreinstallsRepo`, `ProjectDataMigrationsRepo`),
 * `InstallRoutes`, `RemoteRoutes`, `LanguagesModule`, `LanguageRoutes`, and `StartPageModule`
 * over the host's capabilities.
 */
import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { InstallRoutes } from "../../src/install-routes.js";
import { LanguageRoutes } from "../../src/languages-routes.js";
import { LanguagesModule } from "../../src/languages-service.js";
import { RemoteRoutes } from "../../src/remote-routes.js";
import { PluginModulePreinstallsRepo } from "../../src/repos/plugin-module-preinstalls.js";
import { PluginModuleRequestsRepo } from "../../src/repos/plugin-module-requests.js";
import { ProjectDataMigrationsRepo } from "../../src/repos/project-data-migrations.js";
import { ServerSettingsRepo } from "../../src/repos/server-settings.js";
import { UiPrefsRepo } from "../../src/repos/ui-prefs.js";
import { Settings, UiPrefsStore } from "../../src/setting.js";
import { StartPageModule } from "../../src/start-page.js";

/** Server-wide settings and per-user UI preferences repositories. */
@Module({
  children: [ServerSettingsRepo, UiPrefsRepo],
  exports: [Settings, UiPrefsStore],
})
export class SettingsModule {}

export default {
  modules: [
    SettingsModule,
    PluginModuleRequestsRepo,
    PluginModulePreinstallsRepo,
    ProjectDataMigrationsRepo,
    InstallRoutes,
    RemoteRoutes,
    LanguagesModule,
    LanguageRoutes,
    StartPageModule,
  ],
} satisfies Plugin;
