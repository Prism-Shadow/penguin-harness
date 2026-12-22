/** Addresses on the Harness Map, and finding a place by name. */
import { describe, expect, it } from "vitest";
import { fixtureAtlas } from "../../docs/map/src/fixture";
import { splitAtlas } from "../../docs/map/src/chunks";
import { readAddress, writeAddress } from "../src/lib/map/address";
import { findPlaces, matchRanges } from "../src/lib/map/search";

const nodes = new Map(splitAtlas(fixtureAtlas).index.nodes.map((node) => [node.id, node]));
const read = (href: string) => {
  const url = new URL(href, "https://example.com");
  return readAddress(url.pathname, url.search);
};

describe("an address on the map", () => {
  it("reads back as what it was written from", () => {
    const id = "capabilities/chat";
    for (const address of [
      { id: null, inside: false, example: null, step: 0 },
      { id, inside: false, example: null, step: 0 },
      { id, inside: true, example: null, step: 0 },
      { id, inside: false, example: "app-from-a-sentence", step: 3 },
    ])
      expect(read(writeAddress(address))).toEqual(address);
  });

  it("starts an example at its first step when the step makes no sense", () => {
    for (const step of ["", "&step=0", "&step=-2", "&step=x"])
      expect(read(`/map/capabilities/chat/?example=a${step}`).step).toBe(1);
  });

  it("is the same with and without the last slash", () => {
    expect(read("/map/capabilities/chat")).toEqual(read("/map/capabilities/chat/"));
    expect(read("/map")).toEqual(read("/map/"));
  });
});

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
