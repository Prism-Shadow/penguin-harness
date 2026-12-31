import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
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

// One file that isn't text and the server refuses the whole plugin when it starts.
it("the Skills hold text files only", () => {
  const files = readdirSync(skills, { recursive: true, encoding: "utf8" })
    .map((file) => path.join(skills, file))
    .filter((file) => statSync(file).isFile());
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (const file of files) {
    const bytes = readFileSync(file);
    expect(bytes.includes(0), file).toBe(false);
    expect(() => decoder.decode(bytes), file).not.toThrow();
  }
});
