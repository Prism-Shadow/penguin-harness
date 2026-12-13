import {
  Bind,
  Component,
  LifecycleModule,
  Module,
  moduleDefOf,
  Use,
} from "@prismshadow/penguin-core/kernel";
import type {
  ManifestTable,
  ModuleClass,
  ModuleDef,
  StartupHook,
} from "@prismshadow/penguin-core/kernel";
import table from "./ifaces.json" with { type: "json" };
import type { HmrCapabilities, ReassemblyChange } from "./hmr/capabilities.js";
import {
  ConsoleLog,
  RuntimeAuthState,
  RuntimeEvents,
  RuntimeDb,
  RuntimeDesktop,
  RuntimeHmr,
  RuntimeHmrControl,
  RuntimeProxy,
  RuntimeResourceGroups,
  SystemClock,
  AuthState,
  EventHub,
  Clock,
  DataRoot,
  Db,
  Desktop,
  Hmr,
  HmrControl,
  LocalEndpoint,
  Log,
  OutboundProxy,
  ResourceGroups,
} from "./hmr/capabilities.js";
import { DataRootModule } from "@prismshadow/penguin-library-scope/data-root";
import { LocalEndpointModule } from "@prismshadow/penguin-library-http/local-endpoint";
import { AuthVerifier, HttpUsers } from "@prismshadow/penguin-library-http/auth-verifier";
import {
  bearerToken,
  sameOriginWrites,
} from "@prismshadow/penguin-library-http/auth-middleware";
import { attributedProjectId } from "@prismshadow/penguin-library-http/attribution";
import { jsonValidators } from "@prismshadow/penguin-library-http/json-validators";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import { compress } from "hono/compress";
import { AMSP_PREFIX, amspAllowOrigin } from "./amsp/cors.js";
import { bodyLimitBytes } from "@prismshadow/penguin-library-messaging/attachment-limits";
import { isAgentImport, MAX_PACKAGE_BYTES } from "@prismshadow/penguin-library-agent/agent-zip";
import { SessionFeed, SessionFeedModule } from "@prismshadow/penguin-library-session/runtime/session-feed";
import { ScryptHasher, PasswordHasher } from "@prismshadow/penguin-library-auth/password";
import { LiveStreams } from "@prismshadow/penguin-library-auth/live-streams";
import {
  AuthCoreModule,
  AuthLifecycleTarget,
  AuthModule,
  FirstAdmin,
  type FirstAdminCreatedHook,
  type UserLifecycleHook,
} from "@prismshadow/penguin-library-auth/module";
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
import { PluginConfig, PluginConfigProvider } from "@prismshadow/penguin-library-plugin-host/config";
import {
  PluginConfigAdmin,
  PluginConfigPage,
} from "@prismshadow/penguin-library-plugin-host/config-page";
import {
  IndexSources,
  PluginIndexSettings,
  StoredIndexSources,
} from "@prismshadow/penguin-library-plugin-host/index-config";
import { PluginCliCommandsProvider } from "./plugin/cli-commands.js";
import { ToolModelBindings, ToolModelBindingsProvider } from "./services/tool-model-bindings.js";
import {
  ProjectModelRequests,
  ProjectModelRequestsService,
} from "@prismshadow/penguin-library-project/model-requests";
import {
  CoreSessionLoaders,
  SessionRunsScopeParticipant,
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
  UpdateCheck,
} from "./services/update-check-service.js";
import { UpdateJobService } from "./services/update-job.js";
import { HarnessHistoryServiceProvider } from "./services/harness-history.js";
import { DocsModule } from "./services/docs-sync.js";
import { ServerSettingsRepo } from "@prismshadow/penguin-library-setting/repos/server-settings";
import { UiPrefsRepo } from "@prismshadow/penguin-library-setting/repos/ui-prefs";
import { UserDraftsRepo } from "./account/user-drafts.js";
import { BackgroundImagesRepo } from "./account/background-images.js";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ProjectSessionLookup, SessionLookup } from "./plugin/views.js";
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
import { ProjectServiceProvider } from "./services/project-service.js";
import {
  Scheduler,
  ScheduleSessionCreator,
  ScheduleTaskRunner,
} from "@prismshadow/penguin-library-platform/scheduler";
import { AgentConfigServiceProvider } from "./services/agent-config-service.js";
import { SnapshotServiceProvider } from "./services/snapshot-service.js";
import { AgentRoutes } from "./services/agent-routes.js";
import { AgentScopeParticipant, AgentServiceProvider } from "./services/agent-service.js";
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
import { MachinesModule } from "./machines/service.js";
import {
  RemoteTraceCacheScopeParticipant,
  ScopeFederationModule,
} from "./peer/module.js";
import { ProjectConfigProjectionModule } from "./peer/config-projection.js";
import { PeerRoutes } from "./peer/routes.js";
import {
  OrgScheduler,
  OrgService,
} from "@prismshadow/penguin-library-organization/runtime/service";
import { OrganizationModule } from "./runtime/organization/module.js";
import { OrgRoutes } from "./http/routes/organizations.js";
import { OrgRuns, OrgSessions } from "@prismshadow/penguin-library-organization/runtime/deps";
import { TerminalRelay } from "./terminal/relay.js";
import { SessionForwardRoutes } from "./machines/session-forward.js";
import { HistoryLinesRoutes } from "./http/routes/history-lines.js";
import { HistoryRoutes } from "./http/routes/history.js";
import { ProjectAdminRoutes } from "./http/routes/projects.js";
import { AdminRoutes } from "./http/routes/admin.js";
import { MeRoutes } from "./http/routes/me.js";
import { AuthRoutes } from "./http/routes/auth.js";
import { RemoteRoutes } from "./settings/remote-routes.js";
import {
  DesktopPrivacySettingsRoutes,
  DesktopRoutes,
  DesktopTrayRoutes,
  DesktopUpdateRoutes,
  DesktopWindowRoutes,
} from "./http/routes/desktop.js";
import { CommandRoutes } from "./http/routes/command.js";
import { InstallRoutes } from "./settings/install-routes.js";
import { HandshakeRoutes } from "./http/routes/handshake.js";
import { HmrRoutes } from "./hmr/routes.js";
import { EventsRoutes } from "./http/routes/events.js";
import { PluginRegistryRoutes, PluginRoutes } from "./http/routes/plugins.js";
import { InstalledPluginRoutes } from "./http/routes/plugins-installed.js";
import { AdminPluginRoutes } from "./http/routes/admin-plugins.js";
import { NpmPluginPackages } from "@prismshadow/penguin-library-plugin-host/packages";
import { PluginSourceSettings } from "@prismshadow/penguin-library-plugin-host/source-settings";
import { PluginMirrorSettings } from "@prismshadow/penguin-library-plugin-host/mirror-settings";
import {
  PluginLibraryModule,
  configurePluginLibraryHost,
} from "@prismshadow/penguin-library-plugin-host/library-module";
import { serverPackageDir } from "./plugin/library-host.js";
import { pushedLibraryDir } from "./hmr/asset-archives.js";
import { pluginsPrefix } from "@prismshadow/penguin-library-plugin-host/install";
import { SystemAppModule } from "@prismshadow/penguin-library-plugin-host/system-app-modules";
import { PluginModuleRequestsRepo } from "@prismshadow/penguin-library-plugin/repos/plugin-module-requests";
import { PluginModulePreinstallsRepo } from "@prismshadow/penguin-library-plugin/repos/plugin-module-preinstalls";
import { ProjectDataMigrationsRepo } from "@prismshadow/penguin-library-project/repos/project-data-migrations";
import { PluginModules } from "@prismshadow/penguin-library-plugin-host/mechanisms";
import {
  PluginModulesScopeParticipant,
  PluginModulesServiceProvider,
} from "./services/plugin-modules.js";
import { PluginModuleRoutes } from "@prismshadow/penguin-library-plugin/routes/plugin-modules";
import { SuggestIdRoutes } from "@prismshadow/penguin-library-project/suggest-id";
import { PluginMarketRoutes } from "./http/routes/plugin-market.js";
import { SemanticIdModule } from "@prismshadow/penguin-library-project/semantic-id-kinds";
import { StartPageModule } from "./settings/start-page.js";
import { AppData, SystemAgentAppData } from "./settings/app-data.js";
import { AppSeeds, HostAppSeeds } from "./services/app-seeds.js";
import { AgentTasks, HostAgentTasksProvider } from "./services/agent-tasks.js";
import { AgentSkills, InstalledAgentSkillsProvider } from "./services/agent-skills.js";
import { LanguageRoutes } from "./settings/languages-routes.js";
import { Languages, LanguagesModule } from "./settings/languages-service.js";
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
import { ProjectScopeProviderBinding } from "@prismshadow/penguin-library-project/scope-provider";
import { ScopeNodesRepo } from "./services/scope-nodes.js";
import { AgentRunDirsScopeParticipant } from "@prismshadow/penguin-library-agent";
import { ScopeModule, ScopeNodes, ServerIdentity } from "@prismshadow/penguin-library-scope";
import { ServerIdentityProvider } from "./services/server-identity.js";
import {
  ModelOAuth,
  ModelPromotions,
  ModelProviderAuthTokens,
} from "@prismshadow/penguin-library-model";
import {
  AgentState,
  Schedules,
  Scheduling,
  SessionDrivers,
  SessionIndex,
  SessionOrigins,
  SessionsScopeParticipant,
} from "@prismshadow/penguin-library-session";
import { Workbenches } from "@prismshadow/penguin-library-workbench";
import { WorkbenchService } from "@prismshadow/penguin-library-workbench/service";
import { AgentStateHistoryModule } from "@prismshadow/penguin-library-workbench/engines";
import { WorkbenchPlatformTableProvider, WorkbenchRoutes } from "./workbenches/routes.js";
import { ThemeRoutes } from "./http/routes/themes.js";
import {
  ErrorLog,
  Errors,
  UsageQueries,
  UsageRecording,
  UsageStore,
  ObservabilityScopeParticipant,
} from "@prismshadow/penguin-library-observability";
import {
  TraceIndex,
  TraceIndexScopeParticipant,
  TraceIndexStore,
  Traces,
} from "@prismshadow/penguin-library-trace";
import {
  AgentConfig,
  AgentLifecycle,
  Memory,
  Snapshots,
} from "@prismshadow/penguin-library-agent/contract";
import { FileReveal, WorkspaceFiles } from "./mechanisms/workspace.js";
import { Settings, UiPrefsStore } from "@prismshadow/penguin-library-setting";
import {
  Admin,
  Auth,
  AuthSessions,
  Users,
} from "@prismshadow/penguin-library-auth";
import {
  BackgroundImageStore,
  UserDraftsStore,
} from "@prismshadow/penguin-library-workspace/account-data";
import { DraftsScopeParticipant } from "./account/scope-participant.js";
import { MessagingBindings } from "@prismshadow/penguin-library-messaging";
import { OrgCache, OrgCacheScopeParticipant } from "@prismshadow/penguin-library-organization";
import { PreviewModule, PreviewTokens } from "./http/routes/preview.js";
import {
  Http,
  HttpModule,
  type BodyLimitPolicy,
  type HttpErrorObserver,
  type HttpMiddlewareContribution,
} from "./http/app.js";
import { WebModule, WebShell } from "./http/routes/contributions.js";
import { AgentApiModule, AmspRoutes } from "./amsp/module.js";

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
 * Domain startup hooks contributed into `LifecycleModule.startup`.
 * Each hook lives in its own small component requiring only its own domain service (+ Errors),
 * so booting a subset of domains never drags in unrelated services.
 */
@Component({
  contributes: {
    "LifecycleModule.startup": [{ id: "project.config-migrate", label: "project config migrations", order: 10 }],
  },
})
export class ProjectConfigStartup {
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly errors!: Errors;
  @Bind("project.config-migrate") hook!: StartupHook;
  setup() {
    this.hook = {
      run: async () => {
        await this.projectConfig.migrateStoredConfigs().catch((err: unknown) => {
          this.errors.record({ source: "process", err, code: "config_migration_failed" });
        });
      },
    };
  }
}

@Component({
  contributes: {
    "LifecycleModule.startup": [{ id: "session.scheduler", label: "schedule reconciliation", order: 50 }],
  },
})
export class SchedulerStartup {
  @Use() private readonly scheduler!: Scheduling;
  @Use() private readonly errors!: Errors;
  @Bind("session.scheduler") hook!: StartupHook;
  setup() {
    this.hook = {
      run: () => {
        void this.scheduler.start().catch((err: unknown) => {
          this.errors.record({ source: "process", err, code: "scheduler_start_failed" });
        });
      },
    };
  }
}

@Component({
  contributes: {
    "LifecycleModule.startup": [{ id: "organization.scheduler", label: "company scheduler", order: 50 }],
  },
})
export class OrgSchedulerStartup {
  @Use() private readonly orgScheduler!: OrgScheduler;
  @Use() private readonly errors!: Errors;
  @Bind("organization.scheduler") hook!: StartupHook;
  setup() {
    this.hook = {
      run: () => {
        void this.orgScheduler.start().catch((err: unknown) => {
          this.errors.record({ source: "process", err, code: "org_scheduler_start_failed" });
        });
      },
    };
  }
}

@Component({
  contributes: {
    "LifecycleModule.startup": [{ id: "session.trace-adoption", label: "trace adoption sweep", order: 50 }],
  },
})
export class TraceAdoptionStartup {
  @Use() private readonly sessionService!: SessionServiceIface;
  @Use() private readonly errors!: Errors;
  @Bind("session.trace-adoption") hook!: StartupHook;
  setup() {
    this.hook = {
      run: () => {
        void this.sessionService.adoptUnmanagedTraceSessions().catch((err: unknown) => {
          this.errors.record({ source: "process", err, code: "trace_adoption_failed" });
        });
      },
    };
  }
}

@Component({
  contributes: {
    "LifecycleModule.startup": [{ id: "agent.purge-resume", label: "resume agent deletions", order: 50 }],
  },
})
export class AgentPurgeStartup {
  @Use() private readonly agents!: AgentLifecycle;
  @Use() private readonly errors!: Errors;
  @Bind("agent.purge-resume") hook!: StartupHook;
  setup() {
    this.hook = {
      run: () => {
        void this.agents.resumeDeletions().catch((err: unknown) => {
          this.errors.record({ source: "process", err, code: "agent_purge_failed" });
        });
      },
    };
  }
}

/**
 * The tree, grouped by mechanism. Each group is a @Module whose `exports` are the
 * interfaces its children offer the rest of the tree; everything else in a group — the
 * repos, the seams a test replaces, the route components — is visible only inside it.
 * A whole group is replaceable, and so is any node inside one.
 */
/** L3 Project hooks contributed into L1 `AuthModule` so auth has zero dependency on projects. */
@Component({
  contributes: {
    "AuthModule.firstAdminCreated": [{ id: "project.first-admin", order: 10 }],
    "AuthModule.userLifecycle": [{ id: "project.user-lifecycle", order: 10 }],
  },
})
export class ProjectAccountLifecycleHook {
  @Use() private readonly projects!: Projects;
  @Use() private readonly projectService!: ProjectLifecycle;
  @Bind("project.first-admin") firstAdminHook!: FirstAdminCreatedHook;
  @Bind("project.user-lifecycle") userHook!: UserLifecycleHook;
  setup() {
    this.firstAdminHook = {
      onFirstAdminCreated: (adminUser) =>
        this.projectService.provisionInitialProject(adminUser, true),
    };
    this.userHook = {
      onUserCreated: (user) => this.projectService.provisionInitialProject(user, false),
      onUserDeleting: async (userId) => {
        for (const project of this.projects.listByOwner(userId)) {
          await this.projectService.destroyProject(project.projectId, "admin_destroy", "purge");
        }
      },
    };
  }
}

/** L3 AMSP CORS & Bearer-keyed same-origin bypass contributed into L1 `HttpModule.middlewares`. */
@Component({
  contributes: {
    "HttpModule.middlewares": [{ id: "amsp.cors", prefix: "/api/amsp/v1/*", order: 10 }],
  },
})
export class AmspCorsMiddleware {
  @Bind("amsp.cors") contribution!: HttpMiddlewareContribution;
  setup() {
    this.contribution = {
      middleware: amspAllowOrigin,
      sameOriginBypass: (c) => {
        const p = c.req.path;
        return (
          (p === AMSP_PREFIX || p.startsWith(`${AMSP_PREFIX}/`)) &&
          bearerToken(c.req.header("authorization")) !== null
        );
      },
    };
  }
}

/** L2 Peer `/server/*` JSON compression, validators & same-origin protection contributed into `HttpModule.middlewares`. */
@Component({
  contributes: {
    "HttpModule.middlewares": [{ id: "peer.server-surface", prefix: "/server/*", order: 20 }],
  },
})
export class PeerServerMiddleware {
  @Use() private readonly localEndpoint!: LocalEndpoint;
  @Use() private readonly desktop!: Desktop;
  @Bind("peer.server-surface") contribution!: HttpMiddlewareContribution;
  setup() {
    const origins = originRule({
      trustProxy: this.localEndpoint.trustProxy(),
      desktopToken: this.desktop.current() !== null ? "1" : null,
    });
    const comp = compress({ contentTypeFilter: /^application\/json\b/i });
    const val = jsonValidators();
    const sameOrigin = sameOriginWrites(origins);
    this.contribution = {
      middleware: async (c, next) =>
        comp(c, async () => {
          await val(c, async () => {
            await sameOrigin(c, next);
          });
        }),
    };
  }
}

/** L3 Agent package upload limit contributed into L1 `HttpModule.bodyLimits`. */
@Component({
  contributes: {
    "HttpModule.bodyLimits": [{ id: "agent.package-limit", order: 10 }],
  },
})
export class AgentPackageBodyLimit {
  @Bind("agent.package-limit") policy!: BodyLimitPolicy;
  setup() {
    this.policy = {
      match: (method, reqPath) => (isAgentImport(method, reqPath) ? MAX_PACKAGE_BYTES : null),
    };
  }
}

/** L3 Attachment upload limit contributed into L1 `HttpModule.bodyLimits`. */
@Component({
  contributes: {
    "HttpModule.bodyLimits": [{ id: "messaging.attachment-limit", order: 100 }],
  },
})
export class AttachmentBodyLimit {
  @Use() private readonly settings!: Settings;
  @Bind("messaging.attachment-limit") policy!: BodyLimitPolicy;
  setup() {
    this.policy = {
      match: () => bodyLimitBytes(this.settings.getAttachmentLimitsMb()),
    };
  }
}

/** L2 Observability error recorder contributed into L1 `HttpModule.errorObservers`. */
@Component({
  contributes: {
    "HttpModule.errorObservers": [{ id: "observability.http-errors", order: 10 }],
  },
})
export class ObservabilityHttpErrorObserver {
  @Use() private readonly errors!: Errors;
  @Use() private readonly access!: Access;
  @Bind("observability.http-errors") observer!: HttpErrorObserver;
  setup() {
    this.observer = {
      onError: (err, c) => {
        const projectId = attributedProjectId(c, { access: this.access });
        this.errors.record({
          source: "http",
          err,
          ...(projectId !== undefined ? { ctx: { projectId } } : {}),
        });
      },
    };
  }
}

/** Runtime-owned capabilities exposed to the platform tree: dataRoot, localEndpoint, SQLite db, events, proxy, HMR, desktop, auth state, and clock. */
@Module({
  children: [
    DataRootModule,
    LocalEndpointModule,
    RuntimeDb,
    RuntimeEvents,
    RuntimeProxy,
    RuntimeHmr,
    RuntimeHmrControl,
    RuntimeDesktop,
    RuntimeAuthState,
    RuntimeResourceGroups,
    ConsoleLog,
    SystemClock,
    RootDataLayout,
    ServerIdentityProvider,
  ],
  exports: [
    DataRoot,
    LocalEndpoint,
    Db,
    EventHub,
    OutboundProxy,
    Hmr,
    HmrControl,
    Desktop,
    AuthState,
    ResourceGroups,
    Log,
    Clock,
    DataLayout,
    ServerIdentity,
  ],
})
export class RuntimeModule {}

/** User identity, password hashing, auth sessions, live streams, and admin/me/auth/remote routes. */
@Module({
  children: [
    ScryptHasher,
    AuthCoreModule,
    AdminRoutes,
    MeRoutes,
    AuthRoutes,
    RemoteRoutes,
  ],
  exports: [
    Users,
    HttpUsers,
    AuthSessions,
    Auth,
    AuthVerifier,
    Admin,
    AuthLifecycleTarget,
    PasswordHasher,
    LiveStreams,
  ],
})
export class IdentityModule {}

/** Projects, membership access control, model catalog/promotions, project settings, app seeds, and project routes. */
@Module({
  children: [
    ProjectsRepo,
    MembersRepo,
    ProjectAccess,
    ProjectNotifierProvider,
    SystemAgentAppData,
    HostAppSeeds,
    ProjectDataMigrationsRepo,
    ProjectServiceProvider,
    ProjectConfigServiceProvider,
    ProjectScopeProviderBinding,
    ProjectAccountLifecycleHook,
  ],
  exports: [
    Projects,
    Members,
    Access,
    ProjectLifecycle,
    ProjectConfigStore,
    ProjectEvents,
    AppData,
    AppSeeds,
  ],
})
export class ProjectsModule {}

/** Session lifecycle, driver registry, agent state store, schedules, title generation, and session/scheduler HTTP routes. */
@Module({
  children: [ModelPromotionsRepo, ModelProviderAuthTokensRepo],
  exports: [ModelPromotions, ModelProviderAuthTokens],
})
export class ModelStoreModule {}

@Module({
  children: [ModelOAuthProvider, PlatformAuthProvider, ModelScopeAuthProvider],
  exports: [ModelOAuth, PlatformAuth, ModelScopeAuth],
})
export class ModelAuthModule {}

@Module({
  children: [
    SessionsRepo,
    ProjectSessionLookup,
    SessionSources,
    SessionDriverRegistry,
    AgentStateStore,
    SchedulesRepo,
    SessionsScopeParticipant,
    SessionFeedModule,
  ],
  exports: [
    SessionIndex,
    SessionLookup,
    SessionOrigins,
    SessionDrivers,
    AgentState,
    Schedules,
    SessionFeed,
  ],
})
export class SessionStoreModule {}

@Module({
  children: [
    Scheduler,
    CoreSessionLoaders,
    DefaultTitleGenerators,
    SessionsModule,
    HostAgentTasksProvider,
    SessionRunsScopeParticipant,
  ],
  exports: [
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
    AgentTasks,
  ],
})
export class SessionRuntimeModule {}

/** Server-wide settings and per-user UI preferences repositories. */
@Module({
  children: [ScopeNodesRepo],
  exports: [ScopeNodes],
})
export class ScopeStoreModule {}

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
  children: [UserDraftsRepo, BackgroundImagesRepo, DraftsScopeParticipant],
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

/** Error logging and token/cost usage recording and query services. */
@Module({
  children: [
    ErrorsRepo,
    ErrorRecorder,
    UsageRepo,
    UsageRecorder,
    UsageServiceProvider,
    ObservabilityScopeParticipant,
  ],
  exports: [ErrorLog, Errors, UsageStore, UsageRecording, UsageQueries],
})
export class ObservabilityModule {}

/** Session trace indexing and trace history read services. */
@Module({
  children: [
    TraceIndexRepo,
    TraceIndexServiceProvider,
    TraceServiceProvider,
    TraceIndexScopeParticipant,
  ],
  exports: [TraceIndexStore, TraceIndex, Traces],
})
export class TracesModule {}

/** Agent configuration, snapshots, lifecycle, memory, installed skills, and agent HTTP routes. */
@Module({
  children: [
    AgentConfigServiceProvider,
    SnapshotServiceProvider,
    AgentsRepo,
    AgentServiceProvider,
    DeletingFoldersService,
    MemoryServiceProvider,
    InstalledAgentSkillsProvider,
    AgentScopeParticipant,
    AgentRunDirsScopeParticipant,
  ],
  exports: [
    AgentIndex,
    AgentConfig,
    Snapshots,
    AgentLifecycle,
    Memory,
    DeletingFolders,
    AgentSkills,
  ],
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
  children: [MessagingBindingsRepo],
  exports: [MessagingBindings],
})
export class MessagingStoreModule {}

@Module({
  children: [
    FeishuSdkProvider,
    TelegramTransportProvider,
    QQTransportProvider,
    QQScanTransportProvider,
    WeChatTransportProvider,
    WeChatScanTransportProvider,
    DefaultMessagingTuning,
    MessagingConversationsRepo,
    MessagingModule,
    MessagingAccountsModule,
  ],
  exports: [Messaging],
})
export class MessagingHubModule {}

/**
 * Company mode: the organization runtime, its routes and the caches they project into.
 * The caches are the group's own store — only the four members the session runtime and
 * Project deletion reach for leave the group, as OrgCache.
 */
@Module({
  children: [OrgCacheRepo, OrgCacheScopeParticipant],
  exports: [OrgCache],
})
export class OrgStoreModule {}

@Module({
  children: [OrganizationModule],
  exports: [OrgService, OrgScheduler],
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
  ],
  exports: [Http, WebShell, UpdateCheck],
})
export class ApiModule {}

/**
 * Workbenches, and the Agent State history behind their versions: `AgentStateHistoryModule`
 * owns the `engines` slot a plugin contributes a faster engine to (./workbenches/engines.ts).
 */
/** Agent-owned Workbenches runtime, Agent State history engines, and workbench HTTP routes. */
@Module({
  children: [AgentStateHistoryModule, WorkbenchPlatformTableProvider, WorkbenchService],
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
    PluginModulesScopeParticipant,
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
    ScopeStoreModule,
    ScopeModule,
    ScopeFederationModule,
    ProjectConfigProjectionModule,
    PeerRoutes,
    RemoteTraceCacheScopeParticipant,
    SettingsModule,
    AccountDataModule,
    PluginConfigModule,
    PluginSourceSettingsModule,
    PluginIndexModule,
    IdentityModule,
    ModelStoreModule,
    ProjectsModule,
    ModelAuthModule,
    SessionStoreModule,
    MessagingStoreModule,
    OrgStoreModule,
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
    DocsModule,
    SandboxModule,
    SandboxSettingsModule,
    TerminalModule,
    MachinesModule,
    TerminalRelay,
    SessionForwardRoutes,
    ProjectsRoutes,
    ProjectAdminRoutes,
    SessionApiRoutes,
    SchedulerRoutes,
    EventsRoutes,
    AgentRoutes,
    OrgRoutes,
    WorkbenchRoutes,
    AmspRoutes,
    HistoryRoutes,
    HistoryLinesRoutes,
    WorkbenchesModule,
    ModelToolsModule,
    ThemesModule,
    AgentApiModule,
    AmspCorsMiddleware,
    PeerServerMiddleware,
    AgentPackageBodyLimit,
    AttachmentBodyLimit,
    ObservabilityHttpErrorObserver,
    AuthModule,
    ProjectConfigStartup,
    SchedulerStartup,
    OrgSchedulerStartup,
    TraceAdoptionStartup,
    AgentPurgeStartup,
    LifecycleModule,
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
  const instances = new Map<ModuleClass, object>([
    [DataRootModule, new DataRootModule(caps.config.root)],
    [LocalEndpointModule, new LocalEndpointModule(caps.endpoint)],
    [RuntimeDb, new RuntimeDb(caps)],
    [RuntimeEvents, new RuntimeEvents(caps)],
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
    [
      AuthCoreModule,
      new AuthCoreModule({
        seedAdminPassword: caps.config.seedAdminPassword,
        authSessionTtlMs: caps.config.authSessionTtlMs,
        authSessionRenewMs: caps.config.authSessionRenewMs,
      }),
    ],
    [
      HttpModule,
      new HttpModule({
        trustProxy: caps.config.trustProxy,
        acceptOwnOrigin: caps.config.desktopToken !== null,
        previewOrigin: caps.config.previewOrigin,
      }),
    ],
    [MeRoutes, new MeRoutes({ previewOrigin: caps.config.previewOrigin })],
    [ThemeRoutes, new ThemeRoutes({ webDist: caps.config.webDist })],
    [WorkbenchService, new WorkbenchService(caps.config.webDist)],
    [PluginMarketRoutes, new PluginMarketRoutes({ pluginMarketUrl: caps.config.pluginMarketUrl })],
    [
      SessionApiRoutes,
      new SessionApiRoutes({
        previewOrigin: caps.config.previewOrigin,
        penguinGoOrigin: caps.config.penguinGoOrigin,
      }),
    ],
    [
      ModelScopeAuthProvider,
      new ModelScopeAuthProvider({ modelscopeBridgeUrl: caps.config.modelscopeBridgeUrl }),
    ],
    [
      PlatformAuthProvider,
      new PlatformAuthProvider({ penguinGoOrigin: caps.config.penguinGoOrigin }),
    ],
    [
      TerminalModule,
      new TerminalModule({ cliEntry: caps.config.cliEntry, cliLaunch: caps.config.cliLaunch }),
    ],
    [
      SessionsModule,
      new SessionsModule({ cliEntry: caps.config.cliEntry, cliLaunch: caps.config.cliLaunch }),
    ],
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
