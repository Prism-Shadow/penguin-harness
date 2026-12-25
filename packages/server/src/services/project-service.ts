/**
 * The Project service moved to the projects domain package
 * (@prismshadow/penguin-library-project/project-service, server restack S11) — it speaks
 * library vocabulary and the ports in that package (paths, preinstall plugins, app seeds).
 * This file keeps the assembly: the Provider binds the service's decorator-injected fields
 * and ports by hand and re-exports the moved shapes for the server's own import paths.
 */
import { Bind, Component, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { StartupHooks } from "@prismshadow/penguin-library-platform/startup-hooks";
import type {
  FirstAdminCreatedHook,
  UserRow,
  UserDraftsStore,
  Users,
} from "@prismshadow/penguin-library-auth";
import { provisionProjectAgents } from "@prismshadow/penguin-core";
import type { Paths } from "../hmr/capabilities.js";
import type { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import type { AppSeeds } from "./app-seeds.js";
import { recordMigrated } from "@prismshadow/penguin-library-workbench/rsi-workbench-migration";
import { SEEDED_PRICES_MIGRATION } from "@prismshadow/penguin-library-project/seeded-price-migration";
import { IMAGE_INPUT_MIGRATION } from "@prismshadow/penguin-library-project/image-input-migration";
import { MAX_OUTPUT_TOKENS_MIGRATION } from "@prismshadow/penguin-library-project/max-output-tokens-migration";
import { PENGUIN_GO_OFF_PEAK_MIGRATION } from "@prismshadow/penguin-library-project/penguin-go-off-peak-migration";
import { THINKING_LEVEL_MIGRATION } from "./thinking-level-migration.js";
import type {
  Access,
  AgentIndex,
  Members,
  ProjectConfigStore,
  ProjectLifecycle,
  Projects,
} from "@prismshadow/penguin-library-project";
import type { SessionIndex, Schedules } from "@prismshadow/penguin-library-session";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import type { ErrorLog, Errors, UsageStore } from "@prismshadow/penguin-library-observability";
import type { TraceIndex } from "@prismshadow/penguin-library-trace";
import type { OrgCache } from "@prismshadow/penguin-library-organization";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import {
  type ProjectRuns,
  ProjectService,
} from "@prismshadow/penguin-library-project/project-service";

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
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly usage!: UsageStore;
  @Use() private readonly errors!: ErrorLog;
  /** Where a destroyed Project that left files on disk is recorded. */
  @Use() private readonly errorRecorder!: Errors;
  @Use() private readonly schedules!: Schedules;
  /** Company-mode caches: a destroyed Project takes its organization projections with it. */
  @Use() private readonly orgCache!: OrgCache;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  /** What destroying a Project needs of the session runtime — declared at the consumer. */
  @Use() private readonly manager!: ProjectRuns;
  /** Trace-index cleanup on Project destruction (rows describe files removed with the Project dir). */
  @Use() private readonly traceIndex!: TraceIndex;
  /** The Project's Agents' API settings and keys (web.db): a destroyed Project exposes nothing. */
  @Use() private readonly agentApi!: AgentApi;
  /** Users' unsent drafts of the Project and of its Sessions: nowhere left to send them. */
  @Use() private readonly drafts!: UserDraftsStore;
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
      sessions: this.sessions,
      usage: this.usage,
      errors: this.errors,
      errorRecorder: this.errorRecorder,
      schedules: this.schedules,
      orgCache: this.orgCache,
      projectConfig: this.projectConfig,
      manager: this.manager,
      traceIndex: this.traceIndex,
      agentApi: this.agentApi,
      drafts: this.drafts,
      dataMigrations: {
        recordMigrated: (projectId: string, at: string): void => {
          recordMigrated(this.dataMigrations, projectId, at);
          // Its rows are seeded at the current prices and image-input flags: nothing for the
          // seeded-price or the image-input migration.
          this.dataMigrations.finish(SEEDED_PRICES_MIGRATION, projectId, at);
          this.dataMigrations.finish(IMAGE_INPUT_MIGRATION, projectId, at);
          // Its rows are seeded with the output limits already: nothing for that migration.
          this.dataMigrations.finish(MAX_OUTPUT_TOKENS_MIGRATION, projectId, at);
          // Not connected to Penguin Go yet: connecting stores the platform's schedules.
          this.dataMigrations.finish(PENGUIN_GO_OFF_PEAK_MIGRATION, projectId, at);
          // Everything it stores carries a thinking level: nothing for that migration either.
          this.dataMigrations.finish(THINKING_LEVEL_MIGRATION, projectId, at);
        },
      },
      pluginModules: this.pluginModules,
      appSeeds: this.appSeeds,
      provisionAgents: provisionProjectAgents,
    });
    this.ProjectLifecycle = this.ProjectService;
  }
}

/**
 * The Project domain's first-admin step (`AuthService.firstAdminHooks`): when the built-in
 * admin is created at first seed, its initial Project is provisioned here — `default_project`,
 * adopted or created — exactly what the auth service used to call through a direct
 * InitialProjectProvisioner dependency. Contributed as a hook instead, so the identity domain
 * requires nothing of the Project domain: a failing step still fails the seed, and the user
 * row rolls back the same way it always did.
 */
@Component({
  contributes: {
    "AuthService.firstAdminHooks": [{ id: "InitialProjectHooks.firstAdmin" }],
  },
})
export class InitialProjectHooks implements FirstAdminCreatedHook {
  @Use() private readonly projectService!: ProjectLifecycle;
  @Use() private readonly users!: Users;
  @Use() private readonly projects!: Projects;
  @Use() private readonly startupHooks!: StartupHooks;
  /** The hook the contribution binds — the one this component contributes. */
  @Bind("InitialProjectHooks.firstAdmin") firstAdminHook!: FirstAdminCreatedHook;

  onFirstAdminCreated(user: UserRow, isAdmin: boolean): Promise<void | (() => void)> {
    return this.projectService.provisionInitialProject(user, isAdmin);
  }

  setup(): void {
    this.firstAdminHook = this;
    // When the built-in admin was seeded during a minimal-core boot (before ProjectsModule
    // existed), provision default_project once the full platform mounts.
    this.startupHooks.onStart(
      "projects.ensure-initial-admin",
      async () => {
        if (this.projects.listAll().length > 0) return;
        const admin = this.users.findById("admin");
        if (admin !== null && admin.passwordIsInitial) {
          await this.projectService.provisionInitialProject(admin, true);
        }
      },
      { priority: 90, blocking: true },
    );
  }
}
