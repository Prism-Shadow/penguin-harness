import { AgentApiSchema } from "@prismshadow/penguin-library-agent-api";
import { DbModule } from "@prismshadow/penguin-library-db";
import { MachineSchema } from "@prismshadow/penguin-library-machine";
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
import { SettingsSchema } from "@prismshadow/penguin-library-setting";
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
import { AppInitializersHostModule } from "./runtime/app-initializers.js";
import type { AppInitializerFn } from "@prismshadow/penguin-library-platform/app-initializers";
import { ScryptHasher, PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import { LiveStreamRegistry, LiveStreams } from "@prismshadow/penguin-library-trace/history-stream";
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
import { Admin, Users, UsersRepo } from "@prismshadow/penguin-library-principal";
import { HarnessHistoryIface } from "@prismshadow/penguin-library-trace/harness-history";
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
import { McpOAuthProvider } from "./services/mcp-oauth-service.js";
import { McpOAuthRoutes } from "./http/routes/mcp-oauth.js";
import { McpCredentials, McpSchema, McpSignIn } from "@prismshadow/penguin-library-mcp";
import { PlatformAuth, PlatformAuthProvider } from "./services/platform-auth-service.js";
import { ModelScopeAuth, ModelScopeAuthProvider } from "./services/modelscope-auth-service.js";
import { TraceIndexServiceProvider } from "./services/trace-index.js";
import { TraceServiceProvider } from "./services/trace-service.js";
import { RevealService } from "./services/reveal-path.js";
import { ProjectAccess } from "@prismshadow/penguin-library-project/access";
import { ProjectNotifierProvider } from "./services/project-events.js";
import { ProjectRuns, ProjectServiceProvider } from "./services/project-service.js";
import {
  AuthServiceProvider,
  InitialProjectProvisioner,
  PasswordFactorProvider,
} from "./auth/service.js";
import { AdminService } from "./services/admin-service.js";
import { AuthorizerService } from "@prismshadow/penguin-library-auth/authorizer";
import {
  Scheduler,
  ScheduleSessionCreator,
  ScheduleTaskRunner,
} from "@prismshadow/penguin-library-platform/scheduler";
import { McpCatalogs, McpCatalogsProvider } from "@prismshadow/penguin-library-platform";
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
import { MachineIdentityModule, MachinesModule } from "./machines/service.js";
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
  ProjectsSchema,
} from "@prismshadow/penguin-library-project";
import {
  ModelOAuth,
  ModelOffPeakSchedules,
  ModelProviderAuthTokens,
  ModelSchema,
} from "@prismshadow/penguin-library-model";
import {
  AgentState,
  Schedules,
  Scheduling,
  SessionDrivers,
  SessionIndex,
  SessionOrigins,
  SessionSchema,
} from "@prismshadow/penguin-library-session";
import { Workbenches } from "@prismshadow/penguin-library-workbench";
import { migrateToRsiWorkbench } from "@prismshadow/penguin-library-workbench/rsi-workbench-migration";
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
  ObservabilitySchema,
  UsageQueries,
  UsageRecording,
  UsageStore,
} from "@prismshadow/penguin-library-observability";
import {
  TraceIndex,
  TraceIndexStore,
  Traces,
  TraceSchema,
} from "@prismshadow/penguin-library-trace";
import {
  AgentConfig,
  AgentLifecycle,
  Memory,
  Snapshots,
} from "@prismshadow/penguin-library-agent/contract";
import { FileReveal } from "./mechanisms/workspace.js";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import {
  Auth,
  AuthSchema,
  AuthSessions,
  Authenticator,
  Authorizer,
  BackgroundImageStore,
  UserDraftsStore,
} from "@prismshadow/penguin-library-auth";
import { MessagingBindings, MessagingSchema } from "@prismshadow/penguin-library-messaging";
import { OrgCache, OrganizationSchema } from "@prismshadow/penguin-library-organization";
import { PreviewModule, PreviewTokens } from "./http/routes/preview.js";
import { Http, HttpModule, type HttpErrorSink } from "./http/app.js";
import type { ProjectAccessProbe } from "@prismshadow/penguin-library-http/attribution";
import { WebModule, WebShell } from "./http/routes/contributions.js";
import { AgentApiModule } from "./amsp/module.js";

/**
 * The platform's module tree: the root module and its children, in one place.
 *
 * The root provides nothing and requires nothing itself; it exists so the children have a
 * scope to see each other in. Everything else a module used to reach through `AppDeps` it
 * now names in its manifest. The App-wide startup is not a module at all: every domain and
 * plugin module contributes its startup callback to `AppInitializersModule.init` or
 * `AppInitializersModule.ready`, and the boot runs the collected initializers explicitly once
 * the whole tree is up — after the plugin modules mounted (hmr/platform.ts), with nothing
 * hanging on a node's position.
 */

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
    AuthSchema,
    SettingsSchema,
    ProjectsSchema,
    ModelSchema,
    McpSchema,
    ObservabilitySchema,
    TraceSchema,
    SessionSchema,
    AgentApiSchema,
    MessagingSchema,
    MachineSchema,
    OrganizationSchema,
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

/** Error logging and token/cost usage recording and query services. */
@Module({
  children: [ErrorsRepo, ErrorRecorder, UsageRepo, UsageRecorder, UsageServiceProvider],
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

/** What Agents are signed in to: the credentials of their MCP servers, the sign-in itself, and what the servers offer those accounts. */
@Module({
  children: [McpCatalogsProvider, McpOAuthProvider, McpOAuthRoutes],
  exports: [McpCatalogs, McpCredentials, McpSignIn],
})
export class McpOAuthModule {}

/** Desktop file reveal and preview token issuance. */
@Module({
  children: [RevealService, PreviewModule],
  exports: [FileReveal, PreviewTokens],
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
 * to it — the hot-update push, the boot-identity handshake, and the version report. It
 * requires nothing of the business groups: the auth it gates with is the Authenticator
 * contract, and its error handling's sink and access probe arrive as contributions
 * (HttpModule.errorSink, HttpModule.accessProbe).
 */
@Module({
  children: [HttpModule, HmrRoutes, HandshakeRoutes, VersionRoutes],
  exports: [Http],
})
export class HttpCoreModule {}

/** Bridges `Errors` to `HttpModule.errorSink` at `PlatformModule` level so `ErrorRecorder` stays HTTP-agnostic and survives `ObservabilityModule` replacement. */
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

/** Bridges `Access` to `HttpModule.accessProbe` at `PlatformModule` level so `ProjectAccess` stays HTTP-agnostic and survives `ProjectsModule` replacement. */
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
 * Runs the one-time RSI workbench migration once `DbModule` initializes schema and before
 * post-boot workbenches load.
 */
@Component({
  contributes: {
    "AppInitializersModule.init": [{ id: "workbenches.rsi-migration" }],
  },
})
export class RsiWorkbenchMigrationInitializer {
  @Use() private readonly paths!: Paths;
  @Use() private readonly dataMigrations!: ProjectDataMigrations;
  @Bind("workbenches.rsi-migration") migrate!: AppInitializerFn;

  setup(): void {
    this.migrate = () =>
      migrateToRsiWorkbench({
        ledger: this.dataMigrations,
        root: this.paths.root,
        log: (line) => console.log(line),
      });
  }
}

/**
 * Workbenches; the Agent State history behind their versions (`AgentStateHistoryModule`) sits
 * above, next to the other groups: it provides the `engines` slot a plugin contributes a faster
 * engine to (@prismshadow/penguin-library-workbench/engines), and the Agent service and the API
 * routes read it too.
 */
@Module({
  children: [
    RsiWorkbenchMigrationInitializer,
    WorkbenchPlatformTableProvider,
    WorkbenchService,
    WorkbenchRoutes,
  ],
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
    AppInitializersHostModule,
    PluginConfigModule,
    PluginSourceSettingsModule,
    PluginIndexModule,
    IdentityModule,
    ProjectsModule,
    SessionRuntimeModule,
    ObservabilityModule,
    TracesModule,
    AgentsModule,
    McpOAuthModule,
    AgentStateHistoryModule,
    WorkspaceModule,
    MessagingHubModule,
    CompanyModule,
    HttpCoreModule,
    HttpErrorSinkAdapter,
    HttpAccessProbeAdapter,
    ApiModuleAliasModule,
    WebShellModule,
    DesktopBridgeModule,
    PluginMarketModule,
    SemanticIdModule,
    SuggestIdRoutes,
    PluginLibraryModule,
    MachineIdentityModule,
    MachinesModule,
    PluginModulesModule,
    DocsModule,
    SandboxModule,
    SandboxSettingsModule,
    AgentStateHistorySettingsModule,
    TerminalModule,
    TerminalRelay,
    SessionForwardRoutes,
    HistoryRoutes,
    HistoryLinesRoutes,
    WorkbenchesModule,
    ModelToolsModule,
    ThemesModule,
    AgentApiModule,
  ],
})
export class PlatformModule {}

/**
 * The platform tree as the booter takes it: the runtime nodes pre-built over the claimed
 * capabilities, the claim's replacements standing in for the nodes a test names, and the
 * plugin modules appended under the root. `AppInitializersHostModule` encapsulates
 * `AppInitializersModule` with `exports: []`, so every module and plugin can contribute to its
 * `init`/`ready` slots while only the boot host invokes `run()` (hmr/platform.ts).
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
    extra: [...plugins],
    replace,
  });
}
