/** What stays strong when something is chosen in the Runtime and One Task views of the map. */
import { describe, expect, it } from "vitest";
import { fixtureAtlas } from "../../docs/map/src/fixture";
import { splitAtlas } from "../../docs/map/src/chunks";
import { runtime } from "../src/lib/map/views/runtime";
import { task } from "../src/lib/map/views/task";
import type { ViewData } from "../src/lib/map/views/types";

const { index } = splitAtlas(fixtureAtlas);
const nodes = new Map(index.nodes.map((node) => [node.id, node]));
const near = (view: ViewData, id: string) => new Set(view.near!(id, nodes, index));

describe("the Runtime view", () => {
  it("shows the whole way of a plugin, from who asks to where it is kept", () => {
    const way = near(runtime, "runtime:install");
    for (const id of [
      "entrances/cli",
      "engine/server",
      "runtime:registry",
      "extensions/delivery/on-the-server",
    ])
      expect(way).toContain(id);
    expect(way).not.toContain("capabilities/model");
  });

  it("shows only who a box talks to itself", () => {
    expect(near(runtime, "capabilities/model")).toEqual(new Set(["capabilities/session"]));
  });
});

describe("the One Task view", () => {
  it("keeps the two who exchange a message", () => {
    const both = near(task, "task:ask-you");
    expect(both).toContain("task:you");
    expect(both).toContain("engine/server");
    expect(both).not.toContain("engine/core");
  });

  it("lights every message somebody sends or gets", () => {
    const theirs = near(task, "task:you");
    for (const id of ["task:send", "task:ask-you", "task:notice"]) expect(theirs).toContain(id);
    expect(theirs).not.toContain("task:request");
  });

  it("answers for a place without a box with the messages about it", () => {
    expect(near(task, "engine/task/approval")).toContain("task:ask-you");
    expect(near(task, "engine/task/approval")).not.toContain("task:compact");
  });
});
