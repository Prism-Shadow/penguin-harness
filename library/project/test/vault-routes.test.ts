/**
 * The vault route over faked deps, through `app.request()` — no `createTestApp()`: the route
 * owns the PUT body's shape and the owner gate in front of every mutation. The fakes are
 * typed as `Pick`s of the mechanisms: the route reaches these members and no others.
 */
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import {
  vaultRoutes,
  type VaultRouteDeps,
} from "@prismshadow/penguin-library-project/vault-routes";
import type { Access } from "@prismshadow/penguin-library-project";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";

const user: UserRow = {
  userId: "u1",
  passwordHash: "",
  isAdmin: true,
  passwordIsInitial: false,
  displayName: "alice",
  avatar: null,
  createdAt: "2026-01-01T00:00:00Z",
};

/** The masked view the config service answers a read with. */
const vaultView = { entries: [{ key: "K", valueMasked: "*****" }] };

/** The template view the placeholder insertion hands back (only its vault block is served). */
const templateView = {
  config: {
    vault: {
      enabled: true,
      prompt: "{{VAULT_KEYS}}",
      templateHasPlaceholder: true,
      legacySectionPresent: false,
    },
  },
};

function mount(deps: VaultRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", user);
    c.set("sessionVia", "password");
    await next();
  });
  app.route("/api/projects/:projectId/agents/:agentId/vault", vaultRoutes(deps));
  return app;
}

function deps() {
  const agentConfigService = {
    getVault: vi.fn(async () => vaultView),
    updateVault: vi.fn(
      async (_p: string, _a: string, req: { entries: { key: string; value?: string }[] }) => ({
        entries: req.entries.map((e) => ({ key: e.key, valueMasked: "*****" })),
      }),
    ),
    insertTemplatePlaceholder: vi.fn(async () => templateView),
  } satisfies VaultRouteDeps["agentConfigService"];
  const access: Pick<Access, "requireProjectAccess" | "requireProjectOwner"> = {
    requireProjectAccess: vi.fn(() => ({
      projectId: "p1",
      ownerUserId: "u1",
      createdAt: "x",
      role: "owner" as const,
    })),
    requireProjectOwner: vi.fn(() => ({ projectId: "p1", ownerUserId: "u1", createdAt: "x" })),
  };
  return { agentConfigService, access };
}

const PUT = (body: unknown): RequestInit => ({
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

describe("vaultRoutes", () => {
  it("reads through the access gate for any member", async () => {
    const d = deps();
    const res = await mount(d).request("/api/projects/p1/agents/a1/vault");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(vaultView);
    expect(d.access.requireProjectAccess).toHaveBeenCalledWith(user.userId, "p1");
    expect(d.agentConfigService.getVault).toHaveBeenCalledWith("p1", "a1");
  });

  it("writes the parsed entries for the owner", async () => {
    const d = deps();
    const res = await mount(d).request(
      "/api/projects/p1/agents/a1/vault",
      PUT({ entries: [{ key: "K", value: "v" }] }),
    );
    expect(res.status).toBe(200);
    expect(d.access.requireProjectOwner).toHaveBeenCalledWith(user.userId, "p1");
    expect(d.agentConfigService.updateVault).toHaveBeenCalledWith("p1", "a1", {
      entries: [{ key: "K", value: "v" }],
    });
  });

  it.each([
    ["entries must be an array", { entries: "no" }],
    ["each entry must be an object", { entries: ["no"] }],
    ["a key is required", { entries: [{}] }],
    ["a value must be non-empty when given", { entries: [{ key: "K", value: "" }] }],
  ])("rejects a PUT body where %s", async (_label, body) => {
    const d = deps();
    const res = await mount(d).request("/api/projects/p1/agents/a1/vault", PUT(body));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad_request");
    expect(d.agentConfigService.updateVault).not.toHaveBeenCalled();
  });

  it("inserts the template placeholder for the owner and serves the vault block", async () => {
    const d = deps();
    const res = await mount(d).request("/api/projects/p1/agents/a1/vault/template-placeholder", {
      method: "POST",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(templateView.config.vault);
    expect(d.agentConfigService.insertTemplatePlaceholder).toHaveBeenCalledWith(
      "p1",
      "a1",
      "vault",
    );
  });

  it("refuses an invalid agent id before any path is built", async () => {
    const d = deps();
    const res = await mount(d).request("/api/projects/p1/agents/bad%20id/vault");
    expect(res.status).toBe(404);
    expect(d.agentConfigService.getVault).not.toHaveBeenCalled();
  });
});
