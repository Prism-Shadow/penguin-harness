import { Component, Module, moduleDefOf, Use } from "@prismshadow/penguin-core/kernel";
import type { ManifestTable, ModuleClass, ModuleDef } from "@prismshadow/penguin-core/kernel";
import table from "./ifaces.json" with { type: "json" };
import type { HmrCapabilities, ReassemblyChange } from "./hmr/capabilities.js";
import {
  ConfigPaths,
  ConsoleLog,
  RuntimeAuthState,
  RuntimeChannels,
  RuntimeConfig,
  RuntimeDb,
  RuntimeDesktop,
  RuntimeHmr,
  RuntimeHmrControl,
  AppReassembly,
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
  Reassembly,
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
import { DiscordTransportProvider } from "@prismshadow/penguin-library-messaging/discord-connector";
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
  HttpFetch,
  UpdateCheckService,
  VersionRoutes,
  UpdateCheck,
} from "./services/update-check-service.js";
import { UpdateJobService } from "./services/update-job.js";
import { HarnessHistoryServiceProvider } from "./services/harness-history.js";
import { DocsModule } from "./services/docs-sync.js";
import { UsersRepo } from "@prismshadow/penguin-library-auth/repos/users";
import { AuthSessionsRepo } from "@prismshadow/penguin-library-auth/repos/auth-sessions";
import { ServerSettingsRepo } from "@prismshadow/penguin-library-setting/repos/server-settings";
import { UiPrefsRepo } from "@prismshadow/penguin-library-setting/repos/ui-prefs";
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
import { HarnessStatusRoutes } from "./http/routes/harness-status.js";
import { BrowserErrorRoutes } from "./http/routes/browser-errors.js";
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
import { SystemStatusService } from "./services/system-status.js";
import { ProjectRuns, ProjectServiceProvider } from "./services/project-service.js";
import { AuthServiceProvider, InitialProjectProvisioner } from "./auth/service.js";
import { AdminService } from "@prismshadow/penguin-library-auth/admin-service";
import {
  Scheduler,
  ScheduleSessionCreator,
  ScheduleTaskRunner,
} from "@prismshadow/penguin-library-platform/scheduler";
import { AgentConfigServiceProvider } from "./services/agent-config-service.js";
import { SnapshotServiceProvider } from "./services/snapshot-service.js";
import { AgentRoutes } from "./services/agent-routes.js";
import { PullRequestService } from "./services/pull-request-service.js";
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
import { PortForwardsModule } from "./port-forwards/module.js";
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
import { RemoteRoutes } from "@prismshadow/penguin-library-setting/remote-routes";
import {
  DesktopPrivacySettingsRoutes,
  DesktopRoutes,
  DesktopTrayRoutes,
  DesktopUpdateRoutes,
  DesktopWindowRoutes,
} from "./http/routes/desktop.js";
import { CommandRoutes } from "./http/routes/command.js";
import { InstallRoutes } from "@prismshadow/penguin-library-setting/install-routes";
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
import { PluginModuleRequestsRepo } from "@prismshadow/penguin-library-setting/repos/plugin-module-requests";
import { PluginModulePreinstallsRepo } from "@prismshadow/penguin-library-setting/repos/plugin-module-preinstalls";
import { ProjectDataMigrationsRepo } from "@prismshadow/penguin-library-setting/repos/project-data-migrations";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import { migrateThinkingLevelsOnce } from "./services/thinking-level-migration.js";
import { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import { PluginModulesServiceProvider } from "./services/plugin-modules.js";
import { PluginModuleRoutes } from "@prismshadow/penguin-library-plugin/routes/plugin-modules";
import { SuggestIdRoutes } from "@prismshadow/penguin-library-project/suggest-id";
import { PluginMarketRoutes } from "./http/routes/plugin-market.js";
import { SemanticIdModule } from "@prismshadow/penguin-library-project/semantic-id-kinds";
import { StartPageModule } from "@prismshadow/penguin-library-setting/start-page";
import { AppData, SystemAgentAppData } from "@prismshadow/penguin-library-setting/app-data";
import { AppSeeds, HostAppSeeds } from "./services/app-seeds.js";
import { AgentTasks, HostAgentTasksProvider } from "./services/agent-tasks.js";
import { AgentSkills, InstalledAgentSkillsProvider } from "./services/agent-skills.js";
import { LanguageRoutes } from "@prismshadow/penguin-library-setting/languages-routes";
import { Languages, LanguagesModule } from "@prismshadow/penguin-library-setting/languages-service";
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
import { WorkflowLoader } from "./mechanisms/workflows.js";
import { WorkflowLoaderService } from "./workflows/loader.js";
import { Workbenches } from "@prismshadow/penguin-library-workbench";
import { WorkbenchService } from "@prismshadow/penguin-library-workbench/service";
import { AgentStateHistoryModule } from "@prismshadow/penguin-library-workbench/engines";
import {
  AgentStateHistorySettings,
  AgentStateHistorySettingsStatus,
} from "./workbenches/settings.js";
import { WorkbenchPlatformTableProvider, WorkbenchRoutes } from "./workbenches/routes.js";
import { AgentPackages } from "./mechanisms/packages.js";
import { AgentPackageService } from "./packages/service.js";
import { PackageRoutes } from "./packages/routes.js";
import { GhCliRunner } from "./packages/gh.js";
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
import { FileReveal, PullRequests, WorkspaceFiles } from "./mechanisms/workspace.js";
import {
  ProjectDataMigrations,
  Settings,
  UiPrefsStore,
} from "@prismshadow/penguin-library-setting";
import {
  Admin,
  Auth,
  AuthSessions,
  Users,
  BackgroundImageStore,
  UserDraftsStore,
} from "@prismshadow/penguin-library-auth";
import { MessagingBindings } from "@prismshadow/penguin-library-messaging";
import { OrgCache, OrgGateway } from "@prismshadow/penguin-library-organization";
import { PreviewModule, PreviewTokens } from "./http/routes/preview.js";
import { Http, HttpModule } from "./http/app.js";
import { Telemetry } from "./mechanisms/telemetry.js";
import { TelemetryService } from "./telemetry/service.js";
import { TelemetryRoutes } from "./telemetry/routes.js";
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
  @Use() private readonly telemetry?: Telemetry;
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
    const adoption = this.sessionService.adoptUnmanagedTraceSessions().catch((err: unknown) => {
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
    const machines = this.machines.start().catch((err: unknown) => {
      this.errors.record({ source: "process", err, code: "machines_reconnect_failed" });
    });
    // Telemetry's boot.quiet: until both sweeps have settled (each already catches its own).
    void this.telemetry?.span("boot.quiet", {}, () => Promise.all([adoption, machines]));
  }
}

/**
 * The tree, grouped by mechanism. Each group is a @Module whose `exports` are the
 * interfaces its children offer the rest of the tree; everything else in a group — the
 * repos, the seams a test replaces, the route components — is visible only inside it.
 * A whole group is replaceable, and so is any node inside one.
 */
/** Runtime-owned capabilities exposed to the platform tree: config, SQLite db, channels, proxy, HMR, desktop, auth state, and clock. */
@Module({
  children: [
    RuntimeConfig,
    RuntimeDb,
    RuntimeChannels,
    RuntimeProxy,
    RuntimeHmr,
    RuntimeHmrControl,
    AppReassembly,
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
    Proxy,
    Hmr,
    HmrControl,
    Reassembly,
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

/** User identity, password hashing, auth sessions, live streams, and admin/me/auth/remote routes. */
@Module({
  children: [
    UsersRepo,
    AuthSessionsRepo,
    ScryptHasher,
    LiveStreamRegistry,
    AuthServiceProvider,
    AdminService,
    AdminRoutes,
    MeRoutes,
    AuthRoutes,
    RemoteRoutes,
  ],
  exports: [Users, AuthSessions, Auth, Admin, PasswordHasher, LiveStreams],
})
export class IdentityModule {}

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
    ProjectDataMigrationsRepo,
    ProjectServiceProvider,
    ProjectConfigServiceProvider,
    ModelOAuthProvider,
    PlatformAuthProvider,
    ModelScopeAuthProvider,
    ProjectsRoutes,
    ProjectAdminRoutes,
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
    // The one-time migrations' ledger: Startup runs the thinking-level one with it.
    ProjectDataMigrations,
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

/** Server-wide settings and per-user UI preferences repositories. */
@Module({
  children: [ServerSettingsRepo, UiPrefsRepo],
  exports: [Settings, UiPrefsStore],
})
export class SettingsModule {}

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

/** Telemetry (PRFC-0008): the switch, the in-memory sample buffer and its admin read route. */
@Module({
  children: [TelemetryService, TelemetryRoutes],
  exports: [Telemetry],
})
export class TelemetryModule {}

/** Agent State Git engine preference settings group and live engine status reporter. */
@Module({
  children: [AgentStateHistorySettings, AgentStateHistorySettingsStatus],
  exports: [],
})
export class AgentStateHistorySettingsModule {}

/** Error logging and token/cost usage recording and query services. */
@Module({
  children: [ErrorsRepo, ErrorRecorder, UsageRepo, UsageRecorder, UsageServiceProvider, BrowserErrorRoutes],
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
  children: [WorkspaceFilesService, RevealService, PullRequestService, PreviewModule],
  exports: [WorkspaceFiles, FileReveal, PullRequests, PreviewTokens],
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
    DiscordTransportProvider,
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
  exports: [OrgCache, OrgService, OrgScheduler, OrgGateway],
})
export class CompanyModule {}

/** Top-level HTTP composition module wiring Hono routes, start page, web assets, HMR, plugins, and agent API. */
@Module({
  children: [
    GlobalFetch,
    UpdateCheckService,
    UpdateJobService,
    HarnessHistoryServiceProvider,
    HttpModule,
    StartPageModule,
    WebModule,
    InstallRoutes,
    HandshakeRoutes,
    VersionRoutes,
    HmrRoutes,
    DesktopRoutes,
    CommandRoutes,
    DesktopUpdateRoutes,
    DesktopTrayRoutes,
    DesktopPrivacySettingsRoutes,
    DesktopWindowRoutes,
    PluginRoutes,
    PluginRegistryRoutes,
    NpmPluginPackages,
    InstalledPluginRoutes,
    AdminPluginRoutes,
    PluginCliCommandsProvider,
    PluginMarketRoutes,
    SemanticIdModule,
    SuggestIdRoutes,
    LanguagesModule,
    LanguageRoutes,
    SystemStatusService,
    HarnessStatusRoutes,
  ],
  exports: [Http, WebShell, UpdateCheck, HttpFetch],
})
export class ApiModule {}

/**
 * Workbenches; the Agent State history behind their versions (`AgentStateHistoryModule`) sits
 * above, next to the other groups: it provides the `engines` slot a plugin contributes a faster
 * engine to (@prismshadow/penguin-library-workbench/engines), and the Agent service and the API
 * routes read it too.
 */
@Module({
  children: [WorkflowLoaderService],
  exports: [WorkflowLoader],
})
export class WorkflowsModule {}

@Module({
  children: [WorkbenchPlatformTableProvider, WorkbenchService, WorkbenchRoutes],
  exports: [Workbenches],
})
export class WorkbenchesModule {}

@Module({
  children: [GhCliRunner, AgentPackageService, PackageRoutes],
  exports: [AgentPackages],
})
export class PackagesModule {}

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
  children: [
    PluginModuleRequestsRepo,
    PluginModulePreinstallsRepo,
    PluginModulesServiceProvider,
    PluginModuleRoutes,
    SystemAppModule,
  ],
  exports: [PluginModules],
})
export class PluginModulesModule {}

/** The root: provides nothing and requires nothing; it exists so the groups have a scope to see each other in. */
@Module({
  children: [
    RuntimeModule,
    SettingsModule,
    TelemetryModule,
    AccountDataModule,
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
    ApiModule,
    PluginLibraryModule,
    PluginModulesModule,
    DocsModule,
    SandboxModule,
    SandboxSettingsModule,
    AgentStateHistorySettingsModule,
    TerminalModule,
    MachinesModule,
    PortForwardsModule,
    TerminalRelay,
    WorkflowsModule,
    SessionForwardRoutes,
    HistoryRoutes,
    HistoryLinesRoutes,
    WorkbenchesModule,
    ModelToolsModule,
    ThemesModule,
    AgentApiModule,
    PackagesModule,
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
    [RuntimeDb, new RuntimeDb(caps)],
    [RuntimeChannels, new RuntimeChannels(caps)],
    [RuntimeProxy, new RuntimeProxy(caps)],
    [RuntimeHmr, new RuntimeHmr(caps)],
    [RuntimeHmrControl, new RuntimeHmrControl(caps)],
    [AppReassembly, new AppReassembly(reassemble)],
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
