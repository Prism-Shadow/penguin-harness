import path from "node:path";
import { validateSkillDir } from "@prismshadow/skills";
import { describe, expect, it } from "vitest";

describe("the shipped Skills", () => {
  it.each(["multimodal-tools", "deep-research"])(
    "%s parses as a Skill an Agent can install",
    async (skill) => {
      expect(await validateSkillDir(path.join(import.meta.dirname, "../skills", skill))).toEqual(
        [],
      );
    },
  );
});
