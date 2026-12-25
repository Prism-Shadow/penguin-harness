import { describe, expect, it, vi } from "vitest";
import { BETTER, STUCK, SLOW, TASK, onStage, prop, stage } from "./play";
import { criteria, factual, type Script } from "./stage";

vi.setConfig(SLOW);
onStage();

/** A program with the user's own points, for which nobody can write a test: judges score it. */
const standard = {
  context: "",
  criteria: [
    { ...factual[0]!, run: true, given: true },
    ...criteria.slice(1).map((c) => ({ ...c, given: true })),
  ],
};
const FEW = 12;
const play = (script: Script) => {
  const chat = stage.session();
  const report = chat.evolve(TASK, script, standard);
  const { crew } = chat.current();
  // Whoever is started and sent home again without a job costs as much as one who has done one.
  const idle = crew.filter((w: { job?: string }) => !w.job).length;
  return { report, idle };
};

describe("a program nobody can agree on tests for", () => {
  it("has its lesson tried without starting subagents over and over", () => {
    const { report, idle } = play(BETTER);
    expect(prop(report, "outcome")).toBe("improved");
    expect(idle).toBeLessThan(FEW);
  });

  it("goes on to a harder task the same way", () => {
    const { report, idle } = play({ ...BETTER, first: 16 });
    expect(prop(report, "outcome")).toBe("improved");
    expect(idle).toBeLessThan(FEW);
  });

  it("ends when nothing gets better", () => {
    const { report, idle } = play(STUCK);
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(idle).toBeLessThan(FEW);
  });
});
