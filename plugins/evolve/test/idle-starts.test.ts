import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BETTER, STUCK, SLOW, TASK, onStage, prop, stage } from "./play";
import { RUNS, authors, improve, json, program, right, standard, trial } from "./program";
import { type Chat, criteria, factual, type Script } from "./stage";

vi.setConfig(SLOW);
onStage();

/** A program with the user's own points, for which nobody can write a test: judges score it. */
const untested = {
  context: "",
  criteria: [
    { ...factual[0]!, run: true, given: true },
    ...criteria.slice(1).map((c) => ({ ...c, given: true })),
  ],
};
/** Whoever is started and sent home again without a job costs as much as one who has done one. */
const idle = (chat: Chat) => chat.current().crew.filter((w: { job?: string }) => !w.job).length;
const FEW = 14;

describe("subagents are started for work that is there", () => {
  it.each([
    ["tries the lesson", BETTER, "improved"],
    ["goes on to a harder task", { ...BETTER, first: 16 }, "improved"],
    ["finds nothing better", STUCK, "rolled_back"],
  ])("when nobody can write tests for a program and the run %s", (_, script, outcome) => {
    const chat = stage.session();
    expect(prop(chat.evolve(TASK, script, untested), "outcome")).toBe(outcome);
    expect(idle(chat)).toBeLessThan(FEW);
  });

  it("when a program's first gain is refused and its task has no second of its kind", () => {
    // Two people have arrived at the same wrong value for 14, and its author objects to it.
    const [mine, ...others] = authors();
    const wrong = mine!.map((t) =>
      t.stdin[0] === "14" ? { ...trial(14, "99"), hard: t.hard } : t,
    );
    let nth = 0;
    const script: Script = {
      ...RUNS,
      trials: [wrong, ...others, ...authors(100)],
      confirms: [-6, 0, 0, 0],
      solve: ([line], proposed) => (line === "14" ? (proposed ? "56" : "99") : right(Number(line))),
      act: ({ kind, dir }, cast) => {
        if (kind !== "optimize") return;
        const { id } = json(dir, "trials.json").find(
          (t: { stdin: string[] }) => t.stdin[0] === "14",
        );
        improve(dir, (nth += 1) === 1 ? "n < 10 || n > 170" : "n < 10", {
          wrong_trials: [{ id, right: ["56"], words: "What do we refund", why: "so" }],
        });
        cast.check(dir);
        return true;
      },
    };
    const chat = stage.session();
    expect(prop(chat.evolve(TASK, script, standard), "outcome")).toBe("improved");
    expect(idle(chat)).toBeLessThan(FEW);
  });
});

describe("a run that starts subagents and gets no further", () => {
  /** From some moment on, a step is held by somebody who does not exist. */
  const stall = (chat: Chat, step: string, script: Script) => {
    const file = path.join(chat.scratchpad, "EVOLVE.json");
    const over = () => chat.current().status !== "running";
    chat.until(over, script, () => {
      const run = chat.current();
      const job = run.jobs.find((j: Record<string, string>) => j.step === step && !j.worker);
      if (!job) return;
      job.worker = "nobody";
      fs.writeFileSync(file, JSON.stringify(run));
    });
    chat.play(script);
  };

  it.each([
    ["a text", "openmark-0-2", undefined],
    ["a program nobody can write tests for", "review-2", untested],
  ])(
    "ends by itself for %s, and the user has the first result and hears of it",
    (_, step, setup) => {
      const chat = stage.session();
      chat.send(TASK);
      chat.start(setup);
      stall(chat, step, BETTER);
      // He has the first result, and the main Agent is told to say that the run is over.
      expect(chat.said.join()).toContain("quality 8");
      expect(chat.heard).toMatch(/it ended early[^]*Tell the user this/);
      // No more than three full crews.
      expect(idle(chat)).toBeLessThan(24);
      expect(stage.version()).toBe(4);
    },
  );

  it("keeps a gain that was confirmed by then", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    stall(chat, "case-1-with-2", BETTER);
    const report = chat.report();
    expect(prop(report, "outcome")).toBe("rolled_back");
    expect(report).toContain("quality 12 improved");
    expect(report).toContain("could not be tried to the end, so the Agent stays at version 4");
    expect(stage.version()).toBe(4);
    // No more than three full crews.
    expect(idle(chat)).toBeLessThan(24);
  });

  it("ends after a hundred subagents, whatever each of them has done", () => {
    const chat = stage.session();
    chat.send(TASK);
    chat.start();
    const over = () => chat.current().status !== "running";
    chat.until(
      () => chat.current().crew.some((w: { over?: boolean; job?: string }) => w.over && w.job),
      BETTER,
    );
    const run = chat.current();
    const one = run.crew.find((w: { over?: boolean; job?: string }) => w.over && w.job);
    run.crew.push(...Array.from({ length: 100 }, (_, i) => ({ ...one, id: `more${i}` })));
    fs.writeFileSync(path.join(chat.scratchpad, "EVOLVE.json"), JSON.stringify(run));
    chat.until(over, BETTER);
    expect(chat.current().status).toBe("failed");
    expect(chat.current().crew.length).toBeLessThan(run.crew.length + 9);
  });
});
