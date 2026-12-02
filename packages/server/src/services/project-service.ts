/**
 * The Project service moved to the projects domain package
 * (@prismshadow/penguin-library-project/project-service, server restack S11) — it speaks
 * library vocabulary and the ports in that package (paths, preinstall plugins, app seeds).
 * This file keeps the assembly: the Provider binds the service's decorator-injected fields
 * and ports by hand and re-exports the moved shapes for the server's own import paths.
 */
import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import { provisionProjectAgents } from "@prismshadow/penguin-core";
import type { Paths } from "../hmr/capabilities.js";
import type { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import type { AppSeeds } from "./app-seeds.js";
import { recordMigrated } from "./rsi-workbench-migration.js";
import type {
  Access,
  AgentIndex,
  Members,
  ProjectConfigStore,
  ProjectLifecycle,
  Projects,
} from "@prismshadow/penguin-library-project";
import type { ScopeLifecycle } from "@prismshadow/penguin-library-scope/lifecycle";
import type { ScopeRegistry } from "@prismshadow/penguin-library-scope/registry";
import type { Users } from "@prismshadow/penguin-library-auth";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import { ProjectRuns, ProjectService } from "@prismshadow/penguin-library-project/project-service";

export * from "@prismshadow/penguin-library-project/project-service";

/** The projects assembly: the service's ports and decorator-injected fields are bound by hand here (the kernel does not inject @Use on a hand-built instance). */
@Module({ name: "ProjectService" })
export class ProjectServiceProvider {
  @Use() private readonly paths!: Paths;
  @Use() private readonly access!: Access;
  @Use() private readonly users!: Users;
  @Use() private readonly projects!: Projects;
  @Use() private readonly members!: Members;
  @Use() private readonly agents!: AgentIndex;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  /** What destroying a Project needs of the session runtime — declared at the consumer. */
  @Use() private readonly manager!: ProjectRuns;
  /** The scope domain: the cascade driver and the root-scope answerer (PRFC-0029). */
  @Use() private readonly scopeLifecycle!: ScopeLifecycle;
  @Use() private readonly scopeRegistry!: ScopeRegistry;
  /** The one-time migrations of a Project's files: a Project created here has nothing to migrate. */
  @Use() private readonly dataMigrations!: ProjectDataMigrations;
  /** The preinstalled built-in modules a new Project lists (PRFC-0030). */
  @Use() private readonly pluginModules!: PluginModules;
  /** The seeds built-in plugins ship for their system apps' data, written once at creation. */
  @Use() private readonly appSeeds!: AppSeeds;
  @Provide() ProjectLifecycle!: ProjectLifecycle;
  @Provide() ProjectService!: ProjectService;

  setup() {
    this.ProjectService = Object.assign(new ProjectService(), {
      paths: this.paths,
      access: this.access,
      users: this.users,
      projects: this.projects,
      members: this.members,
      agents: this.agents,
      projectConfig: this.projectConfig,
      manager: this.manager,
      scopeLifecycle: this.scopeLifecycle,
      scopeRegistry: this.scopeRegistry,
      dataMigrations: {
        recordMigrated: (projectId: string, at: string): void =>
          recordMigrated(this.dataMigrations, projectId, at),
      },
      pluginModules: this.pluginModules,
      appSeeds: this.appSeeds,
      provisionAgents: provisionProjectAgents,
    });
    this.ProjectLifecycle = this.ProjectService;
  }
}
