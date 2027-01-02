/**
 * Settings as a packaged code plugin (`@prismshadow/penguin-library-setting`):
 * provides `SettingsModule` (`ServerSettingsRepo` and `UiPrefsRepo`), the migration ledger repo
 * (`ProjectDataMigrationsRepo`), `InstallRoutes`, `RemoteRoutes`, `LanguagesModule`,
 * `LanguageRoutes`, `StartPageModule`, and `ThemesModule` over the host's capabilities.
 */
import { Module } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { InstallRoutes } from "./install-routes.js";
import { LanguageRoutes } from "./languages-routes.js";
import { LanguagesModule } from "./languages-service.js";
import { RemoteRoutes } from "./remote-routes.js";
import { BackgroundImagesRepo } from "./repos/background-images.js";
import { ProjectDataMigrationsRepo } from "./repos/project-data-migrations.js";
import { ServerSettingsRepo } from "./repos/server-settings.js";
import { UiPrefsRepo } from "./repos/ui-prefs.js";
import { SettingsSchema } from "./schema.js";
import { BackgroundImageStore, Settings, UiPrefsStore } from "./setting.js";
import { StartPageModule } from "./start-page.js";
import { ThemesModule } from "./themes-module.js";

/** Server-wide settings and per-user UI preferences repositories. */
@Module({
  children: [ServerSettingsRepo, UiPrefsRepo],
  exports: [Settings, UiPrefsStore],
})
export class SettingsModule {}

/**
 * Per-user custom background image storage. Kept as a module of its own beside SettingsModule
 * so a stand-in for the settings store does not have to stand in for background images too.
 */
@Module({
  children: [BackgroundImagesRepo],
  exports: [BackgroundImageStore],
})
export class BackgroundImageModule {}

export default {
  modules: [
    SettingsSchema,
    SettingsModule,
    BackgroundImageModule,
    ProjectDataMigrationsRepo,
    InstallRoutes,
    RemoteRoutes,
    LanguagesModule,
    LanguageRoutes,
    StartPageModule,
    ThemesModule,
  ],
} satisfies Plugin;
