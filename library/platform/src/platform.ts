import { Component, Module, moduleDefOf, Use } from "@prismshadow/penguin-core/kernel";
import type { ManifestTable, ModuleClass, ModuleDef } from "@prismshadow/penguin-core/kernel";
import type {
  HmrCapabilities,
  ReassemblyChange,
} from "@prismshadow/penguin-server/hmr/capabilities";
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
} from "@prismshadow/penguin-server/hmr/capabilities";
import { ScryptHasher, PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import { LiveStreamRegistry, LiveStreams } from "@prismshadow/penguin-library-auth/live-streams";
import { Messaging, MessagingTaskRunner } from "@prismshadow/penguin-library-messaging/bridge";
import {
  DefaultMessagingTuning,
  MessagingAccountsModule,
  MessagingModule,
} from "./messaging/module.js";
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
import { PluginCliCommandsProvider } from "@prismshadow/penguin-server/plugin/cli-commands";
import {
  ToolModelBindings,
  ToolModelBindingsProvider,
} from "@prismshadow/penguin-server/services/tool-model-bindings";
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
} from "./session-manager.js";
import {
  GlobalFetch,
  UpdateCheckService,
  VersionRoutes,
  UpdateCheck,
} from "@prismshadow/penguin-server/services/update-check-service";
import { UpdateJobService } from "@prismshadow/penguin-server/services/update-job";
import { HarnessHistoryServiceProvider } from "@prismshadow/penguin-server/services/harness-history";
import { UsersRepo } from "@prismshadow/penguin-library-auth/repos/users";
import { AuthSessionsRepo } from "@prismshadow/penguin-library-auth/repos/auth-sessions";
import { ServerSettingsRepo } from "@prismshadow/penguin-library-setting/repos/server-settings";
import { UiPrefsRepo } from "@prismshadow/penguin-library-setting/repos/ui-prefs";
import { UserDraftsRepo } from "@prismshadow/penguin-library-auth/repos/user-drafts";
import { BackgroundImagesRepo } from "@prismshadow/penguin-library-auth/repos/background-images";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ProjectsRepo } from "@prismshadow/penguin-library-project/repos/projects";
import { ModelPromotionsRepo } from "@prismshadow/penguin-library-model/repos/model-promotions";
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
import { ErrorRecorder } from "@prismshadow/penguin-library-session/runtime/error-recorder";
import { UsageRecorder } from "@prismshadow/penguin-server/runtime/usage-recorder";
import { UsageServiceProvider } from "@prismshadow/penguin-server/services/usage-service";
import { ProjectConfigServiceProvider } from "@prismshadow/penguin-server/services/project-config-service";
import { ModelOAuthProvider } from "@prismshadow/penguin-server/services/model-oauth-service";
import {
  PlatformAuth,
  PlatformAuthProvider,
} from "@prismshadow/penguin-server/services/platform-auth-service";
import {
  ModelScopeAuth,
  ModelScopeAuthProvider,
} from "@prismshadow/penguin-server/services/modelscope-auth-service";
import { TraceIndexServiceProvider } from "@prismshadow/penguin-server/services/trace-index";
import { TraceServiceProvider } from "@prismshadow/penguin-server/services/trace-service";
import { WorkspaceFilesService } from "@prismshadow/penguin-library-workspace/workspace-files-service";
import { RevealService } from "@prismshadow/penguin-server/services/reveal-path";
import { ProjectAccess } from "@prismshadow/penguin-library-project/access";
import { ProjectNotifierProvider } from "@prismshadow/penguin-server/services/project-events";
import {
  ProjectRuns,
  ProjectServiceProvider,
} from "@prismshadow/penguin-server/services/project-service";
import {
  AuthServiceProvider,
  InitialProjectProvisioner,
} from "@prismshadow/penguin-server/auth/service";
import { AdminService } from "@prismshadow/penguin-server/services/admin-service";
import { Scheduler, ScheduleSessionCreator, ScheduleTaskRunner } from "./scheduler.js";
import { AgentConfigServiceProvider } from "@prismshadow/penguin-server/services/agent-config-service";
import { SnapshotServiceProvider } from "@prismshadow/penguin-server/services/snapshot-service";
import { AgentRoutes } from "@prismshadow/penguin-server/services/agent-routes";
import { AgentServiceProvider } from "@prismshadow/penguin-server/services/agent-service";
import { DeletingFoldersService } from "@prismshadow/penguin-server/services/deleting-folders";
import { RootDataLayout } from "@prismshadow/penguin-server/services/data-layout";
import { DataLayout } from "@prismshadow/penguin-server/mechanisms/data-layout";
import { DeletingFolders } from "@prismshadow/penguin-server/mechanisms/deleting-folders";
import { SessionActivity } from "@prismshadow/penguin-library-session/runtime/session-activity";
import { MemoryServiceProvider } from "@prismshadow/penguin-server/services/memory-service";
import { ProjectsRoutes } from "@prismshadow/penguin-server/http/routes/dirs";
import { SandboxModule } from "@prismshadow/penguin-server/sandbox/service";
import { SandboxSettings } from "@prismshadow/penguin-server/sandbox/settings-store";
import { SandboxSettingsStatus } from "@prismshadow/penguin-server/sandbox/settings-status";
import { SchedulerRoutes } from "@prismshadow/penguin-server/http/routes/schedules";
import { Machines, MachinesModule } from "@prismshadow/penguin-server/machines/service";
import {
  OrganizationModule,
  OrgScheduler,
  OrgService,
} from "@prismshadow/penguin-server/runtime/organization/service";
import { OrgRoutes } from "@prismshadow/penguin-server/http/routes/organizations";
import { OrgRuns, OrgSessions } from "@prismshadow/penguin-library-organization/runtime/deps";
import { TerminalRelay } from "@prismshadow/penguin-library-machine/terminal-relay";
import { SessionForwardRoutes } from "@prismshadow/penguin-server/machines/session-forward";
import { HistoryLinesRoutes } from "@prismshadow/penguin-server/http/routes/history-lines";
import { HistoryRoutes } from "@prismshadow/penguin-server/http/routes/history";
import { ProjectAdminRoutes } from "@prismshadow/penguin-server/http/routes/projects";
import { AdminRoutes } from "@prismshadow/penguin-server/http/routes/admin";
import { MeRoutes } from "@prismshadow/penguin-server/http/routes/me";
import { AuthRoutes } from "@prismshadow/penguin-server/http/routes/auth";
import { RemoteRoutes } from "@prismshadow/penguin-server/http/routes/remote";
import {
  DesktopPrivacySettingsRoutes,
  DesktopRoutes,
  DesktopTrayRoutes,
  DesktopUpdateRoutes,
  DesktopWindowRoutes,
} from "@prismshadow/penguin-server/http/routes/desktop";
import { CommandRoutes } from "@prismshadow/penguin-server/http/routes/command";
import { InstallRoutes } from "@prismshadow/penguin-server/http/routes/install";
import { HandshakeRoutes } from "@prismshadow/penguin-server/http/routes/handshake";
import { HmrRoutes } from "@prismshadow/penguin-server/hmr/routes";
import { EventsRoutes } from "./routes/events.js";
import {
  PluginRegistryRoutes,
  PluginRoutes,
} from "@prismshadow/penguin-server/http/routes/plugins";
import { InstalledPluginRoutes } from "@prismshadow/penguin-server/http/routes/plugins-installed";
import { AdminPluginRoutes } from "@prismshadow/penguin-server/http/routes/admin-plugins";
import { NpmPluginPackages } from "@prismshadow/penguin-library-plugin/packages";
import { PluginSourceSettings } from "@prismshadow/penguin-library-plugin/source-settings";
import { PluginMirrorSettings } from "@prismshadow/penguin-library-plugin/mirror-settings";
import {
  PluginLibraryModule,
  configurePluginLibraryHost,
} from "@prismshadow/penguin-library-plugin/library-module";
import { serverPackageDir } from "@prismshadow/penguin-server/plugin/library-host";
import { pushedLibraryDir } from "@prismshadow/penguin-server/hmr/asset-archives";
import { pluginsPrefix } from "@prismshadow/penguin-library-plugin/install";
import { SystemAppModule } from "@prismshadow/penguin-library-plugin/system-app-modules";
import { PluginModuleRequestsRepo } from "@prismshadow/penguin-library-setting/repos/plugin-module-requests";
import { PluginModulePreinstallsRepo } from "@prismshadow/penguin-library-setting/repos/plugin-module-preinstalls";
import { ProjectDataMigrationsRepo } from "@prismshadow/penguin-library-setting/repos/project-data-migrations";
import { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import { PluginModulesServiceProvider } from "@prismshadow/penguin-server/services/plugin-modules";
import { PluginModuleRoutes } from "@prismshadow/penguin-server/http/routes/plugin-modules";
import { SuggestIdRoutes } from "@prismshadow/penguin-server/http/routes/suggest-id";
import { PluginMarketRoutes } from "@prismshadow/penguin-server/http/routes/plugin-market";
import { SemanticIdModule } from "@prismshadow/penguin-server/services/semantic-id-kinds";
import { StartPageModule } from "@prismshadow/penguin-server/http/routes/start-page";
import { AppData, SystemAgentAppData } from "@prismshadow/penguin-server/services/app-data";
import { AppSeeds, HostAppSeeds } from "@prismshadow/penguin-server/services/app-seeds";
import {
  AgentTasks,
  HostAgentTasksProvider,
} from "@prismshadow/penguin-server/services/agent-tasks";
import {
  AgentSkills,
  InstalledAgentSkillsProvider,
} from "@prismshadow/penguin-server/services/agent-skills";
import { LanguageRoutes } from "@prismshadow/penguin-server/http/routes/languages";
import { Languages, LanguagesModule } from "@prismshadow/penguin-server/languages/service";
import { TerminalModule } from "@prismshadow/penguin-server/terminal/manager";
import { SessionApiRoutes } from "./routes/sessions.js";
import {
  Access,
  AgentIndex,
  Members,
  ProjectConfigStore,
  ProjectEvents,
  ProjectLifecycle,
  Projects,
} from "@prismshadow/penguin-library-project";
import { ModelOAuth, ModelProviderAuthTokens } from "@prismshadow/penguin-library-model";
import {
  AgentState,
  Schedules,
  Scheduling,
  SessionDrivers,
  SessionIndex,
  SessionOrigins,
} from "@prismshadow/penguin-library-session";
import { Workbenches } from "@prismshadow/penguin-server/mechanisms/workbenches";
import { WorkbenchService } from "@prismshadow/penguin-server/workbenches/service";
import { AgentStateHistoryModule } from "@prismshadow/penguin-server/workbenches/engines";
import { WorkbenchRoutes } from "@prismshadow/penguin-server/workbenches/routes";
import { ThemeRoutes } from "@prismshadow/penguin-server/http/routes/themes";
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
} from "@prismshadow/penguin-server/mechanisms/agents";
import { FileReveal, WorkspaceFiles } from "@prismshadow/penguin-server/mechanisms/workspace";
import { Settings, UiPrefsStore } from "@prismshadow/penguin-library-setting";
import {
  Admin,
  Auth,
  AuthSessions,
  Users,
  BackgroundImageStore,
  UserDraftsStore,
} from "@prismshadow/penguin-library-auth";
import { MessagingBindings } from "@prismshadow/penguin-library-messaging";
import { OrgCache } from "@prismshadow/penguin-library-organization";
import { PreviewModule, PreviewTokens } from "./routes/preview.js";
import { Http, HttpModule } from "@prismshadow/penguin-server/http/app";
import { WebModule, WebShell } from "./routes/contributions.js";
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

  async setup() {
    // Every Project's config through the server's read path once, before anything opens one:
    // its one-time migrations (core's, and the server's own that need the catalog) write back
    // there, and a Session the schedulers resume reads its file with core's loader, which runs
    // only core's. A failure must not block the boot; each file is read again, and written
    // back, at its next read through the server. Goes with the migrations at 0.3.0.
    await this.projectConfig.migrateStoredConfigs().catch((err: unknown) => {
      this.errors.record({ source: "process", err, code: "config_migration_failed" });
    });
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

@Module({
  children: [
    ProjectsRepo,
    ModelPromotionsRepo,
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

@Module({
  children: [ErrorsRepo, ErrorRecorder, UsageRepo, UsageRecorder, UsageServiceProvider],
  exports: [ErrorLog, Errors, UsageStore, UsageRecording, UsageQueries],
})
export class ObservabilityModule {}

@Module({
  children: [TraceIndexRepo, TraceIndexServiceProvider, TraceServiceProvider],
  exports: [TraceIndexStore, TraceIndex, Traces],
})
export class TracesModule {}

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

@Module({
  children: [WorkspaceFilesService, RevealService, PreviewModule],
  exports: [WorkspaceFiles, FileReveal, PreviewTokens],
})
export class WorkspaceModule {}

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
  ],
  exports: [Http, WebShell, UpdateCheck],
})
export class ApiModule {}

/**
 * Workbenches, and the Agent State history behind their versions: `AgentStateHistoryModule`
 * owns the `engines` slot a plugin contributes a faster engine to (./workbenches/engines.ts).
 */
@Module({
  children: [AgentStateHistoryModule, WorkbenchService, WorkbenchRoutes],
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
    WorkspaceModule,
    MessagingHubModule,
    CompanyModule,
    ApiModule,
    PluginLibraryModule,
    PluginModulesModule,
    SandboxModule,
    SandboxSettingsModule,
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
export function createPlatformDef(
  manifests: ManifestTable,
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
    manifests,
    instances,
    extra: plugins,
    replace,
  });
}
