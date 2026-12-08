import path from "node:path";
import fsSync from "node:fs";
/**
 * The real-services assembly the project domain's route suites run on: the actual
 * ProjectConfigService, ProjectService and AgentService over an in-memory database and a
 * temp data root, wired the way the server's Providers wire them (Object.assign over the
 * decorator-injected fields — the kernel does not inject @Use on a hand-built instance),
 * with the ports no project route reaches stubbed to their empty answer. No server boot
 * and no auth stack: `client()` mounts every route group behind the auth middleware's own
 * variables for one user, so each user drives their own app through `app.request()`.
 */
import type { DatabaseSync } from "node:sqlite";
import fs from "node:fs/promises";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { ScopeNodesRepo, type Scope } from "@prismshadow/penguin-library-scope";
import { scopeIdOfProject } from "@prismshadow/penguin-library-session";
import { createAgent } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { UsersRepo, type UserRow } from "@prismshadow/penguin-library-auth/repos/users";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ErrorRecorder } from "@prismshadow/penguin-library-observability/error-recorder";
import { ServerSettingsRepo } from "@prismshadow/penguin-library-setting/repos/server-settings";
import { migrateWorkbenches } from "@prismshadow/penguin-library-workbench/migrate";
import { ErrorsRepo } from "@prismshadow/penguin-library-observability/repos/errors";
import { UsageRepo } from "@prismshadow/penguin-library-observability/repos/usage";
import { UsageRecorder } from "@prismshadow/penguin-library-observability/usage-recorder";
import { UsageService } from "@prismshadow/penguin-library-observability/usage-service";
import { usageRoutes } from "@prismshadow/penguin-library-observability/usage-routes";
import { modelsRoutes } from "@prismshadow/penguin-library-model/models-routes";
import { AgentConfigService } from "@prismshadow/penguin-library-agent/agent-config-service";
import { AgentService } from "@prismshadow/penguin-library-agent/agent-service";
import {
  agentsRoutes,
  type AgentsRouteDeps,
} from "@prismshadow/penguin-library-agent/routes/agents";
import { makeTempRoot } from "./helpers.js";
import { ProjectsRepo } from "../src/repos/projects.js";
import { MembersRepo } from "../src/repos/members.js";
import { AgentsRepo } from "../src/repos/agents.js";
import { ProjectAccess } from "../src/access.js";
import { ProjectConfigService } from "../src/project-config-service.js";
import { ProjectService } from "../src/project-service.js";
import { ProjectModelRequestsService } from "../src/model-requests.js";
import { projectsRoutes } from "../src/projects-routes.js";
import { membersRoutes } from "../src/members-routes.js";
import { commandPolicyRoutes } from "../src/command-policy-routes.js";
import { vaultRoutes } from "../src/vault-routes.js";
import { suggestIdRoutes } from "../src/suggest-id.js";
import { SEMANTIC_ID_RULES } from "../src/semantic-id.js";
import { suggestSemanticId } from "../src/semantic-id-suggest.js";

/** A JSON request client over a mounted app (the shape the server's test helpers give). */
export interface ApiClient {
  get(apiPath: string): Promise<Response>;
  post(apiPath: string, body?: unknown): Promise<Response>;
  put(apiPath: string, body?: unknown): Promise<Response>;
  patch(apiPath: string, body?: unknown): Promise<Response>;
  delete(apiPath: string): Promise<Response>;
}

/** One more route group a suite mounts in addition to the standard set (a plugin's /run vehicle). */
export type ExtraRouteGroup = [prefix: string, app: Hono<AppEnv>];

export interface ProjectHarness {
  root: string;
  db: DatabaseSync;
  /** Repos over the shared in-memory database. */
  users: UsersRepo;
  projects: ProjectsRepo;
  members: MembersRepo;
  agents: AgentsRepo;
  sessions: SessionsRepo;
  scopeNodes: ScopeNodesRepo;
  scopeId(projectId: string): number;
  errorsRepo: ErrorsRepo;
  usageRepo: UsageRepo;
  serverSettings: ServerSettingsRepo;
  /** The real services, over the repos and the data root. */
  projectConfigService: ProjectConfigService;
  access: ProjectAccess;
  projectService: ProjectService;
  agentConfigService: AgentConfigService;
  agentService: AgentService;
  errorRecorder: ErrorRecorder;
  usageRecorder: UsageRecorder;
  usageService: UsageService;
  modelRequests: ProjectModelRequestsService;
  /** Project IDs passed to `machines.syncConfigEverywhere` during route writes. */
  syncedProjects: string[];
  /** Creates the account and its initial Project, the way signup does. */
  user(userId: string, opts?: { isAdmin?: boolean }): Promise<UserRow>;
  /** Every route group mounted for that one user, plus any extras the suite adds. */
  client(user: UserRow, extra?: ExtraRouteGroup[]): ApiClient;
  cleanup(): Promise<void>;
}

/** A clock that reads the host's, as the server's Clock capability does. */
const clock = { now: (): Date => new Date() };

export async function makeProjectHarness(): Promise<ProjectHarness> {
  const root = await makeTempRoot();
  const db = openDatabase(":memory:");
  const syncedProjects: string[] = [];
  const machines = {
    syncConfigEverywhere: async (projectId?: string): Promise<void> => {
      if (projectId !== undefined) syncedProjects.push(projectId);
    },
  };

  const users = wire(UsersRepo, { db });
  const projects = wire(ProjectsRepo, { db });
  const members = wire(MembersRepo, { db });
  const agents = wire(AgentsRepo, { db });
  const sessions = wire(SessionsRepo, { db });
  const scopeNodes = wire(ScopeNodesRepo, { db });
  const scopeId = (projectId: string) => scopeNodes.ensure([{ kind: "project", id: projectId }]).id;
  const errorsRepo = wire(ErrorsRepo, { db });
  const usageRepo = wire(UsageRepo, { db });
  const serverSettings = wire(ServerSettingsRepo, { db });
  const errorRecorder = wire(ErrorRecorder, { errors: errorsRepo, clock, scopeNodes });

  const projectConfigService = wire(ProjectConfigService, {
    paths: { root },
    promotions: undefined,
    providerAuthTokens: undefined,
  });
  const access = wire(ProjectAccess, { projects, members, projectConfig: projectConfigService });
  const projectService = wire(ProjectService, {
    paths: { root },
    access,
    users,
    projects,
    members,
    projectConfig: projectConfigService,
    scopeNodes,
    scopeRegistry: {
      rootScope: () => ({ serverId: "111111111", containers: [] }),
      layout: () => {
        throw new Error("unused");
      },
      providerOf: () => undefined,
      providerFor: () => {
        throw new Error("unused");
      },
      hasProvider: () => false,
      kinds: () => [],
    },
    scopeLifecycle: {
      notifyCreated: async (scope: Scope) => {
        const projectId = scope.containers[0]?.id;
        if (!projectId) return;
        await createAgent({ root, projectId, agentId: "default_agent" });
        agents.insertOrIgnore({
          projectId,
          agentId: "default_agent",
          createdAt: new Date().toISOString(),
        });
      },
      deleteScope: async () => ({}),
    },
    dataMigrations: { recordMigrated: () => undefined },
    appSeeds: { seedProject: async () => undefined },
  });

  const usageRecorder = wire(UsageRecorder, { usage: usageRepo, clock, scopeNodes });
  const usageService = wire(UsageService, {
    usage: usageRepo,
    errors: errorsRepo,
    projectConfig: {
      getPricing: (sid: number, provider: string, modelId: string) => {
        const p = scopeNodes.path(sid)?.[0]?.id;
        return p
          ? projectConfigService.getPricing(p, provider, modelId)
          : Promise.resolve(undefined);
      },
    },
    clock,
  });

  const agentConfigService = wire(AgentConfigService, { paths: { root } });
  const agentService = wire(AgentService, {
    paths: { root },
    agents,
    agentConfig: agentConfigService,
    snapshots: { importArchive: async () => undefined },
    // An empty plugin library: these suites create Agents, not plugin installations.
    library: {
      list: () => [],
      get: () => null,
      defaultInstalled: () => [],
      resolve: () => [],
      seed: () => [],
    },
    pluginInstaller: { install: async () => undefined, installBare: async () => undefined },
    pluginModules: { ensure: async () => undefined },
    workbenches: { migrate: (agentDir: string) => migrateWorkbenches(agentDir) },
    directorySkills: { resolve: async () => [] },
    hostCreateAgent: createAgent,
  });

  const modelRequests = wire(ProjectModelRequestsService, {
    projectConfig: projectConfigService,
    usage: usageRecorder,
    sessions,
    scopeNodes,
  });

  const orgService: import("../src/ports.js").IdSuggestOrgService = {
    suggestId: async (projectId, req) =>
      suggestSemanticId(
        {
          completeOnce: (pid, prompt) => projectConfigService.completeOnce(pid, prompt),
          recordFailure: (pid, detail) => {
            errorRecorder.record({
              source: "organization",
              code: "id_suggest_failed",
              kind: "expected",
              ctx: { projectId: pid },
              err: new Error(detail),
            });
          },
        },
        projectId,
        {
          name: req.name,
          kind: req.kind,
          rule: SEMANTIC_ID_RULES[req.kind],
          taken: req.taken ?? [],
        },
      ),
  };

  const routeGroups: ExtraRouteGroup[] = [
    ["/api/projects", projectsRoutes({ projectService, machines })],
    ["/api/projects/:projectId/members", membersRoutes({ projectService, desktopMode: false })],
    [
      "/api/projects/:projectId/models",
      modelsRoutes({
        machines,
        channels: { peek: () => undefined },
        manager: { invalidateProjectRuntimes: () => undefined },
        projectConfigService,
        access,
        sessionsRepo: {
          listByProject: (projectId: string) => {
            const sid = scopeIdOfProject(scopeNodes, projectId);
            return sid === undefined ? [] : sessions.listByScope(sid);
          },
        },
      }),
    ],
    [
      "/api/projects/:projectId/command-policy",
      commandPolicyRoutes({ projectConfigService, access, machines }),
    ],
    [
      "/api/projects/:projectId/agents",
      agentsRoutes({
        agentApi: { enabledAgents: () => [], deleteByAgent: () => undefined },
        scopeNodes,
        agentConfigService,
        agentService,
        errorsRepo,
        manager: {
          activeCountForAgent: () => 0,
          invalidateAgentRuntimes: () => undefined,
          beginAgentDeletion: () => [],
          endAgentDeletion: () => undefined,
        },
        access,
        orgService: {
          employmentCensus: async () => ({ employments: {}, unreadableCharts: [] }),
          employersOf: async () => [],
        },
        schedulesRepo: { deleteByAgent: () => undefined },
        sessionService: {
          sessionStats: async () => ({ sessionCount: 0, activity: [] }),
        },
        sessionsRepo: sessions,
        traceIndex: { removeAgent: () => undefined },
        workbenches: { releaseAgent: async () => undefined },
        drafts: { deleteBySessions: () => undefined },
      } satisfies AgentsRouteDeps),
    ],
    ["/api/projects/:projectId/agents/:agentId/vault", vaultRoutes({ agentConfigService, access })],
    [
      "/api/projects/:projectId/suggest-id",
      suggestIdRoutes({
        access,
        projects: projectService,
        agents: agentService,
        kinds: { find: () => null, names: () => [] },
        orgService,
        settings: serverSettings,
        completeOnce: (projectId, prompt) => projectConfigService.completeOnce(projectId, prompt),
        recordFailure: (projectId, detail) => {
          errorRecorder.record({
            source: "id_suggest",
            code: "id_suggest_failed",
            kind: "expected",
            ctx: { projectId },
            err: new Error(detail),
          });
        },
      }),
    ],
    ["/api/projects/:projectId/usage", usageRoutes({ access, usageService, scopeNodes })],
  ];

  const harness: ProjectHarness = {
    root,
    db,
    users,
    projects,
    members,
    agents,
    sessions,
    scopeNodes,
    scopeId,
    errorsRepo,
    usageRepo,
    serverSettings,
    projectConfigService,
    access,
    projectService,
    agentConfigService,
    agentService,
    errorRecorder,
    usageRecorder,
    usageService,
    modelRequests,
    syncedProjects,
    async user(userId, opts = {}) {
      const row: UserRow = {
        userId,
        passwordHash: "",
        isAdmin: opts.isAdmin ?? false,
        passwordIsInitial: false,
        displayName: null,
        avatar: null,
        createdAt: new Date().toISOString(),
      };
      users.insert(row);
      await projectService.provisionInitialProject(row, row.isAdmin);
      return row;
    },
    client(user, extra = []) {
      const app = new Hono<AppEnv>();
      app.onError(handleError);
      app.use("*", async (c, next) => {
        c.set("user", user);
        c.set("sessionVia", "password");
        await next();
      });
      for (const [prefix, routes] of [...routeGroups, ...extra]) app.route(prefix, routes);
      const call =
        (method: string) =>
        (apiPath: string, body?: unknown): Promise<Response> =>
          Promise.resolve(
            app.request(apiPath, {
              method,
              headers: body !== undefined ? { "content-type": "application/json" } : undefined,
              ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
            }),
          );
      return {
        get: (apiPath) => Promise.resolve(app.request(apiPath)),
        post: call("POST"),
        put: call("PUT"),
        patch: call("PATCH"),
        delete: call("DELETE"),
      };
    },
    async cleanup() {
      db.close();
      await fs.rm(root, { recursive: true, force: true });
    },
  };
  return harness;
}
