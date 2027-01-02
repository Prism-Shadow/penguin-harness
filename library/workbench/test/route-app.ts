/**
 * A standalone app for the workbench domain's own route group: the real WorkbenchService
 * wired over a temp data root with real SQLite-backed scope/project/member/agent/access
 * repositories (`ScopeNodesRepo`, `ProjectsRepo`, `MembersRepo`, `AgentsRepo`, `ProjectAccess`),
 * a real `ChannelHub`, the routes the server mounts (src/routes.ts), and a stand-in for the auth
 * middleware: a caller names itself with an `x-test-user` header, and a caller that names no one
 * is refused the way the server refuses it (401).
 *
 * The workbenches this app serves are folders on disk, exactly as the server holds them —
 * nothing here compiles one (the scenarios use the switched-off marker), so the platform
 * ports (the interface table, the Session-creation path) stay unbound: only the load paths
 * read them.
 */
import { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { makeTempRoot, removeTempRoot } from "@prismshadow/penguin-testing/edges";
import type { AppEnv } from "@prismshadow/penguin-library-http";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import type { Config, Paths } from "@prismshadow/penguin-library-http/host-ports";
import { sinkLog, type Log } from "@prismshadow/penguin-library-log";
import type { Clock } from "@prismshadow/penguin-library-sys";
import {
  encodeServerId,
  generateServerId,
  SCOPE_SCHEMA,
  ScopeIdsRepo,
  ScopeNodesRepo,
  type ScopeIds,
} from "@prismshadow/penguin-library-scope";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { Traces } from "@prismshadow/penguin-library-trace";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import { wire } from "@prismshadow/penguin-core/kernel";
// Test-only relative imports avoid adding workspace devDependencies that would touch pnpm-lock.yaml.
// Same pattern as library/agent/test/helpers.ts.
import { applySchemas } from "../../db/src/index.js";
import { queryDb } from "../../db/src/migrations.js";
import { makeTestUserRow } from "../../principal/test/testing.js";
import { ProjectAccess } from "../../project/src/access.js";
import { AgentsRepo } from "../../project/src/repos/agents.js";
import { MembersRepo } from "../../project/src/repos/members.js";
import { ProjectsRepo } from "../../project/src/repos/projects.js";
import { PROJECTS_SCHEMA } from "../../project/src/schema.js";
import { WorkbenchService } from "../src/service.js";
import { workbenchRoutes } from "../src/routes.js";
import type { WorkbenchHmr, WorkbenchProjects, WorkbenchTaskRunner } from "../src/ports.js";
import { EngineChoice, type AgentStateEngines } from "../src/engines.js";

/** What a caller must name to reach the app (the auth stand-in's cookie). */
export const USER_HEADER = "x-test-user";

/** The user shape the auth middleware injects, as the http package's AppEnv carries it. */
type UserRow = AppEnv["Variables"]["user"];

/** A user of the app; "admin" is an admin, everyone else an ordinary user. */
export function uniqueUser(userId: string): UserRow {
  return makeTestUserRow(userId, { isAdmin: userId === "admin" });
}

/** Facade over the real SQLite project/member/agent repos for test setup. */
export interface WorkbenchAppProjects extends WorkbenchProjects {
  create(projectId: string, ownerUserId: string): void;
  addMember(projectId: string, userId: string): void;
  addAgent(projectId: string, agentId: string): void;
  removeAgent(projectId: string, agentId: string): void;
}

export interface WorkbenchApp {
  app: Hono<AppEnv>;
  root: string;
  serverId: string;
  projects: WorkbenchAppProjects;
  /** The wired service, for the calls the server's own lifecycle drives (an Agent's release). */
  workbenches: WorkbenchService;
  /** Number of durable rows currently stored in `scope_id_reservations`. */
  reservationCount: () => number;
  removeRoot: () => Promise<void>;
}

/**
 * The workbench routes on one standalone app over a temp root. Users are the ids of `users`;
 * projects are created on `projects` (their owners' and members' access with them).
 */
export async function makeWorkbenchApp(opts: {
  users: UserRow[];
  root?: string;
  dbPath?: string;
  scopeIds?: ScopeIds;
  serverId?: string;
  engines?: AgentStateEngines;
}): Promise<WorkbenchApp> {
  const users = new Map(opts.users.map((u) => [u.userId, u]));
  const ownsRoot = opts.root === undefined;
  const root = opts.root ?? (await makeTempRoot("penguin-workbench-test-"));
  const serverId = opts.serverId ?? encodeServerId(generateServerId());
  const scopeDb = new DatabaseSync(opts.dbPath ?? ":memory:");
  scopeDb.exec("PRAGMA foreign_keys = OFF;");
  applySchemas(scopeDb, [SCOPE_SCHEMA, PROJECTS_SCHEMA]);
  const db = queryDb(scopeDb);
  const scopeNodes = wire(ScopeNodesRepo, { db });
  const projectsRepo = wire(ProjectsRepo, { db, scopeNodes });
  const membersRepo = wire(MembersRepo, { db });
  const agentsRepo = wire(AgentsRepo, { db });
  const access = wire(ProjectAccess, { projects: projectsRepo, members: membersRepo });
  const projects: WorkbenchAppProjects = {
    create(projectId: string, ownerUserId: string): void {
      const existing = projectsRepo.findById(projectId);
      if (existing !== null && existing.ownerUserId === ownerUserId) return;
      projectsRepo.insert({ projectId, ownerUserId, createdAt: new Date().toISOString() });
    },
    addMember(projectId: string, userId: string): void {
      if (!membersRepo.isMember(projectId, userId)) {
        membersRepo.insert({ projectId, userId, createdAt: new Date().toISOString() });
      }
    },
    addAgent(projectId: string, agentId: string): void {
      agentsRepo.insertOrIgnore({ projectId, agentId, createdAt: new Date().toISOString() });
    },
    removeAgent(projectId: string, agentId: string): void {
      agentsRepo.delete(projectId, agentId);
    },
    findById(projectId: string) {
      return projectsRepo.findById(projectId);
    },
  };
  const scopeIds =
    opts.scopeIds ??
    wire(ScopeIdsRepo, {
      db,
      identity: { serverId },
    });

  const config: Config = {
    root,
    host: "127.0.0.1",
    port: 0,
    dbPath: ":memory:",
    webDist: "",
    previewOrigin: null,
    seedAdminPassword: null,
    authSessionTtlMs: 30 * 24 * 3600 * 1000,
    authSessionRenewMs: 29 * 24 * 3600 * 1000,
    desktopToken: null,
    portFile: null,
    trustProxy: false,
  };
  const paths: Paths = { root };
  const clock: Clock = { now: () => new Date() };
  const log: Log = sinkLog(() => undefined);
  const channels = new ChannelHub();
  const hmr: WorkbenchHmr = { assetsDir: () => null, resolveWebSource: () => null };
  const agentConfig: AgentConfig = {
    exists: (projectId: string, agentId: string) =>
      Promise.resolve(agentsRepo.exists(projectId, agentId)),
    requireExists: async (projectId: string, agentId: string) => {
      if (!agentsRepo.exists(projectId, agentId)) {
        throw new HttpError(404, "agent_not_found", "No such Agent.");
      }
    },
    isSystemAgent: () => Promise.resolve(false),
    isBuiltinAgent: () => Promise.resolve(false),
    readCardMeta: () =>
      Promise.resolve({ author: "user", toolCount: 0, version: 1, kernelOutdated: false }),
    getConfig: () => {
      throw new Error("no agent config in the standalone app");
    },
    updateConfig: () => {
      throw new Error("no agent config in the standalone app");
    },
    stampMissingAuthor: async () => false,
    resetConfig: () => {
      throw new Error("no agent config in the standalone app");
    },
    kernelUpdate: () => {
      throw new Error("no agent config in the standalone app");
    },
    insertTemplatePlaceholder: () => {
      throw new Error("no agent config in the standalone app");
    },
    getVault: () => {
      throw new Error("no agent config in the standalone app");
    },
    updateVault: () => {
      throw new Error("no agent config in the standalone app");
    },
  };
  const sessionIndex: Pick<SessionIndex, "findById"> = {
    findById: () => null,
  };
  const traces = {} as Pick<Traces, "readMessages" | "readTraceImage">;
  const runner: WorkbenchTaskRunner = {
    statusOf: () => "idle",
    isQuiescent: () => true,
    startTask: () => Promise.resolve({ sessionId: "", queued: false }),
  };
  const engines: AgentStateEngines =
    opts.engines ?? new EngineChoice([], { root, log: () => undefined });

  const service = wire(WorkbenchService, {
    platformTable: { table: () => ({ ifaces: {}, types: {} }) },
    paths,
    config,
    clock,
    log,
    channels,
    members: membersRepo,
    projects: projectsRepo,
    hmr,
    agents: agentsRepo,
    agentConfig,
    sessionIndex,
    traces,
    runner,
    engines,
    scopeIds,
  } as never);

  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    const named = c.req.header(USER_HEADER);
    const user = named === undefined ? undefined : users.get(named);
    if (user === undefined) {
      return c.json({ error: { code: "unauthorized", message: "Sign in first." } }, 401);
    }
    c.set("user", user);
    c.set("sessionVia", "password");
    await next();
  });
  app.route(
    "/api/projects/:projectId/agents/:agentId/workbenches",
    workbenchRoutes({ access, workbenches: service, root, agentConfig, engines }),
  );
  app.onError(handleError);
  return {
    app,
    root,
    serverId,
    projects,
    workbenches: service,
    reservationCount: () =>
      Number(
        (scopeDb.prepare("SELECT COUNT(*) AS n FROM scope_id_reservations").get() as { n: number })
          .n,
      ),
    removeRoot: async () => {
      channels.dispose();
      scopeDb.close();
      if (ownsRoot) await removeTempRoot(root);
    },
  };
}
