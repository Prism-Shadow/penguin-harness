import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SLOW, above, onStage, prop, stage } from "./play";
import { RUNS, chat0, evolve, json, program, right } from "./program";
import type { Trial } from "./stage";

vi.setConfig(SLOW);
onStage();

/** A run whose lesson is tried on another task; `solves` is what is worked out on its trials that every try fails. */
const play = (solves: (n: number) => string | null, limit = "yes") => {
  const again: string[] = [];
  const result = evolve({
    alone: false,
    files: (kind) => program(kind === "work" ? limit : "n < 10"),
    act: ({ kind, dir, task }) => {
      if (kind !== "solve" || task === 0) return;
      const { step } = chat0().jobs.find((j: { id: string }) => j.id === path.basename(dir));
      if (step.startsWith("case-1-rework")) again.push(...Object.keys(json(dir, "solved.json")));
    },
    solve: (stdin, proposed) => {
      const n = Number(stdin[0]);
      return again.length > 0 && proposed === undefined ? solves(n) : RUNS.solve!(stdin, proposed);
    },
  });
  const { run, sound } = result.chat.current();
  const sets = path.join(result.chat.scratchpad, "evolve", run, "trials");
  return { ...result, again, sound: sound["case-1-"], sets };
};

describe("the tests of the task a lesson is tried on", () => {
  it("are worked out once more where every try without the lesson fails them, and stay when that agrees", () => {
    const { again, sound, report } = play(right);
    // The present version gets every number from ten on wrong.
    expect(again.length).toBeGreaterThan(12);
    expect(sound).toMatchObject({ failed: again.length, out: 0 });
    expect(sound.set).toBeUndefined();
    expect(prop(report, "check")).toMatchObject({ kind: "sibling" });
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("do not count where somebody else then finds another value, or none", () => {
    const [other, open] = [23, 29];
    const { sound, sets, report } = play((n) => (n === other ? "1" : n === open ? null : right(n)));
    expect(sound.out).toBe(2);
    const inputs = (name: string) =>
      json(sets, `${name}.json`).trials.map((t: Trial) => Number(t.stdin[0]));
    const [before, after] = [inputs("case-1-trials"), inputs(sound.set)];
    const gone = before.filter((n: number) => !after.includes(n));
    expect(gone).toHaveLength(sound.out);
    for (const n of gone) expect([other, open]).toContain(n);
    // Whoever tries a later lesson on this task has the ones that counted.
    const [record] = stage.records();
    expect(record!.exam.trials.trials.map((t: Trial) => Number(t.stdin[0]))).toEqual(after);
    expect(prop(report, "outcome")).toBe("improved");
  });

  it("say nothing when too few of them are left, and the user hears why the version stays", () => {
    // Here it fails nearly all of them.
    const { chat, report } = play(() => null, "n >= 6");
    expect(prop(report, "check")).toBeUndefined();
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(above(chat.said.at(-1)!)).toBe(
      "The Agent stays at version 4: too few tests of the other task held up to tell whether what worked here helps. You keep the better result above.",
    );
    expect(stage.version()).toBe(4);
  });
});
