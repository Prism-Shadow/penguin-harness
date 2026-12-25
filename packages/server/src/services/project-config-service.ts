/**
 * The `.project_config.toml` store moved to the projects domain package
 * (@prismshadow/penguin-library-project/project-config-service, server restack S11) — it
 * takes a paths port and the optional promotions / off-peak schedule / provider auth token repos. This file
 * keeps the assembly: the Provider binds those decorator-injected fields by hand and
 * re-exports the moved shapes for the server's own import paths.
 */
import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import { normalizePenguinGoOrigin } from "../config.js";
import type { Config, Paths } from "../hmr/capabilities.js";
import type {
  ModelOffPeakSchedules,
  ModelPromotions,
  ModelProviderAuthTokens,
} from "@prismshadow/penguin-library-model";
import type { ProjectConfigStore } from "@prismshadow/penguin-library-project";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import {
  projectConfigFile,
  ProjectConfigService,
} from "@prismshadow/penguin-library-project/project-config-service";

export * from "@prismshadow/penguin-library-project/project-config-service";

/** The config assembly: binds the store's ports and mounts project scopes on Config. */
@Module({ name: "ProjectConfigService" })
export class ProjectConfigServiceProvider {
  @Use() private readonly paths!: Paths;
  @Use() private readonly config?: Config;
  @Use() private readonly promotions?: ModelPromotions;
  @Use() private readonly offPeakSchedules?: ModelOffPeakSchedules;
  @Use() private readonly providerAuthTokens?: ModelProviderAuthTokens;
  @Use() private readonly dataMigrations?: ProjectDataMigrations;
  @Provide() ProjectConfigStore!: ProjectConfigStore;
  @Provide() ProjectConfigService!: ProjectConfigService;
  private unmountConfig: (() => void) | null = null;

  private trustedPenguinGoOrigin(): string | null {
    const configured = this.config?.get("penguin_go_origin");
    if (typeof configured !== "string") return null;
    try {
      return normalizePenguinGoOrigin(configured);
    } catch {
      return null;
    }
  }

  setup() {
    this.ProjectConfigService = Object.assign(new ProjectConfigService(), {
      paths: this.paths,
      promotions: this.promotions,
      offPeakSchedules: this.offPeakSchedules,
      providerAuthTokens: this.providerAuthTokens,
      dataMigrations: this.dataMigrations,
      trustedPenguinGoOrigin: () => this.trustedPenguinGoOrigin(),
    });
    this.ProjectConfigStore = this.ProjectConfigService;
    this.unmountConfig =
      this.config?.mount((scope) =>
        scope.length === 2 && scope[0] === "projects"
          ? projectConfigFile(this.paths.root, scope[1]!, this.trustedPenguinGoOrigin())
          : null,
      ) ?? null;
  }

  dispose() {
    this.unmountConfig?.();
    this.unmountConfig = null;
  }
}
