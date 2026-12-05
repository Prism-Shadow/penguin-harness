/**
 * The workspace-files routes over faked deps and a real temp directory, through
 * `app.request()` — no `createTestApp()`: what is under test is the handlers' own behavior
 * (the read's inline hardening headers, the write's ETag contract, the reveal route's
 * two-field gate) and the directory-addressed group's resolver, not the service.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";
import {
  registerWorkspaceFileRoutes,
  workspaceFilesRoutes,
} from "@prismshadow/penguin-library-workspace/workspace-files-routes";
import type {
  WorkspaceFileRouteDeps,
  WorkspaceResolver,
} from "@prismshadow/penguin-library-workspace/workspace-files-routes";
import type { WorkspaceFiles } from "@prismshadow/penguin-library-workspace/contract";

const user: UserRow = {
  userId: "u1",
  passwordHash: "",
  isAdmin: true,
  passwordIsInitial: false,
  displayName: "alice",
  avatar: null,
  createdAt: "2026-01-01T00:00:00Z",
};

/** Mounts one route group behind the auth middleware's variables, as the server does. */
function mount(
  routes: Hono<AppEnv>,
  sessionVia: "password" | "desktop" = "password",
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", user);
    c.set("sessionVia", sessionVia);
    await next();
  });
  app.route("", routes);
  return app;
}

/** A WorkspaceFiles fake recording what it was asked and answering fixed content. */
function fakeWorkspaceFiles() {
  return {
    list: vi.fn(async () => ({ path: "", entries: [] })),
    read: vi.fn(async () => ({
      data: Buffer.from("<html>hi</html>"),
      fileName: "page.html",
      contentType: "text/html; charset=utf-8",
      scriptable: "html" as const,
      version: "v1",
    })),
    write: vi.fn(async () => "v2"),
    remove: vi.fn(async () => undefined),
    create: vi.fn(async () => undefined),
    move: vi.fn(async () => undefined),
    search: vi.fn(async () => ({ hits: [], truncated: false })),
    resolvePath: vi.fn(async (_workspace: string, rel: string) => `/ws/${rel}`),
    statExisting: vi.fn(async () => []),
    statExistingWithMtime: vi.fn(async () => []),
  } satisfies WorkspaceFiles;
}

const reveal = { reveal: vi.fn(async () => undefined) };

const deps = (desktopMode: boolean): WorkspaceFileRouteDeps => ({
  workspaceFiles: fakeWorkspaceFiles(),
  desktopMode,
  fileReveal: reveal,
});

/** The directory-addressed group's fake Access: the check is recorded, the row is the minimum. */
const access = {
  find: vi.fn(() => null),
  requireProjectAccess: vi.fn(() => ({
    projectId: "p1",
    ownerUserId: "u1",
    createdAt: "x",
    role: "member" as const,
  })),
  canAccess: vi.fn(() => true),
  requireProjectOwner: vi.fn(() => ({ projectId: "p1", ownerUserId: "u1", createdAt: "x" })),
  accessibleProjectIds: vi.fn(() => []),
  listProjects: vi.fn(async () => []),
};

describe("registerWorkspaceFileRoutes (a Session's group)", () => {
  it("lists through the resolver", async () => {
    const d = deps(false);
    const app = new Hono<AppEnv>();
    const resolve: WorkspaceResolver = async () => "/ws";
    registerWorkspaceFileRoutes(app, "/:sessionId/files", d, resolve);
    const res = await mount(app).request("/s1/files?path=sub");
    expect(res.status).toBe(200);
    expect(d.workspaceFiles.list).toHaveBeenCalledWith("/ws", "sub");
  });

  it("serves an inline html read as plain text with the version and no store", async () => {
    const d = deps(false);
    const app = new Hono<AppEnv>();
    registerWorkspaceFileRoutes(app, "", d, async () => "/ws");
    const res = await mount(app).request("/content?path=page.html");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("ETag")).toBe("v1");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("keeps a sandboxed preview's real type under a sandbox CSP", async () => {
    const d = deps(false);
    const app = new Hono<AppEnv>();
    registerWorkspaceFileRoutes(app, "", d, async () => "/ws");
    const res = await mount(app).request("/content?path=page.html&preview=1");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("Content-Security-Policy")).toContain("sandbox");
  });

  it("writes whole, handing back the written version as the ETag", async () => {
    const d = deps(false);
    const app = new Hono<AppEnv>();
    registerWorkspaceFileRoutes(app, "", d, async () => "/ws");
    const res = await mount(app).request("/content?path=page.html", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataBase64: Buffer.from("x").toString("base64"), ifVersion: "v1" }),
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("ETag")).toBe("v2");
    expect(d.workspaceFiles.write).toHaveBeenCalledWith("/ws", "page.html", Buffer.from("x"), "v1");
  });

  it("refuses a write without a base64 body", async () => {
    const d = deps(false);
    const app = new Hono<AppEnv>();
    registerWorkspaceFileRoutes(app, "", d, async () => "/ws");
    const res = await mount(app).request("/content?path=page.html", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nope: true }),
    });
    expect(res.status).toBe(400);
    expect(d.workspaceFiles.write).not.toHaveBeenCalled();
  });

  it("gates the reveal on both desktop fields and resolves the path before the OS sees it", async () => {
    const d = deps(true);
    const app = new Hono<AppEnv>();
    registerWorkspaceFileRoutes(app, "", d, async () => "/ws");
    // A browser session on a desktop-mode server is refused.
    const browserRes = await mount(app, "password").request("/reveal?path=page.html", {
      method: "POST",
    });
    expect(browserRes.status).toBe(403);
    expect(((await browserRes.json()) as { error: { code: string } }).error.code).toBe(
      "desktop_shell_only",
    );
    // The shell's own window is served, and only the resolved path is revealed.
    const shellRes = await mount(app, "desktop").request("/reveal?path=page.html", {
      method: "POST",
    });
    expect(shellRes.status).toBe(204);
    expect(reveal.reveal).toHaveBeenCalledWith("/ws/page.html");
  });

  it("answers 404 outside desktop mode for the reveal", async () => {
    const d = deps(false);
    const app = new Hono<AppEnv>();
    registerWorkspaceFileRoutes(app, "", d, async () => "/ws");
    const res = await mount(app, "desktop").request("/reveal?path=page.html", { method: "POST" });
    expect(res.status).toBe(404);
  });
});

describe("workspaceFilesRoutes (the directory-addressed group)", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "ws-routes-"));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("checks access, then serves the listed directory", async () => {
    // The group mounts under the contribution's prefix, whose :projectId param the
    // resolver's id validation reads — the server mounts it at
    // /api/projects/:projectId/workspace-files.
    const mounted = new Hono<AppEnv>();
    mounted.route(
      "/api/projects/:projectId/workspace-files",
      workspaceFilesRoutes({
        ...deps(false),
        access,
      }),
    );
    const res = await mount(mounted).request(
      `/api/projects/p1/workspace-files?workspace=${encodeURIComponent(dir)}`,
    );
    expect(res.status).toBe(200);
    expect(access.requireProjectAccess).toHaveBeenCalledWith(user.userId, "p1");
  });

  it("refuses a workspace that is not an absolute path", async () => {
    const mounted = new Hono<AppEnv>();
    mounted.route(
      "/api/projects/:projectId/workspace-files",
      workspaceFilesRoutes({
        ...deps(false),
        access,
      }),
    );
    const res = await mount(mounted).request(
      "/api/projects/p1/workspace-files?workspace=relative%2Fpath",
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "workspace_not_found",
    );
  });

  it("refuses a workspace that does not exist", async () => {
    const mounted = new Hono<AppEnv>();
    mounted.route(
      "/api/projects/:projectId/workspace-files",
      workspaceFilesRoutes({
        ...deps(false),
        access,
      }),
    );
    const res = await mount(mounted).request(
      `/api/projects/p1/workspace-files?workspace=${encodeURIComponent(path.join(dir, "missing"))}`,
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "workspace_not_found",
    );
  });
});
