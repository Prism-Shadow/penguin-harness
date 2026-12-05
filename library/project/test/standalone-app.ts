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
import { createAgent, useLibraryHost } from "@prismshadow/penguin-core";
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
import { agentsRoutes } from "@prismshadow/penguin-library-agent/routes/agents";
import { OrganizationService } from "@prismshadow/penguin-library-organization/runtime/service";
import type { OrgDeps } from "@prismshadow/penguin-library-organization/runtime/deps";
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
  /** Creates the account and its initial Project, the way signup does. */
  user(userId: string, opts?: { isAdmin?: boolean }): Promise<UserRow>;
  /** Every route group mounted for that one user, plus any extras the suite adds. */
  client(user: UserRow, extra?: ExtraRouteGroup[]): ApiClient;
  cleanup(): Promise<void>;
}

/** A clock that reads the host's, as the server's Clock capability does. */
const clock = { now: (): Date => new Date() };

/** The machines port the rename and policy saves reach: nothing to sync in a standalone run. */
const machines = { syncConfigEverywhere: async (): Promise<void> => undefined };

export async function makeProjectHarness(): Promise<ProjectHarness> {
  const root = await makeTempRoot();
  const emptyHostDir = path.join(root, "__test_empty_library_host__");
  fsSync.mkdirSync(emptyHostDir, { recursive: true });
  fsSync.writeFileSync(
    path.join(emptyHostDir, "package.json"),
    JSON.stringify({ name: "test-empty-library-host", dependencies: {} }),
  );
  useLibraryHost(emptyHostDir);
  const db = openDatabase(":memory:");

  const users = wire(UsersRepo, { db });
  const projects = wire(ProjectsRepo, { db });
  const members = wire(MembersRepo, { db });
  const agents = wire(AgentsRepo, { db });
  const sessions = wire(SessionsRepo, { db });
  const errorsRepo = wire(ErrorsRepo, { db });
  const usageRepo = wire(UsageRepo, { db });
  const serverSettings = wire(ServerSettingsRepo, { db });
  const errorRecorder = wire(ErrorRecorder, { errors: errorsRepo, clock });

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
    agents,
    sessions,
    usage: usageRepo,
    errors: errorsRepo,
    schedules: { deleteByProject: () => undefined },
    orgCache: { deleteProject: () => undefined },
    projectConfig: projectConfigService,
    manager: { abortProject: () => [] as Promise<void>[] },
    traceIndex: { removeProject: () => undefined },
    agentApi: { deleteByProject: () => undefined },
    drafts: { deleteByProject: () => undefined },
    dataMigrations: { recordMigrated: () => undefined },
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
  });

  // The organization service, with only the members an id suggestion reaches bound — the
  // rest of its dependencies are the organization domain's own runtime (employees,
  // schedulers, channels), none of which a suggestion touches. The binding copies the
  // server's platform module: the shared suggester behind the kind table.
  const orgService = new OrganizationService(
    {
      semanticId: {
        suggest: ({
          projectId,
          name,
          kind,
          taken,
          completeOnce,
          recordFailure,
        }: {
          projectId: string;
          name: string;
          kind: keyof typeof SEMANTIC_ID_RULES;
          taken: readonly string[];
          completeOnce: (
            projectId: string,
            prompt: string,
          ) => Promise<import("../src/index.js").UtilityCompletion>;
          recordFailure: (err: unknown) => void;
        }) =>
          suggestSemanticId({ completeOnce, recordFailure }, projectId, {
            name,
            kind,
            rule: SEMANTIC_ID_RULES[kind],
            taken,
          }),
      },
      completeOnce: (projectId: string, prompt: string) =>
        projectConfigService.completeOnce(projectId, prompt),
      errors: errorRecorder,
      log: () => undefined,
    } as unknown as OrgDeps,
    null as never,
  );

  const routeGroups: ExtraRouteGroup[] = [
    ["/api/projects", projectsRoutes({ projectService, machines })],
    ["/api/projects/:projectId/members", membersRoutes({ projectService, desktop: null })],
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
        agentApi: { enabledAgents: () => [] },
        agentConfigService,
        agentService,
        errorsRepo,
        manager: { activeCountForAgent: () => 0 },
        access,
        orgService: { employmentCensus: async () => ({ employments: {}, unreadableCharts: [] }) },
        schedulesRepo: { listByAgent: () => [] },
        sessionService: {
          sessionStats: async () => ({ sessionCount: 0, activity: [] }),
        },
        sessionsRepo: sessions,
        traceIndex: { removeAgent: () => undefined },
        workbenches: { removeAgentWorkbenches: () => undefined },
        drafts: { deleteByAgent: () => undefined },
      } as never),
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
      useLibraryHost(null);
      db.close();
      await fs.rm(root, { recursive: true, force: true });
    },
  };
  return harness;
}
