/**
 * The three primitives (src/primitives.ts) over the synthetic harness.
 *
 * - Given a parent and a seed, When sampling, Then children commit in proposal order with
 *   monotonic versions, the mutation sees lessons and history but never the rubric, and
 *   the parent's files arrive as a copy an in-place edit cannot corrupt.
 * - Given tasks, When pooled, Then at most the cap runs at once and results keep task order.
 * - Given a complete matrix, When evaluating, Then metrics aggregate, noise is reported and
 *   an evaluation_id is sealed; Given any missing cell, Then metrics and id come back null.
 * - Given two records, When updating, Then the gate approves only a real improvement,
 *   reports per-case regressions, refuses asymmetric runs, unpublished or mismatched
 *   benchmarks, tampered ids, foreign candidate snapshots and evidence that contradicts
 *   its individual runs, and seals a verifiable proof on approval.
 */
import { describe, expect, it } from "vitest";
import {
  CandidateTree,
  ExperienceBank,
  evaluate,
  evaluationId,
  runPool,
  sample,
  update,
  verifyProofIntegrity,
} from "../src/index.js";
import type { Benchmark, EvaluationRecord, MutationInput, Runtime } from "../src/index.js";
import {
  RUBRIC,
  scriptedMutation,
  syntheticBenchmark,
  syntheticEvaluator,
  syntheticRollout,
} from "./synthetic.js";

const runtime: Runtime = { provider: "custom", model_id: "claude-4-8" };

async function evaluated(
  tree: CandidateTree,
  content: string,
): Promise<{ version: number; record: EvaluationRecord }> {
  const candidate = tree.commit(tree.current().version, { "AGENTS.md": content });
  const record = await evaluate({
    benchmark: syntheticBenchmark,
    candidate,
    rollout: syntheticRollout(),
    evaluator: syntheticEvaluator(),
    runs_per_case: 2,
  });
  tree.attachEvaluation(record);
  return { version: candidate.version, record };
}

async function evaluateCurrent(tree: CandidateTree): Promise<EvaluationRecord> {
  const record = await evaluate({
    benchmark: syntheticBenchmark,
    candidate: tree.current(),
    rollout: syntheticRollout(),
    evaluator: syntheticEvaluator(),
    runs_per_case: 2,
  });
  tree.attachEvaluation(record);
  return record;
}

describe("sample", () => {
  it("commits children in proposal order and keeps the rubric away from the mutation", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "root" });
    const bank = new ExperienceBank();
    await bank.append({ text: "a lesson", agent_state_version: "v1", benchmark_id: "b" });
    const seen: MutationInput[] = [];
    const inner = scriptedMutation([["one", "two"]]);
    const candidates = await sample({
      tree,
      bank,
      count: 2,
      seed: 7,
      round: 1,
      history: [{ agent_state_version: "v1", metrics: null }],
      mutation: {
        async propose(input) {
          seen.push(input);
          return inner.propose(input);
        },
      },
    });
    expect(candidates.map((c) => c.version)).toEqual([2, 3]);
    expect(candidates.map((c) => c.files["AGENTS.md"])).toEqual(["one", "two"]);
    expect(seen[0]!.parent.agent_state_version).toBe("v1");
    expect(seen[0]!.lessons.map((l) => l.text)).toEqual(["a lesson"]);
    expect(seen[0]!.history).toHaveLength(1);
    expect(JSON.stringify(seen)).not.toContain(RUBRIC);
    expect(JSON.stringify(seen)).not.toContain("rubric");
  });

  it("draws the same proposals for the same seed", async () => {
    const run = async (): Promise<number[]> => {
      const tree = new CandidateTree({});
      const seeds: number[] = [];
      await sample({
        tree,
        bank: new ExperienceBank(),
        count: 3,
        seed: 42,
        round: 1,
        mutation: {
          async propose(input) {
            seeds.push(input.seed);
            return {};
          },
        },
      });
      return seeds;
    };
    expect(await run()).toEqual(await run());
  });

  it("keeps the parent's files safe from an in-place mutation edit", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "original" });
    const candidates = await sample({
      tree,
      bank: new ExperienceBank(),
      seed: 1,
      round: 1,
      mutation: {
        async propose(input) {
          input.parent.files["AGENTS.md"] = "corrupted";
          return { "AGENTS.md": "child" };
        },
      },
    });
    expect(tree.get(1).files).toEqual({ "AGENTS.md": "original" });
    expect(candidates[0]!.files).toEqual({ "AGENTS.md": "child" });
  });
});

describe("runPool", () => {
  it("caps concurrency and keeps results in task order", async () => {
    let active = 0;
    let peak = 0;
    const tasks = Array.from({ length: 12 }, (_, i) => async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active -= 1;
      return i;
    });
    expect(await runPool(tasks, 4)).toEqual(Array.from({ length: 12 }, (_, i) => i));
    expect(peak).toBeLessThanOrEqual(4);
    expect(await runPool(tasks, 99)).toEqual(Array.from({ length: 12 }, (_, i) => i));
  });
});

describe("evaluate", () => {
  it("aggregates a complete matrix with per-case noise and a sealed id", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-GOOD-A RSI-OK" });
    const evaluator = syntheticEvaluator();
    const record = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.current(),
      rollout: syntheticRollout(),
      evaluator,
      runs_per_case: 2,
    });
    expect(record.failure_code).toBeNull();
    expect(record.evaluation_id).toMatch(/^[0-9a-f]{64}$/);
    expect(record.metrics!.score).toBe(75);
    expect(record.per_case.map((c) => c.mean)).toEqual([100, 50]);
    expect(record.per_case[0]!.stddev).toBe(0);
    expect(record.metrics!.tokens).toEqual({ input: 400, output: 80 });
    expect(record.metrics!.duration_ms).toBe(40);
    expect(evaluator.inputs.every((input) => !("files" in input))).toBe(true);
  });

  it("voids the whole matrix when one cell fails, never averaging the rest", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-GOOD-A RSI-GOOD-B" });
    const rollout = syntheticRollout();
    const record = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.current(),
      evaluator: syntheticEvaluator(),
      runs_per_case: 2,
      rollout: {
        async run(input) {
          if (input.case.id === "CASE-002" && input.run_index === 1) {
            throw new Error("session crashed");
          }
          return rollout.run(input);
        },
      },
    });
    expect(record.metrics).toBeNull();
    expect(record.evaluation_id).toBeNull();
    expect(record.failure_code).toBe("evaluation_failed");
    expect(record.failed_runs).toEqual([
      {
        case_id: "CASE-002",
        run_index: 1,
        failure_code: "evaluation_failed",
        reason: "session crashed",
      },
    ]);
  });

  it("gives each rollout its own snapshot copy when it edits files and fails", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const seen: string[] = [];
    const record = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.current(),
      rollout: {
        async run(input) {
          seen.push(input.files["AGENTS.md"] ?? "");
          input.files["AGENTS.md"] = "corrupted";
          throw new Error("session crashed");
        },
      },
      evaluator: syntheticEvaluator(),
      runs_per_case: 2,
      concurrency: 1,
    });
    expect(record.failure_code).toBe("evaluation_failed");
    expect(record.metrics).toBeNull();
    expect(record.failed_runs).toHaveLength(4);
    expect(seen).toEqual(["RSI-OK", "RSI-OK", "RSI-OK", "RSI-OK"]);
    expect(tree.current().files).toEqual({ "AGENTS.md": "RSI-OK" });
  });

  it("refuses an invalid benchmark and an out-of-range judge score", async () => {
    const tree = new CandidateTree({});
    const empty = await evaluate({
      benchmark: { ...syntheticBenchmark, cases: [] },
      candidate: tree.current(),
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
    });
    expect(empty.failure_code).toBe("benchmark_invalid");
    const outOfRange = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.current(),
      rollout: syntheticRollout(),
      evaluator: {
        async judge() {
          return { score: 101 };
        },
      },
    });
    expect(outOfRange.failure_code).toBe("evaluation_failed");
    const zeroRuns = await evaluate({
      benchmark: syntheticBenchmark,
      candidate: tree.current(),
      rollout: syntheticRollout(),
      evaluator: syntheticEvaluator(),
      runs_per_case: 0,
    });
    expect(zeroRuns.failure_code).toBe("invalid_request");
  });

  it("keeps extra case fields away from the rollout port", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const seen: Array<{ id: string; prompt: string }> = [];
    const benchmark = {
      ...syntheticBenchmark,
      cases: syntheticBenchmark.cases.map((c) => ({ ...c, rubric: "the secret rubric" })),
    };
    const record = await evaluate({
      benchmark,
      candidate: tree.current(),
      rollout: {
        async run(input) {
          seen.push(input.case);
          return syntheticRollout().run(input);
        },
      },
      evaluator: syntheticEvaluator(),
      runs_per_case: 2,
    });
    expect(record.failure_code).toBeNull();
    expect(seen).toHaveLength(2 * syntheticBenchmark.cases.length);
    for (const inputCase of seen) {
      expect(Object.keys(inputCase).sort()).toEqual(["id", "prompt"]);
    }
    expect(seen.map((c) => c.id).sort()).toEqual(
      syntheticBenchmark.cases.flatMap((c) => [c.id, c.id]).sort(),
    );
  });
});

describe("update", () => {
  it("approves a real improvement, rolls the tree forward and seals a verifiable proof", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evaluated(tree, "");
    const challenger = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B");
    const result = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: base.record,
      challenger: challenger.record,
      runtime,
    });
    expect(result.approved).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(tree.current().version).toBe(challenger.version);
    expect(result.proof!.delta.score).toBe(100);
    expect(result.proof!.gate_decision).toBe("approved");
    expect(await verifyProofIntegrity(result.proof!)).toBe(true);
  });

  it("rejects a challenger that does not improve and never reuses its version", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const base = await evaluated(tree, "RSI-OK");
    const challenger = await evaluated(tree, "RSI-OK");
    const result = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: base.record,
      challenger: challenger.record,
      runtime,
    });
    expect(result.approved).toBe(false);
    expect(result.reasons).toContain("score_did_not_improve");
    expect(tree.get(challenger.version).status).toBe("rejected");
    expect(tree.current().version).toBe(1);
    expect(tree.commit(1, {}).version).toBe(challenger.version + 1);
  });

  it("reports a per-case regression even when the mean improves, and blocks the gate", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evaluated(tree, "RSI-GOOD-B");
    const challenger = await evaluated(tree, "RSI-GOOD-A RSI-OK");
    const result = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: base.record,
      challenger: challenger.record,
      runtime,
    });
    expect(result.approved).toBe(false);
    expect(result.regressions).toEqual([
      { case_id: "CASE-002", baseline_score: 100, candidate_score: 50 },
    ]);
    expect(result.reasons).toContain("per_case_regressions");
  });

  it("refuses asymmetric runs, an unpublished benchmark and a mismatched one", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evaluated(tree, "");
    const challenger = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B");
    const asymmetric = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: { ...base.record, runs_per_case: 1 },
      challenger: challenger.record,
      runtime,
    });
    expect(asymmetric.reasons).toContain("runs_asymmetry");
    // The first refusal rejected that version for good; each scenario needs a fresh challenger.
    const draftChallenger = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B");
    const draft = await update({
      tree,
      benchmark: { ...syntheticBenchmark, status: "draft" },
      baseline: base.record,
      challenger: draftChallenger.record,
      runtime,
    });
    expect(draft.reasons).toContain("benchmark_not_published");
    const mismatchChallenger = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B");
    const mismatched = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: { ...base.record, benchmark_content_sha256: "f".repeat(64) },
      challenger: mismatchChallenger.record,
      runtime,
    });
    expect(mismatched.reasons).toContain("benchmark_mismatch");
  });

  it("refuses an incomplete matrix and a tampered evaluation id", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evaluated(tree, "");
    const incomplete = await evaluated(tree, "RSI-GOOD-A");
    const voided: EvaluationRecord = {
      ...incomplete.record,
      metrics: null,
      evaluation_id: null,
      failure_code: "evaluation_failed",
    };
    const result = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: base.record,
      challenger: voided,
      runtime,
    });
    expect(result.reasons).toContain("incomplete_matrix");
    const tampered = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B");
    tampered.record.metrics!.score += 1;
    const tamperedResult = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: base.record,
      challenger: tampered.record,
      runtime,
    });
    expect(tamperedResult.reasons).toContain("evaluation_id_mismatch");
  });

  it("refuses failed records and out-of-range run scores on either side", async () => {
    const singleBenchmark: Benchmark = {
      id: "single-case",
      status: "published",
      cases: [{ id: "CASE-001", prompt: "Write the report." }],
    };
    const freshSingle = async () => {
      const tree = new CandidateTree({ "AGENTS.md": "0" });
      const ports = {
        rollout: {
          async run(input: { files: Record<string, string> }) {
            const output = input.files["AGENTS.md"] ?? "";
            return {
              output,
              cost_usd: 0.001 * output.length,
              duration_ms: 10,
              tokens: { input: 100, output: 20 },
            };
          },
        },
        evaluator: {
          async judge(input: { output: string }) {
            return { score: input.output === "70" ? 70 : 0 };
          },
        },
      };
      const baseline = await evaluate({
        benchmark: singleBenchmark,
        candidate: tree.current(),
        ...ports,
        runs_per_case: 2,
      });
      tree.attachEvaluation(baseline);
      const candidate = tree.commit(1, { "AGENTS.md": "70" });
      const challenger = await evaluate({
        benchmark: singleBenchmark,
        candidate,
        ...ports,
        runs_per_case: 2,
      });
      tree.attachEvaluation(challenger);
      return { tree, baseline, challenger };
    };

    const valid = await freshSingle();
    const approved = await update({
      tree: valid.tree,
      benchmark: singleBenchmark,
      baseline: valid.baseline,
      challenger: valid.challenger,
      runtime,
    });
    expect(approved.approved).toBe(true);

    const scenarios: Array<{
      name: string;
      mutate: (record: EvaluationRecord) => EvaluationRecord;
      reasons: string[];
    }> = [
      {
        name: "failure_code",
        mutate: (record) => ({ ...record, failure_code: "evaluation_failed" }),
        reasons: ["incomplete_matrix"],
      },
      {
        name: "failed_runs",
        mutate: (record) => ({
          ...record,
          failed_runs: [
            {
              case_id: "CASE-001",
              run_index: 0,
              failure_code: "evaluation_failed",
              reason: "boom",
            },
          ],
        }),
        reasons: ["incomplete_matrix"],
      },
      {
        name: "out-of-range scores",
        mutate: (record) => ({
          ...record,
          per_case: record.per_case.map((entry) => ({ ...entry, scores: [30, 110] })),
        }),
        reasons: ["invalid_score"],
      },
      {
        name: "non-finite score",
        mutate: (record) => ({
          ...record,
          per_case: record.per_case.map((entry) => ({
            ...entry,
            scores: [Number.NaN, entry.mean],
          })),
        }),
        reasons: ["invalid_score"],
      },
    ];
    for (const side of ["baseline", "challenger"] as const) {
      for (const scenario of scenarios) {
        const fresh = await freshSingle();
        const result = await update({
          tree: fresh.tree,
          benchmark: singleBenchmark,
          baseline: side === "baseline" ? scenario.mutate(fresh.baseline) : fresh.baseline,
          challenger: side === "challenger" ? scenario.mutate(fresh.challenger) : fresh.challenger,
          runtime,
        });
        expect(result.approved, `${side}: ${scenario.name}`).toBe(false);
        expect(result.reasons, `${side}: ${scenario.name}`).toEqual(scenario.reasons);
      }
    }
  });

  it("lets pareto refuse a cost regression that score_strict approves", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evaluated(tree, "RSI-OK");
    const challenger = await evaluated(tree, "RSI-GOOD-A RSI-GOOD-B");
    expect(challenger.record.metrics!.cost_usd).toBeGreaterThan(base.record.metrics!.cost_usd);
    const strict = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: base.record,
      challenger: challenger.record,
      runtime,
    });
    expect(strict.approved).toBe(true);
    const pareto = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: base.record,
      challenger: challenger.record,
      runtime,
      gate_policy: "pareto",
    });
    expect(pareto.approved).toBe(false);
    expect(pareto.reasons).toContain("not_pareto_improved");
  });

  it("honors a complete user override and refuses an incomplete one", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evaluated(tree, "RSI-OK");
    const challenger = await evaluated(tree, "");
    const override = {
      approved_by: "ada",
      approved_at: "2026-12-21T00:00:00.000Z",
      reason: "shipping the simpler prompt",
      acknowledged_regressions: ["CASE-001", "CASE-002"],
    };
    const approved = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: base.record,
      challenger: challenger.record,
      runtime,
      override,
    });
    expect(approved.approved).toBe(true);
    expect(approved.proof!.gate_decision).toBe("override_by_user");
    expect(approved.proof!.override).toEqual(override);
    expect(await verifyProofIntegrity(approved.proof!)).toBe(true);

    const tree2 = new CandidateTree({ "AGENTS.md": "" });
    const base2 = await evaluated(tree2, "RSI-OK");
    const challenger2 = await evaluated(tree2, "");
    const incomplete = await update({
      tree: tree2,
      benchmark: syntheticBenchmark,
      baseline: base2.record,
      challenger: challenger2.record,
      runtime,
      override: { ...override, reason: "" },
    });
    expect(incomplete.approved).toBe(false);
    expect(incomplete.reasons).toContain("override_incomplete");
  });

  it("refuses records whose per-case evidence is missing, duplicated or short", async () => {
    const mutations: Array<(r: EvaluationRecord) => EvaluationRecord> = [
      (r) => ({ ...r, per_case: [] }),
      (r) => ({ ...r, per_case: [...r.per_case.slice(0, 1), ...r.per_case.slice(0, 1)] }),
      (r) => ({ ...r, per_case: r.per_case.map((e) => ({ ...e, scores: e.scores.slice(0, 1) })) }),
    ];
    for (const mutate of mutations) {
      const tree = new CandidateTree({ "AGENTS.md": "" });
      const base = await evaluated(tree, "RSI-OK");
      const challenger = await evaluated(tree, "RSI-GOOD-A RSI-OK");
      const result = await update({
        tree,
        benchmark: syntheticBenchmark,
        baseline: base.record,
        challenger: mutate(challenger.record),
        runtime,
      });
      expect(result.approved).toBe(false);
      expect(result.reasons).toEqual(["incomplete_evidence"]);
    }
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evaluated(tree, "RSI-OK");
    const challenger = await evaluated(tree, "RSI-GOOD-A RSI-OK");
    const missingBaseline = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: { ...base.record, per_case: [] },
      challenger: challenger.record,
      runtime,
    });
    expect(missingBaseline.reasons).toEqual(["incomplete_evidence"]);

    const honestTree = new CandidateTree({ "AGENTS.md": "" });
    const honestBase = await evaluated(honestTree, "RSI-OK");
    const honestChallenger = await evaluated(honestTree, "RSI-GOOD-A RSI-OK");
    const honest = await update({
      tree: honestTree,
      benchmark: syntheticBenchmark,
      baseline: honestBase.record,
      challenger: honestChallenger.record,
      runtime,
    });
    expect(honest.approved).toBe(true);
  });

  it("refuses a tampered per-case mean or overall score even when the id is intact", async () => {
    const honestTree = new CandidateTree({ "AGENTS.md": "" });
    const honestBase = await evaluated(honestTree, "RSI-GOOD-B");
    const honestChallenger = await evaluated(honestTree, "RSI-GOOD-A RSI-OK");
    const honest = await update({
      tree: honestTree,
      benchmark: syntheticBenchmark,
      baseline: honestBase.record,
      challenger: honestChallenger.record,
      runtime,
    });
    expect(honest.reasons).toContain("per_case_regressions");

    // The mean is lifted but the individual runs still say 50: the evidence contradicts itself.
    const meanTree = new CandidateTree({ "AGENTS.md": "" });
    const meanBase = await evaluated(meanTree, "RSI-GOOD-B");
    const meanChallenger = await evaluated(meanTree, "RSI-GOOD-A RSI-OK");
    const liftedMean: EvaluationRecord = {
      ...meanChallenger.record,
      per_case: meanChallenger.record.per_case.map((entry) =>
        entry.case_id === "CASE-002" ? { ...entry, mean: 100 } : entry,
      ),
    };
    const meanResult = await update({
      tree: meanTree,
      benchmark: syntheticBenchmark,
      baseline: meanBase.record,
      challenger: liftedMean,
      runtime,
    });
    expect(meanResult.approved).toBe(false);
    expect(meanResult.reasons).toEqual(["inconsistent_evidence"]);
    expect(meanTree.current().version).toBe(1);

    // The overall score is lifted and the id resealed over the tampered metrics: the
    // recomputed score from the per-case means still exposes it.
    const scoreTree = new CandidateTree({ "AGENTS.md": "" });
    const scoreBase = await evaluated(scoreTree, "");
    const scoreChallenger = await evaluated(scoreTree, "RSI-GOOD-A RSI-GOOD-B");
    const liftedMetrics = { ...scoreChallenger.record.metrics!, score: 105 };
    const resealed: EvaluationRecord = {
      ...scoreChallenger.record,
      metrics: liftedMetrics,
      evaluation_id: await evaluationId({
        benchmark_content_sha256: scoreChallenger.record.benchmark_content_sha256,
        bundle_sha256: scoreChallenger.record.bundle_sha256,
        agent_state_version: scoreChallenger.record.agent_state_version,
        runs_per_case: scoreChallenger.record.runs_per_case,
        metrics: liftedMetrics,
      }),
    };
    const scoreResult = await update({
      tree: scoreTree,
      benchmark: syntheticBenchmark,
      baseline: scoreBase.record,
      challenger: resealed,
      runtime,
    });
    expect(scoreResult.reasons).toEqual(["inconsistent_evidence"]);

    // The baseline's evidence is held to the same standard.
    const baseTree = new CandidateTree({ "AGENTS.md": "" });
    const baseEvaluated = await evaluated(baseTree, "RSI-GOOD-B");
    const baseChallenger = await evaluated(baseTree, "RSI-GOOD-A RSI-GOOD-B");
    const liftedBaseline: EvaluationRecord = {
      ...baseEvaluated.record,
      per_case: baseEvaluated.record.per_case.map((entry) =>
        entry.case_id === "CASE-001" ? { ...entry, mean: entry.mean + 5 } : entry,
      ),
    };
    const baseResult = await update({
      tree: baseTree,
      benchmark: syntheticBenchmark,
      baseline: liftedBaseline,
      challenger: baseChallenger.record,
      runtime,
    });
    expect(baseResult.reasons).toEqual(["inconsistent_evidence"]);
  });

  it("refuses a record that was evaluated against another tree's candidate", async () => {
    const a = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const aRoot = await evaluateCurrent(a);
    a.commit(1, { "AGENTS.md": "A-two" });
    const b = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const foreign = await evaluated(b, "RSI-GOOD-A RSI-GOOD-B");
    const result = await update({
      tree: a,
      benchmark: syntheticBenchmark,
      baseline: aRoot,
      challenger: foreign.record,
      runtime,
    });
    expect(result.approved).toBe(false);
    expect(result.reasons).toEqual(["candidate_mismatch"]);
    // A foreign record must not burn this tree's unevaluated version.
    expect(a.current().version).toBe(1);
    expect(a.get(2).status).toBe("committed");
    expect(a.get(2).reject_reason).toBeNull();

    const c = new CandidateTree({ "AGENTS.md": "RSI-GOOD-A RSI-GOOD-B" });
    const foreignBaseline = await evaluateCurrent(c);
    const own = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    await evaluateCurrent(own);
    const ownChallenger = await evaluated(own, "RSI-GOOD-A RSI-GOOD-B");
    const baselineResult = await update({
      tree: own,
      benchmark: syntheticBenchmark,
      baseline: foreignBaseline,
      challenger: ownChallenger.record,
      runtime,
    });
    expect(baselineResult.reasons).toEqual(["candidate_mismatch"]);
    expect(own.current().version).toBe(1);
    expect(own.get(2).status).toBe("committed");
  });

  it("refuses the root as a challenger without ever rejecting it", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const root = await evaluateCurrent(tree);
    const result = await update({
      tree,
      benchmark: syntheticBenchmark,
      baseline: root,
      challenger: root,
      runtime,
    });
    expect(result.approved).toBe(false);
    expect(result.reasons).toContain("score_did_not_improve");
    expect(tree.get(1).status).toBe("committed");
    expect(tree.get(1).reject_reason).toBeNull();
    expect(tree.current().version).toBe(1);

    const tamperedTree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const tamperedRoot = await evaluateCurrent(tamperedTree);
    const tampered: EvaluationRecord = {
      ...tamperedRoot,
      per_case: tamperedRoot.per_case.map((entry) => ({ ...entry, mean: entry.mean + 1 })),
    };
    const tamperedResult = await update({
      tree: tamperedTree,
      benchmark: syntheticBenchmark,
      baseline: tamperedRoot,
      challenger: tampered,
      runtime,
    });
    expect(tamperedResult.reasons).toEqual(["inconsistent_evidence"]);
    expect(tamperedTree.get(1).status).toBe("committed");
    expect(tamperedTree.get(1).reject_reason).toBeNull();
    expect(tamperedTree.current().version).toBe(1);
  });
});
