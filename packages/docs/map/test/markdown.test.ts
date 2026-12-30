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
    expect(english).toContain("- **penguin-harness-apps** (134,740 lines)");
    expect(english).toContain("- `./` 27");
    expect(english).toMatch(/^ {2}- `session\/` 422/m);
    expect(english).toMatch(/^- `penguin agent` 3,982 .*create 1,060/m);
    expect(english).toMatch(/^ {2}- `penguin-plugin` 74,876/m);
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

  it("gives a scenario with its prompt, its numbers and what is missing", () => {
    const robots = english.slice(english.indexOf("### Multimodal robots"));
    const own = robots.slice(0, robots.indexOf("\n### ", 1));
    expect(own).toContain("Passes: World → Chat → Multimodal");
    expect(own).toContain("Now: 3 of 3 runs passed every check, $0.12 and 95 seconds a run");
    expect(own).toContain("Before: 2 of 3 runs");
    expect(own).toContain("Not possible yet: Some apps take no voice messages");
    expect(own).toContain("\n> Look at the picture I sent");
    expect(english).toContain("Now: not measured");
  });
});
