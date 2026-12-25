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
import {
  LOCAL_API_TOKEN_VERIFIER_ID,
  LocalApiTokenVerifier,
} from "../src/factors/local-api-token.js";
import {
  admittedCredentialIsLive,
  authMiddleware,
  isLocalApiToken,
  requireAuthz,
  requireHuman,
} from "../src/middleware.js";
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
  let users: UsersRepo;
  let authSessions: AuthSessionsRepo;
  let authenticator: AuthenticatorService;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    const now = new Date("2026-12-25T12:00:00.000Z");
    const clock = { now: () => now };
    users = wire(UsersRepo, { db });
    authSessions = wire(AuthSessionsRepo, { db });
    const state = newAuthRuntimeState();
    state.apiToken = LOCAL_API_TOKEN;

    authenticator = wire(AuthenticatorService, {
      authSessions,
      users,
      config: {
        seedAdminPassword: null,
        authSessionTtlMs: SESSION_TTL_MS,
        authSessionRenewMs: SESSION_RENEW_MS,
      },
      clock,
    });
    authenticator.registerFactor(wire(PasswordFactor, { users, hasher: FAST_HASHER, clock }));
    authenticator.registerTokenVerifier(wire(LocalApiTokenVerifier, { state, users, clock }));
    let patRevoked = false;
    authenticator.registerTokenVerifier({
      id: "external-pat",
      verifyBearer: (token) =>
        !patRevoked && token === "alice-pat"
          ? { principalId: "alice", amr: ["pat"], authTime: now.toISOString() }
          : null,
    });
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
    api.get("/me", (c) =>
      c.json({
        userId: c.var.user.userId,
        authContext: c.var.authContext,
        localApiToken: isLocalApiToken(c),
        admittedLiveBefore: admittedCredentialIsLive(c)?.() ?? null,
      }),
    );
    api.get("/stream-check", (c) => {
      const check = admittedCredentialIsLive(c);
      const before = check?.() ?? false;
      patRevoked = true;
      const after = check?.() ?? false;
      return c.json({ before, after });
    });
    api.post("/admin-only", requireAuthz(authorizer, { kind: "admin" }), (c) =>
      c.json({ ok: true }),
    );
    api.post("/human-only", requireAuthz(authorizer, { kind: "human" }), (c) => {
      requireHuman(c);
      return c.json({ ok: true });
    });
    api.post("/mfa-only", requireAuthz(authorizer, { kind: "amr", factor: "totp" }), (c) =>
      c.json({ ok: true }),
    );
    app.route("/api", api);

    const localOnly = new Hono<AppEnv>();
    localOnly.use("*", authMiddleware(authenticator, users, false, { apiTokenOnly: true }));
    localOnly.post("/exchange", (c) => c.json({ verifierId: c.var.authContext?.verifierId }));
    app.route("/api/local-only", localOnly);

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

  it("authenticates password logins without exposing raw tokens in AuthContext and enforces Authorizer", async () => {
    const res = await postJson("/api/auth/login", { userId: "alice", password: "alice-pass-123" });
    expect(res.status).toBe(200);
    const cookie = extractCookie(res)!;
    const rawToken = cookie.slice(cookie.indexOf("=") + 1);
    const me = await app.request("http://localhost/api/me", { headers: { cookie } });
    const meJson = (await me.json()) as { userId: string; authContext: Record<string, unknown> };
    expect(meJson.userId).toBe("alice");
    expect(meJson.authContext.amr).toEqual(["password"]);
    expect(meJson.authContext).not.toHaveProperty("matchedCookie");
    expect(JSON.stringify(meJson.authContext)).not.toContain(rawToken);
    expect((await postJson("/api/admin-only", {}, { cookie })).status).toBe(403);
    expect((await postJson("/api/human-only", {}, { cookie })).status).toBe(200);
    expect((await postJson("/api/mfa-only", {}, { cookie })).status).toBe(403);
  });

  it("pins apiTokenOnly to local-api-token, denies non-interactive Bearers on human routes, and rejects empty Bearer", async () => {
    const localBearer = { authorization: `Bearer ${LOCAL_API_TOKEN}` };
    const patBearer = { authorization: "Bearer alice-pat" };

    // Local API token passes local-only exchange and admin, but fails human.
    const exchangeOk = await postJson("/api/local-only/exchange", {}, localBearer);
    expect(exchangeOk.status).toBe(200);
    expect(await exchangeOk.json()).toEqual({ verifierId: LOCAL_API_TOKEN_VERIFIER_ID });
    expect((await postJson("/api/admin-only", {}, localBearer)).status).toBe(200);
    expect((await postJson("/api/human-only", {}, localBearer)).status).toBe(403);

    // Contributed non-local Bearer cannot pass local-only exchange or human-only routes,
    // does not satisfy isLocalApiToken, and its admitted stream check revalidates revocation.
    expect((await postJson("/api/local-only/exchange", {}, patBearer)).status).toBe(401);
    expect((await postJson("/api/human-only", {}, patBearer)).status).toBe(403);
    const patMe = (await (
      await app.request("http://localhost/api/me", { headers: patBearer })
    ).json()) as { localApiToken: boolean };
    expect(patMe.localApiToken).toBe(false);
    const localMe = (await (
      await app.request("http://localhost/api/me", { headers: localBearer })
    ).json()) as { localApiToken: boolean };
    expect(localMe.localApiToken).toBe(true);
    const streamCheck = (await (
      await app.request("http://localhost/api/stream-check", { headers: patBearer })
    ).json()) as { before: boolean; after: boolean };
    expect(streamCheck).toEqual({ before: true, after: false });

    // Explicit wrong or empty Bearer fails closed instead of falling back to an ambient cookie.
    const login = await postJson("/api/auth/login", {
      userId: "admin",
      password: "admin-pass-123",
    });
    const cookie = extractCookie(login)!;
    expect(
      (
        await app.request("http://localhost/api/me", {
          headers: { cookie, authorization: "Bearer wrong-token" },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await app.request("http://localhost/api/me", {
          headers: { cookie, authorization: "Bearer" },
        })
      ).status,
    ).toBe(401);
  });

  it("rejects delimiter-injected/reserved factor AMR and isolates failing revocation listeners", async () => {
    authenticator.registerFactor({
      id: "bad-comma",
      verify: async () => ({ principalId: "alice", amr: "password,totp" }),
    });
    authenticator.registerFactor({
      id: "bad-reserved",
      verify: async () => ({ principalId: "alice", amr: "setup" }),
    });
    await expect(
      authenticator.authenticate({ factor: "bad-comma", payload: {} }),
    ).rejects.toThrow();
    await expect(
      authenticator.authenticate({ factor: "bad-reserved", payload: {} }),
    ).rejects.toThrow();
    expect(() =>
      authenticator.registerTokenVerifier({
        id: LOCAL_API_TOKEN_VERIFIER_ID,
        verifyBearer: () => null,
      }),
    ).toThrow(/Duplicate TokenVerifier id/);
    authenticator.registerTokenVerifier({
      id: "spoof-setup",
      verifyBearer: (token) =>
        token === "spoof" ? { principalId: "admin", amr: ["setup"], authTime: "" } : null,
    });
    expect(() => authenticator.verifyRequest({ bearer: "spoof" })).toThrow(/reserved AMR/);

    const login = await postJson("/api/auth/login", {
      userId: "admin",
      password: "admin-pass-123",
    });
    const cookie = extractCookie(login)!;
    const rawToken = cookie.slice(cookie.indexOf("=") + 1);
    const events: SessionRevokedEvent[] = [];
    const unsubBad = authenticator.onSessionRevoked(() => {
      throw new Error("boom");
    });
    const unsubGood = authenticator.onSessionRevoked((e) => events.push(e));
    expect((await postJson("/api/auth/logout", {}, { cookie })).status).toBe(204);
    authSessions.deleteByUser("admin");
    unsubBad();
    unsubGood();

    expect(events).toEqual([
      { principalId: "admin", tokenHash: sessionTokenHash(rawToken) },
      { principalId: "admin" },
    ]);
  });

  it("treats embedded-NUL via as noncanonical and normalizes offset expirations to UTC", async () => {
    // Embedded NUL byte in raw DB column must not truncate to "setup" on read or match deleteByUserAndVia.
    db.prepare(
      "INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, via) VALUES (?, ?, ?, ?, 'setup' || char(0) || 'x')",
    ).run("nul-hash", "admin", "2026-01-01T00:00:00.000Z", "2099-01-01T00:00:00.000Z");
    const nulRow = authSessions.findByTokenHash("nul-hash");
    expect(nulRow?.amr).toEqual([]);
    authSessions.deleteByUserAndVia("admin", "setup");
    expect(authSessions.findByTokenHash("nul-hash")).not.toBeNull();

    // Offset-formatted timestamps (including basic -0200) normalize to canonical UTC for indexed expiry sweeps.
    authSessions.insert({
      tokenHash: "offset-future",
      userId: "admin",
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-01T10:00:00-0200", // 12:00:00Z
      via: "password",
    });
    authSessions.deleteExpired("2026-01-01T11:00:00.000Z");
    expect(authSessions.findByTokenHash("offset-future")).not.toBeNull();
    authSessions.deleteExpired("2026-01-01T12:00:00.000Z");
    expect(authSessions.findByTokenHash("offset-future")).toBeNull();

    // A factor verifying a principal with no local user returns 401 instead of a 500 FK error.
    authenticator.registerFactor({
      id: "ghost-factor",
      verify: async () => ({ principalId: "no-such-user", amr: "ghost" }),
    });
    await expect(
      authenticator.authenticate({ factor: "ghost-factor", payload: {} }),
    ).rejects.toMatchObject({ status: 401, code: "invalid_credentials" });
  });
});
