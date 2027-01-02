/**
 * Cross-SDK conformance (test/vectors.json, shared with python/tests).
 *
 * - Given the frozen vectors, When every digest is recomputed, Then each matches: JCS
 *   canonical forms, SHA-256, domain hashes, the mulberry32 stream, the evaluation ID and
 *   the proof integrity hash.
 * - Given the frozen synthetic OPRO trajectory, When the search replays from the vectors'
 *   own benchmark, script and seed, Then the report and the tree match the freeze exactly.
 * - Given the summation-parity recipe, When evaluate aggregates 10 identical runs, Then the
 *   full record equals the freeze (left-to-right floats, not compensated sums).
 * - Given the behavior recipes, When each gate/tree/seed scenario replays, Then reasons,
 *   failure codes, tie-breaks, rollback scope, evidence consistency, candidate identity,
 *   atomic rejection, the mutation copy and draws equal the freeze.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CandidateTree,
  ExperienceBank,
  canonicalize,
  domainHash,
  evaluate,
  evaluationId,
  mulberry32,
  oproSearch,
  proofSha256,
  sample,
  sha256Hex,
  update,
} from "../src/index.js";
import type {
  Benchmark,
  Candidate,
  EvaluationRecord,
  ExperienceEntry,
  MutationPort,
  Runtime,
} from "../src/index.js";

interface Vectors {
  benchmark: Benchmark;
  benchmark_content_sha256: string;
  canonical: Array<{ value: unknown; canonical: string }>;
  sha256: Array<{ input: string; hex: string }>;
  domain: Array<{ domain: string; payload: string; hex: string }>;
  rng: { seed: number; values: number[] };
  evaluation_id: { input: Parameters<typeof evaluationId>[0]; hex: string };
  evaluation_id_runs_float: { input: Parameters<typeof evaluationId>[0]; hex: string };
  proof: { unsigned: Parameters<typeof proofSha256>[0]; hex: string };
  opro_trajectory: {
    options: {
      rounds: number;
      candidates_per_round: number;
      runs_per_case: number;
      concurrency: number;
      seed: number;
    };
    root_files: Record<string, string>;
    mutation_script: string[][];
    runtime: Runtime;
    expected_report: unknown;
    expected_tree: unknown;
  };
  summation_parity: {
    benchmark: Benchmark;
    candidate: Candidate;
    runs_per_case: number;
    rollout_result: {
      output: string;
      cost_usd: number;
      duration_ms: number;
      tokens: { input: number; output: number };
    };
    judge_score: number;
    expected_record: EvaluationRecord;
  };
  behavior: {
    note: string;
    override_base: { approved_by: string; approved_at: string; reason: string };
    unknown_version: {
      challenger_agent_state_version: string;
      expected_reasons: string[];
      expected_approved: boolean;
    };
    malformed_version: {
      challenger_agent_state_version: string;
      expected_reasons: string[];
      expected_approved: boolean;
    };
    rejected_version: { expected_reasons: string[]; expected_approved: boolean };
    override_empty_ack: {
      acknowledged_regressions: string[];
      expected_reasons: string[];
      expected_approved: boolean;
      expected_regression_count: number;
    };
    override_partial_ack: {
      acknowledged_regressions: string[];
      expected_reasons: string[];
      expected_approved: boolean;
      expected_regression_count: number;
    };
    override_full_ack: {
      acknowledged_regressions: string[];
      expected_approved: boolean;
      expected_gate_decision: string;
    };
    runs_bool: { runs_per_case: boolean; expected_failure_code: string };
    runs_fraction: { runs_per_case: number; expected_failure_code: string };
    runs_float_integer: {
      runs_per_case: number;
      expected_runs_per_case: number;
      expected_evaluation_id: string;
    };
    best_tie_shuffled: { expected_best_version: number };
    rng_fractional_seed: { seed: number; values: number[] };
    rubric_isolation: {
      benchmark: Benchmark;
      expected_case_inputs: Record<string, { id: string; prompt: string }>;
    };
    incomplete_evidence: {
      baseline_content: string;
      challenger_content: string;
      expected_reasons: string[];
      expected_approved: boolean;
    };
    rollback_scope: {
      approved_content: string;
      evaluated_only_content: string;
      expected_refusal: string;
      expected_current_after_refusal: number;
      expected_current_at_root: number;
      expected_current_at_approved: number;
    };
    inconsistent_evidence: {
      baseline_content: string;
      challenger_content: string;
      tampered_case_id: string;
      tampered_mean: number;
      expected_reasons: string[];
      expected_approved: boolean;
      expected_current_version: number;
    };
    inconsistent_evidence_resealed_id: {
      challenger_content: string;
      score_lift: number;
      expected_reasons: string[];
      expected_approved: boolean;
    };
    candidate_mismatch: {
      root_content: string;
      unevaluated_content: string;
      foreign_content: string;
      expected_reasons: string[];
      expected_approved: boolean;
      expected_current_version: number;
      expected_challenger_status: string;
    };
    root_reject_atomic: {
      root_content: string;
      expected_gate_reasons: string[];
      expected_gate_approved: boolean;
      expected_refusal: string;
      expected_root_status: string;
      expected_current_version: number;
    };
    mutation_copy: {
      root_files: Record<string, string>;
      seed: number;
      expected_root_files: Record<string, string>;
      expected_child_files: Record<string, string>;
    };
    failed_record_refuses: {
      baseline_content: string;
      challenger_content: string;
      expected_reasons: string[];
      expected_approved: boolean;
    };
    invalid_score_refuses: {
      baseline_content: string;
      challenger_content: string;
      tampered_case_id: string;
      tampered_scores: number[];
      expected_reasons: string[];
      expected_approved: boolean;
    };
    root_reject_when_not_current: {
      root_content: string;
      approved_content: string;
      expected_refusal: string;
      expected_root_status: string;
      expected_current_before_reject: number;
      expected_current_after_reject: number;
      expected_rejected_version: number;
    };
    evaluation_copy: {
      root_content: string;
      runs_per_case: number;
      expected_seen_content: string;
      expected_root_files: Record<string, string>;
      expected_failure_code: string;
      expected_failed_runs: number;
    };
    lesson_copy: {
      lesson: Pick<ExperienceEntry, "text" | "agent_state_version" | "benchmark_id">;
      mutated_text: string;
      seed: number;
      expected_entry: ExperienceEntry;
    };
    boolean_scores: {
      judge_values: boolean[];
      expected_failure_code: string;
      expected_failure_reasons: string[];
      runs_per_case: number;
      baseline_content: string;
      challenger_content: string;
      tampered_case_id: string;
      tampered_score_sets: boolean[][];
      expected_update_reasons: string[];
      expected_update_approved: boolean;
    };
    negative_usage_cancellation: {
      files: Record<string, string>;
      runs_per_case: number;
      score: number;
      baseline_input_tokens: number[];
      challenger_input_tokens: number[];
      control_input_tokens: number[];
      cost_usd: number;
      duration_ms: number;
      output_tokens: number;
      expected_failure_code: string;
      expected_failed_run_indices: number[];
      expected_update_reasons: string[];
      expected_control_reasons: string[];
      expected_current_version: number;
    };
    null_cost_usage: {
      files: Record<string, string>;
      runs_per_case: number;
      score: number;
      cost_usd: null;
      duration_ms: number;
      tokens: { input: number; output: number };
      expected_failure_code: string;
      expected_failed_runs: number;
      expected_judge_calls: number;
    };
    tampered_negative_usage_resealed: {
      baseline_content: string;
      challenger_content: string;
      mutations: Array<{ field: string; value: number }>;
      expected_reasons: string[];
      expected_approved: boolean;
    };
    stddev_parity_and_failed_runs: {
      scores: number[];
      runs_per_case: number;
      baseline_input_tokens: number;
      challenger_input_tokens: number;
      cost_usd: number;
      duration_ms: number;
      output_tokens: number;
      expected_stddev: number;
      tampered_stddev: number;
      expected_baseline_evaluation_id: string;
      expected_challenger_evaluation_id: string;
      expected_proof_sha256: string;
      invalid_failed_runs: Array<{
        case_id: string;
        run_index: number;
        failure_code: "evaluation_failed";
        reason: string;
      }>;
    };
  };
}

const vectors = JSON.parse(
  readFileSync(new URL("./vectors.json", import.meta.url), "utf8"),
) as Vectors;

describe("frozen digests", () => {
  it("recomputes every canonical form, hash and RNG draw", async () => {
    for (const { value, canonical } of vectors.canonical) {
      expect(canonicalize(value)).toBe(canonical);
    }
    for (const { input, hex } of vectors.sha256) expect(await sha256Hex(input)).toBe(hex);
    for (const { domain, payload, hex } of vectors.domain) {
      expect(await domainHash(domain, payload)).toBe(hex);
    }
    const rng = mulberry32(vectors.rng.seed);
    expect(vectors.rng.values.map(() => rng())).toEqual(vectors.rng.values);
    expect(await evaluationId(vectors.evaluation_id.input)).toBe(vectors.evaluation_id.hex);
    // The float spelling 2.0 normalizes to the same ID as the integer 2 (cross-SDK parity).
    expect(
      await evaluationId({ ...vectors.evaluation_id_runs_float.input, runs_per_case: 2.0 }),
    ).toBe(vectors.evaluation_id_runs_float.hex);
    expect(await proofSha256(vectors.proof.unsigned)).toBe(vectors.proof.hex);
  });
});

describe("frozen OPRO trajectory", () => {
  it("replays the identical report and tree from the vectors' environment", async () => {
    const t = vectors.opro_trajectory;
    let call = 0;
    const mutation: MutationPort = {
      async propose(input) {
        const round = t.mutation_script[input.round - 1] ?? [];
        const content = round[call % Math.max(1, round.length)] ?? "";
        call += 1;
        return { "AGENTS.md": content };
      },
    };
    const tree = new CandidateTree(t.root_files);
    const report = await oproSearch({
      tree,
      bank: new ExperienceBank(),
      benchmark: vectors.benchmark,
      mutation,
      rollout: {
        async run(input) {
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
        async judge(input) {
          const good = input.case_id === "CASE-001" ? "RSI-GOOD-A" : "RSI-GOOD-B";
          return {
            score: input.output.includes(good) ? 100 : input.output.includes("RSI-OK") ? 50 : 0,
          };
        },
      },
      runtime: t.runtime,
      ...t.options,
    });
    expect(report).toEqual(t.expected_report);
    expect(tree.toJSON()).toEqual(t.expected_tree);
  });
});

function syntheticPorts() {
  return {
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
      async judge(input: { case_id: string; output: string }) {
        const good = input.case_id === "CASE-001" ? "RSI-GOOD-A" : "RSI-GOOD-B";
        return {
          score: input.output.includes(good) ? 100 : input.output.includes("RSI-OK") ? 50 : 0,
        };
      },
    },
  };
}

async function evalRoot(tree: CandidateTree): Promise<EvaluationRecord> {
  return evaluate({
    benchmark: vectors.benchmark,
    candidate: tree.get(1),
    ...syntheticPorts(),
    runs_per_case: 2,
  });
}

async function evalContent(tree: CandidateTree, content: string): Promise<EvaluationRecord> {
  const candidate = tree.commit(tree.current().version, { "AGENTS.md": content });
  const record = await evaluate({
    benchmark: vectors.benchmark,
    candidate,
    ...syntheticPorts(),
    runs_per_case: 2,
  });
  tree.attachEvaluation(record);
  return record;
}

describe("frozen summation parity", () => {
  it("aggregates 10 identical runs with left-to-right floats, not compensated sums", async () => {
    const s = vectors.summation_parity;
    const record = await evaluate({
      benchmark: s.benchmark,
      candidate: s.candidate,
      rollout: {
        async run() {
          return { ...s.rollout_result, tokens: { ...s.rollout_result.tokens } };
        },
      },
      evaluator: {
        async judge() {
          return { score: s.judge_score };
        },
      },
      runs_per_case: s.runs_per_case,
    });
    expect(record).toEqual(s.expected_record);
  });
});

describe("frozen gate behavior", () => {
  const b = vectors.behavior;
  const runtime = vectors.opro_trajectory.runtime;

  it("refuses an unknown or malformed challenger version without touching the tree", async () => {
    for (const scenario of [b.unknown_version, b.malformed_version]) {
      const tree = new CandidateTree({ "AGENTS.md": "" });
      const base = await evalRoot(tree);
      const result = await update({
        tree,
        benchmark: vectors.benchmark,
        baseline: base,
        challenger: { ...base, agent_state_version: scenario.challenger_agent_state_version },
        runtime,
      });
      expect(result.reasons).toEqual(scenario.expected_reasons);
      expect(result.approved).toBe(scenario.expected_approved);
      expect(tree.get(1).status).toBe("committed");
    }
  });

  it("refuses a rejected challenger version with a structured reason", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evalRoot(tree);
    const challenger = await evalContent(tree, "RSI-GOOD-A RSI-GOOD-B");
    tree.reject(2, "test");
    const result = await update({
      tree,
      benchmark: vectors.benchmark,
      baseline: base,
      challenger,
      runtime,
    });
    expect(result.reasons).toEqual(b.rejected_version.expected_reasons);
    expect(result.approved).toBe(b.rejected_version.expected_approved);
  });

  it("requires an override to acknowledge every regression it waives", async () => {
    for (const scenario of [b.override_empty_ack, b.override_partial_ack]) {
      const tree = new CandidateTree({ "AGENTS.md": "" });
      const base = await evalContent(tree, "RSI-OK");
      const challenger = await evalContent(tree, "");
      const result = await update({
        tree,
        benchmark: vectors.benchmark,
        baseline: base,
        challenger,
        runtime,
        override: {
          ...b.override_base,
          acknowledged_regressions: scenario.acknowledged_regressions,
        },
      });
      expect(result.reasons).toEqual(scenario.expected_reasons);
      expect(result.approved).toBe(scenario.expected_approved);
      expect(result.regressions).toHaveLength(scenario.expected_regression_count);
    }
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evalContent(tree, "RSI-OK");
    const challenger = await evalContent(tree, "");
    const full = await update({
      tree,
      benchmark: vectors.benchmark,
      baseline: base,
      challenger,
      runtime,
      override: {
        ...b.override_base,
        acknowledged_regressions: b.override_full_ack.acknowledged_regressions,
      },
    });
    expect(full.approved).toBe(b.override_full_ack.expected_approved);
    expect(full.proof?.gate_decision).toBe(b.override_full_ack.expected_gate_decision);
  });

  it("rejects boolean and fractional runs but accepts an integer-valued float", async () => {
    for (const scenario of [b.runs_bool, b.runs_fraction]) {
      const tree = new CandidateTree({ "AGENTS.md": "" });
      const record = await evaluate({
        benchmark: vectors.benchmark,
        candidate: tree.get(1),
        ...syntheticPorts(),
        runs_per_case: scenario.runs_per_case as number,
      });
      expect(record.failure_code).toBe(scenario.expected_failure_code);
      expect(record.metrics).toBeNull();
      expect(record.evaluation_id).toBeNull();
    }
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const record = await evaluate({
      benchmark: vectors.benchmark,
      candidate: tree.get(1),
      ...syntheticPorts(),
      runs_per_case: b.runs_float_integer.runs_per_case,
    });
    expect(record.runs_per_case).toBe(b.runs_float_integer.expected_runs_per_case);
    expect(record.evaluation_id).toBe(b.runs_float_integer.expected_evaluation_id);
  });

  it("tie-breaks to the older version even after a shuffled restore", async () => {
    const tree = new CandidateTree({ "AGENTS.md": "" });
    await evalContent(tree, "RSI-OK");
    await evalContent(tree, "RSI-OK");
    const json = tree.toJSON();
    json.candidates.reverse();
    const restored = CandidateTree.fromJSON(json);
    expect(restored.best()?.version).toBe(b.best_tie_shuffled.expected_best_version);
    expect(tree.best()?.version).toBe(b.best_tie_shuffled.expected_best_version);
  });

  it("truncates a fractional seed the way ToUint32 does", () => {
    const rng = mulberry32(b.rng_fractional_seed.seed);
    expect(b.rng_fractional_seed.values.map(() => rng())).toEqual(b.rng_fractional_seed.values);
  });

  it("keeps extra case fields away from the rollout port", async () => {
    const s = b.rubric_isolation;
    const seen: Record<string, { id: string; prompt: string }> = {};
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    await evaluate({
      benchmark: s.benchmark,
      candidate: tree.get(1),
      rollout: {
        async run(input) {
          seen[input.case.id] = input.case;
          const output = input.files["AGENTS.md"] ?? "";
          return {
            output,
            cost_usd: 0.001 * output.length,
            duration_ms: 10,
            tokens: { input: 100, output: 20 },
          };
        },
      },
      evaluator: syntheticPorts().evaluator,
      runs_per_case: 2,
    });
    expect(seen).toEqual(s.expected_case_inputs);
  });

  it("refuses incomplete per-case evidence even when metrics and ids are intact", async () => {
    const s = b.incomplete_evidence;
    const mutations: Array<(r: EvaluationRecord) => EvaluationRecord> = [
      (r) => ({ ...r, per_case: [] }),
      (r) => ({ ...r, per_case: [...r.per_case.slice(0, 1), ...r.per_case.slice(0, 1)] }),
      (r) => ({
        ...r,
        per_case: r.per_case.map((e) => ({ ...e, scores: e.scores.slice(0, 1) })),
      }),
    ];
    for (const mutate of mutations) {
      const tree = new CandidateTree({ "AGENTS.md": "" });
      const base = await evalContent(tree, s.baseline_content);
      const challenger = await evalContent(tree, s.challenger_content);
      const result = await update({
        tree,
        benchmark: vectors.benchmark,
        baseline: base,
        challenger: mutate(challenger),
        runtime,
      });
      expect(result.reasons).toEqual(s.expected_reasons);
      expect(result.approved).toBe(s.expected_approved);
    }
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evalContent(tree, s.baseline_content);
    const challenger = await evalContent(tree, s.challenger_content);
    const result = await update({
      tree,
      benchmark: vectors.benchmark,
      baseline: { ...base, per_case: [] },
      challenger,
      runtime,
    });
    expect(result.reasons).toEqual(s.expected_reasons);
  });

  it("rolls back only to the root or a gate-approved version, never an evaluated candidate", async () => {
    const s = b.rollback_scope;
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evalRoot(tree);
    const challenger = await evalContent(tree, s.approved_content);
    const result = await update({
      tree,
      benchmark: vectors.benchmark,
      baseline: base,
      challenger,
      runtime,
    });
    expect(result.approved).toBe(true);
    await evalContent(tree, s.evaluated_only_content);
    expect(() => tree.rollbackTo(3)).toThrow(s.expected_refusal);
    expect(tree.current().version).toBe(s.expected_current_after_refusal);
    tree.rollbackTo(1);
    expect(tree.current().version).toBe(s.expected_current_at_root);
    tree.rollbackTo(2);
    expect(tree.current().version).toBe(s.expected_current_at_approved);
  });

  it("refuses evidence whose means contradict the individual runs", async () => {
    const s = b.inconsistent_evidence;
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evalContent(tree, s.baseline_content);
    const challenger = await evalContent(tree, s.challenger_content);
    const lifted: EvaluationRecord = {
      ...challenger,
      per_case: challenger.per_case.map((e) =>
        e.case_id === s.tampered_case_id ? { ...e, mean: s.tampered_mean } : e,
      ),
    };
    const result = await update({
      tree,
      benchmark: vectors.benchmark,
      baseline: base,
      challenger: lifted,
      runtime,
    });
    expect(result.reasons).toEqual(s.expected_reasons);
    expect(result.approved).toBe(s.expected_approved);
    expect(tree.current().version).toBe(s.expected_current_version);
  });

  it("refuses a lifted overall score even when the evaluation id is resealed", async () => {
    const s = b.inconsistent_evidence_resealed_id;
    const tree = new CandidateTree({ "AGENTS.md": "" });
    const base = await evalRoot(tree);
    const challenger = await evalContent(tree, s.challenger_content);
    const liftedMetrics = {
      ...challenger.metrics!,
      score: challenger.metrics!.score + s.score_lift,
    };
    const resealed: EvaluationRecord = {
      ...challenger,
      metrics: liftedMetrics,
      evaluation_id: await evaluationId({
        benchmark_content_sha256: challenger.benchmark_content_sha256,
        bundle_sha256: challenger.bundle_sha256,
        agent_state_version: challenger.agent_state_version,
        runs_per_case: challenger.runs_per_case,
        metrics: liftedMetrics,
      }),
    };
    const result = await update({
      tree,
      benchmark: vectors.benchmark,
      baseline: base,
      challenger: resealed,
      runtime,
    });
    expect(result.reasons).toEqual(s.expected_reasons);
    expect(result.approved).toBe(s.expected_approved);
  });

  it("refuses another tree's record without burning the unevaluated candidate", async () => {
    const s = b.candidate_mismatch;
    const a = new CandidateTree({ "AGENTS.md": s.root_content });
    const aRoot = await evalRoot(a);
    a.commit(1, { "AGENTS.md": s.unevaluated_content });
    const other = new CandidateTree({ "AGENTS.md": s.root_content });
    const foreign = await evalContent(other, s.foreign_content);
    const result = await update({
      tree: a,
      benchmark: vectors.benchmark,
      baseline: aRoot,
      challenger: foreign,
      runtime,
    });
    expect(result.reasons).toEqual(s.expected_reasons);
    expect(result.approved).toBe(s.expected_approved);
    expect(a.current().version).toBe(s.expected_current_version);
    expect(a.get(2).status).toBe(s.expected_challenger_status);
    expect(a.get(2).reject_reason).toBeNull();
  });

  it("never rejects the root, through the gate or through reject itself", async () => {
    const s = b.root_reject_atomic;
    const tree = new CandidateTree({ "AGENTS.md": s.root_content });
    const root = await evalRoot(tree);
    const result = await update({
      tree,
      benchmark: vectors.benchmark,
      baseline: root,
      challenger: root,
      runtime,
    });
    expect(result.reasons).toEqual(s.expected_gate_reasons);
    expect(result.approved).toBe(s.expected_gate_approved);
    expect(() => tree.reject(1, "no")).toThrow(s.expected_refusal);
    expect(tree.get(1).status).toBe(s.expected_root_status);
    expect(tree.get(1).reject_reason).toBeNull();
    expect(tree.current().version).toBe(s.expected_current_version);
  });

  it("keeps the parent's files safe from an in-place mutation edit", async () => {
    const s = b.mutation_copy;
    const tree = new CandidateTree(s.root_files);
    const candidates = await sample({
      tree,
      bank: new ExperienceBank(),
      seed: s.seed,
      round: 1,
      mutation: {
        async propose(input) {
          input.parent.files["AGENTS.md"] = "corrupted";
          return { "AGENTS.md": "child" };
        },
      },
    });
    expect(tree.get(1).files).toEqual(s.expected_root_files);
    expect(candidates[0]!.files).toEqual(s.expected_child_files);
  });

  it("gives every proposal its own copy of the banked lessons", async () => {
    const s = b.lesson_copy;
    const tree = new CandidateTree({ "AGENTS.md": "root" });
    const bank = new ExperienceBank();
    await bank.append(s.lesson);
    await expect(
      sample({
        tree,
        bank,
        seed: s.seed,
        round: 1,
        mutation: {
          async propose(input) {
            input.lessons[0]!.text = s.mutated_text;
            throw new Error("proposal failed");
          },
        },
      }),
    ).rejects.toThrow("proposal failed");
    expect(bank.list()).toEqual([s.expected_entry]);
    const again = await bank.append({ ...s.lesson });
    expect(again).toEqual(s.expected_entry);
    expect(bank.list()).toEqual([s.expected_entry]);
  });

  it("gives every rollout its own snapshot copy when it edits files and fails", async () => {
    const s = b.evaluation_copy;
    const tree = new CandidateTree({ "AGENTS.md": s.root_content });
    const seen: string[] = [];
    const record = await evaluate({
      benchmark: vectors.benchmark,
      candidate: tree.current(),
      rollout: {
        async run(input) {
          seen.push(input.files["AGENTS.md"] ?? "");
          input.files["AGENTS.md"] = "corrupted";
          throw new Error("session crashed");
        },
      },
      evaluator: syntheticPorts().evaluator,
      runs_per_case: s.runs_per_case,
      concurrency: 1,
    });
    expect(record.failure_code).toBe(s.expected_failure_code);
    expect(record.failed_runs).toHaveLength(s.expected_failed_runs);
    expect(seen).toEqual(Array(s.expected_failed_runs).fill(s.expected_seen_content));
    expect(tree.get(1).files).toEqual(s.expected_root_files);
  });

  it("never rejects the root even when another version is current", async () => {
    const s = b.root_reject_when_not_current;
    const tree = new CandidateTree({ "AGENTS.md": s.root_content });
    const base = await evalRoot(tree);
    const challenger = await evalContent(tree, s.approved_content);
    const approved = await update({
      tree,
      benchmark: vectors.benchmark,
      baseline: base,
      challenger,
      runtime,
    });
    expect(approved.approved).toBe(true);
    expect(tree.current().version).toBe(s.expected_current_before_reject);
    expect(() => tree.reject(1, "retire")).toThrow(s.expected_refusal);
    expect(tree.get(1).status).toBe(s.expected_root_status);
    expect(tree.get(1).reject_reason).toBeNull();
    expect(tree.current().version).toBe(s.expected_current_before_reject);
    tree.reject(s.expected_rejected_version, "withdraw");
    expect(tree.current().version).toBe(s.expected_current_after_reject);
    expect(tree.get(s.expected_rejected_version).status).toBe("rejected");
  });

  it("refuses records that declare failed runs even with intact metrics", async () => {
    const s = b.failed_record_refuses;
    const mutations: Array<(record: EvaluationRecord) => EvaluationRecord> = [
      (record) => ({ ...record, failure_code: "evaluation_failed" }),
      (record) => ({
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
    ];
    for (const side of ["baseline", "challenger"] as const) {
      for (const mutate of mutations) {
        const tree = new CandidateTree({ "AGENTS.md": "" });
        const base = await evalContent(tree, s.baseline_content);
        const challenger = await evalContent(tree, s.challenger_content);
        const result = await update({
          tree,
          benchmark: vectors.benchmark,
          baseline: side === "baseline" ? mutate(base) : base,
          challenger: side === "challenger" ? mutate(challenger) : challenger,
          runtime,
        });
        expect(result.reasons).toEqual(s.expected_reasons);
        expect(result.approved).toBe(s.expected_approved);
      }
    }
  });

  it("rejects boolean judge scores and boolean run scores", async () => {
    const s = b.boolean_scores;
    const tree = new CandidateTree({ "AGENTS.md": "RSI-OK" });
    const oneCase: Benchmark = {
      ...vectors.benchmark,
      cases: vectors.benchmark.cases.slice(0, 1),
    };
    for (const [index, value] of s.judge_values.entries()) {
      const record = await evaluate({
        benchmark: oneCase,
        candidate: tree.get(1),
        rollout: syntheticPorts().rollout,
        evaluator: {
          async judge() {
            return { score: value as unknown as number };
          },
        },
        runs_per_case: s.runs_per_case,
      });
      expect(record.failure_code).toBe(s.expected_failure_code);
      expect(record.metrics).toBeNull();
      expect(record.evaluation_id).toBeNull();
      expect(record.failed_runs).toHaveLength(s.runs_per_case);
      expect(record.failed_runs.map((failed) => failed.reason)).toEqual(
        Array(s.runs_per_case).fill(s.expected_failure_reasons[index]),
      );
    }
    for (const scores of s.tampered_score_sets) {
      for (const side of ["baseline", "challenger"] as const) {
        const t = new CandidateTree({ "AGENTS.md": "" });
        const base = await evalContent(t, s.baseline_content);
        const challenger = await evalContent(t, s.challenger_content);
        const tamper = (record: EvaluationRecord): EvaluationRecord => ({
          ...record,
          per_case: record.per_case.map((entry) =>
            entry.case_id === s.tampered_case_id
              ? { ...entry, scores: [...scores] as unknown as number[] }
              : entry,
          ),
        });
        const result = await update({
          tree: t,
          benchmark: vectors.benchmark,
          baseline: side === "baseline" ? tamper(base) : base,
          challenger: side === "challenger" ? tamper(challenger) : challenger,
          runtime,
        });
        expect(result.reasons).toEqual(s.expected_update_reasons);
        expect(result.approved).toBe(s.expected_update_approved);
      }
    }
  });

  it("refuses out-of-range run scores on either side before trusting means", async () => {
    const s = b.invalid_score_refuses;
    for (const side of ["baseline", "challenger"] as const) {
      const tree = new CandidateTree({ "AGENTS.md": "" });
      const base = await evalContent(tree, s.baseline_content);
      const challenger = await evalContent(tree, s.challenger_content);
      const tamper = (record: EvaluationRecord): EvaluationRecord => ({
        ...record,
        per_case: record.per_case.map((entry) =>
          entry.case_id === s.tampered_case_id
            ? { ...entry, scores: [...s.tampered_scores] }
            : entry,
        ),
      });
      const result = await update({
        tree,
        benchmark: vectors.benchmark,
        baseline: side === "baseline" ? tamper(base) : base,
        challenger: side === "challenger" ? tamper(challenger) : challenger,
        runtime,
      });
      expect(result.reasons).toEqual(s.expected_reasons);
      expect(result.approved).toBe(s.expected_approved);
    }
  });

  it("voids per-rollout negative usage before aggregation so Pareto cannot promote cancellation", async () => {
    const s = b.negative_usage_cancellation;
    const oneCase: Benchmark = {
      ...vectors.benchmark,
      cases: vectors.benchmark.cases.slice(0, 1),
    };
    const tree = new CandidateTree(s.files);
    const runWith = (inputTokens: number[]) => ({
      async run({ run_index }: { run_index: number }) {
        return {
          output: "ok",
          cost_usd: s.cost_usd,
          duration_ms: s.duration_ms,
          tokens: { input: inputTokens[run_index]!, output: s.output_tokens },
        };
      },
    });
    const fixedJudge = {
      async judge() {
        return { score: s.score };
      },
    };
    const baseline = await evaluate({
      benchmark: oneCase,
      candidate: tree.get(1),
      rollout: runWith(s.baseline_input_tokens),
      evaluator: fixedJudge,
      runs_per_case: s.runs_per_case,
      concurrency: 1,
    });
    const v2 = tree.commit(1, s.files);
    const challenger = await evaluate({
      benchmark: oneCase,
      candidate: v2,
      rollout: runWith(s.challenger_input_tokens),
      evaluator: fixedJudge,
      runs_per_case: s.runs_per_case,
      concurrency: 1,
    });
    expect(challenger.failure_code).toBe(s.expected_failure_code);
    expect(challenger.metrics).toBeNull();
    expect(challenger.evaluation_id).toBeNull();
    expect(challenger.failed_runs.map((f) => f.run_index)).toEqual(s.expected_failed_run_indices);

    const gated = await update({
      tree,
      benchmark: oneCase,
      baseline,
      challenger,
      runtime,
      gate_policy: "pareto",
    });
    expect(gated.approved).toBe(false);
    expect(gated.reasons).toEqual(s.expected_update_reasons);
    expect(tree.current().version).toBe(s.expected_current_version);

    const v3 = tree.commit(1, s.files);
    const control = await evaluate({
      benchmark: oneCase,
      candidate: v3,
      rollout: runWith(s.control_input_tokens),
      evaluator: fixedJudge,
      runs_per_case: s.runs_per_case,
      concurrency: 1,
    });
    expect(control.failure_code).toBeNull();
    const controlGated = await update({
      tree,
      benchmark: oneCase,
      baseline,
      challenger: control,
      runtime,
      gate_policy: "pareto",
    });
    expect(controlGated.approved).toBe(false);
    expect(controlGated.reasons).toEqual(s.expected_control_reasons);
    expect(tree.current().version).toBe(s.expected_current_version);
  });

  it("voids null cost_usd per rollout without coercing to 0 or calling the judge", async () => {
    const s = b.null_cost_usage;
    const oneCase: Benchmark = {
      ...vectors.benchmark,
      cases: vectors.benchmark.cases.slice(0, 1),
    };
    const tree = new CandidateTree(s.files);
    let judgeCalls = 0;
    const record = await evaluate({
      benchmark: oneCase,
      candidate: tree.get(1),
      rollout: {
        async run() {
          return {
            output: "ok",
            cost_usd: s.cost_usd as unknown as number,
            duration_ms: s.duration_ms,
            tokens: { ...s.tokens },
          };
        },
      },
      evaluator: {
        async judge() {
          judgeCalls += 1;
          return { score: s.score };
        },
      },
      runs_per_case: s.runs_per_case,
      concurrency: 1,
    });
    expect(record.failure_code).toBe(s.expected_failure_code);
    expect(record.metrics).toBeNull();
    expect(record.evaluation_id).toBeNull();
    expect(record.failed_runs).toHaveLength(s.expected_failed_runs);
    expect(judgeCalls).toBe(s.expected_judge_calls);
  });

  it("refuses resealed records with negative or fractional usage without mutating the tree", async () => {
    const s = b.tampered_negative_usage_resealed;
    for (const { field, value } of s.mutations) {
      const tree = new CandidateTree({ "AGENTS.md": "" });
      const base = await evalContent(tree, s.baseline_content);
      const challenger = await evalContent(tree, s.challenger_content);
      const before = tree.toJSON();
      const tampered = structuredClone(challenger);
      if (field === "tokens.input") tampered.metrics!.tokens.input = value;
      else if (field === "tokens.output") tampered.metrics!.tokens.output = value;
      else if (field === "cost_usd") tampered.metrics!.cost_usd = value;
      else if (field === "duration_ms") tampered.metrics!.duration_ms = value;
      tampered.evaluation_id = await evaluationId({
        benchmark_content_sha256: tampered.benchmark_content_sha256,
        bundle_sha256: tampered.bundle_sha256,
        agent_state_version: tampered.agent_state_version,
        runs_per_case: tampered.runs_per_case,
        metrics: tampered.metrics!,
      });
      const result = await update({
        tree,
        benchmark: vectors.benchmark,
        baseline: base,
        challenger: tampered,
        runtime,
        gate_policy: "pareto",
      });
      expect(result.approved).toBe(s.expected_approved);
      expect(result.reasons).toEqual(s.expected_reasons);
      expect(tree.toJSON()).toEqual(before);
    }
  });

  it("pins exact stddev parity for [42.1, 63.6, 68.6] and rejects invalid failed_runs without mutating the tree", async () => {
    const s = b.stddev_parity_and_failed_runs;
    const oneCase: Benchmark = {
      ...vectors.benchmark,
      cases: vectors.benchmark.cases.slice(0, 1),
    };
    const tree = new CandidateTree({ "AGENTS.md": "baseline" });
    const v2 = tree.commit(1, { "AGENTS.md": "challenger" });
    const makeRollout = (inTok: number) => ({
      async run() {
        return {
          output: "ok",
          cost_usd: s.cost_usd,
          duration_ms: s.duration_ms,
          tokens: { input: inTok, output: s.output_tokens },
        };
      },
    });
    const judge = {
      async judge({ run_index }: { run_index: number }) {
        return { score: s.scores[run_index]! };
      },
    };
    const baseline = await evaluate({
      benchmark: oneCase,
      candidate: tree.get(1),
      rollout: makeRollout(s.baseline_input_tokens),
      evaluator: judge,
      runs_per_case: s.runs_per_case,
      concurrency: 1,
    });
    const challenger = await evaluate({
      benchmark: oneCase,
      candidate: v2,
      rollout: makeRollout(s.challenger_input_tokens),
      evaluator: judge,
      runs_per_case: s.runs_per_case,
      concurrency: 1,
    });
    expect(baseline.evaluation_id).toBe(s.expected_baseline_evaluation_id);
    expect(challenger.evaluation_id).toBe(s.expected_challenger_evaluation_id);
    expect(challenger.per_case[0]!.stddev).toBe(s.expected_stddev);

    const before = tree.toJSON();
    // 1-ULP tampered stddev must fail with inconsistent_evidence without mutating the tree.
    const tamperedStddev: EvaluationRecord = {
      ...challenger,
      per_case: [{ ...challenger.per_case[0]!, stddev: s.tampered_stddev }],
    };
    const tamperedRes = await update({
      tree,
      benchmark: oneCase,
      baseline,
      challenger: tamperedStddev,
      runtime,
      gate_policy: "pareto",
    });
    expect(tamperedRes.approved).toBe(false);
    expect(tamperedRes.reasons).toEqual(["inconsistent_evidence"]);
    expect(tree.toJSON()).toEqual(before);

    // Invalid failed_runs (missing/3) must fail with incomplete_matrix without rejecting v2.
    const invalidFailed: EvaluationRecord = {
      ...challenger,
      evaluation_id: null,
      metrics: null,
      per_case: [],
      failure_code: "evaluation_failed",
      failed_runs: s.invalid_failed_runs,
    };
    const invalidRes = await update({
      tree,
      benchmark: oneCase,
      baseline,
      challenger: invalidFailed,
      runtime,
      gate_policy: "pareto",
    });
    expect(invalidRes.approved).toBe(false);
    expect(invalidRes.reasons).toEqual(["incomplete_matrix"]);
    expect(tree.toJSON()).toEqual(before);

    // Real challenger still promotes cleanly with the frozen proof_sha256.
    const approved = await update({
      tree,
      benchmark: oneCase,
      baseline,
      challenger,
      runtime,
      gate_policy: "pareto",
    });
    expect(approved.approved).toBe(true);
    expect(approved.proof!.proof_sha256).toBe(s.expected_proof_sha256);
  });
});
