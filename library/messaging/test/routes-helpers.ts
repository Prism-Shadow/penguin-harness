/**
 * The messaging route tests' one fixture: the repos on a temp SQLite database, the Project
 * access decision over them, a stub of the auth middleware (the routes read `c.var.user`
 * only), and a messaging bridge double the route group never has to connect anything with.
 * Every fake satisfies the port the route declares — nothing here knows a server type.
 */
import { wire } from "@prismshadow/penguin-core/kernel";
import type { Context } from "hono";
import { Hono } from "hono";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { PROJECTS_SCHEMA } from "@prismshadow/penguin-library-project";
import { SCOPE_SCHEMA, ScopeNodesRepo } from "@prismshadow/penguin-library-scope";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { AUTH_SCHEMA } from "../../auth/src/schema.js";
import { MESSAGING_SCHEMA } from "../src/schema.js";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { ProjectAccess } from "@prismshadow/penguin-library-project/access";
import { ProjectConfigService } from "@prismshadow/penguin-library-project/project-config-service";
import { MembersRepo } from "@prismshadow/penguin-library-project/repos/members";
import { ProjectsRepo } from "@prismshadow/penguin-library-project/repos/projects";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { MessagingRouteDeps } from "../src/routes.js";
import { MessagingBindingsRepo } from "../src/repos/messaging-bindings.js";

/** The one identity the middleware stamps every request with (the suite sets it per call). */
export interface TestUser {
  userId: string;
  isAdmin: boolean;
}

/** One stored Session row, the shape the suite seeds (`fields` overrides what it depends on). */
export function sessionRow(sessionId: string, fields: Partial<SessionRow> = {}): SessionRow {
  const now = new Date().toISOString();
  return {
    sessionId,
    projectId: "default_project",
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

/** A messaging bridge double: every connection method answers, nothing connects. */
export function stubBridge(): MessagingRouteDeps["messaging"] {
  return {
    statusOf: () => ({ state: "disconnected" }),
    sync: async () => {},
    unbind: () => {},
    sendTestMessage: async () => {},
    testCredentials: async () => ({ ok: true }),
  };
}

/** The repos and the access decision one suite shares, on one in-memory database. */
export function makeStores() {
  const db = openDatabase(":memory:", [
    AUTH_SCHEMA,
    PROJECTS_SCHEMA,
    SCOPE_SCHEMA,
    SESSION_SCHEMA,
    MESSAGING_SCHEMA,
  ]);
  const scopeNodes = wire(ScopeNodesRepo, { db });
  scopeNodes.setup();
  const sessionsRepo = wire(SessionsRepo, { db });
  const messagingRepo = wire(MessagingBindingsRepo, { db });
  const projects = wire(ProjectsRepo, { db, scopeNodes });
  const members = wire(MembersRepo, { db });
  // Display names only reach listProjects, which no route test here asks for.
  const projectConfig = wire(ProjectConfigService, {
    paths: { root: "/nonexistent-messaging-test-root" },
  });
  const access = wire(ProjectAccess, { projects, members, projectConfig });
  return { db, sessionsRepo, messagingRepo, projects, members, access, close: () => db.close() };
}

/**
 * One users-table row, for an identity a Project row or a member grant will name (both
 * reference the users table). Written as SQL so the helpers need no auth dependency —
 * the columns are the schema's, the values are what a real row carries that access
 * checks read (the identity, nothing else).
 */
export function seedUser(
  db: ReturnType<typeof openDatabase>,
  userId: string,
  isAdmin = false,
): void {
  db.prepare(
    "INSERT INTO users (user_id, password_hash, is_admin, password_is_initial, display_name, avatar, created_at) VALUES (?, ?, ?, 0, NULL, NULL, ?)",
  ).run(userId, "x", isAdmin ? 1 : 0, new Date().toISOString());
}

/**
 * The identities a suite sends requests as, and the auth middleware's shape: `c.var.user`
 * read off the request's test identity header, the way the server's middleware sets it off
 * its session cookie.
 */
export class TestIdentities {
  private readonly known = new Map<string, boolean>();

  add(userId: string, isAdmin = false): TestUser {
    this.known.set(userId, isAdmin);
    return { userId, isAdmin };
  }

  middleware(): (c: Context<AppEnv>, next: () => Promise<void>) => Promise<void> {
    return async (c, next) => {
      const raw = c.req.header("x-test-user");
      const parsed = raw === undefined ? undefined : (JSON.parse(raw) as Partial<TestUser>);
      c.set("user", {
        userId: parsed?.userId ?? "nobody",
        passwordHash: "",
        isAdmin: parsed?.isAdmin === true,
        passwordIsInitial: false,
        displayName: null,
        avatar: null,
        createdAt: "2026-01-01T00:00:00Z",
      });
      await next();
    };
  }
}

/** A JSON request client carrying a test identity, the shape the suites read status off. */
export function testClient(app: Hono<AppEnv>, user: TestUser) {
  const headers = { "content-type": "application/json", "x-test-user": JSON.stringify(user) };
  const call =
    (method: string) =>
    async (path: string, body?: unknown): Promise<Response> =>
      app.request(path, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
  return {
    get: call("GET"),
    post: call("POST"),
    put: call("PUT"),
    patch: call("PATCH"),
    delete: call("DELETE"),
  };
}

/** Reads an error envelope's code off a failed response. */
export async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code;
}
