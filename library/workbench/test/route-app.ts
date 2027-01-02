/**
 * A standalone app for the workbench domain's own route group: the real WorkbenchService
 * wired over a temp data root with in-memory answers for every port the server's assembly
 * binds to its own mechanisms (members, projects, the channel hub, the Agent index, the
 * Traces reader, the Session index, the scheduled runner, the Agent State engines), the
 * routes the server mounts (src/routes.ts), and a stand-in for the auth middleware: a
 * caller names itself with an `x-test-user` header, and a caller that names no one is
 * refused the way the server refuses it (401).
 *
 * The workbenches this app serves are folders on disk, exactly as the server holds them —
 * nothing here compiles one (the scenarios use the switched-off marker), so the platform
 * ports (the interface table, the Session-creation path) stay unbound: only the load paths
 * read them.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { Amr, type AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import type { Channels, Config, Paths } from "@prismshadow/penguin-library-http/host-ports";
import { sinkLog, type Log } from "@prismshadow/penguin-library-log";
import type { Clock } from "@prismshadow/penguin-library-sys";
import {
  encodeServerId,
  generateServerId,
  SCOPE_SCHEMA,
  ScopeIdsRepo,
  type ScopeIds,
} from "@prismshadow/penguin-library-scope";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { Traces } from "@prismshadow/penguin-library-trace";
import type { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import { wire } from "@prismshadow/penguin-core/kernel";
import { WorkbenchService } from "../src/service.js";
import { workbenchRoutes } from "../src/routes.js";
import type {
  WorkbenchAccess,
  WorkbenchAgentIndex,
  WorkbenchChannels,
  WorkbenchHmr,
  WorkbenchMembers,
  WorkbenchProjects,
  WorkbenchTaskRunner,
} from "../src/ports.js";
import type { AgentStateHistory } from "@prismshadow/penguin-library-agent-state";

/** A fresh temp directory root; remove it with {@link removeRoot} when the test is done. */
async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-workbench-test-"));
}

async function removeTempRoot(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10 });
}

/** What a caller must name to reach the app (the auth stand-in's cookie). */
export const USER_HEADER = "x-test-user";

/** The user shape the auth middleware injects, as the http package's AppEnv carries it. */
type UserRow = AppEnv["Variables"]["user"];

/** A user of the app; "admin" is an admin, everyone else an ordinary user. */
export function uniqueUser(userId: string): UserRow {
  const now = new Date().toISOString();
  return {
    userId,
    passwordHash: "",
    isAdmin: userId === "admin",
    passwordIsInitial: false,
    displayName: null,
    avatar: null,
    createdAt: now,
  };
}

interface Project {
  projectId: string;
  ownerUserId: string;
  createdAt: string;
  members: Set<string>;
  agents: Set<string>;
}

/** The Projects and their members and Agents, as far as the service and routes read them. */
class StubProjects implements WorkbenchProjects {
  private readonly rows = new Map<string, Project>();

  create(projectId: string, ownerUserId: string): void {
    this.rows.set(projectId, {
      projectId,
      ownerUserId,
      createdAt: new Date().toISOString(),
      members: new Set<string>(),
      agents: new Set<string>(),
    });
  }

  addMember(projectId: string, userId: string): void {
    this.rows.get(projectId)?.members.add(userId);
  }

  addAgent(projectId: string, agentId: string): void {
    this.rows.get(projectId)?.agents.add(agentId);
  }

  removeAgent(projectId: string, agentId: string): void {
    this.rows.get(projectId)?.agents.delete(agentId);
  }

  /** The full in-memory row, for the stubs' own composition (members, access, the Agent index). */
  row(projectId: string): Project | null {
    return this.rows.get(projectId) ?? null;
  }

  findById(
    projectId: string,
  ): { projectId: string; ownerUserId: string; createdAt: string } | null {
    return this.row(projectId);
  }
}

/** The Project's members, as the service reads them. */
class StubMembers implements WorkbenchMembers {
  constructor(private readonly projects: StubProjects) {}

  list(projectId: string): Array<{ projectId: string; userId: string; createdAt: string }> {
    const row = this.projects.row(projectId);
    if (row === null) return [];
    return [...row.members].map((userId) => ({
      projectId,
      userId,
      createdAt: new Date().toISOString(),
    }));
  }
}

/** The Project's Agents, as the service reads them. */
class StubAgentIndex implements WorkbenchAgentIndex {
  constructor(private readonly projects: StubProjects) {}

  exists(projectId: string, agentId: string): boolean {
    return this.projects.row(projectId)?.agents.has(agentId) ?? false;
  }

  list(projectId: string): Array<{ projectId: string; agentId: string; createdAt: string }> {
    const row = this.projects.row(projectId);
    if (row === null) return [];
    return [...row.agents].map((agentId) => ({
      projectId,
      agentId,
      createdAt: new Date().toISOString(),
    }));
  }
}

/** The access the routes resolve by: the Project's owner and members, in memory. */
class StubAccess implements WorkbenchAccess {
  constructor(private readonly projects: StubProjects) {}

  find(
    userId: string,
    projectId: string,
  ): {
    projectId: string;
    ownerUserId: string;
    createdAt: string;
    role: "owner" | "member";
  } | null {
    const project = this.projects.row(projectId);
    if (project === null) return null;
    const role =
      project.ownerUserId === userId ? "owner" : project.members.has(userId) ? "member" : null;
    if (role === null) return null;
    return {
      projectId: project.projectId,
      ownerUserId: project.ownerUserId,
      createdAt: project.createdAt,
      role,
    };
  }

  requireProjectAccess(userId: string, projectId: string) {
    const found = this.find(userId, projectId);
    if (found === null) {
      throw new HttpError(
        404,
        "project_not_found",
        "Project does not exist or you do not have access.",
      );
    }
    return found;
  }

  canAccess(userId: string, projectId: string): boolean {
    return this.find(userId, projectId) !== null;
  }

  requireProjectOwner(userId: string, projectId: string) {
    const found = this.requireProjectAccess(userId, projectId);
    if (found.role !== "owner") {
      throw new HttpError(
        403,
        "owner_required",
        "Only the Project owner can perform this operation.",
      );
    }
    const { role: _role, ...project } = found;
    return project;
  }
}

export interface WorkbenchApp {
  app: Hono<AppEnv>;
  root: string;
  serverId: string;
  projects: StubProjects;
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
  historyStore?: AgentStateHistory;
}): Promise<WorkbenchApp> {
  const users = new Map(opts.users.map((u) => [u.userId, u]));
  const projects = new StubProjects();
  const access = new StubAccess(projects);
  const ownsRoot = opts.root === undefined;
  const root = opts.root ?? (await makeTempRoot());
  const serverId = opts.serverId ?? encodeServerId(generateServerId());
  const scopeDb = new DatabaseSync(opts.dbPath ?? ":memory:");
  for (const stmt of SCOPE_SCHEMA) {
    if ("sql" in stmt) scopeDb.exec(stmt.sql);
  }
  const scopeIds =
    opts.scopeIds ??
    wire(ScopeIdsRepo, {
      db: { prepare: scopeDb.prepare.bind(scopeDb), exec: scopeDb.exec.bind(scopeDb) },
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
  const channels: Channels = {
    get: () => {
      throw new Error("no channel in the standalone app");
    },
    peek: () => undefined,
    broadcast: () => undefined,
    dispose: () => undefined,
    setActivityProbe: () => undefined,
  };
  const workbenchChannels: WorkbenchChannels = { peek: () => undefined };
  const hmr: WorkbenchHmr = { assetsDir: () => null, resolveWebSource: () => null };
  const agentIndex = new StubAgentIndex(projects);
  const agentConfig: AgentConfig = {
    exists: (projectId: string, agentId: string) =>
      Promise.resolve(agentIndex.exists(projectId, agentId)),
    requireExists: async (projectId: string, agentId: string) => {
      if (!agentIndex.exists(projectId, agentId)) {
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
  const historyStore = opts.historyStore ?? {
    open() {
      throw new Error("no Agent State engine is ready");
    },
  };

  const service = wire(WorkbenchService, {
    platformTable: { table: () => ({ ifaces: {}, types: {} }) },
    paths,
    config,
    clock,
    log,
    channels,
    members: new StubMembers(projects),
    projects,
    hmr,
    agents: agentIndex,
    agentConfig,
    sessionIndex,
    traces,
    runner,
    historyStore,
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
    c.set("authContext", {
      principalId: user.userId,
      isAdmin: user.isAdmin,
      amr: Amr.PASSWORD.values,
    });
    c.set("amr", Amr.PASSWORD);
    await next();
  });
  app.route(
    "/api/projects/:projectId/agents/:agentId/workbenches",
    workbenchRoutes({ access, workbenches: service, root, agentConfig, historyStore }),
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
      scopeDb.close();
      if (ownsRoot) await removeTempRoot(root);
    },
  };
}
