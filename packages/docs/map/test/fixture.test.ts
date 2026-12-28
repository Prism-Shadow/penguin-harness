import { describe, expect, it } from "vitest";
import { regionOf, splitAtlas } from "../src/chunks";
import { fixtureAtlas } from "../src/fixture";
import { REGION_IDS } from "../src/types";
import type { NodeSummary } from "../src/types";

describe("splitting an atlas for the page", () => {
  const { world, index, regions } = splitAtlas(fixtureAtlas);

  it("puts every region and every capability by name on the first screen", () => {
    const kinds = (kind: string) => world.nodes.filter((node) => node.kind === kind);
    expect(kinds("region").map((node) => node.id)).toEqual([...REGION_IDS]);
    expect(kinds("capability")).toHaveLength(
      fixtureAtlas.nodes.filter((node) => node.kind === "capability").length,
    );
  });

  it("leaves the deeper levels to the chunks that follow", () => {
    const deeper = (nodes: readonly NodeSummary[]) => nodes.filter((node) => node.weight > 1);
    expect(deeper(world.nodes)).toEqual([]);
    expect(deeper(index.nodes)).not.toHaveLength(0);
  });

  it("keeps the detail texts out of the first screen", () => {
    const details = ["more", "caution", "begin", "code"];
    expect(world.nodes.filter((node) => details.some((name) => name in node))).toEqual([]);
    expect(regions.capabilities.find(({ id }) => id === "capabilities/chat")).toMatchObject({
      caution: expect.anything(),
      begin: [expect.anything(), expect.anything()],
    });
  });

  it("has the three guides of a component on the first screen, the other documents later", () => {
    const id = "capabilities/chat";
    expect(Object.keys(world.footprints[id]!.guides)).toEqual(["person", "agent", "developer"]);
    expect(world.footprints[id]).not.toHaveProperty("documents");
    expect(index.documents[id]!.person[0]).toHaveProperty("title");
  });

  it("finds every place in full in the chunk its own address names", () => {
    for (const { id } of index.nodes) {
      const region = regions[regionOf(id) as keyof typeof regions];
      expect(region.map((node) => node.id)).toContain(id);
    }
  });
});
