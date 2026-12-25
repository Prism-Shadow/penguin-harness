/** What stands beside the five steps of a loop: the run's own figures, whatever came of it. */
import { describe, expect, it } from "vitest";
import { loopOf } from "../scripts/recording-plugin";
import { stepsOf } from "../scripts/record-evolution";
import type { EvolveRun } from "../scripts/record-evolution";
import { linesOf, versionsOf } from "../src/lib/rsi-loop";
import type { RunWords } from "../src/lib/rsi-loop";

/** Every line as its kind and its figures, so the site's wording can change freely. */
const words: RunWords = {
  ready: (title, minutes) => `ready ${title} ${minutes}`,
  score: (points) => `score ${points}`,
  harder: (points) => `harder ${points}`,
  rounds: (count, best) => `rounds ${count} ${best}`,
  judges: (before, after) => `judges ${before} ${after}`,
  tests: (of, won, lost) => `tests ${of} ${won} ${lost}`,
  other: (before, after) => `other ${before} ${after}`,
  refused: "refused",
  notReached: "not reached",
  stays: (version) => `stays ${version}`,
};
const score = (total: number) => ({ total });
const run: EvolveRun = {
  run: "r1",
  status: "done",
  outcome: "improved",
  session: "s1",
  language: "en",
  request: "Do the task.",
  offered_at: "2026-01-02T03:10:00.000Z",
  agent: { from: 1, to: 2 },
  at: 0,
  best: "round-2",
  check: { from: 60.5, to: 74.1 },
  cases: [
    {
      base: "base",
      start_score: score(40),
      rounds: [
        { step: "round-1", from: "base", helped: true, score: score(70) },
        { step: "round-2", from: "round-1", helped: true, score: score(90) },
        { step: "round-3", from: "round-2", score: score(95) },
      ],
      confirmations: [
        { step: "round-1", passed: false, scores: { base: score(41), "round-1": score(42) } },
        { step: "round-2", passed: true, scores: { base: score(38), "round-2": score(88) } },
      ],
    },
  ],
};
const [own] = run.cases;
const lines = (of: EvolveRun) => linesOf(stepsOf(of, 12 * 60_000), "Task", words);

describe("a run beside the five steps", () => {
  it("shows the first score, the best round that did better, the last retest and both versions", () => {
    expect(lines(run)).toEqual([
      ["ready Task 12"],
      ["score 40"],
      ["rounds 3 90"],
      ["judges 38 88", "other 60.5 74.1"],
      ["v1 → v2"],
    ]);
  });

  it("shows a program's new tests instead of the judges' points", () => {
    const [refused, passed] = own!.confirmations!;
    const tally = { of: 55, won: 17, lost: 0 };
    const program = {
      ...run,
      cases: [{ ...own!, confirmations: [refused!, { ...passed!, tally }] }],
    };
    expect(lines(program)[3]).toEqual(["tests 55 17 0", "other 60.5 74.1"]);
  });

  it("says that a better result was not confirmed, and gives no points for it", () => {
    const refused = {
      ...run,
      outcome: "rolled_back",
      agent: { from: 2, to: 2 },
      check: undefined,
      cases: [{ ...own!, confirmations: own!.confirmations!.slice(0, 1) }],
    };
    expect(lines(refused).slice(3)).toEqual([["refused"], ["stays v2"]]);
  });

  it("says that nothing was tested again when no round did better", () => {
    const none = {
      ...run,
      outcome: "rolled_back",
      agent: { from: 2, to: 2 },
      check: undefined,
      cases: [
        {
          base: "base",
          start_score: score(40),
          rounds: [{ step: "round-1", from: "base", score: score(35) }],
        },
      ],
    };
    expect(lines(none).slice(2)).toEqual([["rounds 1 null"], ["not reached"], ["stays v2"]]);
  });

  it("leaves the rounds out when a first result had nothing to improve", () => {
    const kept = {
      ...run,
      outcome: "kept",
      agent: { from: 2, to: 2 },
      check: undefined,
      cases: [{ first: { score: score(100) } }],
    };
    expect(lines(kept).slice(1)).toEqual([["score 100"], [], ["not reached"], ["stays v2"]]);
  });

  it("takes the points from the harder task the Agent was improved on, and says so", () => {
    const harder = { ...run, at: 1, cases: [{ first: { score: score(100) } }, own!] };
    expect(lines(harder)[1]).toEqual(["harder 40"]);
    expect(lines(harder)[2]).toEqual(["rounds 3 90"]);
  });
});

describe("a recording on the page", () => {
  const facts = { model: "a-model", recordedAt: "2026-01-02T03:10:00.000Z", durationMs: 9 };

  it("gives the section its steps without the conversation", () => {
    const steps = stepsOf(run, 1000);
    const recording = { case: "fare", ...facts, steps, messages: [{ text: "Hello." }] };
    expect(JSON.parse(loopOf(JSON.stringify(recording)))).toEqual({ ...facts, steps });
  });

  it("gives nothing when it was made before runs were kept step by step", () => {
    expect(JSON.parse(loopOf(JSON.stringify({ ...facts, messages: [] })))).toBeNull();
  });
});

describe("the two ways out of the loop", () => {
  it("shows the run's own versions and the way it took", () => {
    expect(versionsOf([3, 4], words)).toEqual({ up: "v3 → v4", stay: "stays v3", took: "up" });
    expect(versionsOf([3, 3], words)).toEqual({ up: "v3 → v4", stay: "stays v3", took: "stay" });
  });

  it("takes neither way without a run", () => {
    expect(versionsOf(undefined, words).took).toBeUndefined();
  });
});
