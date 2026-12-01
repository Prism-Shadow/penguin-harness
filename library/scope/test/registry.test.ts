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
    resolve: async (container: ScopeContainer, _parentPrefix, _ctx) => ({
      kind: container.kind,
      id: container.id,
    }),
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
    await expect(registry.resolve(doubled, NO_CTX)).rejects.toBeInstanceOf(ScopeParseError);
    await expect(
      registry.authorize({ scope: doubled, capability: "x", actorId: "u" }),
    ).rejects.toBeInstanceOf(TypeError);
    await expect(registry.membership({ scope: doubled, actorId: "u" })).rejects.toBeInstanceOf(
      TypeError,
    );
    await expect(registry.layout(doubled, NO_CTX)).rejects.toBeInstanceOf(ScopeParseError);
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
      NO_CTX,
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

describe("membership", () => {
  it("intersects the dimensions that declare hasMembership, ignoring the ones that do not", async () => {
    const granted: Record<string, boolean> = { project: true, org: true };
    const project = fakeProvider({
      kind: "project",
      hasMembership: async () => granted.project!,
    });
    const org = fakeProvider({ kind: "org" }); // declares no membership: takes no part
    const registry = registryWith(project, org);
    const scope = scopeOf(SERVER, [
      { kind: "project", id: "penguin" },
      { kind: "org", id: "acme" },
    ]);
    expect(await registry.membership({ scope, actorId: "u1" })).toBe(true);
    granted.project = false;
    expect(await registry.membership({ scope, actorId: "u1" })).toBe(false);
  });

  it("denies when any declaring dimension denies, and stops asking after the first", async () => {
    let orgAsked = 0;
    const registry = registryWith(
      fakeProvider({ kind: "project", hasMembership: async () => false }),
      fakeProvider({
        kind: "org",
        hasMembership: async () => {
          orgAsked += 1;
          return true;
        },
      }),
    );
    expect(
      await registry.membership({
        scope: scopeOf(SERVER, [
          { kind: "project", id: "penguin" },
          { kind: "org", id: "acme" },
        ]),
        actorId: "u1",
      }),
    ).toBe(false);
    expect(orgAsked).toBe(0);
  });

  it("answers the bare server root as inside for everyone", async () => {
    const registry = registryWith(fakeProvider({ kind: "project" }));
    expect(await registry.membership({ scope: scopeOf(SERVER) })).toBe(true);
    expect(await registry.membership({ scope: scopeOf(SERVER), actorId: undefined })).toBe(true);
  });

  it("hands the provider the acting actorId only", async () => {
    let seenActor: string | undefined = "sentinel";
    const registry = registryWith(
      fakeProvider({
        kind: "project",
        hasMembership: async (_container, ctx) => {
          seenActor = ctx.actorId;
          return true;
        },
      }),
    );
    await registry.membership({ scope: scopeOf(SERVER, [{ kind: "project", id: "penguin" }]) });
    expect(seenActor).toBeUndefined();
    await registry.membership({
      scope: scopeOf(SERVER, [{ kind: "project", id: "penguin" }]),
      actorId: "u9",
    });
    expect(seenActor).toBe("u9");
  });

  it("validates the scope and the actorId before any provider runs (MAJOR-4)", async () => {
    let asked = 0;
    const registry = registryWith(
      fakeProvider({
        kind: "project",
        hasMembership: async () => {
          asked += 1;
          return true;
        },
      }),
    );
    await expect(
      registry.membership({
        scope: scopeOf(SERVER, [{ kind: "ghost", id: "x" }]) as Scope,
        actorId: "u",
      }),
    ).rejects.toBeInstanceOf(UnknownScopeDimensionError);
    await expect(
      registry.membership({
        scope: scopeOf(SERVER, [{ kind: "project", id: "penguin" }]),
        actorId: "",
      }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(asked).toBe(0);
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

  it("rejects malformed capability or actorId before invoking provider.parse() (R2 MAJOR-2)", async () => {
    let parseCalls = 0;
    const provider = fakeProvider({
      kind: "project",
      parse: (id) => {
        parseCalls++;
        return { kind: "project", id };
      },
    });
    const registry = registryWith(provider);
    const scope = scopeOf(SERVER, [{ kind: "project", id: "penguin" }]);
    await expect(
      registry.authorize({ scope, capability: "", actorId: "u" }),
    ).rejects.toBeInstanceOf(TypeError);
    await expect(
      registry.authorize({ scope, capability: "project.read", actorId: "" }),
    ).rejects.toBeInstanceOf(TypeError);
    await expect(registry.membership({ scope, actorId: "" })).rejects.toBeInstanceOf(TypeError);
    expect(parseCalls).toBe(0);

    // Prototype getters on request objects survive forwarding to provider (R3 MINOR-2)
    let seenCap: string | undefined;
    let seenActor: string | undefined;
    const reg2 = registryWith(
      fakeProvider({
        kind: "project",
        authorize: async (q) => {
          seenCap = q.capability;
          seenActor = q.actorId;
          return true;
        },
      }),
    );
    const protoReq = Object.create({ scope, capability: "project.read", actorId: "alice" });
    expect(await reg2.authorize(protoReq)).toBe(true);
    expect(seenCap).toBe("project.read");
    expect(seenActor).toBe("alice");
  });

  it("validates scope, capability and actorId at the start, before invoking any provider (MAJOR-4)", async () => {
    let asked = 0;
    const registry = registryWith(
      fakeProvider({
        kind: "project",
        authorize: async () => {
          asked += 1;
          return true;
        },
      }),
    );
    // malformed scope
    await expect(
      registry.authorize({
        scope: scopeOf(SERVER, [{ kind: "ghost", id: "x" }]) as Scope,
        capability: "x",
        actorId: "u",
      }),
    ).rejects.toBeInstanceOf(UnknownScopeDimensionError);
    // malformed capability
    for (const capability of ["", 42 as never, undefined as never]) {
      await expect(
        registry.authorize({ scope: scopeOf(SERVER), capability, actorId: "u" }),
      ).rejects.toBeInstanceOf(TypeError);
    }
    // malformed actorId
    await expect(
      registry.authorize({ scope: scopeOf(SERVER), capability: "x", actorId: "" }),
    ).rejects.toBeInstanceOf(TypeError);
    await expect(
      registry.authorize({ scope: scopeOf(SERVER), capability: "x", actorId: 7 as never }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(asked).toBe(0); // no provider ever saw a malformed question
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
    expect(await registryWith(project, org).layout(innerScope, NO_CTX)).toEqual({
      dir: "/data/projects/penguin",
    });
    expect(orgPrefix).toEqual([{ kind: "project", id: "penguin" }]);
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
