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
  it("wires provider and lifecycle contributions sorted by order and boots when empty", async () => {
    const empty = setupWith({});
    expect(empty.lifecycle.participants()).toEqual([]);

    const provider: ScopeProvider = {
      kind: "project",
      resolveLayout: (c) => ({ dir: `/d/${c.id}` }),
    };
    const mod = setupWith({
      providers: [{ id: "p", from: "proj", data: { kind: "project" }, code: provider }],
      lifecycle: [
        { id: "late", data: { label: "Late", order: 200 }, code: {} },
        { id: "early", data: { label: "Early", order: 10 }, code: {} },
      ],
    });
    expect(mod.lifecycle.participants().map((p) => p.id)).toEqual(["early", "late"]);
    expect(
      await mod.registry.layout({
        serverId: "111111111",
        containers: [{ kind: "project", id: "a" }],
      }),
    ).toEqual({ dir: "/d/a" });
  });

  it("rejects mismatched provider kind or missing label", () => {
    expect(() =>
      setupWith({ providers: [{ id: "p", data: { kind: "project" }, code: { kind: "org" } }] }),
    ).toThrow(/kind/);
    expect(() => setupWith({ lifecycle: [{ id: "l", data: {}, code: {} }] })).toThrow(/label/);
  });
});
