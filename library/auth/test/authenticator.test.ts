/**
 * The contributed factor names an existing principal; its AMR survives the cookie round trip.
 * Refusals do not issue a session, read-only verification leaves expired rows alone, and
 * revocation covers both legacy cookies and new multi-factor sessions.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import { Amr } from "../src/app-env.js";
import { AuthorizerService } from "../src/authorizer.js";
import { requireHuman } from "../src/require-human.js";
import { AuthSessionsRepo, sessionTokenHash } from "../src/repos/auth-sessions.js";
import { createAuthTestApp, type AuthTestApp } from "./standalone-app.js";

describe("factor authentication", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  let t: AuthTestApp;
  let sessions: AuthSessionsRepo;

  beforeEach(async () => {
    t = await createAuthTestApp({ now: () => now });
    sessions = wire(AuthSessionsRepo, { db: t.db });
  });
  afterEach(async () => t.cleanup());

  function contribute(principalId: string, amr: unknown): void {
    t.authenticator.setup({
      contributions: {
        factors: [
          {
            id: "plugin.factor",
            from: "TestPlugin",
            data: {},
            code: { verify: async () => ({ principalId, amr }) },
          },
        ],
      },
    });
  }

  const verify = (token: string, renew = true) =>
    t.authenticator.verifyRequest({ cookies: [{ name: "penguin_session", token }], renew });

  it("uses the slot ID and verifies the resulting session with its factor", async () => {
    contribute("admin", "webauthn");
    const { token } = await t.authenticator.authenticate({ factor: "plugin.factor", payload: {} });
    expect(verify(token)?.context).toEqual({
      principalId: "admin",
      isAdmin: true,
      amr: ["webauthn"],
    });
  });

  it.each([
    { principalId: "admin", amr: "human" },
    { principalId: "admin", amr: "password,totp" },
    { principalId: "admin", amr: undefined },
    { principalId: "nobody", amr: "oidc" },
  ])(
    "refuses to issue a session for principal $principalId and AMR $amr",
    async ({ principalId, amr }) => {
      contribute(principalId, amr);
      await expect(
        t.authenticator.authenticate({ factor: "plugin.factor", payload: {} }),
      ).rejects.toThrow();
      expect(t.db.prepare("SELECT count(*) AS n FROM auth_sessions").get()).toEqual({ n: 0 });
    },
  );

  it("does not delete an expired session when asked only to check it", () => {
    const { token } = sessions.issue({
      userId: "admin",
      amr: ["password"],
      now: new Date(0),
      ttlMs: 1,
    });
    expect(verify(token, false)).toBeNull();
    expect(t.db.prepare("SELECT count(*) AS n FROM auth_sessions").get()).toEqual({ n: 1 });
    expect(verify(token)).toBeNull();
    expect(t.db.prepare("SELECT count(*) AS n FROM auth_sessions").get()).toEqual({ n: 0 });
  });

  it("revokes the requested AMR in legacy and multi-factor sessions, not other sessions", () => {
    const issue = (amr: string[]) =>
      sessions.issue({ userId: "admin", amr, now, ttlMs: 3_600_000 });
    const legacy = issue(["password"]);
    t.db.exec("UPDATE auth_sessions SET via = NULL");
    const mfa = issue(["password", "totp"]);
    const remote = issue(["remote"]);
    expect(verify(legacy.token)?.context.amr).toEqual(["password"]);
    expect(verify(mfa.token)?.context.amr).toEqual(["password", "totp"]);
    sessions.deleteByUserAndAmr("admin", "password");
    expect(verify(legacy.token)).toBeNull();
    expect(verify(mfa.token)).toBeNull();
    expect(verify(remote.token)?.via).toBe("remote");
  });

  it("requires a human session or a concrete factor independently of admin status", () => {
    const authorizer = new AuthorizerService();
    const check = (amr: string[], factor: string) =>
      authorizer.check({ principalId: "admin", isAdmin: true, amr }, { kind: "amr", factor });
    expect(check(["token"], "human")).toMatchObject({ allowed: false, code: "human_required" });
    expect(check(["human"], "human")).toEqual({ allowed: true });
    expect(check(["human"], "totp")).toMatchObject({ allowed: false, code: "factor_required" });
    expect(check(["password", "totp"], "totp")).toEqual({ allowed: true });
  });

  it("rejects conflicting origins and sparse arrays on issue, and fails closed without touching tampered DB rows", () => {
    expect(() =>
      sessions.issue({ userId: "admin", amr: ["remote", "setup"], now, ttlMs: 3_600_000 }),
    ).toThrow(/Conflicting session origin/);
    expect(() =>
      sessions.issue({ userId: "admin", amr: new Array<string>(1), now, ttlMs: 3_600_000 }),
    ).toThrow(/Invalid AMR identifier/);
    expect(() => sessions.issue({ userId: "admin", amr: [], now, ttlMs: 3_600_000 })).toThrow(
      /Session AMR must be non-empty/,
    );
    expect(() =>
      sessions.issue({ userId: "admin", amr: ["token"], now, ttlMs: 3_600_000 }),
    ).toThrow(/API token AMR cannot be stored in a cookie session/);

    const issued = sessions.issue({
      userId: "admin",
      amr: ["password"],
      now: new Date(now.getTime() - 25 * 86_400_000),
      ttlMs: 30 * 86_400_000,
    });
    // Both cookie and Bearer verification return frozen AuthContext and frozen amr array.
    const verifiedCookie = verify(issued.token, false);
    expect(verifiedCookie).not.toBeNull();
    expect(Object.isFrozen(verifiedCookie!.context)).toBe(true);
    expect(Object.isFrozen(verifiedCookie!.context.amr)).toBe(true);

    const before = t.db
      .prepare("SELECT expires_at FROM auth_sessions WHERE token_hash = ?")
      .get(sessionTokenHash(issued.token)) as { expires_at: string };
    for (const tampered of ['["remote","setup"]', "[]", "token", '["token"]']) {
      t.db.prepare("UPDATE auth_sessions SET via = ?").run(tampered);
      expect(verify(issued.token, true)).toBeNull();
    }
    const after = t.db
      .prepare("SELECT expires_at FROM auth_sessions WHERE token_hash = ?")
      .get(sessionTokenHash(issued.token)) as { expires_at: string };
    expect(after.expires_at).toBe(before.expires_at);
  });

  it("authorizer denies invalid, empty, or conflicting AMR without throwing for both admin and factor checks", () => {
    const authorizer = new AuthorizerService();
    for (const badAmr of [[], ["remote", "setup"], ["BAD TAG"]]) {
      expect(
        authorizer.check({ principalId: "admin", isAdmin: true, amr: badAmr }, { kind: "admin" }),
      ).toMatchObject({ allowed: false, status: 403, code: "invalid_auth_context" });
      expect(
        authorizer.check(
          { principalId: "admin", isAdmin: true, amr: badAmr },
          { kind: "amr", factor: "human" },
        ),
      ).toMatchObject({ allowed: false, status: 403, code: "invalid_auth_context" });
    }
    expect(
      authorizer.check({ principalId: "admin", isAdmin: true, amr: ["token"] }, { kind: "admin" }),
    ).toEqual({ allowed: true });
  });

  it("requireHuman fails closed for missing amr, empty AMR, and token sessions", () => {
    expect(() => requireHuman({ var: {} })).toThrow(/person's sign-in/);
    expect(() => requireHuman({ var: { amr: Amr.of() } })).toThrow(/person's sign-in/);
    expect(() => requireHuman({ var: { amr: Amr.TOKEN } })).toThrow(/person's sign-in/);
    expect(() => requireHuman({ var: { amr: Amr.PASSWORD } })).not.toThrow();
    expect(() => requireHuman({ var: { amr: Amr.DESKTOP } })).not.toThrow();
    expect(() => requireHuman({ var: { amr: Amr.HUMAN } })).not.toThrow();
  });
});
