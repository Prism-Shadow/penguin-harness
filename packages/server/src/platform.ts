import { DbModule } from "@prismshadow/penguin-library-db";
import {
  DataRootModule,
  ScopeIds,
  ScopeIdsRepo,
  ScopeNodes,
  ScopeNodesRepo,
  ScopeSchema,
  ServerIdentity,
  ServerIdentityModule,
} from "@prismshadow/penguin-library-scope";
import {
  Bind,
  Component,
  Module,
  moduleDefOf,
  Provide,
  Use,
} from "@prismshadow/penguin-core/kernel";
import type { ManifestTable, ModuleClass, ModuleDef } from "@prismshadow/penguin-core/kernel";
import table from "./ifaces.json" with { type: "json" };
import type { HmrCapabilities, ReassemblyChange } from "./hmr/capabilities.js";
import {
  ConfigPaths,
  ConsoleLog,
  RuntimeAuthState,
  RuntimeChannels,
  RuntimeConfig,
  RuntimeDesktop,
  RuntimeHmr,
  RuntimeHmrControl,
  RuntimeProxy,
  RuntimeResourceGroups,
  SystemClock,
  AuthState,
  Channels,
  Clock,
  Config,
  Db,
  Desktop,
  Hmr,
  HmrControl,
  Log,
  Paths,
  Proxy,
  ResourceGroups,
} from "./hmr/capabilities.js";
import { ScryptHasher, PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import { LiveStreamRegistry, LiveStreams } from "@prismshadow/penguin-library-auth/live-streams";
import { Messaging, MessagingTaskRunner } from "@prismshadow/penguin-library-messaging/bridge";
import {
  DefaultMessagingTuning,
  MessagingAccountsModule,
  MessagingModule,
} from "./runtime/messaging/module.js";
import { FeishuSdkProvider } from "@prismshadow/penguin-library-messaging/feishu-connector";
import { TelegramTransportProvider } from "@prismshadow/penguin-library-messaging/telegram-connector";
import { QQTransportProvider } from "@prismshadow/penguin-library-messaging/qq-connector";
import { QQScanTransportProvider } from "@prismshadow/penguin-library-messaging/qq-scan";
import { WeChatTransportProvider } from "@prismshadow/penguin-library-messaging/wechat-connector";
import { WeChatScanTransportProvider } from "@prismshadow/penguin-library-messaging/wechat-scan";
import { PluginConfig, PluginConfigProvider } from "@prismshadow/penguin-library-plugin/config";
import {
  PluginConfigAdmin,
  PluginConfigPage,
} from "@prismshadow/penguin-library-plugin/config-page";
import {
  IndexSources,
  PluginIndexSettings,
  StoredIndexSources,
} from "@prismshadow/penguin-library-plugin/index-config";
import { PluginCliCommandsProvider } from "./plugin/cli-commands.js";
import { ToolModelBindings, ToolModelBindingsProvider } from "./services/tool-model-bindings.js";
import {
  ProjectModelRequests,
  ProjectModelRequestsService,
} from "@prismshadow/penguin-library-project/model-requests";
import {
  CoreSessionLoaders,
  DefaultTitleGenerators,
  SessionsModule,
  SessionEnv,
  Sessions,
  SessionServiceIface,
} from "@prismshadow/penguin-library-platform/session-manager";
import {
  GlobalFetch,
  UpdateCheckService,
  VersionRoutes,
  VersionUpdateRoutes,
  UpdateCheck,
} from "./services/update-check-service.js";
import { UpdateJobService, UpdateJob } from "./services/update-job.js";
import { HarnessHistoryServiceProvider } from "./services/harness-history.js";
import { DocsModule } from "./services/docs-sync.js";
import { HarnessHistoryIface } from "@prismshadow/penguin-library-trace/harness-history";
import { UsersRepo } from "@prismshadow/penguin-library-auth/repos/users";
import { AuthSessionsRepo } from "@prismshadow/penguin-library-auth/repos/auth-sessions";
import { UserDraftsRepo } from "@prismshadow/penguin-library-auth/repos/user-drafts";
import { BackgroundImagesRepo } from "@prismshadow/penguin-library-auth/repos/background-images";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ProjectsRepo } from "@prismshadow/penguin-library-project/repos/projects";
import { ModelPromotionsRepo } from "@prismshadow/penguin-library-model/repos/model-promotions";
import { ModelOffPeakRepo } from "@prismshadow/penguin-library-model/repos/model-off-peak";
import { ModelProviderAuthTokensRepo } from "@prismshadow/penguin-library-model/repos/model-provider-auth-tokens";
import { MembersRepo } from "@prismshadow/penguin-library-project/repos/members";
import { AgentsRepo } from "@prismshadow/penguin-library-project/repos/agents";
import { UsageRepo } from "@prismshadow/penguin-library-observability/repos/usage";
import { SchedulesRepo } from "@prismshadow/penguin-library-session/repos/schedules";
import { TraceIndexRepo } from "@prismshadow/penguin-library-trace/repos/trace-index";
import { MessagingBindingsRepo } from "@prismshadow/penguin-library-messaging/repos/messaging-bindings";
import { MessagingConversationsRepo } from "@prismshadow/penguin-library-messaging/repos/messaging-conversations";
import { OrgCacheRepo } from "@prismshadow/penguin-library-organization/organizations";
import { ErrorsRepo } from "@prismshadow/penguin-library-observability/repos/errors";
import { AgentStateStore } from "@prismshadow/penguin-library-session/runtime/agent-state";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { SessionDriverRegistry } from "@prismshadow/penguin-library-session/runtime/session-drivers";
import { ErrorRecorder } from "@prismshadow/penguin-library-observability/error-recorder";
import { UsageRecorder } from "@prismshadow/penguin-library-observability/usage-recorder";
import { UsageServiceProvider } from "./services/usage-service.js";
import { ProjectConfigServiceProvider } from "./services/project-config-service.js";
import { ModelOAuthProvider } from "./services/model-oauth-service.js";
import { PlatformAuth, PlatformAuthProvider } from "./services/platform-auth-service.js";
import { ModelScopeAuth, ModelScopeAuthProvider } from "./services/modelscope-auth-service.js";
import { TraceIndexServiceProvider } from "./services/trace-index.js";
import { TraceServiceProvider } from "./services/trace-service.js";
import { WorkspaceFilesService } from "@prismshadow/penguin-library-workspace/workspace-files-service";
import { RevealService } from "./services/reveal-path.js";
import { ProjectAccess } from "@prismshadow/penguin-library-project/access";
import { ProjectNotifierProvider } from "./services/project-events.js";
import { ProjectRuns, ProjectServiceProvider } from "./services/project-service.js";
import {
  AuthServiceProvider,
  InitialProjectProvisioner,
  PasswordFactorProvider,
} from "./auth/service.js";
import { AdminService } from "@prismshadow/penguin-library-auth/admin-service";
import {
  Scheduler,
  ScheduleSessionCreator,
  ScheduleTaskRunner,
} from "@prismshadow/penguin-library-platform/scheduler";
import { AgentConfigServiceProvider } from "./services/agent-config-service.js";
import { SnapshotServiceProvider } from "./services/snapshot-service.js";
import { AgentRoutes } from "./services/agent-routes.js";
import { AgentServiceProvider } from "./services/agent-service.js";
import { DeletingFoldersService } from "./services/deleting-folders.js";
import { RootDataLayout } from "./services/data-layout.js";
import { DataLayout } from "./mechanisms/data-layout.js";
import { DeletingFolders } from "./mechanisms/deleting-folders.js";
import { SessionActivity } from "@prismshadow/penguin-library-session/runtime/session-activity";
import { MemoryServiceProvider } from "./services/memory-service.js";
import { ProjectsRoutes } from "@prismshadow/penguin-library-workspace/dirs-routes";
import { SandboxModule } from "@prismshadow/penguin-library-sandbox/module";
import { SandboxSettings } from "./sandbox/settings-store.js";
import { SandboxSettingsStatus } from "./sandbox/settings-status.js";
import { SchedulerRoutes } from "./http/routes/schedules.js";
import { Machines, MachinesModule } from "./machines/service.js";
import {
  OrgScheduler,
  OrgService,
} from "@prismshadow/penguin-library-organization/runtime/service";
import { OrganizationModule } from "./runtime/organization/module.js";
import { OrgRoutes } from "./http/routes/organizations.js";
import { OrgRuns, OrgSessions } from "@prismshadow/penguin-library-organization/runtime/deps";
import { TerminalRelay } from "@prismshadow/penguin-library-machine/terminal-relay";
import { SessionForwardRoutes } from "./machines/session-forward.js";
import { HistoryLinesRoutes } from "./http/routes/history-lines.js";
import { HistoryRoutes } from "./http/routes/history.js";
import { ProjectAdminRoutes } from "./http/routes/projects.js";
import { AdminRoutes } from "./http/routes/admin.js";
import { MeRoutes } from "./http/routes/me.js";
import { AuthRoutes } from "./http/routes/auth.js";
import {
  DesktopPrivacySettingsRoutes,
  DesktopRoutes,
  DesktopTrayRoutes,
  DesktopUpdateRoutes,
  DesktopWindowRoutes,
} from "./http/routes/desktop.js";
import { CommandRoutes } from "./http/routes/command.js";
import { HandshakeRoutes } from "./http/routes/handshake.js";
import { HmrRoutes } from "./hmr/routes.js";
import { EventsRoutes } from "./http/routes/events.js";
import { PluginRegistryRoutes, PluginRoutes } from "./http/routes/plugins.js";
import { InstalledPluginRoutes } from "./http/routes/plugins-installed.js";
import { AdminPluginRoutes } from "./http/routes/admin-plugins.js";
import { NpmPluginPackages } from "@prismshadow/penguin-library-plugin/packages";
import { PluginSourceSettings } from "@prismshadow/penguin-library-plugin/source-settings";
import { PluginMirrorSettings } from "@prismshadow/penguin-library-plugin/mirror-settings";
import {
  PluginLibraryModule,
  configurePluginLibraryHost,
} from "@prismshadow/penguin-library-plugin/library-module";
import { serverPackageDir } from "./plugin/library-host.js";
import { pushedLibraryDir, unpackedAssetsDir } from "./hmr/asset-archives.js";
import { listProjectDirs, setRipgrepAssetsSource } from "@prismshadow/penguin-core";
import { createRequire } from "node:module";
import path from "node:path";
import { pluginsPrefix } from "@prismshadow/penguin-library-plugin/install";
import { SystemAppModule } from "@prismshadow/penguin-library-plugin/system-app-modules";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import { migrateThinkingLevelsOnce } from "./services/thinking-level-migration.js";
import { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import { PluginModulesServiceProvider } from "./services/plugin-modules.js";
import { PluginModuleRoutes } from "@prismshadow/penguin-library-plugin/routes/plugin-modules";
import { SuggestIdRoutes } from "@prismshadow/penguin-library-project/suggest-id";
import { PluginMarketRoutes } from "./http/routes/plugin-market.js";
import { SemanticIdModule } from "@prismshadow/penguin-library-project/semantic-id-kinds";
import { AppData, SystemAgentAppData } from "@prismshadow/penguin-library-setting/app-data";
import { AppSeeds, HostAppSeeds } from "./services/app-seeds.js";
import { AgentTasks, HostAgentTasksProvider } from "./services/agent-tasks.js";
import { AgentSkills, InstalledAgentSkillsProvider } from "./services/agent-skills.js";
import { TerminalModule } from "./terminal/manager.js";
import { SessionApiRoutes } from "./http/routes/sessions.js";
import {
  Access,
  AgentIndex,
  Members,
  ProjectConfigStore,
  ProjectEvents,
  ProjectLifecycle,
  Projects,
} from "@prismshadow/penguin-library-project";
import {
  ModelOAuth,
  ModelOffPeakSchedules,
  ModelProviderAuthTokens,
} from "@prismshadow/penguin-library-model";
import {
  AgentState,
  Schedules,
  Scheduling,
  SessionDrivers,
  SessionIndex,
  SessionOrigins,
} from "@prismshadow/penguin-library-session";
import { Workbenches } from "@prismshadow/penguin-library-workbench";
import { WorkbenchService } from "@prismshadow/penguin-library-workbench/service";
import { AgentStateHistoryModule } from "@prismshadow/penguin-library-workbench/engines";
import {
  AgentStateHistorySettings,
  AgentStateHistorySettingsStatus,
} from "./workbenches/settings.js";
import { WorkbenchPlatformTableProvider, WorkbenchRoutes } from "./workbenches/routes.js";
import { ThemeRoutes } from "./http/routes/themes.js";
import {
  ErrorLog,
  Errors,
  UsageQueries,
  UsageRecording,
  UsageStore,
} from "@prismshadow/penguin-library-observability";
import { TraceIndex, TraceIndexStore, Traces } from "@prismshadow/penguin-library-trace";
import {
  AgentConfig,
  AgentLifecycle,
  Memory,
  Snapshots,
} from "@prismshadow/penguin-library-agent/contract";
import { FileReveal, WorkspaceFiles } from "./mechanisms/workspace.js";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import {
  Admin,
  Auth,
  AuthSessions,
  Authenticator,
  Authorizer,
  AuthorizerService,
  Users,
  BackgroundImageStore,
  UserDraftsStore,
} from "@prismshadow/penguin-library-auth";
import { MessagingBindings } from "@prismshadow/penguin-library-messaging";
import { OrgCache } from "@prismshadow/penguin-library-organization";
import { PreviewModule, PreviewTokens } from "./http/routes/preview.js";
import { Http, HttpModule, type HttpErrorSink } from "./http/app.js";
import type { ProjectAccessProbe } from "@prismshadow/penguin-library-http/attribution";
import { HealthRoutes } from "./http/routes/health.js";
import { WebModule, WebShell } from "./http/routes/contributions.js";
import { AgentApiModule } from "./amsp/module.js";

/**
 * The platform's module tree: the root module and its children, in one place.
 *
 * The root provides nothing and requires nothing itself; it exists so the children have a
 * scope to see each other in, and its create() — which runs LAST, after every child — does
 * the App-wide steps that need the whole tree up (the trace
 * adoption sweep, the machine sweeps). Everything else a module used to reach through
 * `AppDeps` it now names in its manifest.
 */

/**
 * The App-wide steps that need the whole business tree up, as a component of its own:
 * requiring what it sweeps puts it after those nodes in dependency order, and typed by
 * their classes — nothing reaches into a sibling by name.
 */
@Component()
export class Startup {
  @Use() private readonly scheduler!: Scheduling;
  @Use() private readonly orgScheduler!: OrgScheduler;
  @Use() private readonly sessionService!: SessionServiceIface;
  @Use() private readonly machines!: Machines;
  @Use() private readonly errors!: Errors;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly agents!: AgentLifecycle;
  @Use() private readonly paths!: Paths;
  @Use() private readonly sessionIndex!: SessionIndex;
  @Use() private readonly agentApi!: AgentApi;
  @Use() private readonly dataMigrations!: ProjectDataMigrations;

  async setup() {
    // Every Project's config through the server's read path once, before anything opens one:
    // its one-time migrations (core's, and the server's own that need the catalog) write back
    // there, and a Session the schedulers resume reads its file with core's loader, which runs
    // only core's. A failure must not block the boot; each file is read again, and written
    // back, at its next read through the server. Goes with the migrations at 0.3.0.
    await this.projectConfig.migrateStoredConfigs().catch((err: unknown) => {
      this.errors.record({ source: "process", err, code: "config_migration_failed" });
    });
    // Every thinking level a Project left unset, written out once (thinking-level-migration.ts;
    // kept until 1.0), after the config migrations above and before anything opens a Session.
    // A Project that fails is left unfinished for the next start; the others go on.
    for (const { id } of await listProjectDirs(this.paths.root).catch(() => [])) {
      await migrateThinkingLevelsOnce({
        ledger: this.dataMigrations,
        root: this.paths.root,
        projectId: id,
        projectConfig: this.projectConfig,
        sessions: this.sessionIndex,
        agentApi: this.agentApi,
        now: () => new Date().toISOString(),
      }).catch((err: unknown) => {
        this.errors.record({ source: "process", err, code: "thinking_level_migration_failed" });
      });
    }
    // Schedule scheduler: startup reconciliation (missed, don't backfill) + periodic scan; and
    // company mode's scheduler, with the same lifetime and the same startup rule (reconcile
    // once, no backfill), only active while this App is. Neither first pass is on the boot
    // path: a pass can fire a missed slot, and a fire can reach the network (a model's
    // credential refresh) before it is queued — the port is announced and local pages are
    // served without waiting on it. Each pass still runs, here, as the platform comes up.
    void this.scheduler.start().catch((err: unknown) => {
      this.errors.record({ source: "process", err, code: "scheduler_start_failed" });
    });
    void this.orgScheduler.start().catch((err: unknown) => {
      this.errors.record({ source: "process", err, code: "org_scheduler_start_failed" });
    });
    // Startup adoption sweep: fold Trace-only Sessions into the index. Fire-and-forget —
    // a broken trace shard must not block the boot.
    void this.sessionService.adoptUnmanagedTraceSessions().catch((err: unknown) => {
      this.errors.record({ source: "process", err, code: "trace_adoption_failed" });
    });
    // Deleted Agents whose files a stopped process had not finished removing: removed now, in
    // the background, the way the delete itself removes them.
    void this.agents.resumeDeletions().catch((err: unknown) => {
      this.errors.record({ source: "process", err, code: "agent_purge_failed" });
    });
    // Machines, in one sweep (machines/service.ts start()): a push here is a push everywhere,
    // so this App booting hands the same build on to any machine still carrying a different
    // one, and then re-holds every connection the record says was held — the generation
    // before closed what it opened on its way out. Without this, every push and every
    // restart leaves each machine disconnected until someone connects it by hand.
    // Fire-and-forget for the same reason as the adoption sweep: a host that is slow to
    // answer must not hold up the App that serves everything else.
    void this.machines.start().catch((err: unknown) => {
      this.errors.record({ source: "process", err, code: "machines_reconnect_failed" });
    });
  }
}

/**
 * The tree, grouped by mechanism. Each group is a @Module whose `exports` are the
 * interfaces its children offer the rest of the tree; everything else in a group — the
 * repos, the seams a test replaces, the route components — is visible only inside it.
 * A whole group is replaceable, and so is any node inside one.
 */
/** Runtime-owned capabilities exposed to the platform tree: config, SQLite db, server identity, scope nodes, channels, proxy, HMR, desktop, auth state, and clock. */
@Module({
  children: [
    RuntimeConfig,
    ScopeSchema,
    DbModule,
    DataRootModule,
    ServerIdentityModule,
    ScopeIdsRepo,
    ScopeNodesRepo,
    RuntimeChannels,
    RuntimeProxy,
    RuntimeHmr,
    RuntimeHmrControl,
    RuntimeDesktop,
    RuntimeAuthState,
    RuntimeResourceGroups,
    ConsoleLog,
    SystemClock,
    ConfigPaths,
    RootDataLayout,
  ],
  exports: [
    Config,
    Db,
    Channels,
    ServerIdentity,
    ScopeIds,
    ScopeNodes,
    Proxy,
    Hmr,
    HmrControl,
    Desktop,
    AuthState,
    ResourceGroups,
    Log,
    Clock,
    Paths,
    DataLayout,
  ],
})
export class RuntimeModule {}

/** User identity, password hashing, auth sessions, live streams, and admin/auth/remote routes. */
@Module({
  children: [
    UsersRepo,
    AuthSessionsRepo,
    ScryptHasher,
    LiveStreamRegistry,
    AuthorizerService,
    PasswordFactorProvider,
    AuthServiceProvider,
    AdminService,
    AdminRoutes,
    AuthRoutes,
  ],
  exports: [
    Users,
    AuthSessions,
    Auth,
    Authenticator,
    Authorizer,
    Admin,
    PasswordHasher,
    LiveStreams,
  ],
})
export class IdentityModule {}

/** Bridges `Access` to `HttpModule.accessProbe` in the server tree so `ProjectAccess` stays HTTP-agnostic. */
@Component({
  contributes: {
    "HttpModule.accessProbe": [{ id: "HttpAccessProbeAdapter.probe" }],
  },
})
export class HttpAccessProbeAdapter {
  @Use() private readonly access!: Access;
  @Bind("HttpAccessProbeAdapter.probe") probe!: ProjectAccessProbe;
  setup(): void {
    this.probe = { canAccess: (userId, projectId) => this.access.canAccess(userId, projectId) };
  }
}

/** Projects, membership access control, model catalog/promotions, project settings, app seeds, and project routes. */
@Module({
  children: [
    ProjectsRepo,
    ModelPromotionsRepo,
    ModelOffPeakRepo,
    ModelProviderAuthTokensRepo,
    MembersRepo,
    AgentsRepo,
    ProjectAccess,
    ProjectNotifierProvider,
    SystemAgentAppData,
    HostAppSeeds,
    ProjectServiceProvider,
    ProjectConfigServiceProvider,
    ModelOAuthProvider,
    PlatformAuthProvider,
    ModelScopeAuthProvider,
    ProjectsRoutes,
    ProjectAdminRoutes,
    HttpAccessProbeAdapter,
  ],
  exports: [
    Projects,
    Members,
    AgentIndex,
    Access,
    ProjectLifecycle,
    ProjectConfigStore,
    ModelProviderAuthTokens,
    ModelOffPeakSchedules,
    ModelOAuth,
    PlatformAuth,
    ModelScopeAuth,
    InitialProjectProvisioner,
    ProjectEvents,
    AppData,
    AppSeeds,
  ],
})
export class ProjectsModule {}

/** Session lifecycle, driver registry, agent state store, schedules, title generation, and session/scheduler HTTP routes. */
@Module({
  children: [
    SessionsRepo,
    SessionSources,
    SessionDriverRegistry,
    AgentStateStore,
    SchedulesRepo,
    Scheduler,
    CoreSessionLoaders,
    DefaultTitleGenerators,
    SessionsModule,
    SessionApiRoutes,
    SchedulerRoutes,
    EventsRoutes,
    HostAgentTasksProvider,
  ],
  exports: [
    SessionIndex,
    SessionOrigins,
    SessionDrivers,
    AgentState,
    Schedules,
    Scheduling,
    Sessions,
    SessionServiceIface,
    SessionEnv,
    SessionActivity,
    ScheduleTaskRunner,
    ScheduleSessionCreator,
    MessagingTaskRunner,
    OrgRuns,
    OrgSessions,
    ProjectRuns,
    AgentTasks,
  ],
})
export class SessionRuntimeModule {}

/**
 * What an account keeps on the server beside its preferences: unsent drafts and the custom
 * background image. A group of its own rather than part of the settings group, so a stand-in
 * for the settings store does not have to stand in for these too.
 */
@Module({
  children: [UserDraftsRepo, BackgroundImagesRepo],
  exports: [UserDraftsStore, BackgroundImageStore],
})
export class AccountDataModule {}

/**
 * Plugin configuration as a group of its own, beside the settings it is stored in: a plugin
 * that stands in for the settings group replaces the store, not the schema-and-watch layer
 * over it, and a plugin's manifest names this module as where `PluginConfig` comes from.
 */
@Module({
  children: [PluginConfigProvider, PluginConfigPage],
  exports: [PluginConfig, PluginConfigAdmin],
})
export class PluginConfigModule {}

/**
 * Plugin sources as a group of their own: the settings node declares the group and applies
 * it to the installer, and needs plugin configuration (and through it the database), so it
 * sits above it — the same shape the sandbox settings' module has.
 */
@Module({
  children: [PluginSourceSettings, PluginMirrorSettings],
  exports: [],
})
export class PluginSourceSettingsModule {}

/**
 * The plugin index's sources as a settings group, and the reader the listing and the install
 * face ask per request: above the config store (it reads the document) and beside the routes
 * that consume it.
 */
@Module({
  children: [PluginIndexSettings, StoredIndexSources],
  exports: [IndexSources],
})
export class PluginIndexModule {}

/**
 * Sandbox settings as a group of their own: the sandbox service boots on the capability-free
 * floor, while its settings group and the node applying it need plugin configuration (and
 * through it the database), so they sit above it.
 */
@Module({
  children: [SandboxSettings, SandboxSettingsStatus],
  exports: [],
})
export class SandboxSettingsModule {}

/** Agent State Git engine preference settings group and live engine status reporter. */
@Module({
  children: [AgentStateHistorySettings, AgentStateHistorySettingsStatus],
  exports: [],
})
export class AgentStateHistorySettingsModule {}

/** Bridges `Errors` to `HttpModule.errorSink` in the server tree so `ErrorRecorder` stays HTTP-agnostic. */
@Component({
  contributes: {
    "HttpModule.errorSink": [{ id: "HttpErrorSinkAdapter.sink" }],
  },
})
export class HttpErrorSinkAdapter {
  @Use() private readonly errors!: Errors;
  @Bind("HttpErrorSinkAdapter.sink") sink!: HttpErrorSink;
  setup(): void {
    this.sink = { record: (args) => this.errors.record(args) };
  }
}

/** Error logging and token/cost usage recording and query services. */
@Module({
  children: [
    ErrorsRepo,
    ErrorRecorder,
    HttpErrorSinkAdapter,
    UsageRepo,
    UsageRecorder,
    UsageServiceProvider,
  ],
  exports: [ErrorLog, Errors, UsageStore, UsageRecording, UsageQueries],
})
export class ObservabilityModule {}

/** Session trace indexing and trace history read services. */
@Module({
  children: [TraceIndexRepo, TraceIndexServiceProvider, TraceServiceProvider],
  exports: [TraceIndexStore, TraceIndex, Traces],
})
export class TracesModule {}

/** Agent configuration, snapshots, lifecycle, memory, installed skills, and agent HTTP routes. */
@Module({
  children: [
    AgentConfigServiceProvider,
    SnapshotServiceProvider,
    AgentServiceProvider,
    DeletingFoldersService,
    MemoryServiceProvider,
    InstalledAgentSkillsProvider,
    AgentRoutes,
  ],
  exports: [AgentConfig, Snapshots, AgentLifecycle, Memory, DeletingFolders, AgentSkills],
})
export class AgentsModule {}

/** Workspace file access, desktop file reveal, and preview token issuance. */
@Module({
  children: [WorkspaceFilesService, RevealService, PreviewModule],
  exports: [WorkspaceFiles, FileReveal, PreviewTokens],
})
export class WorkspaceModule {}

/** External messaging connectors (Feishu, Telegram, QQ, WeChat), account stores, and message routing. */
@Module({
  children: [
    FeishuSdkProvider,
    TelegramTransportProvider,
    QQTransportProvider,
    QQScanTransportProvider,
    WeChatTransportProvider,
    WeChatScanTransportProvider,
    DefaultMessagingTuning,
    MessagingBindingsRepo,
    MessagingConversationsRepo,
    MessagingModule,
    MessagingAccountsModule,
  ],
  exports: [Messaging, MessagingBindings],
})
export class MessagingHubModule {}

/**
 * Company mode: the organization runtime, its routes and the caches they project into.
 * The caches are the group's own store — only the four members the session runtime and
 * Project deletion reach for leave the group, as OrgCache.
 */
@Module({
  children: [OrgCacheRepo, OrganizationModule, OrgRoutes],
  exports: [OrgCache, OrgService, OrgScheduler],
})
export class CompanyModule {}

/**
 * The HTTP core: the assembled request surface, and the platform routes that live closest
 * to it — the hot-update push, the public health answer, the boot-identity handshake, the
 * version report. It requires nothing of the business groups: the auth it gates with is the
 * Authenticator contract, and its error handling's sink and access probe arrive as
 * contributions (HttpModule.errorSink, HttpModule.accessProbe).
 */
@Module({
  children: [HttpModule, HmrRoutes, HealthRoutes, HandshakeRoutes, VersionRoutes],
  exports: [Http],
})
export class HttpCoreModule {}

/**
 * The old `ApiModule` name, kept as an export alias for installed runtimes that look up
 * `tree.api("ApiModule", "Http")` across a hot push. Wrapped in `ApiModuleAliasModule` (no
 * exports) so `PlatformModule` siblings never see a second `Http` provider during implicit DI.
 */
@Module({ name: "ApiModule" })
export class ApiModuleCompat {
  @Use(HttpCoreModule) private readonly surface!: Http;
  @Provide() Http!: Http;
  setup(): void {
    this.Http = this.surface;
  }
}

@Module({ children: [ApiModuleCompat] })
export class ApiModuleAliasModule {}

/**
 * The web shell: the pages and their contributions, the installs and host commands, the
 * per-user preferences and account data, the languages, and the signed-in person's own
 * routes. The business groups' routes stand beside it, not inside it.
 */
@Module({
  children: [WebModule, AccountDataModule, CommandRoutes, MeRoutes],
  exports: [WebShell, UserDraftsStore, BackgroundImageStore],
})
export class WebShellModule {}

/**
 * The desktop bridge: the host's update plumbing and the routes the desktop shell speaks —
 * its tray, window, privacy settings and update surfaces. Nothing else mounts these.
 */
@Module({
  children: [
    GlobalFetch,
    UpdateCheckService,
    UpdateJobService,
    VersionUpdateRoutes,
    DesktopRoutes,
    DesktopUpdateRoutes,
    DesktopTrayRoutes,
    DesktopPrivacySettingsRoutes,
    DesktopWindowRoutes,
  ],
  exports: [UpdateCheck, UpdateJob],
})
export class DesktopBridgeModule {}

/**
 * The plugin market: the marketplace, registry and installed-plugin routes, the CLI's plugin
 * commands, the system-app modules and the harness history they read. Sits above the
 * Projects, Agents and Workbenches groups it reads.
 */
@Module({
  children: [
    PluginRoutes,
    PluginRegistryRoutes,
    NpmPluginPackages,
    InstalledPluginRoutes,
    AdminPluginRoutes,
    PluginCliCommandsProvider,
    PluginMarketRoutes,
    HarnessHistoryServiceProvider,
  ],
  exports: [HarnessHistoryIface],
})
export class PluginMarketModule {}

/**
 * Workbenches; the Agent State history behind their versions (`AgentStateHistoryModule`) sits
 * above, next to the other groups: it provides the `engines` slot a plugin contributes a faster
 * engine to (@prismshadow/penguin-library-workbench/engines), and the Agent service and the API
 * routes read it too.
 */
@Module({
  children: [WorkbenchPlatformTableProvider, WorkbenchService, WorkbenchRoutes],
  exports: [Workbenches],
})
export class WorkbenchesModule {}

/**
 * What a plugin's model tools stand on: the bindings plugins declare, and requests to a Project
 * model outside a chat turn. A group of its own, above the Projects, Sessions and usage it reads
 * and the machines its bindings travel to; no operation is named here — those are the plugins'.
 */
@Module({
  children: [ToolModelBindingsProvider, ProjectModelRequestsService],
  exports: [ToolModelBindings, ProjectModelRequests],
})
export class ModelToolsModule {}

/**
 * The server's theme packs: the store under the data root and the routes over it. Its own group:
 * nothing else reads the store, and a pack is a per-server web resource, not a plugin.
 */
@Module({
  children: [ThemeRoutes],
  exports: [],
})
export class ThemesModule {}

/**
 * A library plugin's server modules, brought along by an install on an Agent (PRFC-0031): the
 * ledger of requests and decisions, the record of preinstalled modules handled per Project
 * (PRFC-0030), the service that applies the rule, the member's and the administrator's
 * routes, and the slot a module declares the system app it provides in (`SystemAppModule.apps`). Its own group: the Agent service and the installed-plugins routes
 * reach it as `PluginModules`, and nothing else reads the ledger.
 */
@Module({
  children: [PluginModulesServiceProvider, PluginModuleRoutes, SystemAppModule],
  exports: [PluginModules],
})
export class PluginModulesModule {}

/** The root: provides nothing and requires nothing; it exists so the groups have a scope to see each other in. */
@Module({
  children: [
    RuntimeModule,
    PluginConfigModule,
    PluginSourceSettingsModule,
    PluginIndexModule,
    IdentityModule,
    ProjectsModule,
    SessionRuntimeModule,
    ObservabilityModule,
    TracesModule,
    AgentsModule,
    AgentStateHistoryModule,
    WorkspaceModule,
    MessagingHubModule,
    CompanyModule,
    HttpCoreModule,
    ApiModuleAliasModule,
    WebShellModule,
    DesktopBridgeModule,
    PluginMarketModule,
    SemanticIdModule,
    SuggestIdRoutes,
    PluginLibraryModule,
    PluginModulesModule,
    DocsModule,
    SandboxModule,
    SandboxSettingsModule,
    AgentStateHistorySettingsModule,
    TerminalModule,
    MachinesModule,
    TerminalRelay,
    SessionForwardRoutes,
    HistoryRoutes,
    HistoryLinesRoutes,
    WorkbenchesModule,
    ModelToolsModule,
    ThemesModule,
    AgentApiModule,
    Startup,
  ],
})
export class PlatformModule {}

/**
 * The platform tree as the booter takes it: the runtime nodes pre-built over the claimed
 * capabilities, the claim's replacements standing in for the nodes a test names, and
 * plugin modules appended under the root.
 */
export function platformDef(
  caps: HmrCapabilities,
  adoptable: (group: string) => boolean,
  plugins: ModuleDef[] = [],
  replace: ReadonlyMap<string, ModuleDef> = new Map(),
  /** The platform's own re-assembly (hmr/platform.ts); a test tree that never re-assembles writes the change and answers false. */
  reassemble: (change?: ReassemblyChange) => Promise<boolean> = async (change) => {
    await change?.write();
    return false;
  },
  /** Nodes the previous App hands over, booted as they are in place of fresh ones (hmr/platform.ts: the Agent state). */
  inherited: ReadonlyMap<ModuleClass, object> = new Map(),
): ModuleDef {
  // The plugin library's reader lives in the library package's own copy of core, so the
  // three places its boot named on the server's copy (hmr/platform.ts) are named here on
  // the library's too: the library a hot push carried, the server package's dependencies,
  // and the data root's plugin prefix.
  configurePluginLibraryHost({
    pushed: pushedLibraryDir(caps.hmr.assetsDir()),
    host: serverPackageDir(),
    installedPrefix: pluginsPrefix(caps.config.root),
  });
  setRipgrepAssetsSource(() => {
    const pushed = caps.hmr.assetsDir() ?? null;
    if (pushed === null) throw new Error("no assets directory available");
    return createRequire(path.join(unpackedAssetsDir(pushed), "index.mjs"));
  });
  const instances = new Map<ModuleClass, object>([
    [RuntimeConfig, new RuntimeConfig(caps)],
    [DbModule, new DbModule(caps.db)],
    [DataRootModule, new DataRootModule(caps.config.root)],
    [RuntimeChannels, new RuntimeChannels(caps)],
    [RuntimeProxy, new RuntimeProxy(caps)],
    [RuntimeHmr, new RuntimeHmr(caps)],
    [RuntimeHmrControl, new RuntimeHmrControl(caps)],
    // Only these plugin adapters get the host callback. It is not a tree capability.
    [AdminPluginRoutes, new AdminPluginRoutes(reassemble)],
    [InstalledPluginRoutes, new InstalledPluginRoutes(reassemble)],
    [PluginModulesServiceProvider, new PluginModulesServiceProvider(reassemble)],
    [RuntimeDesktop, new RuntimeDesktop(caps)],
    [RuntimeAuthState, new RuntimeAuthState(caps)],
    [RuntimeResourceGroups, new RuntimeResourceGroups(adoptable)],
  ]);
  for (const [cls, instance] of inherited) instances.set(cls, instance);
  for (const [cls, instance] of caps.replacements) instances.set(cls, instance);
  return moduleDefOf(PlatformModule, {
    manifests: table.modules as ManifestTable,
    instances,
    extra: plugins,
    replace,
  });
}
