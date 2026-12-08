/**
 * A standalone app for the trace domain's route groups: the groups the server mounts
 * (src/routes.ts) on a Hono app of their own, over the in-memory TraceService harness
 * (helpers.ts). A caller names itself with an `x-test-user` header — auth is a stand-in
 * for the server's middleware, answering 401 to a caller that names no one — and the
 * cross-domain deps (sessions index, project access, the running-Session manager, the
 * channel hub) are the in-memory shapes the scenarios here build: a Session exists once
 * its row is inserted, and access is granted per (user, project) the way the suites
 * provision members and outsiders.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import type { ScopeInode, ScopeNodes } from "@prismshadow/penguin-library-scope";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { readableSession } from "@prismshadow/penguin-library-session/access";
import { agentTracesRoutes, historyLinesRoutes, historyRoutes } from "../src/routes.js";
import {
  sessionMessages,
  sessionTraceImage,
  type HistoryChannels,
  type HistorySessions,
  type SessionHistoryDeps,
} from "../src/session-history.js";
import { makeTempRoot, makeTraceHarness, removeTempRoot } from "./helpers.js";

/** The user shape the auth middleware injects, as the http package's AppEnv carries it. */
type UserRow = AppEnv["Variables"]["user"];

/** A user of the app, as the server's users table holds one; "admin" is an admin. */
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

/** The sessions index the route groups and the TraceService read: in-memory, keyed by id. */
export class InMemorySessions {
  private readonly rows = new Map<string, SessionRow>();

  insert(row: SessionRow): void {
    this.rows.set(row.sessionId, row);
  }

  findById(sessionId: string): SessionRow | null {
    return this.rows.get(sessionId) ?? null;
  }

  listByAgent(scopeId: number, agentId: string): SessionRow[] {
    return [...this.rows.values()].filter((r) => r.scopeId === scopeId && r.agentId === agentId);
  }

  /** Registers an imported Trace's Session (the import path's uniqueness check reads this too). */
  insertOrIgnore(row: SessionRow): void {
    if (!this.rows.has(row.sessionId)) this.rows.set(row.sessionId, row);
  }
}

/** The access the routes resolve by: granted per (user, project), owners beside members. */
export class StubAccess {
  private readonly members = new Set<string>();
  private readonly owners = new Set<string>();

  constructor(grants: Array<{ userId: string; projectId: string; owner?: boolean }> = []) {
    for (const g of grants) this.grant(g.userId, g.projectId, g);
  }

  /** Grants `userId` access to `projectId` (an owner can import; `StubAgentConfig` holds agents). */
  grant(userId: string, projectId: string, opts?: { owner?: boolean }): void {
    this.members.add(`${userId}\n${projectId}`);
    if (opts?.owner) this.owners.add(`${userId}\n${projectId}`);
  }

  requireProjectAccess(userId: string, projectId: string): void {
    if (!this.members.has(`${userId}\n${projectId}`)) {
      throw new HttpError(
        404,
        "project_not_found",
        "Project does not exist or you do not have access.",
      );
    }
  }

  requireProjectOwner(userId: string, projectId: string): void {
    this.requireProjectAccess(userId, projectId);
    if (!this.owners.has(`${userId}\n${projectId}`)) {
      throw new HttpError(
        403,
        "owner_required",
        "Only the Project owner can perform this operation.",
      );
    }
  }
}

/** The agent-config surface the import route checks: the agents a Project holds. */
export class StubAgentConfig {
  readonly exists = new Set<string>(["default_agent"]);

  async requireExists(_projectId: string, agentId: string): Promise<void> {
    if (!this.exists.has(agentId)) {
      throw new HttpError(404, "agent_not_found", "No such Agent.");
    }
  }
}

/** A stopped Session's history surface: no live fragments, no held inputs, nothing pending. */
export function stubHistorySessions(): HistorySessions {
  return {
    statusOf: () => "idle",
    liveFragments: () => [],
    liveRun: () => null,
    pendingInputs: () => [],
    pendingBootstrap: () => [],
  };
}

/** The channel hub's cursor surface: every channel starts from its first event. */
export function stubChannels(): HistoryChannels {
  return { get: () => ({ lastEventId: "0" }) };
}

/** What a caller must name to reach the app (the auth stand-in's cookie). */
export const USER_HEADER = "x-test-user";

export interface TraceApp {
  /** The Hono app: every group below, one auth stand-in, one error envelope. */
  app: Hono<AppEnv>;
  root: string;
  sessions: InMemorySessions;
  access: StubAccess;
  agents: StubAgentConfig;
  scopeNodes: ScopeNodes;
  scopeId: (projectId: string) => number;
  insertSession: (sid: string, fields?: Partial<SessionRow> & { projectId?: string }) => SessionRow;
  /** The TraceService's index internals, as the scenarios assert on them. */
  traceIndex: ReturnType<typeof makeTraceHarness>["traceIndex"];
  removeRoot: () => Promise<void>;
}

/**
 * The trace domain's own route groups on one standalone app over a temp root: the Agent-level
 * browsing group, the `history` stream, the machine leg (`history-lines`, `trace-body`), and
 * the `/messages` + `/trace-image` handlers the server's session doors serve. Users are the
 * ids of `users` (any `x-test-user` outside it is refused the way a bad cookie is).
 */
export async function makeTraceApp(opts: {
  users: UserRow[];
  access?: StubAccess;
}): Promise<TraceApp> {
  const users = new Map(opts.users.map((u) => [u.userId, u]));
  const sessions = new InMemorySessions();
  const access = opts.access ?? new StubAccess();
  const agents = new StubAgentConfig();
  const manager = stubHistorySessions();
  const channels = stubChannels();
  const root = await makeTempRoot();
  const { traceIndex, service, scopeNodes, close } = makeTraceHarness(root, { sessions });
  const scopeId = (projectId: string) => scopeNodes.ensure([{ kind: "project", id: projectId }]).id;
  const insertSession = (
    sid: string,
    fields: Partial<SessionRow> & { projectId?: string } = {},
  ): SessionRow => {
    const { projectId, scopeId: explicitScopeId, ...rest } = fields;
    const row = sessionRow(sid, {
      ...rest,
      scopeId: explicitScopeId ?? scopeId(projectId ?? "default_project"),
    });
    sessions.insert(row);
    return row;
  };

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

  const historyDeps = { traces: service, manager, channels, scopeNodes };
  const resolveSession = (c: Context<AppEnv>): SessionRow =>
    readableSession(
      sessions.findById(c.req.param("sessionId") ?? ""),
      c.var.user,
      access,
      scopeNodes,
    );
  const sessionDeps: SessionHistoryDeps = { traceService: service, manager, channels, scopeNodes };

  app.route("/api/sessions", historyRoutes({ ...historyDeps, sessions, access }));
  app.route("/api/sessions", historyLinesRoutes({ ...historyDeps, sessions, access }));
  app.get("/api/sessions/:sessionId/messages", (c) =>
    sessionMessages(c, sessionDeps, resolveSession(c), "/api/sessions"),
  );
  app.get("/api/sessions/:sessionId/trace-image", (c) =>
    sessionTraceImage(c, sessionDeps, resolveSession(c)),
  );
  app.route(
    "/api/projects/:projectId/agents/:agentId/traces",
    agentTracesRoutes({ agentConfigService: agents, access, traceService: service }),
  );
  app.onError(handleError);
  return {
    app,
    root,
    sessions,
    access,
    agents,
    scopeNodes,
    scopeId,
    insertSession,
    traceIndex,
    removeRoot: async () => {
      close();
      await removeTempRoot(root);
    },
  };
}

let sequence = 0;

/** A Session id no other test in this process holds, in the shape the server mints. */
export function uniqueSessionId(): string {
  sequence += 1;
  return `session-2026-09-01-10-00-00-${sequence.toString(16).padStart(8, "0")}`;
}

export function fakeScopeNodes(
  ...projectIds: string[]
): Pick<ScopeNodes, "path" | "walk" | "ensure"> {
  const seeds = projectIds.length > 0 ? projectIds : ["default_project"];
  const byProject = new Map<string, number>(seeds.map((id, i) => [id, i + 1]));
  const byId = new Map<number, string>(seeds.map((id, i) => [i + 1, id]));
  let nextId = seeds.length + 1;
  const inode = (id: number, projectId: string): ScopeInode => ({
    id,
    uid: `proj_${projectId}`,
    kind: "project",
    vers: 0,
    nlink: 1,
    createdAt: "",
    deletedAt: null,
  });
  return {
    path: (scopeId) => {
      const id = byId.get(scopeId);
      return id === undefined ? null : [{ kind: "project", id }];
    },
    walk: (scope) => {
      if (scope.length === 1 && scope[0]?.kind === "project") {
        const id = byProject.get(scope[0].id);
        return id === undefined ? null : inode(id, scope[0].id);
      }
      return null;
    },
    ensure: (scope) => {
      if (scope.length === 1 && scope[0]?.kind === "project") {
        let id = byProject.get(scope[0].id);
        if (id === undefined) {
          id = nextId++;
          byProject.set(scope[0].id, id);
          byId.set(id, scope[0].id);
        }
        return inode(id, scope[0].id);
      }
      throw new Error("fakeScopeNodes only supports single-segment project scopes");
    },
  };
}

/** An index row for `sessionId`; the scenario overrides what it depends on (its Project, its approval mode). */
export function sessionRow(sessionId: string, fields: Partial<SessionRow> = {}): SessionRow {
  const now = new Date().toISOString();
  return {
    sessionId,
    scopeId: 1,
    agentId: "default_agent",
    provider: "custom",
    modelId: "m1",
    workspace: "/tmp/w",
    approvalMode: "allow-all",
    title: null,
    createdAt: now,
    lastActiveAt: now,
    ...fields,
  };
}
