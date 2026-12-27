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
    const nothing = {
      id: null,
      at: null,
      tree: null,
      mark: null,
      run: null,
      modules: null,
    };
    for (const address of [
      nothing,
      { ...nothing, at: "runs:approval" },
      { ...nothing, id: "libraries/session" },
      { ...nothing, tree: "code" as const },
      { ...nothing, tree: "cli" as const, mark: "session" },
      { ...nothing, run: "chat" as const },
      { ...nothing, modules: "plug-in" as const, mark: "HttpModule.routes" },
      { ...nothing, modules: "update" as const },
    ])
      expect(read(writeAddress(address))).toEqual(address);
  });

  it("keeps to the place when an old link also names a view", () => {
    expect(read("/map/libraries/session/?view=code&at=x")).toMatchObject({
      id: "libraries/session",
      at: null,
    });
  });

  it("names no tree or route that is not there, and marks nothing without a view", () => {
    expect(read("/map/?run=moon").run).toBeNull();
    expect(read("/map/?tree=moon&mark=chat")).toMatchObject({ tree: null, mark: null });
    expect(read("/map/?modules=moon&mark=goal")).toMatchObject({ modules: null, mark: null });
    expect(read("/map/libraries/session/?tree=cli&mark=chat")).toMatchObject({
      id: "libraries/session",
      tree: null,
      mark: null,
    });
  });

  it("leads the two routes that are gone to those that tell the same now", () => {
    expect(read("/map/?run=remote").run).toBe("page");
    expect(read("/map/?run=chat-remote").run).toBe("chat");
  });

  it("leads what named a repository in part 3 to the repository", () => {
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
