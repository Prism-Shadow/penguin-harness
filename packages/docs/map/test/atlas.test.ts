import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { buildAtlas, loadContent, ownerOf } from "../src/atlas";
import type { AtlasResult } from "../src/atlas";
import { splitAtlas } from "../src/chunks";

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

  it("keeps the first screen small", () => {
    const { world } = splitAtlas(map.atlas);
    expect(JSON.stringify(world).length).toBeLessThan(40_000);
  });
});
