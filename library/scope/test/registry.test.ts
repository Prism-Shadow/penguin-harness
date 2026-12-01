import { describe, expect, it } from "vitest";
import { DefaultScopeRegistry, type RegisteredScopeProvider } from "../src/registry.js";
import { scopeOf, type Scope, type ScopeContainer } from "../src/scope.js";
import type {
  ScopeDimensionAuthorizeRequest,
  ScopeProvider,
  ScopeResolutionContext,
} from "../src/provider.js";
import type { ScopeLayout } from "../src/layout.js";
import {
  UnknownScopeDimensionError,
  UnresolvedScopeError,
  ScopeParseError,
} from "../src/errors.js";

const SERVER = encodeServerIdOf(0xa11ce);
const NO_CTX: ScopeResolutionContext = {};

function encodeServerIdOf(value: number): string {
  // keep the test readable without importing the server-id module everywhere
  return scopeOf(value).serverId;
}

/** A provider double recording what it was asked. */
function fakeProvider(overrides: Partial<ScopeProvider> & { kind: string }): ScopeProvider {
  return {
    parse: (segment: string) =>
      /^[a-z]+$/.test(segment) ? { kind: overrides.kind, id: segment } : null,
    resolve: async (container: ScopeContainer) => ({ kind: container.kind, id: container.id }),
    authorize: async () => true,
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
});

describe("resolve", () => {
  it("resolves every container through its provider, outermost first", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }), fakeProvider({ kind: "org" }));
    const scope = scopeOf(SERVER, [
      { kind: "project", id: "penguin" },
      { kind: "org", id: "acme" },
    ]);
    const resolved = await registry.resolve(scope, NO_CTX);
    expect(resolved.scope).toEqual(scope);
    expect(resolved.containers).toEqual([
      { kind: "project", id: "penguin" },
      { kind: "org", id: "acme" },
    ]);
  });

  it("carries the provider's title through", async () => {
    const provider = fakeProvider({
      kind: "project",
      resolve: async (container) => ({ kind: container.kind, id: container.id, title: "Penguin" }),
    });
    const resolved = await registryWith(provider).resolve(
      scopeOf(SERVER, [{ kind: "project", id: "penguin" }]),
      NO_CTX,
    );
    expect(resolved.containers[0]).toEqual({ kind: "project", id: "penguin", title: "Penguin" });
  });

  it("throws unresolved when a provider answers null", async () => {
    const provider = fakeProvider({ kind: "project", resolve: async () => null });
    const registry = registryWith(provider);
    await expect(
      registry.resolve(scopeOf(SERVER, [{ kind: "project", id: "ghost" }]), NO_CTX),
    ).rejects.toBeInstanceOf(UnresolvedScopeError);
  });

  it("throws unknown-dimension without touching any provider", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    await expect(
      registry.resolve(scopeOf(SERVER, [{ kind: "ghost", id: "x" }]), NO_CTX),
    ).rejects.toBeInstanceOf(UnknownScopeDimensionError);
  });
});

describe("authorize", () => {
  it("delegates per container and grants only when every dimension grants", async () => {
    const grants: Record<string, boolean> = { project: true, org: true };
    const questionOf =
      (provider: { kind: string }) => async (req: ScopeDimensionAuthorizeRequest) => {
        expect(req.container.kind).toBe(provider.kind);
        return grants[provider.kind]!;
      };
    const registry = registryWith(
      fakeProvider({ kind: "project", authorize: questionOf({ kind: "project" }) }),
      fakeProvider({ kind: "org", authorize: questionOf({ kind: "org" }) }),
    );
    const scope = scopeOf(SERVER, [
      { kind: "project", id: "penguin" },
      { kind: "org", id: "acme" },
    ]);
    const req = { scope, capability: "session.read", actorId: "u1" };
    expect(await registry.authorize(req)).toBe(true);
    grants.org = false;
    expect(await registry.authorize(req)).toBe(false);
  });

  it("denies at the first dimension that refuses", async () => {
    let asked = 0;
    const registry = registryWith(
      fakeProvider({ kind: "project", authorize: async () => false }),
      fakeProvider({
        kind: "org",
        authorize: async () => {
          asked += 1;
          return true;
        },
      }),
    );
    const answered = await registry.authorize({
      scope: scopeOf(SERVER, [
        { kind: "project", id: "penguin" },
        { kind: "org", id: "acme" },
      ]),
      capability: "session.read",
      actorId: "u1",
    });
    expect(answered).toBe(false);
    expect(asked).toBe(0); // the outermost dimension denied; the inner one was never consulted
  });

  it("grants the bare server root, where no dimension has a say", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    expect(
      await registry.authorize({
        scope: scopeOf(SERVER),
        capability: "server.read",
        actorId: "u1",
      }),
    ).toBe(true);
  });

  it("throws unknown-dimension instead of silently granting", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    await expect(
      registry.authorize({
        scope: scopeOf(SERVER, [{ kind: "ghost", id: "x" }]),
        capability: "x",
        actorId: "u1",
      }),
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
    const resolved = await registryWith(project, org).layout(innerScope, NO_CTX);
    expect(resolved).toEqual({ dir: "/data/orgs/acme" });
    expect(answers).toHaveLength(1);
  });

  it("skips providers without resolveLayout and answers null when none keeps one", async () => {
    const bare = registryWith(fakeProvider({ kind: "project" }), fakeProvider({ kind: "org" }));
    expect(await bare.layout(innerScope, NO_CTX)).toBeNull();
    expect(await bare.layout(scopeOf(SERVER), NO_CTX)).toBeNull();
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
    expect(await registryWith(project, org).layout(innerScope, NO_CTX)).toEqual({
      dir: "/data/projects/penguin",
    });
  });

  it("validates the scope first", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    await expect(
      registry.layout(scopeOf(SERVER, [{ kind: "ghost", id: "x" }]) as Scope, NO_CTX),
    ).rejects.toBeInstanceOf(UnknownScopeDimensionError);
  });
});
