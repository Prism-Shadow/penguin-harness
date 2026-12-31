/**
 * Test helpers: a temp directory root (mirroring the server suite's own helpers.ts) plus
 * the JSON request client and the login/account helpers the migrated route tests use.
 * None of these tests listen on a port or make real LLM requests.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Hono } from "hono";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { UsersRepo } from "@prismshadow/penguin-library-principal";
import type { UserInfo } from "@prismshadow/penguin-library-principal";
import { ADMIN_USER_ID } from "../src/service.js";
import { hashPassword } from "../src/password.js";
import { AuthSessionsRepo } from "../src/repos/auth-sessions.js";

/**
 * scrypt work factor for test apps: the lowest legal one, as the server suite's helpers
 * use — the stored format and the verification path are unchanged, only the derivation
 * is cheap (production strength is asserted in the package's password.test.ts).
 */
export const TEST_PASSWORD_HASH_COST = 2;

export async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-auth-test-"));
}

/** Removes a root left behind by a test (restart scenarios remove theirs at the end). */
export async function removeTempRoot(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/**
 * A `sessionVia: "desktop"` cookie: a session minted straight into the database, the way the
 * desktop shell mints one into the data root (any server accepts it; there is no desktop mode).
 */
export function desktopLoginCookie(db: DatabaseSync, now: Date = new Date()): string {
  const { token } = wire(AuthSessionsRepo, { db }).issue({
    userId: ADMIN_USER_ID,
    amr: ["desktop"],
    now,
    ttlMs: 30 * 24 * 60 * 60 * 1000,
  });
  return `penguin_session=${token}`;
}

/** Logs in and returns the session cookie (`penguin_session=...`). */
export async function loginUser(
  app: Hono<AppEnv>,
  userId: string,
  password: string,
): Promise<{ cookie: string; user: UserInfo }> {
  const res = await app.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId, password }),
  });
  if (res.status !== 200) {
    throw new Error(`Login failed: ${res.status} ${await res.text()}`);
  }
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Login response is missing set-cookie");
  const body = (await res.json()) as { user: UserInfo };
  return { cookie: setCookie.split(";")[0]!, user: body.user };
}

/** Logs in as the seeded admin (every test app seeds with TEST_ADMIN_PASSWORD). */
export function loginAdmin(app: Hono<AppEnv>): Promise<{ cookie: string; user: UserInfo }> {
  return loginUser(app, ADMIN_USER_ID, "penguin-0000");
}

/** The `name=value` cookie pair from a response's Set-Cookie (the shape apiClient wants). */
export function cookieFrom(res: Response): string {
  return (res.headers.get("set-cookie") ?? "").split(";")[0]!;
}

/** Seeds a non-admin account directly in SQLite and logs in as that user. */
export async function provisionUser(
  t: { app: Hono<AppEnv>; db: DatabaseSync },
  userId: string,
  password = "password-123",
): Promise<{ cookie: string; user: UserInfo }> {
  if (userId === ADMIN_USER_ID) return loginAdmin(t.app);
  wire(UsersRepo, { db: t.db }).insert({
    userId,
    passwordHash: await hashPassword(password, TEST_PASSWORD_HASH_COST),
    isAdmin: false,
    passwordIsInitial: true,
    displayName: null,
    avatar: null,
    createdAt: new Date().toISOString(),
  });
  return loginUser(t.app, userId, password);
}

/** JSON request client that carries the cookie. */
export function apiClient(app: Hono<AppEnv>, cookie: string) {
  const call = (method: string) => (apiPath: string, body?: unknown) =>
    app.request(apiPath, {
      method,
      headers: {
        cookie,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  return {
    get: (apiPath: string) => app.request(apiPath, { headers: { cookie } }),
    post: call("POST"),
    put: call("PUT"),
    patch: call("PATCH"),
    delete: call("DELETE"),
  };
}
