import { describe, expect, it } from "vitest";
import { DefaultScopeRegistry, type RegisteredScopeProvider } from "../src/registry.js";
import { scopeOf, type Scope, type ScopeContainer } from "../src/scope.js";
import type { ScopeProvider } from "../src/provider.js";
import type { ScopeLayout } from "../src/layout.js";
import {
  UnknownScopeDimensionError,
  UnresolvedScopeError,
  ScopeParseError,
} from "../src/errors.js";

const SERVER = encodeServerIdOf(0xa11ce);

function encodeServerIdOf(value: number): string {
  // keep the test readable without importing the server-id module everywhere
  return scopeOf(value).serverId;
}

/** A provider double recording what it was asked. */
function fakeProvider(overrides: Partial<ScopeProvider> & { kind: string }): ScopeProvider {
  return {
    parse: (segment: string) =>
      /^[a-z]+$/.test(segment) ? { kind: overrides.kind, id: segment } : null,
    resolve: async (container: ScopeContainer, _parentPrefix) => ({
      kind: container.kind,
      id: container.id,
    }),
    ...overrides,
  };
}

function registryWith(...providers: ScopeProvider[]): DefaultScopeRegistry {
  return new DefaultScopeRegistry(
    providers.map<RegisteredScopeProvider>((provider, index) => ({
      id: `${provider.kind}.provider`,
      from: `module${index}`,
      kind: provider.kind,
      provider,
    })),
  );
}

describe("provider lookup", () => {
  it("answers providers in contribution order and providerOf by kind", () => {
    const project = fakeProvider({ kind: "project" });
    const org = fakeProvider({ kind: "org" });
    const registry = registryWith(project, org);
    expect(registry.providers().map((entry) => entry.kind)).toEqual(["project", "org"]);
    expect(registry.providerOf("org")).toBe(org);
    expect(registry.providerOf("machine")).toBeUndefined();
  });

  it("refuses two providers owning one kind", () => {
    expect(() =>
      registryWith(fakeProvider({ kind: "project" }), fakeProvider({ kind: "project" })),
    ).toThrow(/both own the kind 'project'/);
  });

  it("hands out frozen copies: mutating the answer cannot reach the registry's own state", () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    const listed = registry.providers();
    expect(Object.isFrozen(listed)).toBe(true);
    expect(() => {
      (listed as unknown as unknown[]).push(listed[0]);
    }).toThrow();
    expect(() => {
      (listed[0] as { kind?: string }).kind = "hijacked";
    }).toThrow();
    expect(registry.providers()[0]!.kind).toBe("project");
    expect(registry.providerOf("project")!.kind).toBe("project");
  });
});

describe("parse / validate", () => {
  it("parses a scope whose dimensions all registered", () => {
    const registry = registryWith(fakeProvider({ kind: "project" }), fakeProvider({ kind: "org" }));
    expect(registry.parse(`@${SERVER}/project/penguin/org/acme`)).toEqual(
      scopeOf(SERVER, [
        { kind: "project", id: "penguin" },
        { kind: "org", id: "acme" },
      ]),
    );
    expect(registry.parse(`@${SERVER}`)).toEqual(scopeOf(SERVER));
  });

  it("rejects an unregistered dimension", () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    expect(() => registry.parse(`@${SERVER}/org/acme`)).toThrow(UnknownScopeDimensionError);
    expect(() => registry.validate(scopeOf(SERVER, [{ kind: "machine", id: "m1" }]))).toThrow(
      UnknownScopeDimensionError,
    );
  });

  it("rejects an id the dimension's provider cannot parse", () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    expect(() => registry.parse(`@${SERVER}/project/Penguin`)).toThrow(ScopeParseError);
  });

  it("rejects a structurally invalid scope", () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    expect(() => registry.validate({ serverId: "deadbeef", containers: [] })).toThrow(
      ScopeParseError,
    );
  });

  it("rejects two containers of one kind in a single scope (MAJOR-3)", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    const doubled: Scope = {
      serverId: SERVER,
      containers: [
        { kind: "project", id: "penguin" },
        { kind: "project", id: "acme" },
      ],
    };
    expect(() => registry.validate(doubled)).toThrow(ScopeParseError);
    await expect(registry.resolve(doubled)).rejects.toBeInstanceOf(ScopeParseError);
    await expect(registry.layout(doubled)).rejects.toBeInstanceOf(ScopeParseError);
  });
});

describe("resolve", () => {
  it("resolves every container through its provider, outermost first", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }), fakeProvider({ kind: "org" }));
    const scope = scopeOf(SERVER, [
      { kind: "project", id: "penguin" },
      { kind: "org", id: "acme" },
    ]);
    const resolved = await registry.resolve(scope);
    expect(resolved.scope).toEqual(scope);
    expect(resolved.containers).toEqual([
      { kind: "project", id: "penguin" },
      { kind: "org", id: "acme" },
    ]);
  });

  it("hands each provider its exclusive parent prefix (MAJOR-3)", async () => {
    const seen: string[] = [];
    const project = fakeProvider({
      kind: "project",
      resolve: async (container, parentPrefix) => {
        seen.push(`project parent=${JSON.stringify(parentPrefix)}`);
        return { kind: container.kind, id: container.id };
      },
    });
    const org = fakeProvider({
      kind: "org",
      resolve: async (container, parentPrefix) => {
        seen.push(`org parent=${JSON.stringify(parentPrefix)}`);
        return { kind: container.kind, id: container.id };
      },
    });
    const registry = registryWith(project, org);
    await registry.resolve(
      scopeOf(SERVER, [
        { kind: "project", id: "penguin" },
        { kind: "org", id: "acme" },
      ]),
    );
    expect(seen).toEqual(["project parent=[]", `org parent=[{"kind":"project","id":"penguin"}]`]);
  });

  it("carries the provider's title through", async () => {
    const provider = fakeProvider({
      kind: "project",
      resolve: async (container) => ({ kind: container.kind, id: container.id, title: "Penguin" }),
    });
    const resolved = await registryWith(provider).resolve(
      scopeOf(SERVER, [{ kind: "project", id: "penguin" }]),
    );
    expect(resolved.containers[0]).toEqual({ kind: "project", id: "penguin", title: "Penguin" });
  });

  it("throws unresolved when a provider answers null", async () => {
    const provider = fakeProvider({ kind: "project", resolve: async () => null });
    const registry = registryWith(provider);
    await expect(
      registry.resolve(scopeOf(SERVER, [{ kind: "project", id: "ghost" }])),
    ).rejects.toBeInstanceOf(UnresolvedScopeError);
  });

  it("throws unknown-dimension without touching any provider", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    await expect(
      registry.resolve(scopeOf(SERVER, [{ kind: "ghost", id: "x" }])),
    ).rejects.toBeInstanceOf(UnknownScopeDimensionError);
  });
});

describe("layout", () => {
  const innerScope = scopeOf(SERVER, [
    { kind: "project", id: "penguin" },
    { kind: "org", id: "acme" },
  ]);

  it("asks innermost first and answers the first provider that keeps a layout", async () => {
    const answers: ScopeLayout[] = [];
    const org = fakeProvider({
      kind: "org",
      resolveLayout: async () => {
        answers.push({ dir: "/data/orgs/acme" });
        return answers[0]!;
      },
    });
    const project = fakeProvider({
      kind: "project",
      resolveLayout: async () => {
        answers.push({ dir: "/data/projects/penguin" });
        return answers[1]!;
      },
    });
    const resolved = await registryWith(project, org).layout(innerScope);
    expect(resolved).toEqual({ dir: "/data/orgs/acme" });
    expect(answers).toHaveLength(1);
  });

  it("hands the layout provider its exclusive parent prefix", async () => {
    let orgPrefix: unknown = "sentinel";
    const org = fakeProvider({
      kind: "org",
      resolveLayout: async (_container, parentPrefix) => {
        orgPrefix = parentPrefix;
        return null;
      },
    });
    const project = fakeProvider({
      kind: "project",
      resolveLayout: async (container, parentPrefix) => {
        expect(parentPrefix).toEqual([]);
        expect(container).toEqual({ kind: "project", id: "penguin" });
        return { dir: "/data/projects/penguin" };
      },
    });
    // org's null answer continues outward, and the org provider saw the project before it
    expect(await registryWith(project, org).layout(innerScope)).toEqual({
      dir: "/data/projects/penguin",
    });
    expect(orgPrefix).toEqual([{ kind: "project", id: "penguin" }]);
  });

  it("skips providers without resolveLayout and answers null when none keeps one", async () => {
    const bare = registryWith(fakeProvider({ kind: "project" }), fakeProvider({ kind: "org" }));
    expect(await bare.layout(innerScope)).toBeNull();
    expect(await bare.layout(scopeOf(SERVER))).toBeNull();
  });

  it("continues outward past a provider that answers null", async () => {
    const org = fakeProvider({
      kind: "org",
      resolveLayout: async () => null,
    });
    const project = fakeProvider({
      kind: "project",
      resolveLayout: async () => ({ dir: "/data/projects/penguin" }),
    });
    expect(await registryWith(project, org).layout(innerScope)).toEqual({
      dir: "/data/projects/penguin",
    });
  });

  it("validates the scope first", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    await expect(
      registry.layout(scopeOf(SERVER, [{ kind: "ghost", id: "x" }]) as Scope),
    ).rejects.toBeInstanceOf(UnknownScopeDimensionError);
  });
});

describe("the bare server root", () => {
  it("answers the registered root scope and the data root's layout for the bare scope", async () => {
    const registry = new DefaultScopeRegistry([], {
      rootScope: scopeOf(SERVER),
      rootLayout: { dir: "/data" },
    });
    expect(registry.rootScope()).toEqual(scopeOf(SERVER));
    expect(await registry.layout(scopeOf(SERVER))).toEqual({ dir: "/data" });
  });

  it("answers no root scope and no bare layout when the server assembly answered neither", async () => {
    const registry = new DefaultScopeRegistry([], {});
    expect(registry.rootScope()).toBeNull();
    expect(await registry.layout(scopeOf(SERVER))).toBeNull();
  });

  it("still resolves a container scope through its provider beside a bare answer", async () => {
    const registry = new DefaultScopeRegistry(
      [
        {
          id: "project.provider",
          from: "projects",
          kind: "project",
          provider: fakeProvider({
            kind: "project",
            resolveLayout: async () => ({ dir: "/data/projects/penguin" }),
          }),
        },
      ],
      { rootScope: scopeOf(SERVER), rootLayout: { dir: "/data" } },
    );
    expect(
      await registry.layout(scopeOf(SERVER, [{ kind: "project", id: "penguin" }])),
    ).toEqual({ dir: "/data/projects/penguin" });
  });

  it("validates an unregistered dimension on a bare-rooted chain the same as any scope", async () => {
    const registry = new DefaultScopeRegistry([], {
      rootScope: scopeOf(SERVER),
      rootLayout: { dir: "/data" },
    });
    await expect(
      registry.layout(scopeOf(SERVER, [{ kind: "ghost", id: "x" }]) as Scope),
    ).rejects.toBeInstanceOf(UnknownScopeDimensionError);
  });
});
