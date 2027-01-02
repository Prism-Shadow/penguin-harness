import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AuthTestModule } from "../../auth/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { PrincipalTestModule } from "../../principal/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { InstallRoutes } from "../src/install-routes.js";
import { LanguageRoutes } from "../src/languages-routes.js";
import { LanguagesModule } from "../src/languages-service.js";
import { SettingsModule } from "../src/plugin.js";
import { RemoteRoutes } from "../src/remote-routes.js";
import { PluginModulePreinstallsRepo } from "../src/repos/plugin-module-preinstalls.js";
import { PluginModuleRequestsRepo } from "../src/repos/plugin-module-requests.js";
import { ProjectDataMigrationsRepo } from "../src/repos/project-data-migrations.js";
import { SettingsSchema } from "../src/schema.js";
import { StartPageModule } from "../src/start-page.js";

/**
 * Node-side test module for `library/setting`: contributes the real setting plugin modules
 * (`SettingsSchema`, `SettingsModule` with its repos, ledger repos, routes, languages, and
 * start-page metrics) to a composed lift chain.
 */
@Module()
export class SettingTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/setting",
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
    deps: [DbTestModule, AuthTestModule, HttpTestModule, SysTestModule, PrincipalTestModule],
  };
}
