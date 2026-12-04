/**
 * The ProjectScopeProvider integration test: the real provider from
 * @prismshadow/penguin-library-project (aliased to its TypeScript sources in
 * vitest.config.ts, so the scope package's manifest stays strictly L1a), built over
 * an in-memory double of the one mechanism it bridges — `Projects` for existence —
 * and driven through the registry and the lifecycle the way the server's tree
 * composes them.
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

const ROWS: Row[] = [
  { projectId: "penguin", ownerUserId: "owner", createdAt: "2026-12-01T00:00:00.000Z" },
  { projectId: "shared", ownerUserId: "someone", createdAt: "2026-12-01T00:00:00.000Z" },
];

function provider(): ProjectScopeProvider {
  return new ProjectScopeProvider({ projects: fakeProjects(ROWS) });
}

function registryWithProject(withLayout?: { projectDir: (projectId: string) => string }) {
  const scopeProvider = new ProjectScopeProvider({
    projects: fakeProjects(ROWS),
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
  it("accepts ids by the repo's id rule: letters, digits, underscore and hyphen", () => {
    const parsed = provider();
    expect(parsed.parse("penguin")).toEqual({ kind: "project", id: "penguin" });
    expect(parsed.parse("Penguin")).toEqual({ kind: "project", id: "Penguin" });
    expect(parsed.parse("user-default_project")).toEqual({
      kind: "project",
      id: "user-default_project",
    });
    expect(parsed.parse("a1_b2")).toEqual({ kind: "project", id: "a1_b2" });
    expect(parsed.parse("a".repeat(65))).toEqual({
      kind: "project",
      id: "a".repeat(65),
    });
  });

  it("rejects segments that are not ids under that rule", () => {
    const p = provider();
    for (const segment of ["", "pe/nguin", "a b", "a.b"]) {
      expect(p.parse(segment), segment).toBeNull();
    }
  });
});

describe("ProjectScopeProvider.resolve", () => {
  it("answers the row's id for a Project that exists, and sees its parent prefix", async () => {
    const prefix = [{ kind: "server", id: "root" }];
    const resolved = await provider().resolve({ kind: "project", id: "penguin" }, prefix);
    expect(resolved).toEqual({ kind: "project", id: "penguin" });
  });

  it("answers null for a Project that does not", async () => {
    expect(await provider().resolve({ kind: "project", id: "ghost" }, [])).toBeNull();
  });
});

describe("ProjectScopeProvider.resolveLayout", () => {
  it("answers the Project folder from the layout port, container in hand", async () => {
    const dirs = new Map<string, string>([["penguin", "/data/projects/penguin"]]);
    const { scopeProvider } = registryWithProject({
      projectDir: (projectId) => dirs.get(projectId) ?? "/data/projects/none",
    });
    expect(await scopeProvider.resolveLayout({ kind: "project", id: "penguin" }, [])).toEqual({
      dir: "/data/projects/penguin",
    });
  });

  it("answers null when no layout port is wired", async () => {
    expect(await provider().resolveLayout({ kind: "project", id: "penguin" }, [])).toBeNull();
  });
});

describe("through the registry and the lifecycle, as the tree composes them", () => {
  it("parses, validates and resolves a project scope end to end", async () => {
    const { registry } = registryWithProject();
    const scope = registry.parse(`@${SERVER}/project/penguin`);
    expect(scope).toEqual(scopeOf(SERVER, [{ kind: "project", id: "penguin" }]));
    const resolved = await registry.resolve(scope);
    expect(resolved.containers).toEqual([{ kind: "project", id: "penguin" }]);
    expect(() => registry.parse(`@${SERVER}/org/acme`)).toThrow(/dimension 'org'/);
  });

  it("hands the parent prefix to resolve and layout: empty for the first container", async () => {
    const { registry, scopeProvider } = registryWithProject({
      projectDir: () => "/data/projects/penguin",
    });
    const seen: unknown[] = [];
    const original = scopeProvider.resolve.bind(scopeProvider);
    (scopeProvider as { resolve: typeof original }).resolve = async (container, prefix) => {
      seen.push(prefix);
      return original(container, prefix);
    };
    await registry.resolve(scopeOf(SERVER, [{ kind: "project", id: "penguin" }]));
    expect(seen).toEqual([[]]);
    expect(await registry.layout(scopeOf(SERVER, [{ kind: "project", id: "penguin" }]))).toEqual({
      dir: "/data/projects/penguin",
    });
  });

  it("runs the cascade over the project scope: deleting, the owner's removal, deleted (MAJOR-2)", async () => {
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
    const outcome = await lifecycle.deleteScope(scope, { reason: "user_delete" }, () => {
      calls.push("owner.remove");
    });
    expect(outcome.deleted).toBe(true);
    expect(calls).toEqual(["deleting", "owner.remove", "deleted"]);
  });

  it("keeps the owner's failed removal out of the deleted phase, reporting it as the outcome", async () => {
    const { registry } = registryWithProject();
    const scope = registry.parse(`@${SERVER}/project/penguin`);
    const calls: string[] = [];
    const lifecycle = new DefaultScopeLifecycle([
      {
        id: "project.sessions",
        label: "sessions",
        participant: {
          onScopeDeleted: () => {
            calls.push("deleted");
          },
        },
      },
    ]);
    const outcome = await lifecycle.deleteScope(scope, { reason: "cascade" }, () => {
      throw new Error("project dir removal failed");
    });
    expect(outcome.deleted).toBe(false);
    expect(outcome.phase).toBe("removing");
    expect(outcome.failed).toBe("owner");
    expect(outcome.error).toBe("project dir removal failed");
    expect(calls).toEqual([]); // cleanup never runs over data the owner failed to remove
  });

  it("still answers for the scope's layout through the same provider", async () => {
    const { scopeProvider } = registryWithProject({ projectDir: () => "/data/projects/penguin" });
    const scope: Scope = scopeOf(SERVER, [{ kind: "project", id: "penguin" }]);
    expect(await scopeProvider.resolveLayout(scope.containers[0]!, [])).toEqual({
      dir: "/data/projects/penguin",
    });
  });
});
