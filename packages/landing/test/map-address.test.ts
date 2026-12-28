/** What the Harness Map's addresses and connections say, checked on the fixture atlas. */
import { describe, expect, it } from "vitest";
import { fixtureAtlas } from "../../docs/map/src/fixture";
import { splitAtlas } from "../../docs/map/src/chunks";
import { readAddress, writeAddress } from "../src/lib/map/address";
import { threadOf } from "../src/lib/map/thread";

const { index } = splitAtlas(fixtureAtlas);
const nodes = new Map(index.nodes.map((node) => [node.id, node]));

const read = (href: string) => {
  const { pathname, search } = new URL(href, "https://example.com");
  return readAddress(pathname, search);
};

describe("an address", () => {
  it("brings back what it was written from", () => {
    const nothing = { id: null, at: null, tree: null, mark: null, view: null };
    for (const address of [
      nothing,
      { ...nothing, at: "release:ci" },
      { ...nothing, id: "libraries/session" },
      { ...nothing, tree: "code" as const },
      { ...nothing, tree: "cli" as const, mark: "session" },
      { ...nothing, tree: "defaults" as const },
      { ...nothing, view: "architecture" as const },
    ])
      expect(read(writeAddress(address))).toEqual(address);
  });

  it("keeps to the place when an old link also names a view", () => {
    expect(read("/map/libraries/session/?view=code&at=x")).toMatchObject({
      id: "libraries/session",
      at: null,
    });
  });

  it("names no list that is not there, and marks nothing without a tree", () => {
    expect(read("/map/?tree=moon&mark=chat")).toEqual(read("/map/"));
    expect(read("/map/?tree=versions&mark=chat")).toEqual(read("/map/?tree=versions"));
    expect(read("/map/libraries/session/?tree=cli&mark=chat")).toEqual(
      read("/map/libraries/session/"),
    );
  });

  it("shows the picture that holds a repository or a component marked in the code", () => {
    expect(read("/map/repositories/penguin-harness-apps/").view).toBe("repositories");
    expect(read("/map/?mark=chat").view).toBe("architecture");
    expect(read("/map/?tree=cli&mark=chat").view).toBeNull();
    expect(read("/map/?view=moon")).toEqual(read("/map/"));
  });

  it("shows the page's top for the parts that are gone", () => {
    expect(read("/map/?run=chat")).toEqual(read("/map/"));
    expect(read("/map/?modules=update&mark=wait")).toEqual(read("/map/"));
  });

  it("leads what named a repository among the lists to the repository", () => {
    expect(read("/map/?tree=repositories&mark=penguin-harness-apps")).toEqual(
      read("/map/repositories/penguin-harness-apps/"),
    );
    expect(read("/map/?tree=repositories")).toEqual(read("/map/repositories/"));
  });

  it("still leads to the place where an example stood, now that there are none", () => {
    expect(read("/map/capabilities/chat/?example=a&step=2")).toEqual(
      read("/map/capabilities/chat/"),
    );
  });

  it("is the same with and without the last slash", () => {
    expect(read("/map/capabilities/chat")).toEqual(read("/map/capabilities/chat/"));
    expect(read("/map")).toEqual(read("/map/"));
  });
});

describe("what a capability is connected with", () => {
  it("is its ways in, its libraries, what those rest on in the engine, and its plugins", () => {
    expect([...threadOf("capabilities/chat", nodes, index.edges)].sort()).toEqual([
      "engine/core",
      "entrances/desktop",
      "entrances/web",
      "extensions/plugins/goal",
      "libraries/session",
    ]);
  });

  it("is nothing for an area, which holds its places rather than touching them", () => {
    expect([...threadOf("capabilities", nodes, index.edges)]).toEqual([]);
  });
});
