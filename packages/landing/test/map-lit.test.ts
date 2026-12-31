/** What lights up together on the Harness Map: modules on one side, tree entries on the other. */
import { describe, expect, it } from "vitest";
import type { Legend, LegendEntry, Reach } from "../../docs/map/src/types";
import { linksOf, reachOf } from "../src/lib/map/lit";

const cli: Legend = {
  id: "cli",
  total: 60,
  entries: [
    { id: "agent", name: "agent", size: 40, children: [{ id: "agent ls", name: "ls", size: 10 }] },
    { id: "cost", name: "cost", size: 20 },
  ],
};
const none = { size: 0, entries: [] };
const reach: Record<string, Reach> = {
  "capabilities/agent": {
    files: none,
    data: none,
    cli: { size: 10, entries: ["agent ls"] },
    skills: none,
  },
  "capabilities/cost": {
    files: none,
    data: none,
    cli: { size: 20, entries: ["cost"] },
    skills: none,
  },
  engine: reachOf([cli], "agent"),
};
const links = linksOf([cli], reach);
const modules = (id: string) => [...(links.lit(id)?.modules ?? [])];

describe("what lights up", () => {
  it("shows a module's entries with what holds them, and its own share of each number", () => {
    const lit = links.lit("capabilities/agent")!;
    expect([...lit.entries]).toEqual(["agent ls", "agent"]);
    expect(lit.share).toEqual({ files: 0, data: 0, cli: 10, skills: 0 });
  });

  it("finds the modules an entry is for", () => {
    expect(modules("agent ls")).toEqual(["capabilities/agent"]);
    expect(modules("agent")).toEqual(["capabilities/agent", "engine"]);
    expect(modules("cost")).toEqual(["capabilities/cost"]);
  });

  it("takes an entry as a module of its own, with all of its size", () => {
    expect(links.lit("engine")?.share).toMatchObject({ cli: 40 });
  });

  it("lights all of a plugin: what holds it in every tree, what is inside it, and its modules", () => {
    const entry = (id: string, children: string[] = []): LegendEntry => ({
      id,
      name: id,
      size: 1,
      ...(children.length > 0 && { children: children.map((child) => entry(child)) }),
    });
    const trees: Legend[] = [
      { id: "files", total: 1, entries: [entry("plugins", ["plugins/cost", "plugins/other"])] },
      { id: "skills", total: 1, entries: [entry("plugins/cost", ["skills/cost"])] },
      cli,
    ];
    const lit = linksOf(trees, reach, { "official/cost": ["plugins/cost", "cost"] }).lit(
      "official/cost",
    )!;
    expect([...lit.entries].sort()).toEqual(["cost", "plugins", "plugins/cost", "skills/cost"]);
    expect([...lit.modules]).toEqual(["capabilities/cost"]);
  });

  it("lights nothing for something it does not know", () => {
    expect(links.lit("libraries/session")).toBeNull();
  });
});
