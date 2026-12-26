/**
 * Focused behavioral tests for the new seams introduced by `Authenticator`, `Authorizer`, and
 * AMR-backed `AuthSessions` (existing login/cookie/Bearer suites cover password and token flows).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { ModuleBootError, wire } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import { UsersRepo } from "../src/repos/users.js";
import { AuthSessionsRepo } from "../src/repos/auth-sessions.js";
import { newAuthRuntimeState } from "../src/runtime-state.js";
import { AuthenticatorService } from "../src/authenticator.js";
import { AuthorizerService } from "../src/authorizer.js";

describe("Authenticator, Authorizer, and AMR sessions", () => {
  let db: DatabaseSync;
  let authSessions: AuthSessionsRepo;
  let authenticator: AuthenticatorService;
  const authorizer = new AuthorizerService();
  const now = new Date("2026-12-25T12:00:00.000Z");

  beforeEach(() => {
    db = openDatabase(":memory:");
    const users = wire(UsersRepo, { db });
    authSessions = wire(AuthSessionsRepo, { db });
    users.insert({
      userId: "alice",
      passwordHash: "unused",
      isAdmin: false,
      passwordIsInitial: false,
      displayName: null,
      avatar: null,
      createdAt: now.toISOString(),
    });
    authenticator = wire(AuthenticatorService, {
      authSessions,
      users,
      state: newAuthRuntimeState(),
      config: { seedAdminPassword: null, authSessionTtlMs: 3_600_000, authSessionRenewMs: 600_000 },
      clock: { now: () => now },
    });
  });

  afterEach(() => db.close());

  it("runs a contributed AuthFactor and rejects reserved/invalid AMR tags or unknown principals", async () => {
    authenticator.registerFactor({
      id: "passkey",
      verify: async () => ({ principalId: "alice", amr: "webauthn" }),
    });
    authenticator.registerFactor({
      id: "bad-comma",
      verify: async () => ({ principalId: "alice", amr: "password,totp" }),
    });
    authenticator.registerFactor({
      id: "bad-reserved",
      verify: async () => ({ principalId: "alice", amr: "human" }),
    });
    authenticator.registerFactor({
      id: "ghost",
      verify: async () => ({ principalId: "nobody", amr: "oidc" }),
    });

    const outcome = await authenticator.authenticate({ factor: "passkey", payload: {} });
    expect(outcome.context).toEqual({ principalId: "alice", isAdmin: false, amr: ["webauthn"] });
    const verified = authenticator.verifyRequest({
      cookies: [{ name: "penguin_session", token: outcome.token }],
    });
    expect(verified?.context.amr).toEqual(["webauthn"]);

    authenticator.registerFactor({
      id: "missing-amr",
      verify: async () => ({ principalId: "alice", amr: undefined as unknown as string }),
    });
    await expect(authenticator.authenticate({ factor: "bad-comma", payload: {} })).rejects.toThrow();
    await expect(authenticator.authenticate({ factor: "bad-reserved", payload: {} })).rejects.toThrow();
    await expect(authenticator.authenticate({ factor: "missing-amr", payload: {} })).rejects.toThrow();
    await expect(authenticator.authenticate({ factor: "ghost", payload: {} })).rejects.toMatchObject({
      status: 401,
      code: "invalid_credentials",
    });

    // Contributed factors register under manifest `c.id`, and collisions attribute to `c.from`.
    authenticator.setup({
      contributions: {
        factors: [
          {
            id: "plugin.oidc",
            from: "OidcPlugin",
            data: {},
            code: { id: "oidc", verify: async () => ({ principalId: "alice", amr: "oidc" }) },
          },
        ],
      },
    } as unknown as ClassCtx);
    expect((await authenticator.authenticate({ factor: "plugin.oidc", payload: {} })).context.amr).toEqual(["oidc"]);
    expect(() =>
      authenticator.setup({
        contributions: {
          factors: [{ id: "passkey", from: "BadPlugin", data: {}, code: { id: "other", verify: async () => ({ principalId: "alice", amr: "x" }) } }],
        },
      } as unknown as ClassCtx),
    ).toThrow(ModuleBootError);

    // Expired cookies stay intact under `renew: false` and are deleted on normal verification.
    const expired = authSessions.issue({ userId: "alice", amr: ["password"], now: new Date(now.getTime() - 7_200_000), ttlMs: 1_000 });
    expect(authenticator.verifyRequest({ cookies: [{ name: "penguin_session", token: expired.token }], renew: false })).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM auth_sessions WHERE expires_at = ?").get(expired.expiresAt)).toEqual({ n: 1 });
    expect(authenticator.verifyRequest({ cookies: [{ name: "penguin_session", token: expired.token }] })).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM auth_sessions WHERE expires_at = ?").get(expired.expiresAt)).toEqual({ n: 0 });
  });

  it("evaluates admin and AMR requirements including human vs token and socket-only human", () => {
    const cookieAdmin = { principalId: "admin", isAdmin: true, amr: ["password", "totp"] };
    const tokenAdmin = { principalId: "admin", isAdmin: true, amr: ["token"] };
    const socketUser = { principalId: "alice", isAdmin: false, amr: ["human"] };

    expect(authorizer.check(cookieAdmin, { kind: "admin" })).toEqual({ allowed: true });
    expect(authorizer.check(socketUser, { kind: "admin" })).toMatchObject({ allowed: false, code: "admin_required" });
    expect(authorizer.check(cookieAdmin, { kind: "amr", factor: "human" })).toEqual({ allowed: true });
    expect(authorizer.check(tokenAdmin, { kind: "amr", factor: "human" })).toMatchObject({ allowed: false, code: "human_required" });
    expect(authorizer.check(socketUser, { kind: "amr", factor: "human" })).toEqual({ allowed: true });
    expect(authorizer.check(socketUser, { kind: "amr", factor: "totp" })).toMatchObject({ allowed: false, code: "factor_required" });
    expect(authorizer.check(cookieAdmin, { kind: "amr", factor: "totp" })).toEqual({ allowed: true });
  });

  it("deleteByUserAndAmr removes matching multi-AMR and legacy NULL rows without touching others", () => {
    const later = new Date(now.getTime() + 3_600_000).toISOString();
    authSessions.insert({ tokenHash: "h-setup", userId: "alice", createdAt: now.toISOString(), expiresAt: later, amr: ["setup"] });
    authSessions.insert({ tokenHash: "h-mfa", userId: "alice", createdAt: now.toISOString(), expiresAt: later, amr: ["password", "totp"] });
    db.prepare("INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, via) VALUES (?, ?, ?, ?, NULL)")
      .run("h-legacy", "alice", now.toISOString(), later);

    authSessions.deleteByUserAndAmr("alice", "setup");
    expect(authSessions.findByTokenHash("h-setup")).toBeNull();
    expect(authSessions.findByTokenHash("h-mfa")?.amr).toEqual(["password", "totp"]);

    authSessions.deleteByUserAndAmr("alice", "password");
    expect(authSessions.findByTokenHash("h-mfa")).toBeNull();
    expect(authSessions.findByTokenHash("h-legacy")).toBeNull();
  });
});
