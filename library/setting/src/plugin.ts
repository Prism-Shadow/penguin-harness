/**
 * Settings as a packaged code plugin (`@prismshadow/penguin-library-setting`):
 * provides `SettingsModule` (`ServerSettingsRepo` and `UiPrefsRepo`), the setting ledger repos
 * (`PluginModuleRequestsRepo`, `PluginModulePreinstallsRepo`, `ProjectDataMigrationsRepo`),
 * `InstallRoutes`, `RemoteRoutes`, `LanguagesModule`, `LanguageRoutes`, and `StartPageModule`
 * over the host's capabilities.
 */
import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { InstallRoutes } from "./install-routes.js";
import { LanguageRoutes } from "./languages-routes.js";
import { LanguagesModule } from "./languages-service.js";
import { RemoteRoutes } from "./remote-routes.js";
import { PluginModulePreinstallsRepo } from "./repos/plugin-module-preinstalls.js";
import { PluginModuleRequestsRepo } from "./repos/plugin-module-requests.js";
import { ProjectDataMigrationsRepo } from "./repos/project-data-migrations.js";
import { ServerSettingsRepo } from "./repos/server-settings.js";
import { UiPrefsRepo } from "./repos/ui-prefs.js";
import { SettingsSchema } from "./schema.js";
import { Settings, UiPrefsStore } from "./setting.js";
import { StartPageModule } from "./start-page.js";

/** Server-wide settings and per-user UI preferences repositories. */
@Module({
  children: [ServerSettingsRepo, UiPrefsRepo],
  exports: [Settings, UiPrefsStore],
})
export class SettingsModule {}

export default {
  modules: [
    SettingsSchema,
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
