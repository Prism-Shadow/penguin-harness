import { describe, expect, it } from "vitest";
import { DefaultScopeRegistry } from "../src/registry.js";
import type { Scope } from "../src/scope.js";

const S: Scope = {
  serverId: "111111111",
  containers: [
    { kind: "project", id: "p1" },
    { kind: "org", id: "o1" },
  ],
};

describe("DefaultScopeRegistry", () => {
  it("resolves layout innermost-first and falls back outward when a provider returns null or has no layout", async () => {
    const reg = new DefaultScopeRegistry([
      {
        id: "p",
        kind: "project",
        provider: { kind: "project", resolveLayout: (c) => ({ dir: `/p/${c.id}` }) },
      },
      { id: "o", kind: "org", provider: { kind: "org", resolveLayout: () => null } },
    ]);
    expect(await reg.layout(S)).toEqual({ dir: "/p/p1" });
    expect(
      await reg.layout({ serverId: "111111111", containers: [{ kind: "unknown", id: "x" }] }),
    ).toBeNull();
  });

  it("rejects duplicate providers for the same kind", () => {
    expect(
      () =>
        new DefaultScopeRegistry([
          { id: "a", kind: "project", provider: { kind: "project" } },
          { id: "b", kind: "project", provider: { kind: "project" } },
        ]),
    ).toThrow(/project/);
  });
});
