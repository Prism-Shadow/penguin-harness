/**
 * Reference isolation across the public boundaries (review findings 1–6).
 *
 * - Given a caller's detached candidate, When a rollout edits that candidate after the first
 *   run, Then every cell still scores the entry snapshot (serial and concurrent), the sealed
 *   state hash matches the tree, and the gate refuses the no-improvement challenger.
 * - Given a tree with an approved challenger, When a caller edits a returned, exported or
 *   restored candidate or evaluation record (nested files, scores, metrics, tokens), Then the
 *   tree's internal state is untouched and rollback still matches the original files and score.
 * - Given two proposals that each edit their history in place, When sample runs, Then the
 *   caller's baseline and the sibling proposal see the original metrics, no failed_runs
 *   diagnostic crosses into the mutation port, and a reflector that edits or throws on its
 *   input cannot reach the loop's evaluation or the tree's attached record.
 * - Given a runtime that fails JCS serialization, When update approves the challenger, Then it
 *   throws before promotion: current, effective, evaluations and rollback stay consistent and
 *   the approval is retryable with a clean runtime.
 * - Given a lesson appended as content, as a full entry, and as an old id with changed text,
 *   When the bank stores and restores them, Then identity uses only the three content fields:
 *   the duplicate returns the stored entry, the changed text banks distinctly, restore dedups.
 * - Given runs spelled 2.0, When evaluate and the gate recompute the evaluation ID, Then it
 *   equals the integer 2 ID; boolean and fractional runs stay rejected.
 */
import { describe, expect, it } from "vitest";
import {
  CandidateTree,
  ExperienceBank,
  evaluate,
  reflexionLoop,
  sample,
  stateSha256,
  update,
} from "../src/index.js";
import type { EvaluationRecord, MutationPort, ReflectorPort, RolloutPort } from "../src/index.js";
import {
  SYNTHETIC_LESSON,
  lessonMutation,
  syntheticBenchmark,
  syntheticEvaluator,
  syntheticRollout,
} from "./synthetic.js";

const runtime = { provider: "custom", model_id: "claude-4-8" };
const GOOD = "RSI-GOOD-A RSI-GOOD-B";

async function evalContent(tree: CandidateTree, content: string): Promise<EvaluationRecord> {
  const candidate = tree.commit(tree.current().version, { "AGENTS.md": content });
  const record = await evaluate({
    benchmark: syntheticBenchmark,
    candidate,
    rollout: syntheticRollout(),
    evaluator: syntheticEvaluator(),
    runs_per_case: 2,
  });
  tree.attachEvaluation(record);
  return record;
}

describe("evaluate captures the candidate once at entry", () => {
  for (const concurrency of [1, 4]) {
    it(`scores the entry snapshot even when the caller edits its candidate (concurrency ${concurrency})`, async () => {
      const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
      const stored = tree.commit(1, { "AGENTS.md": "RSI-OK" });
      const caller = { ...stored, files: { ...stored.files } };
      const rollout: RolloutPort = {
        async run(input) {
          const output = input.files["AGENTS.md"] ?? "";
          if (input.run_index === 0) caller.files["AGENTS.md"] = GOOD;
          return {
            output,
            cost_usd: 0.001 * output.length,
            duration_ms: 10,
            tokens: { input: 100, output: 20 },
          };
        },
      };
      const challenger = await evaluate({
        benchmark: syntheticBenchmark,
        candidate: caller,
        rollout,
        evaluator: syntheticEvaluator(),
        runs_per_case: 2,
        concurrency,
      });
      // Every cell scored the snapshot (RSI-OK -> 50), never the edited GOOD markers.
      for (const entry of challenger.per_case) expect(entry.scores).toEqual([50, 50]);
      expect(challenger.metrics!.score).toBe(50);
      expect(challenger.agent_state_sha256).toBe(await stateSha256({ "AGENTS.md": "RSI-OK" }));
      expect(tree.get(2).files["AGENTS.md"]).toBe("RSI-OK");
      const baseline = await evaluate({
        benchmark: syntheticBenchmark,
        candidate: tree.get(1),
        rollout: syntheticRollout(),
        evaluator: syntheticEvaluator(),
        runs_per_case: 2,
      });
      tree.attachEvaluation(baseline);
      tree.attachEvaluation(challenger);
      const result = await update({
        tree,
        benchmark: syntheticBenchmark,
        baseline,
        challenger,
        runtime,
      });
      expect(result.approved).toBe(false);
      expect(result.reasons).toContain("score_did_not_improve");
      expect(tree.current().version).toBe(1);
    });
  }
});

describe("the candidate tree detaches every public boundary", () => {
  it("keeps internal state safe from edits to returned, exported and restored values", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const baseline = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.get(1),
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
      runs_per_case: 2,
    });
    tree.attachEvaluation(baseline);
    const challenger = await evalContent(tree, GOOD);
    const approved = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline,
      challenger,
      runtime,
    });
    expect(approved.approved).toBe(true);

    // Returned candidates and records are copies: editing them never reaches the tree.
    tree.get(2).files["AGENTS.md"] = "edited-get";
    tree.current().files["AGENTS.md"] = "edited-current";
    tree.lineage(2)[1]!.files["AGENTS.md"] = "edited-lineage";
    tree.best()!.files["AGENTS.md"] = "edited-best";
    const returned = tree.evaluationOf(2)!;
    returned.per_case[0]!.scores[0] = 0;
    returned.metrics!.tokens.input = 0;
    expect(tree.get(2).files["AGENTS.md"]).toBe(GOOD);
    expect(tree.evaluationOf(2)!.per_case[0]!.scores).toEqual([100, 100]);
    expect(tree.evaluationOf(2)!.metrics!.tokens.input).toBe(400);

    // A record edited after attach cannot rewrite the stored evaluation.
    const tampered = { ...challenger, metrics: { ...challenger.metrics!, score: 0 } };
    tree.attachEvaluation(tampered);
    tampered.metrics!.score = 999;
    expect(tree.evaluationOf(2)!.metrics!.score).toBe(0);
    tree.attachEvaluation(challenger); // restore the real record for the rollback check

    // Export is a deep copy: editing it leaves rollback matching the original files and score.
    tree.rollbackTo(1);
    const exportJson = tree.toJSON();
    exportJson.candidates[1]!.files["AGENTS.md"] = "edited-export";
    exportJson.evaluations["v2"]!.per_case[0]!.scores[0] = 0;
    exportJson.evaluations["v2"]!.metrics!.score = 0;
    tree.rollbackTo(2);
    expect(tree.current().files["AGENTS.md"]).toBe(GOOD);
    expect(tree.evaluationOf(2)!.metrics!.score).toBe(100);
    expect(tree.evaluationOf(2)!.per_case[0]!.scores).toEqual([100, 100]);

    // Restore is a deep copy too: editing the source json afterwards cannot reach the tree.
    const source = tree.toJSON();
    const restored = CandidateTree.fromJSON(source);
    source.candidates[1]!.files["AGENTS.md"] = "edited-source";
    source.evaluations["v2"]!.metrics!.score = 0;
    expect(restored.get(2).files["AGENTS.md"]).toBe(GOOD);
    expect(restored.evaluationOf(2)!.metrics!.score).toBe(100);
  });
});

describe("sample projects history and the reflector input is isolated", () => {
  it("gives each proposal independent metrics and never forwards failed_runs", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const bank = new ExperienceBank();
    const metrics = {
      score: 50,
      cost_usd: 0.01,
      duration_ms: 20,
      tokens: { input: 200, output: 40 },
    };
    const history = [
      { agent_state_version: "v1", metrics: { ...metrics, tokens: { ...metrics.tokens } } },
    ];
    const seen: number[] = [];
    const mutation: MutationPort = {
      async propose(input) {
        seen.push(input.history[0]!.metrics!.score);
        input.history[0]!.metrics!.score = 0;
        input.history[0]!.metrics!.tokens.input = 0;
        return { "AGENTS.md": GOOD };
      },
    };
    await sample({ tree, mutation, bank, seed: 1, round: 1, count: 2, concurrency: 1, history });
    expect(seen).toEqual([50, 50]);
    expect(history[0]!.metrics.score).toBe(50);
    expect(history[0]!.metrics.tokens.input).toBe(200);

    // A void record's diagnostics never cross into the mutation port.
    const voidHistory = [
      {
        agent_state_version: "v1",
        metrics: null,
        failed_runs: [
          {
            case_id: "CASE-001",
            run_index: 0,
            failure_code: "evaluation_failed",
            reason: "SECRET-DIAG",
          },
        ],
      },
    ];
    let forwarded: unknown = "unset";
    await sample({
      tree,
      bank,
      seed: 1,
      round: 1,
      count: 1,
      history: voidHistory as never,
      mutation: {
        async propose(input) {
          forwarded = (input.history[0] as Record<string, unknown>).failed_runs;
          expect(input.history[0]!.metrics).toBeNull();
          return { "AGENTS.md": "RSI-OK" };
        },
      },
    });
    expect(forwarded).toBeUndefined();
    expect(voidHistory[0]!.failed_runs[0]!.reason).toBe("SECRET-DIAG");
  });

  it("isolates the loop's evaluation and the tree from a reflector that edits its input", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const bank = new ExperienceBank();
    const reflector: ReflectorPort = {
      async reflect(input) {
        input.evaluation.per_case[0]!.scores[0] = 0;
        input.evaluation.metrics!.score = 999;
        input.evaluation.metrics!.tokens.input = 0;
        return SYNTHETIC_LESSON;
      },
    };
    const report = await reflexionLoop({
      tree,
      bank,
      benchmark: syntheticBenchmark,
      mutation: lessonMutation(),
      reflector,
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
      runtime,
      rounds: 1,
      seed: 7,
    });
    expect(report.baseline.metrics!.score).toBe(50);
    expect(report.baseline.per_case[0]!.scores).toEqual([50, 50]);
    expect(tree.evaluationOf(1)!.metrics!.score).toBe(50);
    expect(tree.evaluationOf(1)!.metrics!.tokens.input).toBe(400);
  });

  it("leaves the tree untouched when a reflector edits its input and then throws", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const reflector: ReflectorPort = {
      async reflect(input) {
        input.evaluation.metrics!.score = 999;
        input.evaluation.per_case[0]!.scores[0] = 0;
        throw new Error("reflector exploded");
      },
    };
    await expect(
      reflexionLoop({
        tree,
        bank: new ExperienceBank(),
        benchmark: syntheticBenchmark,
        mutation: lessonMutation(),
        reflector,
        rollout: syntheticRollout(),
        evaluator: syntheticEvaluator(),
        runtime,
        rounds: 1,
        seed: 7,
      }),
    ).rejects.toThrow("reflector exploded");
    expect(tree.evaluationOf(1)!.metrics!.score).toBe(50);
    expect(tree.evaluationOf(1)!.per_case[0]!.scores).toEqual([50, 50]);
    expect(tree.current().version).toBe(1);
  });
});

describe("update constructs and serializes the proof before promotion", () => {
  it("throws on a JCS-hostile runtime without moving current, effective, evaluations or rollback", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const baseline = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.get(1),
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
      runs_per_case: 2,
    });
    tree.attachEvaluation(baseline);
    const challenger = await evalContent(tree, GOOD);
    const hostile = { ...runtime, thinking: undefined } as never;
    await expect(
      update({ tree, benchmark: syntheticBenchmark, baseline, challenger, runtime: hostile }),
    ).rejects.toThrow();
    expect(tree.current().version).toBe(1);
    expect(tree.toJSON().effective_versions).not.toContain(2);
    expect(tree.evaluationOf(2)!.metrics!.score).toBe(100);
    expect(tree.get(2).status).toBe("committed");
    tree.rollbackTo(1);
    expect(tree.current().version).toBe(1);
    // Retryable: a clean runtime approves the same challenger and seals a proof.
    const retry = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline,
      challenger,
      runtime,
    });
    expect(retry.approved).toBe(true);
    expect(retry.proof).not.toBeNull();
    expect(tree.current().version).toBe(2);
  });
});

describe("the experience bank identities on the three content fields only", () => {
  it("dedups a re-appended full entry, banks changed text distinctly, and restores cleanly", async () => {
    const bank = new ExperienceBank();
    const content = { text: "lesson", agent_state_version: "v1", benchmark_id: "synthetic-report" };
    const first = await bank.append(content);
    const again = await bank.append(first); // a full entry carrying its id
    expect(again).toEqual(first);
    const changed = await bank.append({ ...first, text: "other lesson" });
    expect(changed.id).not.toBe(first.id);
    expect(bank.list()).toHaveLength(2);
    expect(bank.list().map((e) => e.id)).toEqual([first.id, changed.id]);
    // An extra field on the content never changes identity or leaks into storage.
    const extra = await bank.append({ ...content, id: "stale", note: "ignored" } as never);
    expect(extra).toEqual(first);
    expect(bank.list()).toHaveLength(2);
    const restored = ExperienceBank.fromJSON(bank.toJSON());
    expect(restored.list()).toEqual(bank.list());
  });
});

describe("runs_per_case 2 and 2.0 normalize consistently", () => {
  it("produces the same evaluation ID and gate decision for the float spelling", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const intRecord = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.get(1),
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
      runs_per_case: 2,
    });
    const floatRecord = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.get(1),
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
      runs_per_case: 2.0,
    });
    expect(floatRecord.runs_per_case).toBe(2);
    expect(floatRecord.evaluation_id).toBe(intRecord.evaluation_id);

    // A challenger record spelling runs as 2.0 still passes the gate's ID recompute.
    const baseline = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.get(1),
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
      runs_per_case: 2,
    });
    tree.attachEvaluation(baseline);
    const challenger = await evalContent(tree, GOOD);
    const floatChallenger = { ...challenger, runs_per_case: 2.0 };
    tree.attachEvaluation(floatChallenger);
    const result = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline,
      challenger: floatChallenger,
      runtime,
    });
    expect(result.approved).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it("still rejects boolean and fractional runs", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    for (const runs of [true, 0.5]) {
      const record = await evaluate({
        benchmark: syntheticBenchmark,
        candidate: tree.get(1),
        rollout: syntheticRollout(),
        evaluator: syntheticEvaluator(),
        runs_per_case: runs as number,
      });
      expect(record.failure_code).toBe("invalid_request");
      expect(record.evaluation_id).toBeNull();
    }
  });
});
