import {
  DataRootModule,
  ScopeSchema,
  ServerIdentity,
  ServerIdentityModule,
} from "@prismshadow/penguin-library-scope";
import {
  Bind,
  Component,
  Interface,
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
import { LiveStreamRegistry } from "@prismshadow/penguin-library-auth/live-streams";
import { LiveStreams } from "@prismshadow/penguin-library-trace/history-stream";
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
import { HarnessHistoryIface } from "@prismshadow/penguin-library-trace/harness-history";
import { UsersRepo } from "@prismshadow/penguin-library-auth/repos/users";
import { AuthSessionsRepo } from "@prismshadow/penguin-library-auth/repos/auth-sessions";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { SchedulesRepo } from "@prismshadow/penguin-library-session/repos/schedules";
import { AgentStateStore } from "@prismshadow/penguin-library-session/runtime/agent-state";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { SessionDriverRegistry } from "@prismshadow/penguin-library-session/runtime/session-drivers";
import { ProjectConfigServiceProvider } from "./services/project-config-service.js";
import { ModelOAuthProvider } from "./services/model-oauth-service.js";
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
import { AdminService } from "@prismshadow/penguin-library-auth/admin-service";
import {
  ScheduleSessionCreator,
  ScheduleTaskRunner,
} from "@prismshadow/penguin-library-platform/scheduler";
import { AgentRoutes } from "./services/agent-routes.js";
import { AgentServiceProvider } from "./services/agent-service.js";
import { DeletingFoldersService } from "./services/deleting-folders.js";
import { RootDataLayout } from "./services/data-layout.js";
import { DataLayout } from "./mechanisms/data-layout.js";
import { DeletingFolders } from "./mechanisms/deleting-folders.js";
import { SessionActivity } from "@prismshadow/penguin-library-session/runtime/session-activity";
import { ProjectsRoutes } from "@prismshadow/penguin-library-workspace/dirs-routes";
import { SandboxModule } from "@prismshadow/penguin-library-sandbox/module";
import { SchedulerRoutes } from "./http/routes/schedules.js";
import { MachineIdentityModule, MachinesModule } from "./machines/service.js";
import {
  OrgScheduler,
  OrgService,
} from "@prismshadow/penguin-library-organization/runtime/service";
import { OrganizationModule } from "./runtime/organization/module.js";
import { OrgRoutes } from "./http/routes/organizations.js";
import { OrgRuns, OrgSessions } from "@prismshadow/penguin-library-organization/runtime/deps";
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
import { SessionApiRoutes } from "./http/routes/sessions.js";
import {
  Access,
  ProjectConfigStore,
  ProjectEvents,
  ProjectLifecycle,
} from "@prismshadow/penguin-library-project/project";
import { ModelOAuth } from "@prismshadow/penguin-library-model/model";
import {
  AgentState,
  Schedules,
  SessionDrivers,
  SessionIndex,
  SessionOrigins,
} from "@prismshadow/penguin-library-session/session";
import { Workbenches } from "@prismshadow/penguin-library-workbench/mechanism";
import { WorkbenchPlatformTable } from "@prismshadow/penguin-library-workbench/ports";
import { migrateToRsiWorkbench } from "@prismshadow/penguin-library-workbench/rsi-workbench-migration";
import { WorkbenchService } from "@prismshadow/penguin-library-workbench/service";
import {
  AgentStateHistorySettings,
  AgentStateHistorySettingsStatus,
} from "./workbenches/settings.js";
import {
  LocalSites,
  WorkbenchPlatformTableProvider,
  WorkbenchRoutes,
} from "./workbenches/routes.js";
import { ThemeRoutes } from "./http/routes/themes.js";
import type { Errors } from "@prismshadow/penguin-library-observability";
import { TraceIndex, Traces } from "@prismshadow/penguin-library-trace/trace";
import { AgentLifecycle } from "@prismshadow/penguin-library-agent/contract";
import { FileReveal } from "./mechanisms/workspace.js";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import {
  Admin,
  Auth,
  AuthSchema,
  AuthSessions,
  Authenticator,
  Authorizer,
  AuthorizerService,
  Users,
  type UserRow,
} from "@prismshadow/penguin-library-auth";
import { writePendingInitialProject } from "./pending-initial-project.js";
import { PreviewModule, PreviewTokens } from "./http/routes/preview.js";
import { Http, HttpModule, type HttpErrorSink } from "./http/app.js";
import type { ProjectAccessProbe } from "@prismshadow/penguin-library-http/attribution";
import { WebModule, WebShell } from "./http/routes/contributions.js";
import { AmspRoutes } from "./amsp/module.js";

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
/** Unpacks pushed asset archives before a library plugin resolves files from `hmr.assetsDir()`. */
@Interface()
export abstract class AssetUnpacker {
  abstract unpackAssets(dir: string): string;
}

/** Host adapter over `unpackedAssetsDir` so library plugins need not bundle archive extraction. */
@Component()
export class RuntimeAssetUnpacker implements AssetUnpacker {
  unpackAssets(dir: string): string {
    return unpackedAssetsDir(dir);
  }
}

/** Host locator exposing the data root and server package directory for base `docs-bundle/` discovery. */
@Interface()
export abstract class DocsBundleLocator {
  abstract dataRoot(): string;
  abstract serverPackageDir(): string | null;
}

/** Host adapter over `Config` and `serverPackageDir` so the docs plugin never derives host paths from its own `import.meta.url`. */
@Component()
export class RuntimeDocsBundleLocator implements DocsBundleLocator {
  @Use() private readonly config!: Config;
  dataRoot(): string {
    return this.config.root;
  }
  serverPackageDir(): string | null {
    return serverPackageDir();
  }
}

/** Runtime-owned capabilities exposed to the platform tree: config, scope identity, channels, proxy, HMR, desktop, auth state, and clock (SQLite Db, domain schemas, and ScopeNodes are served by their library plugins). */
@Module({
  children: [
    RuntimeConfig,
    DataRootModule,
    ServerIdentityModule,
    RuntimeChannels,
    RuntimeProxy,
    RuntimeHmr,
    RuntimeHmrControl,
    RuntimeAssetUnpacker,
    RuntimeDocsBundleLocator,
    RuntimeDesktop,
    RuntimeAuthState,
    RuntimeResourceGroups,
    ConsoleLog,
    SystemClock,
    ConfigPaths,
    RootDataLayout,
    WorkbenchPlatformTableProvider,
  ],
  exports: [
    Config,
    Channels,
    ServerIdentity,
    Proxy,
    Hmr,
    HmrControl,
    AssetUnpacker,
    DocsBundleLocator,
    Desktop,
    AuthState,
    ResourceGroups,
    Log,
    Clock,
    Paths,
    DataLayout,
    WorkbenchPlatformTable,
  ],
})
export class RuntimeModule {}

/** User identity, password hashing, auth sessions, live streams, and auth routes. */
@Module({
  children: [
    UsersRepo,
    AuthSessionsRepo,
    ScryptHasher,
    LiveStreamRegistry,
    AuthorizerService,
    PasswordFactorProvider,
    AuthServiceProvider,
    AuthRoutes,
  ],
  exports: [Users, AuthSessions, Auth, Authenticator, Authorizer, PasswordHasher, LiveStreams],
})
export class IdentityModule {}

/** Projects, membership access control, model catalog/promotions, project settings, app seeds, and project routes over the Project plugin's stores. */
@Module({
  children: [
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
    AdminService,
    AdminRoutes,
  ],
  exports: [
    Access,
    ProjectLifecycle,
    ProjectConfigStore,
    ModelOAuth,
    PlatformAuth,
    ModelScopeAuth,
    InitialProjectProvisioner,
    ProjectEvents,
    AppData,
    AppSeeds,
    Admin,
  ],
})
export class ProjectsModule {}

/** Session lifecycle, driver registry, agent state store, schedules, title generation, and session HTTP routes. */
@Module({
  children: [
    SessionsRepo,
    SessionSources,
    SessionDriverRegistry,
    AgentStateStore,
    SchedulesRepo,
    CoreSessionLoaders,
    DefaultTitleGenerators,
    SessionsModule,
    SessionApiRoutes,
    EventsRoutes,
    HostAgentTasksProvider,
  ],
  exports: [
    SessionIndex,
    SessionOrigins,
    SessionDrivers,
    AgentState,
    Schedules,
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

/** Agent State Git engine preference settings group and live engine status reporter. */
@Module({
  children: [AgentStateHistorySettings, AgentStateHistorySettingsStatus],
  exports: [],
})
export class AgentStateHistorySettingsModule {}

/** Session trace indexing and trace history read services over the Trace plugin's store. */
@Module({
  children: [TraceIndexServiceProvider, TraceServiceProvider],
  exports: [TraceIndex, Traces],
})
export class TracesModule {}

/** Agent lifecycle, deleting-folder purge, installed skills, and agent HTTP routes over the Agent plugin's AgentCoreModule. */
@Module({
  children: [
    AgentServiceProvider,
    DeletingFoldersService,
    InstalledAgentSkillsProvider,
    AgentRoutes,
  ],
  exports: [AgentLifecycle, DeletingFolders, AgentSkills],
})
export class AgentsModule {}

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
    MessagingModule,
    MessagingAccountsModule,
  ],
  exports: [Messaging],
})
export class MessagingHubModule {}

/** Company mode: the organization runtime and its routes over the Organization plugin's OrgCache store. */
@Module({
  children: [OrganizationModule, OrgRoutes],
  exports: [OrgService, OrgScheduler],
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
  children: [WebModule, CommandRoutes, MeRoutes],
  exports: [WebShell],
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
        now: () => new Date().toISOString(),
        log: (line) => console.log(line),
      });
  }
}

/** Agent-owned Workbenches runtime and workbench HTTP routes over the Workbench plugin's AgentStateHistoryModule engines. */
@Module({
  children: [RsiWorkbenchMigrationInitializer, LocalSites, WorkbenchService, WorkbenchRoutes],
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

/**
 * Core-only `InitialProjectProvisioner`: defers initial Project creation until `ProjectsModule`
 * mounts by atomically recording only the seeded admin identity (no password or hash, no Project
 * row or directory). Throws on write failure so `AuthService.seedAdmin()` rolls back the user row.
 */
@Component()
export class CoreInitialProjectProvisioner implements InitialProjectProvisioner {
  @Use() private readonly config!: Config;

  async provisionInitialProject(user: UserRow, isAdmin: boolean): Promise<void> {
    await writePendingInitialProject(this.config.root, user, isAdmin);
  }
}

/**
 * Minimal real Harness core: boots with ONLY `@prismshadow/penguin-library-db` installed
 * (before the other 20 domain libraries arrive), serving real Auth (/api/auth/claim),
 * real HttpModule, real HMR (/api/hmr/*), and standard plugins loaded via PluginHost.
 * Once the remaining libraries land on disk, `reassemble()` promotes in-place to PlatformModule.
 */
@Module({
  children: [
    RuntimeModule,
    AppInitializersHostModule,
    ScopeSchema,
    AuthSchema,
    IdentityModule,
    CoreInitialProjectProvisioner,
    HttpCoreModule,
    ApiModuleAliasModule,
    PluginLibraryModule,
  ],
})
export class CorePlatformModule {}

/** The root: provides nothing and requires nothing; it exists so the groups have a scope to see each other in. */
@Module({
  children: [
    RuntimeModule,
    AppInitializersHostModule,
    PluginConfigModule,
    PluginSourceSettingsModule,
    IdentityModule,
    ProjectsModule,
    SessionRuntimeModule,
    TracesModule,
    AgentsModule,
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
    SandboxModule,
    AgentStateHistorySettingsModule,
    SessionForwardRoutes,
    SchedulerRoutes,
    HistoryRoutes,
    HistoryLinesRoutes,
    WorkbenchesModule,
    ModelToolsModule,
    ThemesModule,
    AmspRoutes,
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
  /** When true, boot the minimal core (`CorePlatformModule`) instead of full `PlatformModule`. */
  coreOnly = false,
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
  // `CorePlatformModule` mounts `ScopeSchema` directly for DB-only minimal-core boots; drop a
  // duplicate `ScopeSchema` contributed by `@prismshadow/penguin-library-scope` when `coreSpecifiers`
  // loads the Scope plugin alongside it.
  const extra = coreOnly ? plugins.filter((p) => p.manifest.name !== "ScopeSchema") : [...plugins];
  return moduleDefOf(coreOnly ? CorePlatformModule : PlatformModule, {
    manifests: table.modules as ManifestTable,
    instances,
    extra,
    replace,
  });
}
