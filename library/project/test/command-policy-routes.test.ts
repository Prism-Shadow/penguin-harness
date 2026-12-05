/**
 * The command-policy route over faked deps, through `app.request()` — no `createTestApp()`:
 * the contract under test is the validation the route adds on top of the config service
 * ("saved" must equal "enforced") and the owner gate in front of it. The fakes are typed as
 * `Pick`s of the mechanisms: the route reaches these members and no others.
 */
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { commandPolicyRoutes } from "@prismshadow/penguin-library-project/command-policy-routes";
import type {
  Access,
  CommandPolicyDto,
  ProjectConfigStore,
} from "@prismshadow/penguin-library-project";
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

/** The policy round-trip answer, as the config service hands it back. */
const policy: CommandPolicyDto = { enabled: true, rules: [], defaultRules: [] };

function mount(deps: {
  projectConfigService: Pick<ProjectConfigStore, "getCommandPolicy" | "setCommandPolicy">;
  access: Pick<Access, "requireProjectAccess" | "requireProjectOwner">;
  machines: { syncConfigEverywhere(projectId: string): Promise<void> };
}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", async (c, next) => {
    c.set("user", user);
    c.set("sessionVia", "password");
    await next();
  });
  app.route("/api/projects/:projectId/command-policy", commandPolicyRoutes(deps));
  return app;
}

/** Deps answering every member the route reaches, with spies for the service and the gate. */
function deps() {
  const projectConfigService: Pick<ProjectConfigStore, "getCommandPolicy" | "setCommandPolicy"> = {
    getCommandPolicy: vi.fn(async () => policy),
    setCommandPolicy: vi.fn(async () => policy),
  };
  const access: Pick<Access, "requireProjectAccess" | "requireProjectOwner"> = {
    requireProjectAccess: vi.fn(() => ({
      projectId: "p1",
      ownerUserId: "u1",
      createdAt: "x",
      role: "owner" as const,
    })),
    requireProjectOwner: vi.fn(() => ({ projectId: "p1", ownerUserId: "u1", createdAt: "x" })),
  };
  const machines = { syncConfigEverywhere: vi.fn(async () => undefined) };
  return { projectConfigService, access, machines };
}

const PUT = {
  method: "PUT" as const,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ rules: [{ name: "no rm", pattern: "rm .*" }] }),
};

describe("commandPolicyRoutes", () => {
  it("reads through the access gate for any member", async () => {
    const d = deps();
    const res = await mount(d).request("/api/projects/p1/command-policy");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(policy);
    expect(d.access.requireProjectAccess).toHaveBeenCalledWith(user.userId, "p1");
    expect(d.projectConfigService.getCommandPolicy).toHaveBeenCalledWith("p1");
  });

  it("saves the full rule list for the owner and asks the machines to enforce it", async () => {
    const d = deps();
    const res = await mount(d).request("/api/projects/p1/command-policy", {
      ...PUT,
      body: JSON.stringify({
        enabled: true,
        rules: [{ name: "no rm", pattern: "rm .*", description: " d ", enabled: true }],
      }),
    });
    expect(res.status).toBe(200);
    expect(d.access.requireProjectOwner).toHaveBeenCalledWith(user.userId, "p1");
    expect(d.projectConfigService.setCommandPolicy).toHaveBeenCalledWith("p1", {
      enabled: true,
      rules: [{ name: "no rm", pattern: "rm .*", description: "d", enabled: true }],
    });
    expect(d.machines.syncConfigEverywhere).toHaveBeenCalledWith("p1");
  });

  it("rejects an unparsable pattern instead of silently never matching it", async () => {
    const d = deps();
    const res = await mount(d).request("/api/projects/p1/command-policy", {
      ...PUT,
      body: JSON.stringify({ rules: [{ name: "broken", pattern: "(unclosed" }] }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: { code: string; details?: Record<string, string> };
    };
    expect(body.error.code).toBe("invalid_rule_pattern");
    expect(body.error.details?.rule).toBe("broken");
    expect(d.projectConfigService.setCommandPolicy).not.toHaveBeenCalled();
  });

  it.each([
    ["rules must be an array", { rules: "no" }],
    [
      "exceeds 64 entries",
      { rules: Array.from({ length: 65 }, (_, i) => ({ name: `r${i}`, pattern: "x" })) },
    ],
    ["must be an object", { rules: ["nope"] }],
    ["non-empty name", { rules: [{ name: "  ", pattern: "x" }] }],
    ["non-empty pattern", { rules: [{ name: "r", pattern: "" }] }],
    ["description must be a string", { rules: [{ name: "r", pattern: "x", description: 5 }] }],
    ["enabled must be a boolean", { rules: [{ name: "r", pattern: "x", enabled: "yes" }] }],
  ])("rejects a rule list where %s", async (_label, rules) => {
    const d = deps();
    const res = await mount(d).request("/api/projects/p1/command-policy", {
      ...PUT,
      body: JSON.stringify(rules),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_rules");
    expect(d.projectConfigService.setCommandPolicy).not.toHaveBeenCalled();
  });

  it("rejects a non-boolean enabled", async () => {
    const d = deps();
    const res = await mount(d).request("/api/projects/p1/command-policy", {
      ...PUT,
      body: JSON.stringify({ enabled: "yes", rules: [] }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_enabled");
  });
});
