/**
 * The desktop app's window on the assembled server. There is no desktop mode: the server is the
 * same whoever started it, and the desktop app's window is a session the shell minted into the
 * data root (`sessionVia === "desktop"`), which any server accepts. This app is started with no
 * shell at all.
 *
 * - The window's `desktop` session may set the password without the old one, but an old one it
 *   does give is still checked; a password session keeps needing it.
 * - User management and Project members work for an admin, from a browser and from the window
 *   alike: there is no single-user mode.
 * - The claim route redeems only the first-login link: any other token goes back to the login
 *   page with `claimFailed=server` and no cookie, and /api/me says nothing about who started the
 *   server — only how this session was established.
 * - GET /api/desktop/work, which the shell asks before it stops the server, counts a terminal while a
 *   program runs in it, and not while its shell waits at the prompt.
 * - POST /api/desktop/shutdown stops the server for an admin `desktop` session alone: no session
 *   is 401; a browser's admin session and a non-admin `desktop` session are 403
 *   `desktop_shell_only`, and nothing is stopped. The session travels as its cookie only: the
 *   same admin `desktop` session sent as a Bearer header is 401 (a Bearer header carries the
 *   local API token alone), and the local API token itself is 403 — it is not the shell.
 *
 * The relay routes and the link they ride are pinned in desktop-update.test.ts, and the link's
 * WebSocket handshake in desktop-link.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import { readApiToken } from "@prismshadow/penguin-library-auth/api-token";
import { AuthSessionsRepo } from "@prismshadow/penguin-library-auth/repos/auth-sessions";
import {
  apiClient,
  createTestApp,
  desktopLoginCookie,
  loginAdmin,
  loginUser,
  provisionUser,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";
import type {
  AdminUsersResponse,
  DesktopWorkResponse,
  ErrorBody,
  MeResponse,
  MembersResponse,
} from "../src/api/types.js";

const errorCode = async (res: Response): Promise<string> =>
  ((await res.json()) as ErrorBody).error.code;

/** A `desktop` session for any account (the helper mints the admin's). */
function desktopCookieFor(t: TestApp, userId: string): string {
  const { token } = wire(AuthSessionsRepo, { db: t.deps.db }).issue({
    userId,
    amr: ["desktop"],
    now: new Date(),
    ttlMs: 60 * 60 * 1000,
  });
  return `penguin_session=${token}`;
}

describe("the desktop app's window on a server it did not start", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.cleanup();
  });

  it("is told how its session was established, and nothing about who started the server", async () => {
    const me = await apiClient(t.app, desktopLoginCookie(t)).get("/api/me");
    expect(me.status).toBe(200);
    const body = (await me.json()) as MeResponse;
    expect(body.user.userId).toBe("admin");
    expect(body.sessionVia).toBe("desktop");
    expect(body).not.toHaveProperty("desktopMode");
  });

  it("refuses any token but the first-login link with the server's advice, and sets no cookie", async () => {
    for (const query of ["?token=wrong", "?token=", ""]) {
      const res = await t.app.request(`/api/auth/claim${query}`);
      expect(res.status, query).toBe(302);
      expect(res.headers.get("location"), query).toBe("/login?claimFailed=server");
      expect(res.headers.get("set-cookie"), query).toBeNull();
    }
  });

  it("lets an admin manage users and Project members, from a browser and from the window", async () => {
    for (const [cookie, member] of [
      [(await loginAdmin(t.app)).cookie, "eve"],
      [desktopLoginCookie(t), "mallory"],
    ] as const) {
      const api = apiClient(t.app, cookie);
      const created = await api.post("/api/admin/users", {
        userId: member,
        password: "password-123",
      });
      expect(created.status, member).toBe(201);
      const users = (await (await api.get("/api/admin/users")).json()) as AdminUsersResponse;
      expect(users.users.map((u) => u.userId)).toContain(member);

      const added = await api.post("/api/projects/default_project/members", { userId: member });
      expect(added.status, member).toBe(201);
      const members = (await (
        await api.get("/api/projects/default_project/members")
      ).json()) as MembersResponse;
      expect(members.members.map((m) => m.userId)).toContain(member);
      // The new member can sign in: the account is a real one, not a stub of the guard's.
      expect((await loginUser(t.app, member, "password-123")).user.userId).toBe(member);

      expect((await api.delete(`/api/projects/default_project/members/${member}`)).status).toBe(
        204,
      );
      expect((await api.delete(`/api/admin/users/${member}`)).status).toBe(204);
    }
  });
});

describe("password change from the desktop app's window", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.cleanup();
  });

  it("still checks an old password the window does give", async () => {
    const res = await apiClient(t.app, desktopLoginCookie(t)).put("/api/me/password", {
      oldPassword: "wrong-password",
      newPassword: "brand-new-password",
    });
    expect(res.status).toBe(400);
  });

  it("keeps requiring the old password from a password session", async () => {
    const admin = await loginAdmin(t.app);
    const res = await apiClient(t.app, admin.cookie).put("/api/me/password", {
      newPassword: "brand-new-password",
    });
    expect(res.status).toBe(400);
  });

  it("lets the window omit the old password, and clears the initial flag", async () => {
    const cookie = desktopLoginCookie(t);
    const res = await apiClient(t.app, cookie).put("/api/me/password", {
      newPassword: "brand-new-password",
    });
    expect(res.status).toBe(204);
    const me = (await (await apiClient(t.app, cookie).get("/api/me")).json()) as MeResponse;
    expect(me.user.passwordIsInitial).toBe(false);
    expect((await loginUser(t.app, "admin", "brand-new-password")).user.userId).toBe("admin");
  });
});

describe("GET /api/desktop/work", () => {
  it.skipIf(process.platform === "win32")(
    "counts a terminal and names its program while that runs",
    { timeout: 60_000 },
    async () => {
      const t = await createTestApp();
      try {
        const shell = apiClient(t.app, desktopLoginCookie(t));
        const terminals = async () => {
          const work = (await (await shell.get("/api/desktop/work")).json()) as DesktopWorkResponse;
          return [work.terminals, work.programs];
        };
        const opened = await shell.post("/api/terminals", { shell: "/bin/sh", cwd: "/tmp" });
        expect(opened.status).toBe(201);
        const { id } = (await opened.json()) as { id: string };
        await expect.poll(terminals, { timeout: 20_000 }).toEqual([0, []]);

        const type = (keys: string, literal: boolean) =>
          shell.post(`/api/terminals/${id}/keys`, { keys, literal });
        await type("sleep 300", true);
        await type("Enter", false);
        await expect.poll(terminals, { timeout: 20_000 }).toEqual([1, ["sleep"]]);
      } finally {
        await t.cleanup();
      }
    },
  );
});

describe("POST /api/desktop/shutdown", () => {
  let t: TestApp;
  let stops = 0;
  beforeAll(async () => {
    t = await createTestApp();
    t.boot.desktop.onShutdownRequest(() => {
      stops += 1;
    });
  });
  afterAll(async () => {
    await t.cleanup();
  });

  it("refuses a caller with no session, a browser's admin session and a non-admin desktop session", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const anonymous = await t.app.request("/api/desktop/shutdown", { method: "POST" });
      expect(anonymous.status).toBe(401);

      const browser = await apiClient(t.app, (await loginAdmin(t.app)).cookie).post(
        "/api/desktop/shutdown",
      );
      expect(browser.status).toBe(403);
      expect(await errorCode(browser)).toBe("desktop_shell_only");

      await provisionUser(t.app, "bob");
      const member = await apiClient(t.app, desktopCookieFor(t, "bob")).post(
        "/api/desktop/shutdown",
      );
      expect(member.status).toBe(403);
      expect(await errorCode(member)).toBe("desktop_shell_only");

      // Past any deferred stop, had one of them been let through.
      vi.advanceTimersByTime(10_000);
      expect(stops).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses an admin desktop session sent as a Bearer header, and the local API token", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const sessionToken = desktopLoginCookie(t).replace(/^penguin_session=/, "");
      const asBearer = await t.app.request("/api/desktop/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${sessionToken}`, "content-type": "application/json" },
        body: "{}",
      });
      expect(asBearer.status).toBe(401);

      const apiToken = readApiToken(t.root);
      expect(apiToken).not.toBeNull();
      const viaApiToken = await t.app.request("/api/desktop/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${apiToken}`, "content-type": "application/json" },
        body: "{}",
      });
      expect(viaApiToken.status).toBe(403);
      expect(await errorCode(viaApiToken)).toBe("desktop_shell_only");

      vi.advanceTimersByTime(10_000);
      expect(stops).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops the server for an admin desktop session, after answering 202", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const res = await apiClient(t.app, desktopLoginCookie(t)).post("/api/desktop/shutdown");
      expect(res.status).toBe(202);
      // The stop is deferred so the 202 can flush first.
      expect(stops).toBe(0);
      vi.advanceTimersByTime(10_000);
      expect(stops).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
