/** Finding a place on the Harness Map by name. */
import { describe, expect, it } from "vitest";
import { fixtureAtlas } from "../../docs/map/src/fixture";
import { splitAtlas } from "../../docs/map/src/chunks";
import { findPlaces, matchRanges } from "../src/lib/map/search";

const nodes = new Map(splitAtlas(fixtureAtlas).index.nodes.map((node) => [node.id, node]));
describe("finding a place", () => {
  const first = (query: string) => findPlaces(nodes, query)[0]?.id;

  it("finds it by its name in either language, or by the start of it", () => {
    for (const id of ["capabilities/chat", "libraries/session", "capabilities"]) {
      const { title } = nodes.get(id)!;
      expect(findPlaces(nodes, title.en).map((found) => found.id)).toContain(id);
      expect(findPlaces(nodes, title.zh).map((found) => found.id)).toContain(id);
    }
    expect(first("chat")).toBe("capabilities/chat");
    expect(first("CHA")).toBe("capabilities/chat");
  });

  it("needs every word to match, and finds nothing for none", () => {
    expect(findPlaces(nodes, "chat zzzz")).toEqual([]);
    expect(findPlaces(nodes, "   ")).toEqual([]);
  });

  it("marks what matched, once where two words overlap", () => {
    expect(matchRanges("Session settings", "se sess")).toEqual([
      { start: 0, end: 4 },
      { start: 8, end: 10 },
    ]);
  });
});
