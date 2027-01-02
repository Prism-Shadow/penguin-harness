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
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import type { AppEnv } from "@prismshadow/penguin-library-http";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { SessionsRepo, type SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import { readableSession } from "@prismshadow/penguin-library-session/access";
import { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import { AUTH_SCHEMA } from "../../auth/src/schema.js";
import { makeTestUserRow } from "../../principal/test/testing.js";
import { ProjectAccess } from "../../project/src/access.js";
import { MembersRepo } from "../../project/src/repos/members.js";
import { ProjectsRepo } from "../../project/src/repos/projects.js";
import { PROJECTS_SCHEMA } from "../../project/src/schema.js";
import { ScopeNodesRepo } from "../../scope/src/scope-nodes-repo.js";
import { SCOPE_SCHEMA } from "../../scope/src/schema.js";
import { agentTracesRoutes, historyLinesRoutes, historyRoutes } from "../src/routes.js";
import {
  sessionMessages,
  sessionTraceImage,
  type HistorySessions,
  type SessionHistoryDeps,
} from "../src/session-history.js";
import { sessionStreamImage } from "../src/stream-image.js";
import type { StreamImages } from "@prismshadow/penguin-library-session/runtime/stream-images";
import { makeTempRoot, makeTraceHarness, removeTempRoot } from "./helpers.js";

// Test-only relative imports reach sibling libraries without modifying package.json/lockfile
// (same pattern as library/agent/test/helpers.ts).

/** The user shape the auth middleware injects, as the http package's AppEnv carries it. */
type UserRow = AppEnv["Variables"]["user"];

/** A user of the app, as the server's users table holds one; "admin" is an admin. */
export function uniqueUser(userId: string): UserRow {
  return makeTestUserRow(userId, { isAdmin: userId === "admin" });
}

/**
 * The sessions index the route groups and the TraceService read: backed by a real in-memory
 * SQLite database with `SESSION_SCHEMA` and the real `SessionsRepo`.
 */
export class InMemorySessions {
  private readonly db = openDatabase(":memory:", [SESSION_SCHEMA]);
  private readonly repo = wire(SessionsRepo, { db: this.db });

  insert(row: SessionRow): void {
    // Preserve prior Map.set overwrite semantics for tests that re-insert an existing id.
    this.db.prepare("DELETE FROM sessions WHERE session_id = ?").run(row.sessionId);
    this.repo.insert(row);
  }

  findById(sessionId: string): SessionRow | null {
    return this.repo.findById(sessionId);
  }

  listByAgent(projectId: string, agentId: string): SessionRow[] {
    return this.repo.listByAgent(projectId, agentId);
  }

  /** Registers an imported Trace's Session (the import path's uniqueness check reads this too). */
  insertOrIgnore(row: SessionRow): void {
    this.repo.insertOrIgnore(row);
  }

  close(): void {
    this.db.close();
  }
}

/**
 * Project access backed by real in-memory SQLite tables (`AUTH_SCHEMA`, `PROJECTS_SCHEMA`,
 * `SCOPE_SCHEMA`) and the real `ProjectAccess` / `ProjectsRepo` / `MembersRepo` / `ScopeNodesRepo`.
 * Foreign keys are disabled so tests can grant access without seeding full user rows.
 */
export class StubAccess {
  private readonly db = openDatabase(":memory:", [AUTH_SCHEMA, PROJECTS_SCHEMA, SCOPE_SCHEMA]);
  private readonly scopeNodes = wire(ScopeNodesRepo, { db: this.db });
  private readonly projects = wire(ProjectsRepo, { db: this.db, scopeNodes: this.scopeNodes });
  private readonly members = wire(MembersRepo, { db: this.db });
  private readonly access = wire(ProjectAccess, {
    projects: this.projects,
    members: this.members,
  });

  constructor(grants: Array<{ userId: string; projectId: string; owner?: boolean }> = []) {
    this.db.exec("PRAGMA foreign_keys = OFF;");
    for (const g of grants) this.grant(g.userId, g.projectId, g);
  }

  /** Grants `userId` access to `projectId` (an owner can import; `StubAgentConfig` holds agents). */
  grant(userId: string, projectId: string, opts?: { owner?: boolean }): void {
    const now = new Date().toISOString();
    const existing = this.projects.findById(projectId);
    if (opts?.owner) {
      if (existing === null) {
        this.projects.insert({ projectId, ownerUserId: userId, createdAt: now });
      } else {
        this.db
          .prepare("UPDATE projects SET owner_user_id = ? WHERE project_id = ?")
          .run(userId, projectId);
      }
      if (this.members.isMember(projectId, userId)) {
        this.members.delete(projectId, userId);
      }
      return;
    }
    if (existing === null) {
      this.projects.insert({ projectId, ownerUserId: "__test_unowned__", createdAt: now });
    }
    if (existing?.ownerUserId !== userId && !this.members.isMember(projectId, userId)) {
      this.members.insert({ projectId, userId, createdAt: now });
    }
  }

  requireProjectAccess(userId: string, projectId: string): void {
    this.access.requireProjectAccess(userId, projectId);
  }

  requireProjectOwner(userId: string, projectId: string): void {
    this.access.requireProjectOwner(userId, projectId);
  }

  close(): void {
    this.db.close();
  }
}

/**
 * The agent-config surface the import route checks: kept as a small stand-in because existing
 * tests mutate `t.agents.exists.add(...)` directly (`trace-import-export.test.ts:196`).
 */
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

/** Real `ChannelHub` kept under the historical helper name for compatibility. */
export function stubChannels(): ChannelHub {
  return new ChannelHub();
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
  /** The TraceService's index internals, as the scenarios assert on them. */
  traceIndex: ReturnType<typeof makeTraceHarness>["traceIndex"];
  /** The TraceService behind every route (a scenario sets its byte caps small). */
  service: ReturnType<typeof makeTraceHarness>["service"];
  /** Each Session channel's linked images, as `stream-image` reads them (none: no channel). */
  streamImages: Map<string, StreamImages>;
  removeRoot: () => Promise<void>;
}

/**
 * The trace domain's own route groups on one standalone app over a temp root: the Agent-level
 * browsing group, the `history` stream, the machine leg (`history-lines`, `trace-body`), and
 * the `/messages` + `/trace-image` handlers the server's session doors serve, and the Web App
 * stream's `/stream-image` handler over a table per Session ({@link TraceApp.streamImages}). Users are the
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
  const channels = new ChannelHub();
  const root = await makeTempRoot();
  const { traceIndex, service, close } = makeTraceHarness(root, { sessions });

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

  const historyDeps = { traces: service, manager, channels };
  const resolveSession = (c: Context<AppEnv>): SessionRow =>
    readableSession(sessions.findById(c.req.param("sessionId") ?? ""), c.var.user, access);
  const sessionDeps: SessionHistoryDeps = { traceService: service, manager, channels };

  app.route("/api/sessions", historyRoutes({ ...historyDeps, sessions, access }));
  app.route("/api/sessions", historyLinesRoutes({ ...historyDeps, sessions, access }));
  app.get("/api/sessions/:sessionId/messages", (c) =>
    sessionMessages(c, sessionDeps, resolveSession(c), "/api/sessions"),
  );
  app.get("/api/sessions/:sessionId/trace-image", (c) =>
    sessionTraceImage(c, sessionDeps, resolveSession(c)),
  );
  const streamImages = new Map<string, StreamImages>();
  app.get("/api/sessions/:sessionId/stream-image/:digest", (c) =>
    sessionStreamImage(
      c,
      { images: (sessionId) => streamImages.get(sessionId), traceService: service },
      resolveSession(c),
      c.req.param("digest"),
    ),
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
    traceIndex,
    service,
    streamImages,
    removeRoot: async () => {
      channels.dispose();
      close();
      sessions.close();
      access.close();
      await removeTempRoot(root);
    },
  };
}

export { sessionRow, uniqueSessionId } from "../../session/test/testing.js";
