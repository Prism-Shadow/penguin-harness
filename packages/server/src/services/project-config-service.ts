/**
 * The `.project_config.toml` store moved to the projects domain package
 * (@prismshadow/penguin-library-project/project-config-service, server restack S11) — it
 * takes a paths port and the optional promotions / off-peak schedule / provider auth token repos. This file
 * keeps the assembly: the Provider binds those decorator-injected fields by hand and
 * re-exports the moved shapes for the server's own import paths.
 */
import { Bind, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Clock, Paths } from "../hmr/capabilities.js";
import type { AppInitializerFn } from "@prismshadow/penguin-library-platform/app-initializers";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type {
  ModelOffPeakSchedules,
  ModelPromotions,
  ModelProviderAuthTokens,
} from "@prismshadow/penguin-library-model";
import type { ProjectConfigStore, Projects } from "@prismshadow/penguin-library-project";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import { ProjectConfigService } from "@prismshadow/penguin-library-project/project-config-service";

export * from "@prismshadow/penguin-library-project/project-config-service";

/** The config assembly: the store's decorator-injected fields are bound by hand here (the kernel does not inject @Use on a hand-built instance). */
@Module({
  name: "ProjectConfigService",
  contributes: {
    "AppInitializersModule.init": [{ id: "projects.config-migration" }],
  },
})
export class ProjectConfigServiceProvider {
  @Use() private readonly paths!: Paths;
  @Use() private readonly projects!: Projects;
  @Use() private readonly clock!: Clock;
  @Use() private readonly promotions?: ModelPromotions;
  @Use() private readonly offPeakSchedules?: ModelOffPeakSchedules;
  @Use() private readonly providerAuthTokens?: ModelProviderAuthTokens;
  @Use() private readonly dataMigrations?: ProjectDataMigrations;
  @Use() private readonly errors!: Errors;
  @Provide() ProjectConfigStore!: ProjectConfigStore;
  @Provide() ProjectConfigService!: ProjectConfigService;
  @Bind("projects.config-migration") migrateConfigs!: AppInitializerFn;

  setup() {
    this.ProjectConfigService = Object.assign(new ProjectConfigService(), {
      paths: this.paths,
      projects: this.projects,
      clock: this.clock,
      promotions: this.promotions,
      offPeakSchedules: this.offPeakSchedules,
      providerAuthTokens: this.providerAuthTokens,
      dataMigrations: this.dataMigrations,
    });
    this.ProjectConfigStore = this.ProjectConfigService;
    // Startup: every Project's config through the server's read path once, before anything
    // opens one — its one-time migrations (core's, and the server's own that need the
    // catalog) write back there, and a Session the schedulers resume reads its file with
    // core's loader, which runs only core's. Blocking: the boot waits for it, and the hooks
    // after it run only once it has settled. A failure must not block the boot — it is
    // recorded here; each file is read again, and written back, at its next read through the
    // server. Goes with the migrations at 0.3.0.
    const service = this.ProjectConfigService;
    this.migrateConfigs = () =>
      // The caught promise IS the blocking initializer (`AppInitializersModule.init`): boot waits
      // for the migration to settle, and a failure is recorded here, never thrown — each file is
      // read again, and written back, at its next read through the server.
      service.migrateStoredConfigs().catch((err: unknown) => {
        this.errors.record({ source: "process", err, code: "config_migration_failed" });
      });
  }
}
