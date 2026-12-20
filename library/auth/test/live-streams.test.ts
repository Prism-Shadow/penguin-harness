/**
 * Ending the streams a revoked session left open — the first two layers, in the order the
 * fix works: the registry that knows which streams belong to which user, and the
 * non-renewing session check a long-lived connection re-asks with.
 *
 * Mounted standalone (standalone-app.ts): the registry is pure, and the session check runs
 * against a wired AuthService over a real SQLite database. The third layer, the SSE
 * heartbeat that puts the two together, stays with the server suite's live-streams.test.ts —
 * it exercises the server's own SSE endpoint plumbing. Migrated from
 * packages/server/test/live-streams.test.ts unchanged in its assertions.
 */
import { describe, expect, it } from "vitest";
import { LiveStreamRegistry } from "../src/live-streams.js";
import { SESSION_COOKIE } from "@prismshadow/penguin-library-auth/middleware";
import { sessionTokenHash } from "../src/repos/auth-sessions.js";
import { loginAdmin } from "./helpers.js";
import { createAuthTestApp } from "./standalone-app.js";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("live stream registry", () => {
  it("holds a user's streams and ends them all at once", () => {
    const registry = new LiveStreamRegistry();
    const ended: string[] = [];
    registry.add("alice", () => ended.push("alice-1"));
    registry.add("alice", () => ended.push("alice-2"));

    expect(registry.countFor("alice")).toBe(2);
    expect(registry.endForUser("alice")).toBe(2);
    expect(ended).toEqual(["alice-1", "alice-2"]);
  });

  it("leaves another user's streams alone", () => {
    const registry = new LiveStreamRegistry();
    let bobEnded = false;
    registry.add("alice", () => undefined);
    registry.add("bob", () => {
      bobEnded = true;
    });

    registry.endForUser("alice");
    expect(bobEnded).toBe(false);
    expect(registry.countFor("bob")).toBe(1);
  });

  it("a released stream is no longer ended, and releasing twice is harmless", () => {
    const registry = new LiveStreamRegistry();
    let ended = 0;
    const release = registry.add("alice", () => {
      ended += 1;
    });

    release();
    release();
    expect(registry.countFor("alice")).toBe(0);
    expect(registry.endForUser("alice")).toBe(0);
    expect(ended).toBe(0);
  });

  it("a stream that releases itself while the registry is ending it is still counted once", () => {
    const registry = new LiveStreamRegistry();
    let ended = 0;
    // What the SSE endpoint does: the call that ends the connection leads to the release.
    const release: () => void = registry.add("alice", () => {
      ended += 1;
      release();
    });

    expect(registry.endForUser("alice")).toBe(1);
    expect(ended).toBe(1);
    expect(registry.countFor("alice")).toBe(0);
  });

  it("a user nobody is streaming for is a no-op", () => {
    const registry = new LiveStreamRegistry();
    expect(registry.endForUser("nobody")).toBe(0);
    expect(registry.countFor("nobody")).toBe(0);
  });
});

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
});
