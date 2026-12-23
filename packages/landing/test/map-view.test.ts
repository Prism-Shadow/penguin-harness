/** What the Harness Map's addresses, connections and views say, checked on the fixture atlas. */
import { describe, expect, it } from "vitest";
import { fixtureAtlas } from "../../docs/map/src/fixture";
import { splitAtlas } from "../../docs/map/src/chunks";
import { readAddress, writeAddress } from "../src/lib/map/address";
import { standIn, threadOf } from "../src/lib/map/thread";
import { homeOf } from "../src/lib/map/views/home";

const { index } = splitAtlas(fixtureAtlas);
const nodes = new Map(index.nodes.map((node) => [node.id, node]));

const read = (href: string) => {
  const { pathname, search } = new URL(href, "https://example.com");
  return readAddress(pathname, search);
};

describe("an address", () => {
  it("brings back what it was written from", () => {
    const nothing = { id: null, view: null, at: null, example: null, step: 0 };
    for (const address of [
      nothing,
      { ...nothing, view: "code" as const },
      { ...nothing, view: "task" as const, at: "approval" },
      { ...nothing, id: "libraries/session" },
      { ...nothing, id: "libraries/session", view: "architecture" as const },
      { ...nothing, id: "capabilities/chat", example: "first-chat", step: 2 },
    ])
      expect(read(writeAddress(address))).toEqual(address);
  });

  it("opens the first view when it names one that does not exist", () => {
    expect(read("/map/?view=size&at=x")).toMatchObject({ view: null, at: null });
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

describe("the home of a place", () => {
  it("is the view that answers for its area, and a closer one for some of what lies in it", () => {
    expect(homeOf({ id: "libraries" })).toBe("code");
    expect(homeOf({ id: "libraries/session" })).toBe("code");
    expect(homeOf({ id: "engine" })).toBe("architecture");
    expect(homeOf({ id: "engine/core" })).toBe("code");
    expect(homeOf({ id: "entrances/cli" })).toBe("architecture");
    expect(homeOf({ id: "entrances/cli/run" })).toBe("code");
    expect(homeOf({ id: "rules/release/tag" })).toBe("release");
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

  it("shows on the nearest box a view draws", () => {
    const drawn = new Set(["extensions/plugins", "capabilities/chat"]);
    expect(standIn(nodes, drawn, "extensions/plugins/goal")).toBe("extensions/plugins");
    expect(standIn(nodes, drawn, "capabilities/chat")).toBe("capabilities/chat");
    expect(standIn(nodes, drawn, "libraries/session")).toBeNull();
  });
});
