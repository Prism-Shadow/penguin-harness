import { describe, expect, it } from "vitest";
import { ScopeModule } from "../src/module.js";
import type { ScopeProvider } from "../src/provider.js";

function setupWith(
  contributions: Record<
    string,
    Array<{ id: string; from?: string; data: Record<string, unknown>; code?: unknown }>
  >,
) {
  const mod = new ScopeModule();
  mod.setup({ contributions } as Parameters<ScopeModule["setup"]>[0]);
  return mod;
}

describe("ScopeModule", () => {
  it("wires provider contributions into ScopeRegistry and boots when empty", async () => {
    const empty = setupWith({});
    expect(
      await empty.registry.layout({
        serverId: "111111111",
        containers: [{ kind: "project", id: "a" }],
      }),
    ).toBeNull();

    const provider: ScopeProvider = {
      kind: "project",
      resolveLayout: (c) => ({ dir: `/d/${c.id}` }),
    };
    const mod = setupWith({
      providers: [{ id: "p", from: "proj", data: { kind: "project" }, code: provider }],
    });
    expect(
      await mod.registry.layout({
        serverId: "111111111",
        containers: [{ kind: "project", id: "a" }],
      }),
    ).toEqual({ dir: "/d/a" });
  });

  it("rejects mismatched provider kind", () => {
    expect(() =>
      setupWith({ providers: [{ id: "p", data: { kind: "project" }, code: { kind: "org" } }] }),
    ).toThrow(/kind/);
  });
});
