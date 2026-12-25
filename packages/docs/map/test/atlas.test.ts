import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { buildAtlas, loadContent, ownerOf } from "../src/atlas";
import type { AtlasResult } from "../src/atlas";
import { splitAtlas } from "../src/chunks";
import { walk } from "../src/trees";
import type { TreeEntry } from "../src/types";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../../..");

/**
 * The growth check: it fails when the repository gains something nobody has put on the map, when
 * the map points at something that is gone, and when a count passes its limit. Each line of the
 * failure says what to do about it.
 */
describe("the Harness Map of this repository", () => {
  let map: AtlasResult;
  beforeAll(async () => {
    map = buildAtlas(REPO, await loadContent(path.join(HERE, "../content")));
  }, 120_000);

  it("points only at things that exist", () => {
    expect(map.errors).toEqual([]);
  });

  it("places every library, package, plugin, command and titled page, within the limits", () => {
    expect(map.omissions).toEqual([]);
  });

  it("leads from a source file back to a place", () => {
    const id = ownerOf(map.owners, "library/session/src/index.ts");
    expect(map.atlas.nodes.map((node) => node.id)).toContain(id);
  });

  it("wires capabilities to entries of the trees, once on each branch", () => {
    const { nodes, trees, wires } = map.atlas;
    const capabilities = nodes.filter((node) => node.kind === "capability").map((node) => node.id);
    const visit = (entries: readonly TreeEntry[], above: readonly string[]): void => {
      for (const entry of entries) {
        const own = wires.filter((wire) => wire.entry === entry.id).map((wire) => wire.feature);
        expect(own.filter((feature) => above.includes(feature) || entry.base)).toEqual([]);
        visit(entry.children ?? [], [...above, ...own]);
      }
    };
    for (const tree of trees) visit(tree.entries, []);
    const entries = trees.flatMap((tree) => [...walk(tree.entries)].map((entry) => entry.id));
    expect(new Set(entries).size).toBe(entries.length);
    expect(wires.filter(({ entry }) => !entries.includes(entry))).toEqual([]);
    expect(wires.filter(({ feature }) => !capabilities.includes(feature))).toEqual([]);
  });

  it("divides every line of source among the capabilities and what they share", () => {
    const { footprints, lines, nodes } = map.atlas;
    const sum = (numbers: number[]) => numbers.reduce((all, number) => all + number, 0);
    const owned = Object.values(footprints).map((footprint) => footprint.lines);
    expect(sum(owned) + lines.shared).toBe(lines.all);
    expect(lines.all).toBe(sum(nodes.map((node) => node.size ?? 0)));
  });

  it("keeps the first screen small", () => {
    const { world } = splitAtlas(map.atlas);
    expect(gzipSync(JSON.stringify(world)).length).toBeLessThan(30_000);
  });
});
