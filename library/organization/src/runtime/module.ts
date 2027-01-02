/**
 * Company mode's runtime module, routes, and top-level `CompanyModule` assembly.
 * Binds the organization service, scheduler, and HTTP routes against the narrow port
 * contracts so the entire company-mode stack loads through `@prismshadow/penguin-library-organization`'s
 * `app-plugin`.
 */
import { Bind, Component, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import type {
  AppInitializerFn,
  Channels,
  Config,
} from "@prismshadow/penguin-library-http/host-ports";
import { userChannelKey } from "@prismshadow/penguin-library-http/user-channel";
import type { Clock } from "@prismshadow/penguin-library-sys";
import type { Log } from "@prismshadow/penguin-library-log";
import type { AgentConfig, AgentLifecycle } from "@prismshadow/penguin-library-agent/contract";
import { isNewSemanticId } from "@prismshadow/penguin-library-agent/ids";
import { refuseUndeletable, removeAgents } from "@prismshadow/penguin-library-agent/agent-deletion";
import type { AgentDeletionDeps } from "@prismshadow/penguin-library-agent/agent-deletion";
import type { AgentApi } from "@prismshadow/penguin-library-agent-api";
import type { PluginModules } from "@prismshadow/penguin-library-plugin/mechanisms";
import type {
  AgentIndex,
  Members,
  ProjectConfigStore,
  ProjectLifecycle,
  Projects,
} from "@prismshadow/penguin-library-project";
import { SEMANTIC_ID_RULES } from "@prismshadow/penguin-library-project/semantic-id";
import { suggestSemanticId } from "@prismshadow/penguin-library-project/semantic-id-suggest";
import type { MessagingBindings } from "@prismshadow/penguin-library-messaging";
import { enabledMessagingChannel } from "@prismshadow/penguin-library-messaging/enabled-channel";
import type { Schedules, SessionIndex } from "@prismshadow/penguin-library-session";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { ErrorLog, Errors, UsageQueries } from "@prismshadow/penguin-library-observability";
import type { TraceIndex } from "@prismshadow/penguin-library-trace/trace";
import type { Workbenches } from "@prismshadow/penguin-library-workbench";
import type { UserDraftsStore, WorkspaceFiles } from "@prismshadow/penguin-library-workspace";
import { fileContentResponse } from "@prismshadow/penguin-library-workspace/workspace-files-routes";
import type { OrgCache } from "../organization.js";
import { OrgStore } from "../store.js";
import { organizationRoutes } from "../routes.js";
export type { OrgRouteDeps } from "../routes.js";
import { OrganizationService, OrgScheduler, OrgService } from "./service.js";
import type { OrgDeps, OrgRuns, OrgSessions } from "./deps.js";
import { OrganizationScheduler } from "./scheduler.js";

/**
 * Company mode's runtime, assembled over the same narrow seams the schedule scheduler
 * uses: the session manager for run state and task start, SessionService for sessions,
 * AgentService and AgentConfigService for hiring, UsageService for spend. The scheduler
 * is started by the boot (one reconcile pass, no backfill) and
 * stopped with this App, like every other timer in the tree.
 */
@Module({
  contributes: {
    "AppInitializersModule.ready": [{ id: "company.scheduler-start" }],
  },
})
export class OrganizationModule {
  @Use() private readonly config!: Config;
  @Use() private readonly channels!: Channels;
  @Use() private readonly clock!: Clock;
  @Use() private readonly log!: Log;
  @Use() private readonly cache!: OrgCache;
  @Use() private readonly projects!: Projects;
  @Use() private readonly members!: Members;
  @Use() private readonly sessionsRepo!: SessionIndex;
  @Use() private readonly runner!: OrgRuns;
  @Use() private readonly sessionCreator!: OrgSessions;
  @Use() private readonly agentService!: AgentLifecycle;
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly agentsRepo!: AgentIndex;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly usage!: UsageQueries;
  @Use() private readonly errors!: Errors;
  @Use() private readonly settings!: Settings;
  @Use() private readonly messagingRepo!: MessagingBindings;
  @Use() private readonly pluginModules!: PluginModules;
  @Provide() orgService!: OrgService;
  @Provide() orgScheduler!: OrgScheduler;
  @Bind("company.scheduler-start") startScheduler!: AppInitializerFn;
  setup({ effect }: ClassCtx) {
    const channels = this.channels;
    const agentService = this.agentService;
    const agentConfig = this.agentConfig;
    const agentsRepo = this.agentsRepo;
    const runner = this.runner;
    const projectConfig = this.projectConfig;
    const pluginModules = this.pluginModules;
    const deps: OrgDeps = {
      root: this.config.root,
      store: new OrgStore(this.config.root),
      cache: this.cache,
      projects: this.projects,
      members: this.members,
      sessions: this.sessionsRepo,
      runner,
      sessionCreator: this.sessionCreator,
      agents: {
        exists: async (projectId, agentId) =>
          agentsRepo.exists(projectId, agentId) || agentConfig.exists(projectId, agentId),
        // Every Agent company mode creates — an organization's CEO, a new hire — is its own.
        create: async (projectId, agentId, name, description, plugins) => {
          await agentService.createAgent(projectId, agentId, {
            ...(name !== undefined ? { name } : {}),
            ...(description !== undefined ? { description } : {}),
            author: "company",
            plugins,
          });
        },
        displayName: async (projectId, agentId) =>
          (await agentConfig.readCardMeta(projectId, agentId)).name ?? agentId,
        writeAgentsMd: (projectId, agentId, content) =>
          agentConfig.updateConfig(projectId, agentId, { agentsMd: content }),
        pluginVersion: (projectId, agentId, plugin) =>
          agentService.pluginVersion(projectId, agentId, plugin),
        updatePlugin: async (projectId, agentId, plugin) => {
          await agentService.updatePlugin(projectId, agentId, plugin);
          // Same reason the plugins route invalidates: a hook package is bound when a core
          // Session is built, so a runtime cached for this employee would keep the old set
          // until it was evicted. A Task in flight keeps what it started with.
          runner.invalidateAgentRuntimes(projectId, agentId);
          // LAST: the system's pass enables a built-in server module, and never asks (PRFC-0031).
          await pluginModules.ensure(projectId, [plugin], null, "install", agentId);
        },
        ensureModules: async (projectId, agentId, plugins, actor) => {
          await pluginModules.ensure(projectId, plugins, actor, "install", agentId);
        },
      },
      projectConfig,
      completeOnce: (projectId, prompt) => projectConfig.completeOnce(projectId, prompt),
      // The semantic-id vocabulary is the server's own (services/semantic-id*, shared with the
      // development routes' suggest-id): the service names what it needs, this binding closes
      // over the kind table and the shared suggester.
      semanticId: {
        suggest: ({ projectId, name, kind, taken, completeOnce, recordFailure }) =>
          suggestSemanticId({ completeOnce, recordFailure }, projectId, {
            name,
            kind,
            rule: SEMANTIC_ID_RULES[kind],
            taken,
          }),
        acceptsNew: isNewSemanticId,
      },
      usage: this.usage,
      messagingChannel: (sessionId) => enabledMessagingChannel(this.messagingRepo, sessionId),
      errors: this.errors,
      notifyProject: (projectId, event) => {
        const ownerUserId = this.projects.findById(projectId)?.ownerUserId;
        if (ownerUserId === undefined) return;
        const audience = new Set([
          ownerUserId,
          ...this.members.list(projectId).map((m) => m.userId),
        ]);
        for (const userId of audience) {
          channels.peek(userChannelKey(userId))?.publish(event, "server_event");
        }
      },
      companyModeEnabled: () => this.settings.getCompanyMode(),
      clock: this.clock,
      log: (line: string) => this.log.info(line),
    };
    const orgScheduler = new OrganizationScheduler(deps);
    this.orgScheduler = orgScheduler;
    const service = new OrganizationService(deps, orgScheduler);
    this.orgService = service;
    // An employee's model is its desk Session's: a switch made on a desk reaches the chart.
    const unsubscribe = runner.onModelChanged((sessionId, model) => {
      service.deskModelChanged(sessionId, model).catch((err: unknown) =>
        deps.errors.record({
          source: "organization",
          err,
          code: "org_desk_model_sync_failed",
          ctx: { sessionId },
        }),
      );
    });
    effect(() => unsubscribe());
    // Startup: company mode's scheduler, with the scheduler's lifetime and the same startup
    // rule (reconcile once, no backfill), contributed to `AppInitializersModule.ready` — the
    // boot runs it once the whole tree is up. Not on the boot path: a pass can fire a
    // missed slot, and a fire can reach the network (a model's credential refresh) before it
    // is queued — the port is announced and local pages are served without waiting on it.
    this.startScheduler = () => {
      void orgScheduler.start().catch((err: unknown) => {
        this.errors.record({ source: "process", err, code: "org_scheduler_start_failed" });
      });
    };
    // Only active while this App is; the successor's start() reconciles from the files.
    effect(() => orgScheduler.stop());
  }
}

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "OrgRoutes.routes",
        prefix: "/api/projects/:projectId/organizations",
        auth: "user",
        order: 145,
      },
    ],
  },
})
export class OrgRoutes {
  @Use() private readonly orgService!: OrgService;
  @Use() private readonly projectService!: ProjectLifecycle;
  @Use() private readonly settings!: Settings;
  // Serves a cited file with the Files panel's hardening, once the organization has located it.
  @Use() private readonly workspaceFiles!: WorkspaceFiles;
  // What deleting an employee's Agent with its organization reaches.
  @Use() private readonly agentConfig!: AgentConfig;
  @Use() private readonly agents!: AgentLifecycle;
  @Use() private readonly manager!: OrgRuns;
  @Use() private readonly workbenches!: Workbenches;
  @Use() private readonly drafts!: UserDraftsStore;
  @Use() private readonly sessionsRepo!: SessionIndex;
  @Use() private readonly traceIndex!: TraceIndex;
  @Use() private readonly schedulesRepo!: Schedules;
  @Use() private readonly errorsRepo!: ErrorLog;
  @Use() private readonly agentApi!: AgentApi;
  @Bind("OrgRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    // The Agent machinery the delete runs through (agent-deletion): the org delete reaches it
    // through the port the factory takes.
    const agentDeletionDeps: AgentDeletionDeps = {
      agentConfigService: this.agentConfig,
      agentService: this.agents,
      orgService: this.orgService,
      manager: this.manager,
      workbenches: this.workbenches,
      drafts: this.drafts,
      sessionsRepo: this.sessionsRepo,
      traceIndex: this.traceIndex,
      schedulesRepo: this.schedulesRepo,
      errorsRepo: this.errorsRepo,
      agentApi: this.agentApi,
    };
    this.routes = organizationRoutes({
      orgService: this.orgService,
      projectService: this.projectService,
      serverSettingsRepo: this.settings,
      serveFile: (c, workspace, rel) => fileContentResponse(c, this.workspaceFiles, workspace, rel),
      agentDeletion: {
        agentConfigService: {
          exists: (projectId, agentId) => this.agentConfig.exists(projectId, agentId),
          isBuiltinAgent: (projectId, agentId) =>
            this.agentConfig.isBuiltinAgent(projectId, agentId),
        },
        agentDeletion: {
          refuseUndeletable: (projectId, agentId) =>
            refuseUndeletable(agentDeletionDeps, projectId, agentId),
          removeAgents: (projectId, agentIds) =>
            removeAgents(agentDeletionDeps, projectId, agentIds),
        },
      },
    });
  }
}

/** Company mode: the organization runtime and its routes over the Organization plugin's OrgCache store. */
@Module({
  children: [OrganizationModule, OrgRoutes],
  exports: [OrgService, OrgScheduler],
})
export class CompanyModule {}
