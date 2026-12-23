/**
 * The two algorithms (src/algorithms/) over the synthetic harness.
 *
 * - Given a seed and a scripted improvement path, When OPRO search runs, Then the score
 *   climbs through the gate, the report names the best version, and the same seed replays
 *   the identical report.
 * - Given a reflector and a lesson-reading mutation, When the Reflexion loop runs, Then a
 *   lesson is banked before the proposal reads it, the improvement is approved, and the same
 *   lesson text from a new version banks as a distinct entry.
 * - Given a judge that throws a marked diagnostic during the baseline, When the Reflexion loop
 *   runs, Then the host still reads the diagnostic from the record and the tree, but reflect is
 *   never called, the bank stays empty and no proposal sees the marker; a complete evaluation
 *   still banks its lesson and the proposal reads it.
 */
import { describe, expect, it } from "vitest";
import { CandidateTree, ExperienceBank, oproSearch, reflexionLoop } from "../src/index.js";
import type {
  AlgorithmReport,
  EvaluatorPort,
  ReflectionInput,
  ReflectorPort,
} from "../src/index.js";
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

  it("keeps a void baseline's raw diagnostics with the host, out of reflect, bank and propose", async () => {
    const marker = "RSI-DIAG-SECRET";
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const bank = new ExperienceBank();
    const mutation = lessonMutation();
    const reflectCalls: ReflectionInput[] = [];
    const reflector: ReflectorPort = {
      async reflect(input) {
        reflectCalls.push(input);
        return `Lesson quoting ${input.evaluation.failed_runs.map((r) => r.reason).join("; ")}`;
      },
    };
    const evaluator: EvaluatorPort = {
      async judge() {
        throw new Error(`judge exploded: ${marker}`);
      },
    };
    const report = await reflexionLoop({
      tree,
      bank,
      benchmark: syntheticBenchmark,
      mutation,
      reflector,
      rollout: syntheticRollout(),
      evaluator,
      runtime,
      rounds: 2,
      seed: 7,
    });
    // The host still reads the raw diagnostic from the report and from the tree's record.
    expect(report.baseline.failure_code).toBe("evaluation_failed");
    expect(report.baseline.metrics).toBeNull();
    expect(report.baseline.failed_runs).toHaveLength(4);
    expect(report.baseline.failed_runs.every((r) => r.reason.includes(marker))).toBe(true);
    expect(tree.evaluationOf(1)!.failed_runs.every((r) => r.reason.includes(marker))).toBe(true);
    // The lesson path never sees it: no reflection, no banked entry, no proposal reads it.
    expect(reflectCalls).toHaveLength(0);
    expect(bank.list()).toHaveLength(0);
    expect(mutation.seenLessons).toHaveLength(2);
    expect(mutation.seenLessons.every((lessons) => lessons.length === 0)).toBe(true);
    expect(report.rounds.every((round) => round.lesson === undefined)).toBe(true);
    expect(
      report.rounds.every((round) => round.candidates[0]!.reasons.includes("incomplete_matrix")),
    ).toBe(true);
    expect(report.best_version).toBe(1);
    expect(report.best_metrics).toBeNull();
    expect(tree.get(2).status).toBe("rejected");
    expect(tree.get(3).status).toBe("rejected");
  });

  it("still banks a marked lesson and lets the proposal read it on a complete evaluation", async () => {
    const marker = "RSI-LESSON-MARKER";
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const bank = new ExperienceBank();
    const mutation = lessonMutation();
    const reflectCalls: ReflectionInput[] = [];
    const reflector: ReflectorPort = {
      async reflect(input) {
        reflectCalls.push(input);
        return `${marker}: ${SYNTHETIC_LESSON}`;
      },
    };
    const report = await reflexionLoop({
      tree,
      bank,
      benchmark: syntheticBenchmark,
      mutation,
      reflector,
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
      runtime,
      rounds: 1,
      seed: 7,
    });
    expect(reflectCalls).toHaveLength(1);
    expect(report.rounds[0]!.lesson).toContain(marker);
    expect(bank.list()[0]!.text).toContain(marker);
    expect(mutation.seenLessons[0]![0]).toContain(marker);
    expect(report.rounds[0]!.candidates[0]!.approved).toBe(true);
    expect(report.best_metrics!.score).toBe(100);
  });
});
