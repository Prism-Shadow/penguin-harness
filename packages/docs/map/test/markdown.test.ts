import { describe, expect, it } from "vitest";
import { fixtureAtlas } from "../src/fixture";
import { mapMarkdown } from "../src/markdown";

describe("the map as text for an Agent", () => {
  it.each(["zh", "en"] as const)("holds every place once, in %s", (locale) => {
    const lines = mapMarkdown(fixtureAtlas, locale).split("\n");
    for (const { title, parent, kind } of fixtureAtlas.nodes) {
      const name = title[locale];
      const start =
        parent === null
          ? [`## ${name}`]
          : [`### ${name}`, `- **${name}**`].slice(+(kind !== "group"));
      expect(
        lines.some((line) => start.some((one) => line.trimStart().startsWith(one))),
        name,
      ).toBe(true);
    }
  });

  it("says of a feature how it is used and which files and commands it is made of", () => {
    const text = mapMarkdown(fixtureAtlas, "en");
    const chat = text.slice(text.indexOf("- **Chat**"));
    const own = chat.slice(0, chat.indexOf("\n- **", 1));
    expect(own).toContain("`library/session/src/web/chat`");
    expect(own).toContain("`penguin chat`");
    expect(own).toContain("Sidebar → New chat");
    expect(own).toContain("Read before changing it: `.agents/skills/penguin-harness-dev/");
  });

  it("marks what does not exist yet", () => {
    const planned = fixtureAtlas.nodes.filter(({ status }) => status === "planned");
    expect(planned).not.toHaveLength(0);
    const text = mapMarkdown(fixtureAtlas, "en");
    for (const { title } of planned) expect(text).toContain(`**${title.en}** (planned)`);
  });

  it("says how far a scenario works, and what is missing", () => {
    const text = mapMarkdown(fixtureAtlas, "en");
    expect(text).toContain("The way through: Send a picture → Hear the answer (missing: Some apps");
  });
});
