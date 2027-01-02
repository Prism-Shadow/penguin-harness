/**
 * The real-services assembly the project domain's route suites run on: the actual
 * ProjectConfigService, ProjectService and AgentService over an in-memory database and a
 * temp data root, wired via `wire` from the kernel, with every in-DAG repo backed by real
 * SQLite. Ports whose implementations live above `library/project` in the DAG (organization,
 * plugin host) or need a live server runtime (channels, session runs) are narrow typed stubs.
 * No server boot and no auth stack: `client()` mounts every route group behind the auth
 * middleware's own variables for one user, so each user drives their own app through
 * `app.request()`.
 */
import type { DatabaseSync } from "node:sqlite";
import fs from "node:fs/promises";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { AGENT_API_SCHEMA } from "@prismshadow/penguin-library-agent-api";
import { AgentApiRepo } from "@prismshadow/penguin-library-agent-api/agent-api-repo";
import { AUTH_SCHEMA } from "@prismshadow/penguin-library-auth";
import { UserDraftsRepo } from "@prismshadow/penguin-library-auth/repos/user-drafts";
import { OBSERVABILITY_SCHEMA } from "@prismshadow/penguin-library-observability";
import { SCOPE_SCHEMA, ScopeNodesRepo } from "@prismshadow/penguin-library-scope";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { SchedulesRepo } from "@prismshadow/penguin-library-session/repos/schedules";
import { SETTINGS_SCHEMA } from "@prismshadow/penguin-library-setting";
import { ProjectDataMigrationsRepo } from "@prismshadow/penguin-library-setting/repos/project-data-migrations";
import { TRACE_SCHEMA } from "@prismshadow/penguin-library-trace";
import { TraceIndexRepo } from "@prismshadow/penguin-library-trace/repos/trace-index";
import { TraceIndexService } from "@prismshadow/penguin-library-trace/trace-index";
import { PROJECTS_SCHEMA } from "../src/schema.js";
import { createAgent } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { UsersRepo, type UserRow } from "@prismshadow/penguin-library-principal";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import { ErrorRecorder } from "@prismshadow/penguin-library-observability/error-recorder";
import { ServerSettingsRepo } from "@prismshadow/penguin-library-setting/repos/server-settings";
import { migrateWorkbenches } from "@prismshadow/penguin-library-workbench/migrate";
import { recordMigrated } from "@prismshadow/penguin-library-workbench/rsi-workbench-migration";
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
  const db = openDatabase(":memory:", [
    AUTH_SCHEMA,
    SETTINGS_SCHEMA,
    PROJECTS_SCHEMA,
    SESSION_SCHEMA,
    AGENT_API_SCHEMA,
    TRACE_SCHEMA,
    OBSERVABILITY_SCHEMA,
    SCOPE_SCHEMA,
  ]);
  const scopeNodes = wire(ScopeNodesRepo, { db });
  scopeNodes.setup();
  const syncedProjects: string[] = [];
  const machines = {
    syncConfigEverywhere: async (projectId?: string): Promise<void> => {
      if (projectId !== undefined) syncedProjects.push(projectId);
    },
  };

  const users = wire(UsersRepo, { db });
  const projects = wire(ProjectsRepo, { db, scopeNodes });
  const members = wire(MembersRepo, { db });
  const agents = wire(AgentsRepo, { db });
  const sessions = wire(SessionsRepo, { db });
  const schedulesRepo = wire(SchedulesRepo, { db });
  const agentApiRepo = wire(AgentApiRepo, { db });
  const draftsRepo = wire(UserDraftsRepo, { db });
  const dataMigrationsRepo = wire(ProjectDataMigrationsRepo, { db });
  const traceIndexRepo = wire(TraceIndexRepo, { db });
  const traceIndex = wire(TraceIndexService, { paths: { root }, repo: traceIndexRepo });
  const errorsRepo = wire(ErrorsRepo, { db });
  const usageRepo = wire(UsageRepo, { db });
  const serverSettings = wire(ServerSettingsRepo, { db });
  const errorRecorder = wire(ErrorRecorder, { errors: errorsRepo, clock });

  const projectConfigService = wire(ProjectConfigService, {
    projects,
    paths: { root },
    promotions: undefined,
    providerAuthTokens: undefined,
  });
  const access = wire(ProjectAccess, { projects, members, projectConfig: projectConfigService });
  const projectService = wire(ProjectService, {
    db,
    paths: { root },
    access,
    users,
    projects,
    members,
    agents,
    sessions,
    usage: usageRepo,
    errors: errorsRepo,
    errorRecorder,
    schedules: schedulesRepo,
    // Reverse DAG dep: library/organization depends on library/project.
    orgCache: { deleteProject: () => undefined },
    projectConfig: projectConfigService,
    // Runtime port: no live session runs exist in these route suites.
    manager: { abortProject: () => [] as Promise<void>[] },
    traceIndex,
    agentApi: agentApiRepo,
    drafts: draftsRepo,
    dataMigrations: {
      recordMigrated: (projectId: string, at: string) => {
        recordMigrated(dataMigrationsRepo, projectId, at);
      },
    },
    // Reverse DAG dep: library/plugin depends on library/project.
    pluginModules: { preinstall: async () => undefined },
    appSeeds: { seedProject: async () => undefined },
    provisionAgents: async ({ root: r, projectId }: { root: string; projectId: string }) => {
      await createAgent({ root: r, projectId, agentId: "default_agent" });
      return ["default_agent"];
    },
  });

  const usageRecorder = wire(UsageRecorder, { usage: usageRepo, clock, projects });
  const usageService = wire(UsageService, {
    usage: usageRepo,
    errors: errorsRepo,
    projectConfig: projectConfigService,
    clock,
  });

  const agentConfigService = wire(AgentConfigService, { paths: { root }, agents });
  const agentService = wire(AgentService, {
    paths: { root },
    agents,
    agentConfig: agentConfigService,
    snapshots: { importArchive: async () => undefined },
    // An empty plugin library: these suites create Agents, not plugin installations.
    library: {
      list: () => [],
      get: () => null,
      current: async () => [],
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
    ["/api/projects/:projectId/members", membersRoutes({ projectService })],
    [
      "/api/projects/:projectId/models",
      modelsRoutes({
        machines,
        channels: { peek: () => undefined },
        manager: { invalidateProjectRuntimes: () => undefined },
        projectConfigService,
        access,
        sessionsRepo: sessions,
      }),
    ],
    [
      "/api/projects/:projectId/command-policy",
      commandPolicyRoutes({ projectConfigService, access, machines }),
    ],
    [
      "/api/projects/:projectId/agents",
      agentsRoutes({
        agentApi: agentApiRepo,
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
        // Reverse DAG dep: library/organization depends on library/project.
        orgService: {
          employmentCensus: async () => ({ employments: {}, unreadableCharts: [] }),
          employersOf: async () => [],
        },
        schedulesRepo,
        sessionService: {
          sessionStats: async () => ({ sessionCount: 0, activity: [] }),
        },
        sessionsRepo: sessions,
        traceIndex,
        workbenches: { releaseAgent: async () => undefined },
        drafts: draftsRepo,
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
    ["/api/projects/:projectId/usage", usageRoutes({ access, usageService })],
  ];

  const harness: ProjectHarness = {
    root,
    db,
    users,
    projects,
    members,
    agents,
    sessions,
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
