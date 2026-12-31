import { describe, expect, it } from "vitest";
import { worldOf } from "../src/world";
import { fixtureAtlas } from "../src/fixture";
import { REGION_IDS } from "../src/types";
import type { LegendEntry } from "../src/types";

describe("what the page is drawn from", () => {
  const world = worldOf(fixtureAtlas);

  it("has every region and every capability by name", () => {
    const kinds = (kind: string) => world.nodes.filter((node) => node.kind === kind);
    expect(kinds("region").map((node) => node.id)).toEqual([...REGION_IDS]);
    expect(kinds("capability")).toHaveLength(
      fixtureAtlas.nodes.filter((node) => node.kind === "capability").length,
    );
  });

  it("leaves out the deeper levels and the detail texts", () => {
    const details = ["more", "caution", "begin", "code"];
    const extra = world.nodes.filter(
      (node) => node.weight > 1 || details.some((name) => name in node),
    );
    expect(extra).toEqual([]);
  });

  it("has the rule and the checklist of a component, not its footprint", () => {
    const id = "capabilities/chat";
    expect(Object.keys(world.footprints[id]!)).toEqual(["principle"]);
    expect(Object.keys(world.checklist[id]!)).toEqual(["person", "agent", "developer"]);
  });

  it("lights only entries that the trees show", () => {
    const shown = (entries: readonly LegendEntry[]): string[] =>
      entries.flatMap(({ id, children = [] }) => [id, ...shown(children)]);
    for (const { id, entries } of world.legends)
      for (const reach of Object.values(world.reach))
        expect(shown(entries)).toEqual(expect.arrayContaining(reach[id].entries));
  });
});
