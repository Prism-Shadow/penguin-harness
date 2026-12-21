/**
 * The two algorithms (src/algorithms/) over the synthetic harness.
 *
 * - Given a seed and a scripted improvement path, When OPRO search runs, Then the score
 *   climbs through the gate, the report names the best version, and the same seed replays
 *   the identical report.
 * - Given a reflector and a lesson-reading mutation, When the Reflexion loop runs, Then a
 *   lesson is banked before the proposal reads it, the improvement is approved, and the same
 *   lesson text from a new version banks as a distinct entry.
 */
import { describe, expect, it } from "vitest";
import { CandidateTree, ExperienceBank, oproSearch, reflexionLoop } from "../src/index.js";
import type { AlgorithmReport } from "../src/index.js";
import {
  SYNTHETIC_LESSON,
  lessonMutation,
  scriptedMutation,
  syntheticBenchmark,
  syntheticEvaluator,
  syntheticReflector,
  syntheticRollout,
} from "./synthetic.js";

const runtime = { provider: "custom", model_id: "claude-4-8" };

function oproOptions(tree: CandidateTree, bank: ExperienceBank) {
  return {
    tree,
    bank,
    benchmark: syntheticBenchmark,
    mutation: scriptedMutation([["RSI-OK"], ["RSI-GOOD-A RSI-GOOD-B"]]),
    rollout: syntheticRollout(),
    evaluator: syntheticEvaluator(),
    runtime,
    rounds: 2,
    candidates_per_round: 1,
    seed: 7,
  };
}

describe("oproSearch", () => {
  it("climbs through the gate and names the best version", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const report = await oproSearch(oproOptions(tree, new ExperienceBank()));
    expect(report.algorithm).toBe("opro");
    expect(report.baseline.metrics!.score).toBe(0);
    expect(report.rounds).toHaveLength(2);
    expect(report.rounds[0]!.candidates[0]!.approved).toBe(true);
    expect(report.rounds[0]!.candidates[0]!.evaluation.metrics!.score).toBe(50);
    expect(report.rounds[1]!.candidates[0]!.evaluation.metrics!.score).toBe(100);
    expect(report.best_version).toBe(3);
    expect(report.best_metrics!.score).toBe(100);
    expect(tree.current().version).toBe(3);
    expect(tree.best()?.version).toBe(3);
  });

  it("replays the identical report for the same seed", async () => {
    const run = async (): Promise<AlgorithmReport> =>
      oproSearch(oproOptions(new CandidateTree({ "AGENTS.md": "" }), new ExperienceBank()));
    expect(await run()).toEqual(await run());
  });

  it("keeps a rejected challenger in the tree without reusing its version", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-GOOD-A RSI-GOOD-B" });
    const report = await oproSearch({
      ...oproOptions(tree, new ExperienceBank()),
      mutation: scriptedMutation([[""], [""]]),
    });
    expect(report.rounds.every((round) => !round.candidates[0]!.approved)).toBe(true);
    expect(report.best_version).toBe(1);
    expect(tree.get(2).status).toBe("rejected");
    expect(tree.get(3).status).toBe("rejected");
    expect(tree.commit(1, {}).version).toBe(4);
  });
});

describe("reflexionLoop", () => {
  it("banks a lesson before the proposal reads it, then approves the improvement", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const bank = new ExperienceBank();
    const mutation = lessonMutation();
    const report = await reflexionLoop({
      tree,
      bank,
      benchmark: syntheticBenchmark,
      mutation,
      reflector: syntheticReflector(),
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
      runtime,
      rounds: 2,
      seed: 7,
    });
    expect(report.algorithm).toBe("reflexion");
    expect(report.rounds[0]!.lesson).toBe(SYNTHETIC_LESSON);
    expect(mutation.seenLessons[0]).toEqual([SYNTHETIC_LESSON]);
    expect(report.rounds[0]!.candidates[0]!.approved).toBe(true);
    expect(report.best_metrics!.score).toBe(100);
    expect(report.best_version).toBe(2);
    // Round 2 reflects the same lesson text from the new current version: a distinct context
    // banks a distinct entry, and the unchanged proposal is refused.
    expect(bank.list().map((entry) => entry.text)).toEqual([SYNTHETIC_LESSON, SYNTHETIC_LESSON]);
    expect(bank.list()[0]!.agent_state_version).toBe("v1");
    expect(bank.list()[1]!.agent_state_version).toBe("v2");
    expect(report.rounds[1]!.candidates[0]!.approved).toBe(false);
    expect(tree.get(3).status).toBe("rejected");
  });
});
