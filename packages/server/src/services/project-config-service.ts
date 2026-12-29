/**
 * The `.project_config.toml` store moved to the projects domain package
 * (@prismshadow/penguin-library-project/project-config-service, server restack S11) — it
 * takes a paths port and the optional promotions / off-peak schedule / provider auth token repos. This file
 * keeps the assembly: the Provider binds those decorator-injected fields by hand and
 * re-exports the moved shapes for the server's own import paths.
 */
import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Clock, Paths } from "../hmr/capabilities.js";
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
@Module({ name: "ProjectConfigService" })
export class ProjectConfigServiceProvider {
  @Use() private readonly paths!: Paths;
  @Use() private readonly projects!: Projects;
  @Use() private readonly clock!: Clock;
  @Use() private readonly promotions?: ModelPromotions;
  @Use() private readonly offPeakSchedules?: ModelOffPeakSchedules;
  @Use() private readonly providerAuthTokens?: ModelProviderAuthTokens;
  @Use() private readonly dataMigrations?: ProjectDataMigrations;
  @Provide() ProjectConfigStore!: ProjectConfigStore;
  @Provide() ProjectConfigService!: ProjectConfigService;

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
  }
}
