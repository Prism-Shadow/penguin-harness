import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SLOW, TASK, onStage, prop, stage } from "./play";
import { RUNS, program, standard } from "./program";
import { criteria } from "./stage";

vi.setConfig(SLOW);
onStage();

/** The program by itself has eight lines. */
const EIGHT = 8;
const source = (kind: string, lines: number) =>
  program(kind === "work" ? "yes" : "n < 10")["calc.awk"] + "# more\n".repeat(lines - EIGHT);

interface Said {
  words: string;
  count?: object;
}
/**
 * A run whose Skill gives better results on the other task. Its programs there have so many lines, by
 * try: `without` the Skill and `with_` it.
 */
const run = (said: Said, without: number[], with_: number[], other = "Keep it short.") => {
  const chat = stage.session();
  const left = { with: [...with_], work: [...without] };
  let onOther = false;
  const report = chat.evolve(
    `${TASK} ${said.words}.`,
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
        const lines = onOther && (kind === "work" || kind === "with") ? left[kind].shift() : EIGHT;
        return { "calc.awk": source(kind, lines ?? EIGHT) };
      },
    },
    { ...standard, wishes: said.count ? [said] : [] },
  );
  return { report, check: chat.current().check };
};
const page = () => stage.read("skills/small-calculators/SKILL.md");
const SHORT = { words: "Keep it short", count: { what: "lines" } };

describe("the programs of the tries with a Skill", () => {
  it.each([
    ["may be a quarter longer on average where the user asked for a short one", 13, "improved"],
    ["keep the version where they are longer than that", 14, "rolled_back"],
  ])("%s", (_, longest, outcome) => {
    const { report, check } = run(SHORT, [8, 8, 8, 8], [8, 8, 11, longest]);
    expect(check.lines).toMatchObject({ without: [8, 8, 8, 8], with: [8, 8, 11, longest] });
    expect(prop(report, "outcome")).toBe(outcome);
  });

  it("are the reason the user hears, in one sentence, and he keeps the better result", () => {
    const { report, check } = run(SHORT, [8, 8, 8, 8], [16, 16, 16, 16]);
    expect(check.to - check.from).toBeGreaterThanOrEqual(5);
    const agent = prop(report, "agent") as { from: number; to: number };
    expect(agent.to).toBe(agent.from);
    expect(report).toContain(
      `The Agent stays at version ${agent.from}: with what worked here, the programs for another task had 16 lines on average instead of 8, and you had asked: “Keep it short”. You keep the better result above.`,
    );
  });

  it("know how long they may be, from those without the Skill, and what matters more", () => {
    run(SHORT, [100, 100, 100, 118], [8, 8, 8, 8]);
    // On average 104.5; a quarter more makes 130.6.
    expect(page()).toContain(
      "for a task of this size, 130 lines are the most. But leaving out something the task needs is worse than a few more lines.",
    );
  });

  it("are only counted where he asked for nothing of the kind", () => {
    const { report, check } = run({ words: "Thank you" }, [8, 8, 8, 8], [40, 40, 40, 40]);
    expect(prop(report, "outcome")).toBe("improved");
    expect(check.lines).toEqual({ without: [8, 8, 8, 8], with: [40, 40, 40, 40] });
    expect(page()).not.toMatch(/lines are the most|set a limit/);
  });

  describe("under a limit he set", () => {
    const TEN = { words: "At most 10 lines", count: { what: "lines", most: 10 } };
    it("keep it one by one: a single longer one is enough to keep the version", () => {
      const { report } = run(TEN, [10, 10, 10, 10], [8, 8, 8, 11], "At most 10 lines.");
      expect(prop(report, "outcome")).toBe("rolled_back");
      expect(report).toContain(
        "one of the programs for another task had 11 lines, and you had asked: “At most 10 lines”",
      );
    });
    it("may go up to it", () => {
      const { report } = run(TEN, [10, 10, 10, 10], [10, 10, 10, 10], "It has 10 lines at most.");
      expect(prop(report, "outcome")).toBe("improved");
      expect(page()).toContain("The user set a limit: “At most 10 lines”.");
      expect(page()).not.toContain("lines are the most");
    });
    it("are held to it only where the other task sets it, too", () => {
      const { report } = run(TEN, [12, 12, 12, 12], [12, 12, 12, 12], "Up to 100 lines are fine.");
      expect(prop(report, "outcome")).toBe("improved");
    });
  });
});
