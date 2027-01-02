/**
 * Non-renewing session liveness check (`AuthService.sessionIsLive`): the query a long-lived
 * SSE stream re-asks on its heartbeat so checking whether a session is still live does not
 * slide its expiry. The live-stream registry tests live in `@prismshadow/penguin-library-trace`
 * (`library/trace/test/live-streams.test.ts`) and the SSE heartbeat plumbing stays in
 * `packages/server/test/live-streams.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "@prismshadow/penguin-library-auth/middleware";
import { sessionTokenHash } from "../src/repos/auth-sessions.js";
import { loginAdmin } from "./helpers.js";
import { createAuthTestApp } from "./standalone-app.js";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("sessionIsLive", () => {
  it("answers for the row behind the token without sliding its expiry", async () => {
    let now = new Date("2026-09-21T00:00:00.000Z");
    // A session minted 30 days long renews once less than 29 days of it are left, so two
    // days on the clock is enough for the renewing path to be visibly different.
    const t = await createAuthTestApp({
      now: () => now,
      config: { authSessionTtlMs: 30 * DAY_MS, authSessionRenewMs: 29 * DAY_MS },
    });
    try {
      const { cookie } = await loginAdmin(t.app);
      const token = cookie.slice(`${SESSION_COOKIE}=`.length);
      const hash = sessionTokenHash(token);
      const expiresAt = (): unknown => {
        const sql = "SELECT expires_at FROM auth_sessions WHERE token_hash = ?";
        const row = t.db.prepare(sql).get(hash) as { expires_at: unknown };
        return row.expires_at;
      };

      now = new Date(now.getTime() + 2 * DAY_MS);
      const before = expiresAt();
      expect(t.authService.sessionIsLive(token)).toBe(true);
      expect(expiresAt()).toBe(before);

      // The contrast: the path the request gate uses tops the expiry up in place, which is
      // exactly what a connection re-checking itself every 20s must not do.
      expect(t.authService.authenticateWithMeta(token)).not.toBeNull();
      expect(expiresAt()).not.toBe(before);
    } finally {
      await t.cleanup();
    }
  });

  it("is false once the row is gone, and false while it is only expired", async () => {
    let now = new Date("2026-09-21T00:00:00.000Z");
    const t = await createAuthTestApp({ now: () => now });
    try {
      const { cookie } = await loginAdmin(t.app);
      const token = cookie.slice(`${SESSION_COOKIE}=`.length);
      expect(t.authService.sessionIsLive(token)).toBe(true);

      // Expired but still on disk: the sweep has not run, and the check must not be fooled
      // by the row merely existing.
      now = new Date(now.getTime() + 31 * DAY_MS);
      expect(t.authService.sessionIsLive(token)).toBe(false);

      t.db.prepare("DELETE FROM auth_sessions").run();
      expect(t.authService.sessionIsLive(token)).toBe(false);
      expect(t.authService.sessionIsLive("never-issued")).toBe(false);
    } finally {
      await t.cleanup();
    }
  });

  it.each([
    ["empty JSON array", "[]"],
    ["conflicting origins", '["remote","setup"]'],
    ["Bearer-only token origin", "token"],
  ])("is false when a session row has invalid AMR evidence (%s)", async (_label, via) => {
    const t = await createAuthTestApp({});
    try {
      const { cookie } = await loginAdmin(t.app);
      const token = cookie.slice(`${SESSION_COOKIE}=`.length);
      expect(t.authService.sessionIsLive(token)).toBe(true);

      t.db.prepare("UPDATE auth_sessions SET via = ?").run(via);
      expect(t.authService.sessionIsLive(token)).toBe(false);
    } finally {
      await t.cleanup();
    }
  });
});
