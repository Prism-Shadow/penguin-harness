import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { checkFloe, formatIssues } from "@prismshadow/floe";
import { validateSkillDir } from "@prismshadow/skills";
import { describe, expect, it } from "vitest";

const skills = path.join(import.meta.dirname, "../skills");

describe("every shipped SKILL.md parses", () => {
  for (const name of readdirSync(skills)) {
    it(name, async () => {
      expect(await validateSkillDir(path.join(skills, name))).toEqual([]);
    });
  }
});

describe("the guide", () => {
  it("teaches replies that draw without a problem", () => {
    const guide = readFileSync(path.join(skills, "floe/SKILL.md"), "utf8");
    const examples = [...guide.matchAll(/^```\n([\s\S]*?)^```$/gm)].map(([, example]) => example!);
    expect(examples.length).toBeGreaterThan(0);
    for (const example of examples) {
      const { blocks, issues } = checkFloe(example);
      expect(blocks.length).toBeGreaterThan(0);
      expect(formatIssues(issues)).toBe("");
    }
  });
});
