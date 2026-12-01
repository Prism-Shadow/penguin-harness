/**
 * The ProjectScopeProvider integration test: the real provider from
 * @prismshadow/penguin-library-project (aliased to its TypeScript sources in
 * vitest.config.ts, so the scope package's manifest stays strictly L1a), built over
 * in-memory doubles of the two mechanisms it bridges — `Projects` for existence and
 * `Access` for the owner/member check — and driven through the registry and the lifecycle
 * the way the server's tree composes them.
 */
import { describe, expect, it } from "vitest";
import { ProjectScopeProvider } from "../src/scope-provider.js";
import {
  DefaultScopeRegistry,
  type RegisteredScopeProvider,
} from "@prismshadow/penguin-library-scope/registry";
import { scopeOf, type Scope } from "@prismshadow/penguin-library-scope/scope";
import { DefaultScopeLifecycle } from "@prismshadow/penguin-library-scope/lifecycle";
import type { ScopeProvider } from "@prismshadow/penguin-library-scope/provider";

const SERVER = scopeOf(0xc0ffee).serverId;
const NO_CTX = {};

interface Row {
  projectId: string;
  ownerUserId: string;
  createdAt: string;
}

/** An in-memory Projects, answering findById only — all the provider reads. */
function fakeProjects(rows: Row[]): Pick<import("../src/index.js").Projects, "findById"> {
  return {
    findById: (projectId: string) => rows.find((row) => row.projectId === projectId) ?? null,
  };
}

/** An in-memory Access with the owner/member rule the real one applies. */
function fakeAccess(rows: Row[], members: Record<string, string[]>) {
  return {
    canAccess: (userId: string, projectId: string) => {
      const row = rows.find((entry) => entry.projectId === projectId);
      if (row === undefined) return false;
      return row.ownerUserId === userId || (members[projectId] ?? []).includes(userId);
    },
  };
}

const ROWS: Row[] = [
  { projectId: "penguin", ownerUserId: "owner", createdAt: "2026-12-01T00:00:00.000Z" },
  { projectId: "shared", ownerUserId: "someone", createdAt: "2026-12-01T00:00:00.000Z" },
];
const MEMBERS: Record<string, string[]> = { shared: ["mate"] };

function provider(): ProjectScopeProvider {
  return new ProjectScopeProvider({
    projects: fakeProjects(ROWS),
    access: fakeAccess(ROWS, MEMBERS),
  });
}

function registryWithProject(withLayout?: { projectDir: (projectId: string) => string }) {
  const scopeProvider = new ProjectScopeProvider({
    projects: fakeProjects(ROWS),
    access: fakeAccess(ROWS, MEMBERS),
    layout: withLayout,
  });
  const registry = new DefaultScopeRegistry([
    {
      id: "project.scope-provider",
      from: "ProjectsModule",
      kind: scopeProvider.kind,
      provider: scopeProvider as ScopeProvider,
    } satisfies RegisteredScopeProvider,
  ]);
  return { registry, scopeProvider };
}

describe("ProjectScopeProvider.parse", () => {
  it("accepts project ids: lowercase words joined by the username hyphen", () => {
    const parsed = provider();
    expect(parsed.parse("penguin")).toEqual({ kind: "project", id: "penguin" });
    expect(parsed.parse("user-default_project")).toEqual({
      kind: "project",
      id: "user-default_project",
    });
    expect(parsed.parse("a1_b2")).toEqual({ kind: "project", id: "a1_b2" });
  });

  it("rejects segments that are not project ids", () => {
    const p = provider();
    for (const segment of ["", "Penguin", "pe/nguin", "-lead", "trail-", "a b", "a".repeat(65)]) {
      expect(p.parse(segment), segment).toBeNull();
    }
  });
});

describe("ProjectScopeProvider.resolve", () => {
  it("answers the row's id for a Project that exists", async () => {
    const resolved = await provider().resolve({ kind: "project", id: "penguin" }, NO_CTX);
    expect(resolved).toEqual({ kind: "project", id: "penguin" });
  });

  it("answers null for a Project that does not", async () => {
    expect(await provider().resolve({ kind: "project", id: "ghost" }, NO_CTX)).toBeNull();
  });
});

describe("ProjectScopeProvider.authorize", () => {
  const req = (id: string, actorId?: string) => ({
    scope: scopeOf(SERVER, [{ kind: "project", id }]),
    container: { kind: "project", id },
    capability: "session.read",
    actorId,
  });

  it("grants the owner and a member, and denies everyone else", async () => {
    const p = provider();
    expect(await p.authorize(req("penguin", "owner"))).toBe(true);
    expect(await p.authorize(req("shared", "mate"))).toBe(true);
    expect(await p.authorize(req("penguin", "stranger"))).toBe(false);
    expect(await p.authorize(req("ghost", "owner"))).toBe(false);
  });

  it("denies a call with no actor", async () => {
    expect(await provider().authorize(req("penguin", undefined))).toBe(false);
  });
});

describe("ProjectScopeProvider.resolveLayout", () => {
  it("answers the Project folder from the layout port", async () => {
    const dirs = new Map<string, string>([["penguin", "/data/projects/penguin"]]);
    const { scopeProvider } = registryWithProject({
      projectDir: (projectId) => dirs.get(projectId) ?? "/data/projects/none",
    });
    const scope: Scope = scopeOf(SERVER, [{ kind: "project", id: "penguin" }]);
    expect(await scopeProvider.resolveLayout(scope, NO_CTX)).toEqual({
      dir: "/data/projects/penguin",
    });
  });

  it("answers null when the scope carries no project container", async () => {
    const { scopeProvider } = registryWithProject({ projectDir: () => "/data/projects/x" });
    expect(await scopeProvider.resolveLayout(scopeOf(SERVER), NO_CTX)).toBeNull();
  });
});

describe("through the registry and the lifecycle, as the tree composes them", () => {
  it("parses, validates, resolves and authorizes a project scope end to end", async () => {
    const { registry } = registryWithProject();
    const scope = registry.parse(`@${SERVER}/project/penguin`);
    expect(scope).toEqual(scopeOf(SERVER, [{ kind: "project", id: "penguin" }]));
    const resolved = await registry.resolve(scope, { actorId: "owner" });
    expect(resolved.containers).toEqual([{ kind: "project", id: "penguin" }]);
    expect(await registry.authorize({ scope, capability: "session.read", actorId: "owner" })).toBe(
      true,
    );
    expect(
      await registry.authorize({ scope, capability: "session.read", actorId: "stranger" }),
    ).toBe(false);
    expect(() => registry.parse(`@${SERVER}/org/acme`)).toThrow(/dimension 'org'/);
  });

  it("runs the cascade over the project scope with a participant registered beside the provider", async () => {
    const { registry } = registryWithProject();
    const scope = registry.parse(`@${SERVER}/project/penguin`);
    const calls: string[] = [];
    const lifecycle = new DefaultScopeLifecycle([
      {
        id: "project.sessions",
        label: "sessions",
        participant: {
          onScopeDeleting: async () => {
            calls.push("deleting");
          },
          onScopeDeleted: () => {
            calls.push("deleted");
          },
        },
      },
    ]);
    const outcome = await lifecycle.deleteScope(scope, { reason: "user_delete" });
    expect(outcome.deleted).toBe(true);
    expect(calls).toEqual(["deleting", "deleted"]);
    // and the registry still answers for the scope's layout through the same provider
    const { scopeProvider } = registryWithProject({ projectDir: () => "/data/projects/penguin" });
    expect(await scopeProvider.resolveLayout(scope, NO_CTX)).toEqual({
      dir: "/data/projects/penguin",
    });
  });
});
