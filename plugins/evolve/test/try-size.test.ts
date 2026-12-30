import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SLOW, TASK, onStage, prop, stage } from "./play";
import { RUNS, sized, standard } from "./program";
import { criteria } from "./stage";

vi.setConfig(SLOW);
onStage();

/** A program of so many characters, or of so many on so many lines. */
type Size = number | [characters: number, lines: number];
const of = (kind: string, size: Size) => {
  const [characters, lines] = Array.isArray(size) ? size : [size];
  return sized(kind === "work" ? "yes" : "n < 10", characters!, lines);
};

interface Said {
  words: string;
  count?: object;
}
/**
 * A run whose Skill gives better results on the other task. Its programs there are so long, by
 * try: `without` the Skill and `with_` it.
 */
const run = (saying: Said | Said[], without: Size[], with_: Size[], other = "Keep it short.") => {
  const said = [saying].flat();
  const chat = stage.session();
  const left = { with: [...with_], work: [...without] };
  let onOther = false;
  const report = chat.evolve(
    `${TASK} ${said.map(({ words }) => words).join(", ")}.`,
    {
      ...RUNS,
      alone: false,
      act: ({ kind, dir, task }, cast) => {
        onOther = task > 0;
        if (kind !== "case") return;
        const value = {
          title: "A chair",
          task: `Another customer, number 1, sends back a chair. What do we refund? ${other}`,
          criteria: [{ ...standard.criteria[0]!, run: true }, ...criteria.slice(1)],
        };
        fs.writeFileSync(path.join(dir, "case.json"), JSON.stringify(value));
        cast.check(dir);
        return true;
      },
      files: (kind) => {
        const tries = onOther && (kind === "work" || kind === "with") ? left[kind] : [];
        return of(kind, tries.shift() ?? 400);
      },
    },
    { ...standard, wishes: said.filter(({ count }) => count) },
  );
  return { report, check: chat.current().check };
};
const page = () => stage.read("skills/small-calculators/SKILL.md");
const SHORT = { words: "Keep it short", count: { what: "lines" } };

const four = (size: Size) => [size, size, size, size];

describe("the programs of the tries with a Skill", () => {
  it.each([
    ["may be a quarter longer on average where the user asked for a short one", 600, "improved"],
    ["keep the version where they are longer than that", 601, "rolled_back"],
  ])("%s", (_, longest, outcome) => {
    const { report, check } = run(SHORT, four(400), [400, 400, 600, longest]);
    expect(check.size).toMatchObject({ without: four(400), with: [400, 400, 600, longest] });
    expect(prop(report, "outcome")).toBe(outcome);
  });

  it("are no shorter for having fewer lines", () => {
    const { report } = run(SHORT, four([400, 30]), four([520, 11]));
    expect(prop(report, "outcome")).toBe("rolled_back");
  });

  it("may have more lines when they have no more characters", () => {
    const { report } = run(SHORT, four([400, 10]), four([400, 30]));
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("are the reason the user hears, in one sentence, and he keeps the better result", () => {
    const { report, check } = run(SHORT, four(400), four(700));
    expect(check.to - check.from).toBeGreaterThanOrEqual(5);
    const agent = prop(report, "agent") as { from: number; to: number };
    expect(agent.to).toBe(agent.from);
    expect(report).toContain(
      `The Agent stays at version ${agent.from}: with what worked here, the programs for another task had 700 characters on average instead of 400, white space not counted, and you had asked: “Keep it short”. You keep the better result above.`,
    );
  });

  it("know how long they may be, from those without the Skill, and what matters more", () => {
    run(SHORT, four([900, 30]), four(900));
    // A quarter more than 900 makes 1,125; there are 30 characters to a line.
    expect(page()).toContain(
      "for a task of this size, 1100 characters are the most, white space not counted; that is roughly 40 ordinary lines.",
    );
    expect(page()).toContain("leaving out something it does need is worse");
  });

  it("are only counted where he asked for nothing of the kind", () => {
    const { report, check } = run({ words: "Thank you" }, four(400), four(1600));
    expect(prop(report, "outcome")).toBe("improved");
    expect(check.size).not.toHaveProperty("asked");
    expect(page()).not.toMatch(/are the most|set a limit/);
  });

  describe("under a limit in lines he set", () => {
    const TWENTY = { words: "At most 20 lines", count: { what: "lines", most: 20 } };
    const SAME = "At most 20 lines.";
    it("may go up to it, with as many characters as so many ordinary lines have", () => {
      const { report } = run(TWENTY, four([400, 10]), four([800, 20]), "It has 20 lines at most.");
      expect(prop(report, "outcome")).toBe("improved");
      expect(page()).toContain("The user set a limit: “At most 20 lines”.");
      expect(page()).toContain("It means ordinary lines, so about 800 characters in all");
    });
    it.each([
      ["a single one with a line more", [410, 21], "had 21 lines, and"],
      [
        "a single one with too much on its lines",
        [801, 20],
        "had 801 characters, white space not counted, where the limit leaves room for 800, and",
      ],
    ])("keep the version for %s", (_, longest, says) => {
      const three: Size[] = [400, 400, 400];
      const { report } = run(TWENTY, four([400, 10]), [...three, longest as Size], SAME);
      expect(prop(report, "outcome")).toBe("rolled_back");
      expect(report).toContain(`one of the programs for another task ${says} you had asked: “At`);
    });
    it("read the tighter one on the page where he set one in characters, too", () => {
      const both = [
        TWENTY,
        { words: "at most 700 characters", count: { what: "characters", most: 700 } },
      ];
      run(both, four([400, 10]), four(400));
      expect(page()).toContain("about 700 characters in all");
    });
    it("are held to the average where the other task does not set it, too", () => {
      const [without, other] = [four([400, 30]), "Up to 100 lines are fine."];
      const { report } = run(TWENTY, without, four([500, 30]), other);
      expect(prop(report, "outcome")).toBe("improved");
    });
  });
});
