import { Component, Module, moduleDefOf, Use } from "@prismshadow/penguin-core/kernel";
import type {
  ClassCtx,
  ManifestTable,
  ModuleClass,
  ModuleDef,
} from "@prismshadow/penguin-core/kernel";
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
import { StartupHooksProvider, StartupHooks } from "./runtime/startup-hooks.js";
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
} from "./services/project-model-requests.js";
import {
  CoreSessionLoaders,
  DefaultTitleGenerators,
  SessionsModule,
  SessionEnv,
  Sessions,
  SessionServiceIface,
} from "./runtime/session-manager.js";
import {
  GlobalFetch,
  UpdateCheckService,
  VersionRoutes,
  UpdateCheck,
} from "./services/update-check-service.js";
import { UpdateJobService } from "./services/update-job.js";
import { HarnessHistoryServiceProvider } from "./services/harness-history.js";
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
import { AgentStateStore } from "./runtime/agent-state.js";
import { SessionSources } from "./runtime/session-sources.js";
import { SessionDriverRegistry } from "./runtime/session-drivers.js";
import { ErrorRecorder } from "./runtime/error-recorder.js";
import { UsageRecorder } from "./runtime/usage-recorder.js";
import { UsageServiceProvider } from "./services/usage-service.js";
import { ProjectConfigServiceProvider } from "./services/project-config-service.js";
import { ModelOAuthProvider } from "./services/model-oauth-service.js";
import { PlatformAuth, PlatformAuthProvider } from "./services/platform-auth-service.js";
import { ModelScopeAuth, ModelScopeAuthProvider } from "./services/modelscope-auth-service.js";
import { TraceIndexServiceProvider } from "./services/trace-index.js";
import { TraceServiceProvider } from "./services/trace-service.js";
import { WorkspaceFilesService } from "@prismshadow/penguin-library-workspace/workspace-files-service";
import { RevealService } from "./services/reveal-path.js";
import { ProjectAccess } from "./services/project-access.js";
import { ProjectNotifierProvider } from "./services/project-events.js";
import { ProjectRuns, ProjectServiceProvider } from "./services/project-service.js";
import { AuthServiceProvider, InitialProjectProvisioner } from "./auth/service.js";
import { AdminService } from "./services/admin-service.js";
import { Scheduler, ScheduleSessionCreator, ScheduleTaskRunner } from "./runtime/scheduler.js";
import { AgentConfigServiceProvider } from "./services/agent-config-service.js";
import { SnapshotServiceProvider } from "./services/snapshot-service.js";
import { AgentRoutes } from "./services/agent-routes.js";
import { AgentServiceProvider } from "./services/agent-service.js";
import { DeletingFoldersService } from "./services/deleting-folders.js";
import { RootDataLayout } from "./services/data-layout.js";
import { DataLayout } from "./mechanisms/data-layout.js";
import { DeletingFolders } from "./mechanisms/deleting-folders.js";
import { SessionActivity } from "./runtime/session-activity.js";
import { MemoryServiceProvider } from "./services/memory-service.js";
import { ProjectsRoutes } from "./http/routes/dirs.js";
import { SandboxModule } from "./sandbox/service.js";
import { SandboxSettings } from "./sandbox/settings-store.js";
import { SandboxSettingsStatus } from "./sandbox/settings-status.js";
import { SchedulerRoutes } from "./http/routes/schedules.js";
import { MachineIdentityModule, MachinesModule } from "./machines/service.js";
import { OrganizationModule, OrgScheduler, OrgService } from "./runtime/organization/service.js";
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
import { RemoteRoutes } from "./http/routes/remote.js";
import {
  DesktopPrivacySettingsRoutes,
  DesktopRoutes,
  DesktopTrayRoutes,
  DesktopUpdateRoutes,
  DesktopWindowRoutes,
} from "./http/routes/desktop.js";
import { CommandRoutes } from "./http/routes/command.js";
import { InstallRoutes } from "./http/routes/install.js";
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
import { pushedLibraryDir } from "./hmr/asset-archives.js";
import { pluginsPrefix } from "@prismshadow/penguin-library-plugin/install";
import { SystemAppModule } from "@prismshadow/penguin-library-plugin/system-app-modules";
import { PluginModuleRequestsRepo } from "@prismshadow/penguin-library-setting/repos/plugin-module-requests";
import { PluginModulePreinstallsRepo } from "@prismshadow/penguin-library-setting/repos/plugin-module-preinstalls";
import { ProjectDataMigrationsRepo } from "@prismshadow/penguin-library-setting/repos/project-data-migrations";
import { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import { PluginModulesServiceProvider } from "./services/plugin-modules.js";
import { PluginModuleRoutes } from "./http/routes/plugin-modules.js";
import { SuggestIdRoutes } from "./http/routes/suggest-id.js";
import { PluginMarketRoutes } from "./http/routes/plugin-market.js";
import { SemanticIdModule } from "./services/semantic-id-kinds.js";
import { StartPageModule } from "./http/routes/start-page.js";
import { AppData, SystemAgentAppData } from "./services/app-data.js";
import { AppSeeds, HostAppSeeds } from "./services/app-seeds.js";
import { AgentTasks, HostAgentTasksProvider } from "./services/agent-tasks.js";
import { AgentSkills, InstalledAgentSkillsProvider } from "./services/agent-skills.js";
import { LanguageRoutes } from "./http/routes/languages.js";
import { Languages, LanguagesModule } from "./languages/service.js";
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
import { ModelOAuth, ModelProviderAuthTokens } from "@prismshadow/penguin-library-model";
import {
  AgentState,
  Schedules,
  Scheduling,
  SessionDrivers,
  SessionIndex,
  SessionOrigins,
} from "@prismshadow/penguin-library-session";
import { Workbenches } from "./mechanisms/workbenches.js";
import { WorkbenchService } from "./workbenches/service.js";
import { AgentStateHistoryModule } from "./workbenches/engines.js";
import { WorkbenchRoutes } from "./workbenches/routes.js";
import { ThemeRoutes } from "./http/routes/themes.js";
import {
  ErrorLog,
  Errors,
  UsageQueries,
  UsageRecording,
  UsageStore,
} from "@prismshadow/penguin-library-observability";
import { TraceIndex, TraceIndexStore, Traces } from "@prismshadow/penguin-library-trace";
import { AgentConfig, AgentLifecycle, Memory, Snapshots } from "./mechanisms/agents.js";
import { FileReveal, WorkspaceFiles } from "./mechanisms/workspace.js";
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
import { PreviewModule, PreviewTokens } from "./http/routes/preview.js";
import { Http, HttpModule } from "./http/app.js";
import { WebModule, WebShell } from "./http/routes/contributions.js";
import { AgentApiModule } from "./amsp/module.js";

/**
 * The platform's module tree: the root module and its children, in one place.
 *
 * The root provides nothing and requires nothing itself; it exists so the children have a
 * scope to see each other in. Everything else a module used to reach through `AppDeps` it
 * now names in its manifest. The App-wide startup is NOT a child of the root: the steps run
 * from the `Startup` step, which `platformDef` appends after the plugin modules — the last
 * thing the boot creates.
 */

/**
 * The App-wide steps that need the whole business tree up: each domain contributes its own
 * first pass to the `StartupHooks` slot (runtime/startup-hooks.ts), and this step runs them.
 * It names no business domain: the only capability it requires is the runtime's own slot, so
 * a new domain hooks the boot without this file ever naming it.
 *
 * The step is the LAST node the boot creates — `platformDef` appends it after the plugin
 * modules under the root — so a plugin's own hooks are registered by the time they run, and
 * a late plugin that fails the boot does so before any hook has started anything. Its
 * dispose is drained first on the way down (reverse creation order), so the hooks' stops
 * run before any consumer is torn down.
 */
@Component()
export class Startup {
  @Use() private readonly startupHooks!: StartupHooks;

  async setup({ effect }: ClassCtx) {
    // Stop before teardown: this step is created last, so its dispose runs first.
    effect(() => this.startupHooks.stop());
    await this.startupHooks.run();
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
    StartupHooksProvider,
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
    StartupHooks,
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
    MachineIdentityModule,
    MachinesModule,
    PluginModulesModule,
    SandboxModule,
    SandboxSettingsModule,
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
 * plugin modules appended under the root — with the `Startup` step after them, the LAST
 * node the boot creates, so its hooks run (and its dispose stops them) around the whole
 * assembled tree.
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
    extra: [...plugins, moduleDefOf(Startup, { manifests: table.modules as ManifestTable })],
    replace,
  });
}
