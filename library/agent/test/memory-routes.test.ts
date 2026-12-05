import type { MemoryImportMode } from "../src/types.js";
/**
 * The memory routes over faked deps, through `app.request()` — no `createTestApp()`: the route
 * owns the import body's shape (zip or version 1 document, one at a time) and the owner gate in
 * front of a whole-scope write. The fakes are `Pick`-shaped: the route reaches these members
 * and no others.
 */
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { memoryRoutes } from "../src/routes/memory.js";
import type { MemoryRouteDeps } from "../src/routes/memory.js";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";

const user: UserRow = {
  userId: "u1",
  passwordHash: "",
  isAdmin: true,
  passwordIsInitial: false,
  displayName: null,
  avatar: null,
  createdAt: "2026-01-01T00:00:00Z",
};

function mount(deps: MemoryRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", user);
    c.set("sessionVia", "password");
    await next();
  });
  app.route("/api/projects/:projectId/agents/:agentId/memory", memoryRoutes(deps));
  return app;
}

/** The seams the route reaches, recording what the import/delete hands the service. */
function world() {
  const overview = {
    enabled: false,
    templateHasMemory: false,
    memoryDir: "/tmp/memory",
    scopes: [],
  };
  const memoryService = {
    overview: vi.fn(async () => overview),
    insertTemplatePlaceholder: vi.fn(async () => ({ ...overview, templateHasMemory: true })),
    listScopes: vi.fn(async () => []),
    listFiles: vi.fn(async (_p: string, _a: string, scopeKey: string) => ({
      scopeKey,
      files: [],
      orphanFiles: [],
    })),
    readFile: vi.fn(async (_p: string, _a: string, scopeKey: string, name: string) => ({
      scopeKey,
      file: {
        name,
        title: name,
        description: "",
        size: 0,
        modifiedAt: "2026-01-01T00:00:00Z",
        files: [],
      },
      content: "",
    })),
    exportScope: vi.fn(async () => new Uint8Array()),
    importScope: vi.fn(
      async (_p: string, _a: string, scopeKey: string, req: { mode: MemoryImportMode }) => ({
        scopeKey,
        mode: req.mode,
        added: [],
        overwritten: [],
        skipped: [],
        removed: [],
        indexWritten: false,
      }),
    ),
    deleteFile: vi.fn(async () => undefined),
  } satisfies MemoryRouteDeps["memoryService"];
  const access = {
    requireProjectAccess: vi.fn(() => ({
      projectId: "p1",
      ownerUserId: "u1",
      createdAt: "x",
      role: "owner" as const,
    })),
    requireProjectOwner: vi.fn(() => ({ projectId: "p1", ownerUserId: "u1", createdAt: "x" })),
  } satisfies MemoryRouteDeps["access"];
  const deps = { memoryService, access } satisfies MemoryRouteDeps;
  return { app: mount(deps), memoryService, access };
}

describe("the memory routes", () => {
  it("serve the overview to a Project member", async () => {
    const { app, access } = world();
    const res = await app.request("/api/projects/p1/agents/a1/memory");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      enabled: false,
      templateHasMemory: false,
      memoryDir: "/tmp/memory",
      scopes: [],
    });
    expect(access.requireProjectAccess).toHaveBeenCalledWith("u1", "p1");
  });

  it("refuse an import that sends neither a zip nor a document", async () => {
    const { app, memoryService } = world();
    const res = await app.request("/api/projects/p1/agents/a1/memory/scopes/user/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: {
        code: "bad_request",
        message: "Send either dataBase64 (a zip) or payload (a version 1 document).",
      },
    });
    expect(memoryService.importScope).not.toHaveBeenCalled();
  });

  it("import a zip with the default skip mode, confirming nothing", async () => {
    const { app, memoryService } = world();
    const res = await app.request("/api/projects/p1/agents/a1/memory/scopes/user/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataBase64: "UEsDEPgAAAA=" }),
    });
    expect(res.status).toBe(200);
    expect(memoryService.importScope).toHaveBeenCalledWith("p1", "a1", "user", {
      mode: "skip",
      confirm: false,
      dataBase64: "UEsDEPgAAAA=",
    });
  });

  it("delete a file with 204 and no body", async () => {
    const { app, memoryService } = world();
    const res = await app.request(
      "/api/projects/p1/agents/a1/memory/scopes/user/files/topic/MEMORY.md",
      { method: "DELETE" },
    );
    expect(res.status).toBe(204);
    expect(memoryService.deleteFile).toHaveBeenCalledWith("p1", "a1", "user", "topic/MEMORY.md");
  });
});
