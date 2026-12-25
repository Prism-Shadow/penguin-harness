/**
 * Behavioral tests for the three-pillar `library/auth` contracts (`Authenticator`, `Authorizer`,
 * `AuthSessions`) wired through the single `authRoutes` + `authMiddleware` HTTP stack.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Hono } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { wire } from "@prismshadow/penguin-core/kernel";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { UsersRepo } from "../src/repos/users.js";
import { AuthSessionsRepo, sessionTokenHash } from "../src/repos/auth-sessions.js";
import type { SessionRevokedEvent } from "../src/repos/auth-sessions.js";
import { hashPassword } from "../src/password.js";
import { newAuthRuntimeState } from "../src/runtime-state.js";
import { AuthenticatorService } from "../src/authenticator.js";
import { AuthorizerService } from "../src/authorizer.js";
import { PasswordFactor } from "../src/factors/password.js";
import { LocalApiTokenVerifier } from "../src/factors/local-api-token.js";
import { authMiddleware, requireAuthz } from "../src/middleware.js";
import { authRoutes } from "../src/auth-routes.js";

const FAST_HASHER = { hash: (pw: string) => hashPassword(pw, 1024) };
const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
const SESSION_RENEW_MS = 29 * 24 * 60 * 60_000;
const LOCAL_API_TOKEN = "test-local-api-token";

function extractCookie(res: Response): string | null {
  return res.headers.get("set-cookie")?.split(";")[0] ?? null;
}

describe("Authenticator, Authorizer, and AuthSessions", () => {
  let db: DatabaseSync;
  let app: Hono<AppEnv>;
  let authSessions: AuthSessionsRepo;
  let authenticator: AuthenticatorService;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    const now = new Date("2026-12-25T12:00:00.000Z");
    const clock = { now: () => now };
    const users = wire(UsersRepo, { db });
    authSessions = wire(AuthSessionsRepo, { db });
    const state = newAuthRuntimeState();
    state.apiToken = LOCAL_API_TOKEN;

    authenticator = wire(AuthenticatorService, {
      authSessions,
      config: {
        seedAdminPassword: null,
        authSessionTtlMs: SESSION_TTL_MS,
        authSessionRenewMs: SESSION_RENEW_MS,
      },
      clock,
    });
    authenticator.registerFactor(wire(PasswordFactor, { users, hasher: FAST_HASHER, clock }));
    authenticator.registerTokenVerifier(wire(LocalApiTokenVerifier, { state, clock }));
    authenticator.setup();

    const authorizer = wire(AuthorizerService, { users });

    app = new Hono<AppEnv>();
    app.onError(handleError);
    app.route(
      "/api/auth",
      authRoutes({
        authenticator,
        users,
        authService: { redeemFirstLogin: () => null },
        config: { trustProxy: false },
      }),
    );

    const api = new Hono<AppEnv>();
    api.use("*", authMiddleware(authenticator, users, false));
    api.get("/me", (c) => c.json({ userId: c.var.user.userId, amr: c.var.authContext?.amr }));
    api.post("/admin-only", requireAuthz(authorizer, { kind: "admin" }), (c) =>
      c.json({ ok: true }),
    );
    api.post("/human-only", requireAuthz(authorizer, { kind: "human" }), (c) =>
      c.json({ ok: true }),
    );
    api.post("/mfa-only", requireAuthz(authorizer, { kind: "amr", factor: "totp" }), (c) =>
      c.json({ ok: true }),
    );
    app.route("/api", api);

    users.insert({
      userId: "admin",
      passwordHash: await FAST_HASHER.hash("admin-pass-123"),
      isAdmin: true,
      passwordIsInitial: false,
      displayName: null,
      avatar: null,
      createdAt: now.toISOString(),
    });
    users.insert({
      userId: "alice",
      passwordHash: await FAST_HASHER.hash("alice-pass-123"),
      isAdmin: false,
      passwordIsInitial: false,
      displayName: null,
      avatar: null,
      createdAt: now.toISOString(),
    });
  });

  afterEach(() => db.close());

  const postJson = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  it("authenticates password logins, populates AuthContext AMR, and enforces Authorizer rules", async () => {
    const res = await postJson("/api/auth/login", { userId: "alice", password: "alice-pass-123" });
    expect(res.status).toBe(200);
    const cookie = extractCookie(res)!;
    const me = await app.request("http://localhost/api/me", { headers: { cookie } });
    expect(await me.json()).toEqual({ userId: "alice", amr: ["password"] });
    expect((await postJson("/api/admin-only", {}, { cookie })).status).toBe(403);
    expect((await postJson("/api/human-only", {}, { cookie })).status).toBe(200);
    expect((await postJson("/api/mfa-only", {}, { cookie })).status).toBe(403);
  });

  it("enforces Bearer precedence, rejects wrong Bearer fail-closed, and emits revocation events", async () => {
    const bearer = { authorization: `Bearer ${LOCAL_API_TOKEN}` };
    expect((await postJson("/api/admin-only", {}, bearer)).status).toBe(200);
    expect((await postJson("/api/human-only", {}, bearer)).status).toBe(403);

    const login = await postJson("/api/auth/login", {
      userId: "admin",
      password: "admin-pass-123",
    });
    const cookie = extractCookie(login)!;
    const rawToken = cookie.slice(cookie.indexOf("=") + 1);
    const badBearer = await app.request("http://localhost/api/me", {
      headers: { cookie, authorization: "Bearer wrong-token" },
    });
    expect(badBearer.status).toBe(401);

    const events: SessionRevokedEvent[] = [];
    const unsub = authenticator.onSessionRevoked((e) => events.push(e));
    expect((await postJson("/api/auth/logout", {}, { cookie })).status).toBe(204);
    authSessions.deleteByUser("admin");
    unsub();

    expect(events).toEqual([
      { principalId: "admin", tokenHash: sessionTokenHash(rawToken) },
      { principalId: "admin" },
    ]);
  });
});
