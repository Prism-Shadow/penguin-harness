/**
 * Behavioral verification of the three-pillar `library/auth` contracts (`Authenticator`,
 * `Authorizer`, `AuthSessions`) using an external RFC 6238 TOTP 2FA plugin powered by `otpauth`.
 *
 * Proves that plugging 2FA into `Authenticator` (`AuthFactor` + `AuthPolicy`) and enforcing it
 * through `Authorizer` works on the single real `authRoutes` + `authMiddleware` stack with zero
 * TOTP code in `library/auth/src`.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Hono } from "hono";
import * as OTPAuth from "otpauth";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { wire } from "@prismshadow/penguin-core/kernel";
import { HttpError, handleError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { UsersRepo } from "../src/repos/users.js";
import { AuthSessionsRepo, sessionTokenHash } from "../src/repos/auth-sessions.js";
import type { SessionRevokedEvent } from "../src/repos/auth-sessions.js";
import { hashPassword } from "../src/password.js";
import { newAuthRuntimeState } from "../src/runtime-state.js";
import {
  AuthenticatorService,
  CHALLENGE_TTL_MS,
  MAX_CHALLENGE_ATTEMPTS,
} from "../src/authenticator.js";
import type { AuthFactor, AuthPolicy } from "../src/authenticator.js";
import { AuthorizerService } from "../src/authorizer.js";
import { PasswordFactor } from "../src/factors/password.js";
import { LocalApiTokenVerifier } from "../src/factors/local-api-token.js";
import { authMiddleware, requireAuthz } from "../src/middleware.js";
import { authRoutes } from "../src/auth-routes.js";

const FAST_HASHER = { hash: (pw: string) => hashPassword(pw, 1024) };
const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
const SESSION_RENEW_MS = 29 * 24 * 60 * 60_000;
const LOCAL_API_TOKEN = "demo-local-api-token-secret";

/** External TOTP 2FA plugin built over standard `otpauth` — zero TOTP code inside `library/auth/src`. */
function createTotpPlugin(nowMs: () => number) {
  const enrolled = new Map<string, { totp: OTPAuth.TOTP; lastStep: number }>();

  const enroll = (principalId: string): OTPAuth.TOTP => {
    const totp = new OTPAuth.TOTP({
      issuer: "PenguinHarness",
      label: principalId,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: new OTPAuth.Secret({ size: 20 }),
    });
    enrolled.set(principalId, { totp, lastStep: -1 });
    return totp;
  };

  const factor: AuthFactor = {
    id: "totp",
    async verify({ payload, principalId }) {
      if (!principalId) throw new HttpError(400, "principal_required", "Principal required.");
      const entry = enrolled.get(principalId);
      const code =
        typeof (payload as { code?: unknown })?.code === "string"
          ? (payload as { code: string }).code.trim()
          : "";
      const now = nowMs();
      const delta = entry?.totp.validate({ token: code, timestamp: now, window: 1 }) ?? null;
      const step = Math.floor(now / 1000 / 30) + (delta ?? 0);
      if (!entry || delta === null || step <= entry.lastStep) {
        throw new HttpError(401, "invalid_totp", "Invalid or already used verification code.");
      }
      entry.lastStep = step;
      return { principalId, amr: "totp" };
    },
  };

  const policy: AuthPolicy = {
    id: "totp-2fa",
    requiredFactors: ({ principalId, completedAmr }) =>
      enrolled.has(principalId) && !completedAmr.includes("totp") ? ["totp"] : [],
  };

  return { enroll, factor, policy };
}

function extractCookie(res: Response): string | null {
  return res.headers.get("set-cookie")?.split(";")[0] ?? null;
}

describe("Authenticator + Authorizer + AuthSessions with external TOTP 2FA", () => {
  let db: DatabaseSync;
  let currentMs: number;
  let app: Hono<AppEnv>;
  let users: UsersRepo;
  let authSessions: AuthSessionsRepo;
  let authenticator: AuthenticatorService;
  let totp: ReturnType<typeof createTotpPlugin>;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    currentMs = Date.parse("2026-12-25T12:00:00.000Z");
    const clock = { now: () => new Date(currentMs) };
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
    totp = createTotpPlugin(() => currentMs);
    authenticator.registerFactor(totp.factor);
    authenticator.registerPolicy(totp.policy);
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
      createdAt: new Date(currentMs).toISOString(),
    });
    users.insert({
      userId: "alice",
      passwordHash: await FAST_HASHER.hash("alice-pass-123"),
      isAdmin: false,
      passwordIsInitial: false,
      displayName: null,
      avatar: null,
      createdAt: new Date(currentMs).toISOString(),
    });
  });

  afterEach(() => db.close());

  const postJson = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  it("keeps password-only login working unchanged when 2FA is not enrolled", async () => {
    const res = await postJson("/api/auth/login", { userId: "alice", password: "alice-pass-123" });
    expect(res.status).toBe(200);
    const cookie = extractCookie(res)!;
    expect(cookie).toBeTruthy();

    const me = await app.request("http://localhost/api/me", { headers: { cookie } });
    expect(await me.json()).toEqual({ userId: "alice", amr: ["password"] });

    // Authorizer blocks non-admin and non-MFA routes on the password-only session.
    expect((await postJson("/api/admin-only", {}, { cookie })).status).toBe(403);
    expect((await postJson("/api/mfa-only", {}, { cookie })).status).toBe(403);
  });

  it("enforces TOTP challenge, rejects replay and wrong factors, then mints AMR session", async () => {
    const aliceTotp = totp.enroll("alice");

    // 1. Password alone returns 202 challenge_required with no session cookie.
    const login = await postJson("/api/auth/login", {
      userId: "alice",
      password: "alice-pass-123",
    });
    expect(login.status).toBe(202);
    expect(extractCookie(login)).toBeNull();
    const challenge = (await login.json()) as { challengeId: string; requiredFactors: string[] };
    expect(challenge.requiredFactors).toEqual(["totp"]);

    // 2. Submitting an unrequested factor is refused.
    const wrongFactor = await postJson("/api/auth/challenge", {
      challengeId: challenge.challengeId,
      factor: "password",
      payload: { userId: "alice", password: "alice-pass-123" },
    });
    expect(wrongFactor.status).toBe(400);

    // 3. Submitting a valid RFC 6238 code succeeds, mints cookie, and burns the challenge.
    const code = aliceTotp.generate({ timestamp: currentMs });
    const done = await postJson("/api/auth/challenge", {
      challengeId: challenge.challengeId,
      factor: "totp",
      payload: { code },
    });
    expect(done.status).toBe(200);
    const cookie = extractCookie(done)!;
    expect(cookie).toBeTruthy();

    // Challenge is single-use.
    const reuse = await postJson("/api/auth/challenge", {
      challengeId: challenge.challengeId,
      factor: "totp",
      payload: { code },
    });
    expect(reuse.status).toBe(401);

    // Protected MFA route now succeeds with amr: ["password", "totp"].
    const me = await app.request("http://localhost/api/me", { headers: { cookie } });
    expect(await me.json()).toEqual({ userId: "alice", amr: ["password", "totp"] });
    expect((await postJson("/api/mfa-only", {}, { cookie })).status).toBe(200);

    // Replaying the same TOTP code in the same 30s step fails; next step succeeds.
    const login2 = await postJson("/api/auth/login", {
      userId: "alice",
      password: "alice-pass-123",
    });
    const { challengeId: cid2 } = (await login2.json()) as { challengeId: string };
    expect(
      (
        await postJson("/api/auth/challenge", {
          challengeId: cid2,
          factor: "totp",
          payload: { code },
        })
      ).status,
    ).toBe(401);
    currentMs += 30_000;
    const nextCode = aliceTotp.generate({ timestamp: currentMs });
    expect(
      (
        await postJson("/api/auth/challenge", {
          challengeId: cid2,
          factor: "totp",
          payload: { code: nextCode },
        })
      ).status,
    ).toBe(200);
  });

  it("burns challenges after MAX_CHALLENGE_ATTEMPTS failures or CHALLENGE_TTL_MS expiry", async () => {
    const aliceTotp = totp.enroll("alice");

    const login1 = await postJson("/api/auth/login", {
      userId: "alice",
      password: "alice-pass-123",
    });
    const { challengeId: cid1 } = (await login1.json()) as { challengeId: string };
    for (let i = 0; i < MAX_CHALLENGE_ATTEMPTS; i++) {
      expect(
        (
          await postJson("/api/auth/challenge", {
            challengeId: cid1,
            factor: "totp",
            payload: { code: "000000" },
          })
        ).status,
      ).toBe(401);
    }
    const valid = aliceTotp.generate({ timestamp: currentMs });
    expect(
      (
        await postJson("/api/auth/challenge", {
          challengeId: cid1,
          factor: "totp",
          payload: { code: valid },
        })
      ).status,
    ).toBe(401);

    const login2 = await postJson("/api/auth/login", {
      userId: "alice",
      password: "alice-pass-123",
    });
    const { challengeId: cid2 } = (await login2.json()) as { challengeId: string };
    currentMs += CHALLENGE_TTL_MS + 1;
    expect(
      (
        await postJson("/api/auth/challenge", {
          challengeId: cid2,
          factor: "totp",
          payload: { code: aliceTotp.generate({ timestamp: currentMs }) },
        })
      ).status,
    ).toBe(401);
  });

  it("enforces Bearer precedence, Authorizer human/admin checks, and revocation events", async () => {
    // Valid Bearer authenticates as admin (amr: ["token"]): admin allowed, human refused.
    const bearer = { authorization: `Bearer ${LOCAL_API_TOKEN}` };
    expect((await postJson("/api/admin-only", {}, bearer)).status).toBe(200);
    expect((await postJson("/api/human-only", {}, bearer)).status).toBe(403);

    // Invalid Bearer fails closed even alongside a valid session cookie.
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

    // Logout and account-wide deletion emit structured SessionRevokedEvent notifications.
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
