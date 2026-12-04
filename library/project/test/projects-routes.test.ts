/**
 * The project-admin routes on their own: every handler over its faked deps, through
 * `app.request()` — no `createTestApp()`, no server, no generated interface table. The
 * component wiring (`ProjectAdminRoutes.setup`) is exercised through `wire()`. The fakes
 * are typed as `Pick`s of the mechanisms: the routes reach these members and no others.
 */
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";
import type { ProjectSummary } from "@prismshadow/penguin-library-session";
import {
  ProjectAdminRoutes,
  projectsRoutes,
} from "@prismshadow/penguin-library-project/projects-routes";
import {
  membersRoutes,
  type MembersRouteDeps,
  type MemberAddResponse,
  type MembersResponse,
} from "@prismshadow/penguin-library-project/members-routes";
import { wire } from "@prismshadow/penguin-core/kernel";

/** The one user every request is signed in as. */
const user: UserRow = {
  userId: "u1",
  username: "alice",
  passwordHash: "",
  isAdmin: true,
  createdAt: "2026-01-01T00:00:00Z",
} as unknown as UserRow;

function summary(projectId: string): ProjectSummary {
  return {
    projectId,
    name: projectId,
    ownerUserId: user.userId,
    createdAt: "2026-01-01T00:00:00Z",
    role: "owner",
  } as unknown as ProjectSummary;
}

/** Mounts one route group behind the auth middleware's variables, as the server does. */
function mount(routes: Hono<AppEnv>, prefix = ""): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", user);
    c.set("sessionVia", "password");
    await next();
  });
  app.route(prefix, routes);
  return app;
}

/** The lifecycle members the two route groups reach, with spies. */
function fakeProjectService(overrides: Record<string, unknown> = {}) {
  return {
    listProjects: vi.fn(async (): Promise<ProjectSummary[]> => [summary("p1")]),
    createProject: vi.fn(async (_owner: UserRow, projectId: string): Promise<ProjectSummary> =>
      summary(projectId),
    ),
    renameProject: vi.fn(async (_userId: string, projectId: string): Promise<ProjectSummary> =>
      summary(projectId),
    ),
    deleteProject: vi.fn(async () => undefined),
    listMembers: vi.fn(() => [{ userId: "u2", role: "member" as const, createdAt: "x" }]),
    addMember: vi.fn(() => ({ userId: "u2", role: "member" as const, createdAt: "x" })),
    removeMember: vi.fn(() => undefined),
    ...overrides,
  } as unknown as Parameters<typeof projectsRoutes>[0]["projectService"];
}

const fakeMachines = { syncConfigEverywhere: vi.fn(async () => undefined) };

describe("projectsRoutes", () => {
  it("lists the caller's projects", async () => {
    const projectService = fakeProjectService();
    const app = mount(projectsRoutes({ projectService, machines: fakeMachines }), "/api/projects");
    const res = await app.request("/api/projects");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { projects: ProjectSummary[] };
    expect(body.projects).toEqual([summary("p1")]);
    expect(projectService.listProjects).toHaveBeenCalledWith(user.userId);
  });

  it("creates a project from the posted id and name", async () => {
    const projectService = fakeProjectService();
    const app = mount(projectsRoutes({ projectService, machines: fakeMachines }), "/api/projects");
    const res = await app.request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: "p2", name: "Second" }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { project: ProjectSummary };
    expect(body.project.projectId).toBe("p2");
    expect(projectService.createProject).toHaveBeenCalledWith(user, "p2", "Second");
  });

  it("refuses a create without a projectId", async () => {
    const app = mount(
      projectsRoutes({ projectService: fakeProjectService(), machines: fakeMachines }),
      "/api/projects",
    );
    const res = await app.request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "No id" }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad_request");
  });

  it("renames and asks the machines to carry the name, unawaited", async () => {
    const projectService = fakeProjectService();
    const machines = { syncConfigEverywhere: vi.fn(async () => undefined) };
    const app = mount(projectsRoutes({ projectService, machines }), "/api/projects");
    const res = await app.request("/api/projects/p1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "  Renamed  " }),
    });
    expect(res.status).toBe(200);
    // Trimmed before the length check, so the service sees the trimmed name.
    expect(projectService.renameProject).toHaveBeenCalledWith(user.userId, "p1", "Renamed");
    expect(machines.syncConfigEverywhere).toHaveBeenCalledWith("p1");
  });

  it("refuses a rename to a blank name", async () => {
    const projectService = fakeProjectService();
    const app = mount(projectsRoutes({ projectService, machines: fakeMachines }), "/api/projects");
    const res = await app.request("/api/projects/p1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "   " }),
    });
    expect(res.status).toBe(400);
    expect(projectService.renameProject).not.toHaveBeenCalled();
  });

  it("refuses an invalid project id on delete before any path is built", async () => {
    const projectService = fakeProjectService();
    const app = mount(projectsRoutes({ projectService, machines: fakeMachines }), "/api/projects");
    const res = await app.request("/api/projects/not%20an%20id", { method: "DELETE" });
    expect(res.status).toBe(404);
    expect(projectService.deleteProject).not.toHaveBeenCalled();
  });
});

describe("membersRoutes", () => {
  const deps = (desktop: MembersRouteDeps["desktop"]) => ({
    desktop,
    projectService: fakeProjectService(),
  });

  it("lists, adds and removes members outside desktop mode", async () => {
    const d = deps(null);
    const app = mount(membersRoutes(d), "/api/projects/:projectId/members");
    const list = await app.request("/api/projects/p1/members");
    expect(list.status).toBe(200);
    expect(((await list.json()) as MembersResponse).members[0]?.userId).toBe("u2");
    expect(d.projectService.listMembers).toHaveBeenCalledWith(user.userId, "p1");

    const add = await app.request("/api/projects/p1/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "u2" }),
    });
    expect(add.status).toBe(201);
    expect(((await add.json()) as MemberAddResponse).member.role).toBe("member");

    const remove = await app.request("/api/projects/p1/members/u2", { method: "DELETE" });
    expect(remove.status).toBe(204);
    expect(d.projectService.removeMember).toHaveBeenCalledWith(user.userId, "p1", "u2");
  });

  it("closes the whole surface in desktop mode with its own code", async () => {
    const d = deps({} as MembersRouteDeps["desktop"]);
    const app = mount(membersRoutes(d), "/api/projects/:projectId/members");
    for (const [method, path] of [
      ["GET", "/api/projects/p1/members"],
      ["POST", "/api/projects/p1/members"],
      ["DELETE", "/api/projects/p1/members/u2"],
    ] as const) {
      const res = await app.request(path, { method });
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        "desktop_single_user",
      );
    }
    expect(d.projectService.listMembers).not.toHaveBeenCalled();
    expect(d.projectService.addMember).not.toHaveBeenCalled();
    expect(d.projectService.removeMember).not.toHaveBeenCalled();
  });
});

describe("ProjectAdminRoutes.setup", () => {
  it("binds both route groups from its injected fields", () => {
    const projectService = fakeProjectService();
    const desktop = { current: () => null, shell: () => ({ hostCommands: null, post: null }) };
    const routes = wire(ProjectAdminRoutes, {
      projectService,
      desktop,
      machines: fakeMachines,
    });
    routes.setup();
    expect(routes.projectsRoutes).toBeInstanceOf(Hono);
    expect(routes.membersRoutes).toBeInstanceOf(Hono);
  });
});
