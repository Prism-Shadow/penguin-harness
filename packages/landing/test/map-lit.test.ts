/** What lights up together on the Harness Map: components on one side, tree entries on the other. */
import { describe, expect, it } from "vitest";
import type { Legend, Reach } from "../../docs/map/src/types";
import { linksOf } from "../src/lib/map/lit";

const cli: Legend = {
  id: "cli",
  total: 60,
  entries: [
    { id: "agent", name: "agent", size: 40, children: [{ id: "agent ls", name: "ls", size: 10 }] },
    { id: "cost", name: "cost", size: 20 },
  ],
};
const none = { size: 0, entries: [] };
const reach: Record<string, Reach> = {
  "capabilities/agent": {
    repositories: none,
    files: none,
    cli: { size: 10, entries: ["agent ls"] },
    skills: none,
  },
  "capabilities/cost": {
    repositories: none,
    files: none,
    cli: { size: 20, entries: ["cost"] },
    skills: none,
  },
};
const links = linksOf([cli], reach, new Map([["scenarios/a", ["capabilities/cost"]]]));
const cities = (id: string) => [...(links.lit(id)?.cities ?? [])];

describe("what lights up", () => {
  it("shows a component's entries and its own share of each number", () => {
    const lit = links.lit("capabilities/agent")!;
    expect([...lit.entries]).toEqual(["agent ls"]);
    expect(lit.share).toEqual({ repositories: 0, files: 0, cli: 10, skills: 0 });
  });

  it("finds an entry's components from the entry itself and from what holds it", () => {
    expect(cities("agent ls")).toEqual(["capabilities/agent"]);
    expect(cities("agent")).toEqual(["capabilities/agent"]);
    expect(cities("cost")).toEqual(["capabilities/cost"]);
  });

  it("shows a scenario as its way through the components", () => {
    expect(links.lit("scenarios/a")).toMatchObject({ route: ["capabilities/cost"] });
  });

  it("lights nothing for something it does not know", () => {
    expect(links.lit("libraries/session")).toBeNull();
  });
});
