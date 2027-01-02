import { describe, expect, it } from "vitest";
import { fixtureAtlas } from "../src/fixture";
import { mapMarkdown } from "../src/markdown";
import type { Atlas } from "../src/types";

const english = mapMarkdown(fixtureAtlas, "en");
/** The lines of a component, up to the next one. */
const componentIn = (text: string, name: string) => {
  const from = text.slice(text.indexOf(`\n- **${name}**`) + 1);
  return from.slice(0, from.search(/\n(?!  )/));
};
const chatIn = (atlas: Partial<Atlas>) =>
  mapMarkdown({ ...fixtureAtlas, ...atlas }, "en")
    .split("\n")
    .find((line) => line.startsWith("| Chat |"));

describe("the map as text for an Agent that explains these repositories", () => {
  it.each(["zh", "en"] as const)(
    "has every repository, component and scenario, in %s",
    (locale) => {
      const lines = mapMarkdown(fixtureAtlas, locale).split("\n");
      for (const { title, kind } of fixtureAtlas.nodes) {
        if (!["repository", "capability", "scenario"].includes(kind)) continue;
        const name = title[locale];
        const starts = kind === "scenario" ? `### ${name}` : `- **${name}**`;
        expect(lines.filter((line) => line.startsWith(starts))).toHaveLength(1);
      }
    },
  );

  it("gives the numbers of the four trees, down to what is inside a folder", () => {
    expect(english).toContain("- `./` 2,241");
    expect(english).toMatch(/^ {2}- `session\/` 35,026/m);
    expect(english).toMatch(/^- `penguin agent` 903 .*create 228/m);
    expect(english).toMatch(/^ {2}- `penguin-plugin` 18,071/m);
    expect(english).toContain("Tokens are counted with o200k_base");
  });

  it("gives the principles for every change in full, and of the others their line", () => {
    const lines = english.split("\n");
    expect(lines).toContain(
      "- **Files are the truth**: What shapes a run is in files you can read. When torn, write it into the file.",
    );
    expect(lines).toContain("- **Record a fact once**: What is written down is not stored again.");
  });

  it("says of a component its rule and where its code is", () => {
    const files = componentIn(english, "File Browser");
    expect(files).toContain("Principle: A save never overwrites");
    expect(files).toContain("Code (8,300 lines): `library/workspace/src/web/files`");
    expect(componentIn(english, "Multimodal")).toContain("Also in: model-message-stream-protocol");
  });

  it("names the document of each reader, and says so when there is none", () => {
    expect(chatIn({})).toContain(
      "| Chat | [Chat](https://penguin.ooo/docs/chat/) | `plugins/agent-development/skills/penguin-orchestration/reference/chat.md` | `.agents/skills/penguin-harness-dev/reference/components/chat.md` |",
    );
    const { checklist } = fixtureAtlas;
    const without = { ...checklist["capabilities/chat"]!, person: null };
    expect(chatIn({ checklist: { ...checklist, "capabilities/chat": without } })).toMatch(
      /^\| Chat \| none \|/,
    );
  });

  it("names the scenarios that pass through a component, or where its tests are named", () => {
    expect(chatIn({})!.split(" | ").at(-1)).toContain("Multimodal robots");
    const unwalked = fixtureAtlas.nodes.map((node) =>
      node.walk ? { ...node, walk: { ...node.walk, route: [] } } : node,
    );
    expect(chatIn({ nodes: unwalked })!.split(" | ").at(-1)).toBe(
      "none, run the tests that file names |",
    );
  });

  it("gives a scenario with its prompt and its numbers in every version", () => {
    const robots = english.slice(english.indexOf("### Multimodal robots"));
    const own = robots.slice(0, robots.indexOf("\n### ", 1));
    expect(own).toContain("Passes: World → Chat → Multimodal");
    expect(own).toContain("0.2.22 78% of the steps worked, $0.19, 140 seconds");
    expect(own).toContain("next 100% of the steps worked, $0.12, 95 seconds");
    expect(own).toContain("\n> 1. Open the App Center");
    expect(english).toContain("Numbers by version: not measured");
  });

  it("says of every official plugin where it takes effect", () => {
    const own = english.slice(english.indexOf("## Official plugins"));
    const lines = own.split("\n").filter((line) => line.startsWith("- "));
    for (const [group, start] of [
      ["default-agent", "- **Default Agent**"],
      ["system-agent", "- **System Agent**"],
      ["on-demand", "- **On demand**"],
    ] as const) {
      const line = lines.find((item) => item.startsWith(start))!;
      for (const { title } of fixtureAtlas.shipped[group]) expect(line).toContain(title.en);
    }
  });

  it("says what to put in which repository, and how they hang together", () => {
    expect(english).toContain("  - Put here: Self-Evolution Workbench, Methods");
    expect(english).toContain("model-message-stream-protocol → penguin-harness (calls the models)");
  });

  it("lists the data folder down to its files, with what fills only with use", () => {
    expect(english).toMatch(/\n {4}- `agent_state\/` 415 KB/);
    expect(english).toMatch(/\n {6}- `schedule\/` 0/);
  });
});
