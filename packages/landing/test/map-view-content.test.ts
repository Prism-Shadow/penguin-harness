/** What the Code, Ecosystem, Release and Conventions views draw when the product grows. */
import { describe, expect, it } from "vitest";
import type { NodeSummary } from "../../docs/map/src/types";
import { commandGroups, moduleFrames, relationsOf } from "../src/lib/map/views/code";
import { whereToChange } from "../src/lib/map/views/conventions";
import { ecosystem, landscape } from "../src/lib/map/views/ecosystem";
import { RUNS, release } from "../src/lib/map/views/release";

const text = (word: string) => ({ zh: word, en: word });
const place = (id: string, more: Partial<NodeSummary>) =>
  ({
    id,
    title: text(id.slice(id.lastIndexOf("/") + 1)),
    line: text("A sentence."),
    weight: 1,
    status: "shipped",
    ...more,
  }) as NodeSummary;
const atlasOf = (...nodes: NodeSummary[]) => new Map(nodes.map((node) => [node.id, node]));
const library = (name: string, layer: number) =>
  place(`libraries/${name}`, { kind: "library", layer });

describe("the frames of the modules", () => {
  const frameOf = (nodes: ReturnType<typeof atlasOf>, id: string) =>
    moduleFrames(nodes).filter(({ modules }) => modules.some((one) => one.id === id));

  it("hold every library once, those that join others above those that others rest on", () => {
    const libraries = Array.from({ length: 11 }, (_, layer) => library(`at-${layer}`, layer));
    const nodes = atlasOf(...libraries);
    for (const { id } of libraries) expect(frameOf(nodes, id)).toHaveLength(1);
    const order = moduleFrames(nodes).flatMap(({ modules }) => modules.map((one) => one.layer));
    expect(order).toEqual([...order].sort((a, b) => b! - a!));
  });

  it("take in a package nobody has named", () => {
    const nodes = atlasOf(place("engine/newcomer", { kind: "package" }));
    expect(frameOf(nodes, "engine/newcomer")).toHaveLength(1);
  });
});

describe("the commands", () => {
  it("are all listed, one that no group knows in the last group", () => {
    const nodes = atlasOf(
      place("entrances/cli/newcomer", { kind: "command" }),
      place("entrances/cli/run", { kind: "command" }),
    );
    const groups = commandGroups(nodes);
    expect(groups.at(-1)!.commands.map(({ id }) => id)).toEqual(["entrances/cli/newcomer"]);
    expect(groups.flatMap(({ commands }) => commands)).toHaveLength(nodes.size);
  });
});

describe("a chosen module", () => {
  it("shows what it uses and what uses it, one step each way", () => {
    const nodes = atlasOf(library("top", 2), library("middle", 1), library("low", 0));
    const edges = [
      { from: "libraries/top", to: "libraries/middle", kind: "uses" as const },
      { from: "libraries/middle", to: "libraries/low", kind: "uses" as const },
    ];
    const { uses, usedBy } = relationsOf("libraries/middle", nodes, {
      nodes: [...nodes.values()],
      edges,
      journeys: [],
    });
    expect([...uses]).toEqual(["libraries/low"]);
    expect([...usedBy]).toEqual(["libraries/top"]);
  });
});

describe("the landscape", () => {
  it("has a tile for a plugin and a repository nobody has sorted, and none for one that is gone", () => {
    const nodes = atlasOf(
      place("extensions/plugins/newcomer", { kind: "plugin" }),
      place("repositories/newcomer", { kind: "repository" }),
    );
    const tiles = landscape(nodes)
      .flatMap(({ categories }) => categories.flatMap(({ holds }) => holds))
      .filter((id) => !id.startsWith("ecosystem:"));
    expect(tiles.sort()).toEqual([...nodes.keys()].sort());
  });
});

describe("the run graph", () => {
  const jobsOf = (run: (typeof RUNS)[number]) => run.cards.flatMap(({ jobs }) => jobs);

  it("draws every line from left to right, between jobs of the same run", () => {
    for (const run of RUNS) {
      const columnOf = (id: string) => run.cards.find(({ jobs }) => jobs.includes(id))?.column;
      for (const [from, to] of run.needs) expect(columnOf(from)!).toBeLessThan(columnOf(to)!);
    }
  });

  it("keeps what is planned apart from what a release does today", () => {
    const isPlanned = (id: string) =>
      release.items?.[id.replace(/^release:/, "")]?.planned === true;
    for (const run of RUNS)
      for (const id of jobsOf(run)) expect([id, isPlanned(id)]).toEqual([id, run.planned === true]);
  });

  it("keeps strong what a chosen job waits for and what waits for it", () => {
    const strong = release.near!("rules/release/page", atlasOf(), null);
    expect(strong).toContain("rules/release/desktop");
    expect(strong).toContain("rules/release/mirror");
    expect(strong).not.toContain("rules/release/tag");
  });
});

describe("where to change a default", () => {
  it("is what its text says, in the reader's language, and nothing when it says nothing", () => {
    const more = {
      zh: "对你意味着什么：会花钱。\n\n在哪里改：设置页。",
      en: "What it means: it costs.\n\nWhere to change it: the settings page.",
    };
    const rule = { ...place("rules/defaults/spend", {}), more };
    expect(whereToChange(rule as never, "zh")).toBe("设置页。");
    expect(whereToChange(rule as never, "en")).toBe("The settings page.");
    expect(whereToChange({ ...rule, more: text("Nothing.") } as never, "en")).toBeFalsy();
  });
});

describe("a plugin of this repository", () => {
  it("is connected with the repository it lives in", () => {
    const id = "extensions/plugins/goal";
    const nodes = atlasOf(
      place(id, { kind: "plugin", source: "plugins/goal" }),
      place("repositories/penguin-harness", { kind: "repository" }),
    );
    expect(ecosystem.near!(id, nodes, null)).toContain("repositories/penguin-harness");
  });
});
