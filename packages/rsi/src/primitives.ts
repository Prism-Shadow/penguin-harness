/**
 * The three primitives. sample proposes candidates through a MutationPort and commits them
 * as tree versions; evaluate runs the full case×runs matrix through a RolloutPort and an
 * EvaluatorPort; update gates a challenger against a baseline and, on approval, rolls the
 * tree forward and seals a VerificationProof. All three are pure over their ports.
 */
import { benchmarkContentSha256, evaluationId, proofSha256, stateSha256 } from "./canonical.js";
import { promoteApproved, type CandidateTree } from "./candidate-tree.js";
import { copyMetrics } from "./copy.js";
import type { ExperienceBank } from "./experience-bank.js";
import type { EvaluatorPort, MutationPort, RolloutPort } from "./ports.js";
import { mulberry32 } from "./rng.js";
import type {
  Benchmark,
  Candidate,
  CaseResult,
  EvaluationRecord,
  FailedRun,
  GateOverride,
  GatePolicy,
  Metrics,
  Regression,
  Runtime,
  UpdateResult,
  VerificationProof,
} from "./types.js";

/** PRFC-0019's concurrency bounds: default 4, never more than 8. */
export const DEFAULT_CONCURRENCY = 4;
export const MAX_CONCURRENCY = 8;

/** Runs tasks with at most `concurrency` in flight, results in task order. */
export async function runPool<T>(
  tasks: ReadonlyArray<() => Promise<T>>,
  concurrency: number = DEFAULT_CONCURRENCY,
): Promise<T[]> {
  const cap = Math.max(1, Math.min(MAX_CONCURRENCY, Math.floor(concurrency)));
  const results = new Array<T>(tasks.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < tasks.length) {
      const index = next++;
      results[index] = await tasks[index]!();
    }
  };
  await Promise.all(Array.from({ length: Math.min(cap, tasks.length) }, () => worker()));
  return results;
}

export interface SampleOptions {
  tree: CandidateTree;
  mutation: MutationPort;
  bank: ExperienceBank;
  parent_version?: number;
  count?: number;
  concurrency?: number;
  seed: number;
  round: number;
  history?: ReadonlyArray<{ agent_state_version: string; metrics: Metrics | null }>;
}

/**
 * Proposes `count` children of the parent (default: current) and commits them in proposal
 * order, so the same seed names the same versions regardless of how the pool interleaves.
 */
export async function sample(options: SampleOptions): Promise<Candidate[]> {
  const { tree, mutation, round } = options;
  const parent = tree.get(options.parent_version ?? tree.current().version);
  const count = Math.max(1, Math.floor(options.count ?? 1));
  const rng = mulberry32(options.seed);
  const seeds = Array.from({ length: count }, () => Math.floor(rng() * 4294967296));
  const lessons = options.bank.list();
  // Project once before any port runs. Each proposal receives its own copy below.
  const history = (options.history ?? []).map(({ agent_state_version, metrics }) => ({
    agent_state_version,
    metrics: metrics === null ? null : copyMetrics(metrics),
  }));
  const proposals = await runPool(
    seeds.map((seed) => async () => {
      const files = await mutation.propose({
        // A copy, so an in-place edit by the mutation port cannot corrupt the parent.
        parent: { agent_state_version: parent.agent_state_version, files: { ...parent.files } },
        // Copies per proposal, so an in-place edit — even one followed by a throw —
        // cannot rewrite the bank's entries for later proposals or readers.
        lessons: lessons.map((entry) => ({ ...entry })),
        history: structuredClone(history),
        seed,
        round,
      });
      return { ...files };
    }),
    options.concurrency,
  );
  return proposals.map((files) => tree.commit(parent.version, files, `round ${round}`));
}

export interface EvaluateOptions {
  benchmark: Benchmark;
  candidate: Candidate;
  rollout: RolloutPort;
  evaluator: EvaluatorPort;
  runs_per_case?: number;
  concurrency?: number;
  bundle_sha256?: string;
}

function stddev(values: readonly number[], mean: number): number {
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

/**
 * Runs every case `runs_per_case` times and grades each output. Any missing cell — a rollout
 * or judge error, an out-of-range score — voids the whole matrix: metrics and evaluation_id
 * come back null with a failure_code, never a partial average (PRFC-0019).
 */
export async function evaluate(options: EvaluateOptions): Promise<EvaluationRecord> {
  const { runs_per_case: runs = 2, rollout, evaluator, concurrency, bundle_sha256 } = options;
  // Capture the candidate once at entry: every cell evaluates this same snapshot, so a
  // caller editing its candidate after the first run cannot mix scoring or seal a stale hash.
  const agentStateVersion = options.candidate.agent_state_version;
  const files = { ...options.candidate.files };
  // Capture the benchmark once at entry, before any async yield, callback or digest: the id
  // and an ordered copy of every case (id, prompt and any other field the digest hashes) are
  // detached from the caller, so a mid-run edit to a prompt, a case id or the array cannot mix
  // scoring under the digest sealed here. Every later read uses this snapshot, never the caller.
  const benchmark: Benchmark = {
    id: options.benchmark.id,
    status: options.benchmark.status,
    cases: options.benchmark.cases.map((c) => ({ ...c })),
  };
  const benchmarkSha = await benchmarkContentSha256(benchmark);
  // Sealed before any cell runs: the record names the snapshot it was asked to evaluate.
  const stateSha = await stateSha256(files);
  const base = {
    evaluation_id: null,
    benchmark_id: benchmark.id,
    benchmark_content_sha256: benchmarkSha,
    agent_state_version: agentStateVersion,
    agent_state_sha256: stateSha,
    bundle_sha256: bundle_sha256 ?? "absent",
    runs_per_case: runs,
    metrics: null,
    per_case: [],
    failed_runs: [],
  };
  const ids = benchmark.cases.map((c) => c.id);
  if (
    benchmark.cases.length === 0 ||
    new Set(ids).size !== ids.length ||
    benchmark.cases.some((c) => !c.id || !c.prompt)
  ) {
    return { ...base, failure_code: "benchmark_invalid" };
  }
  if (!Number.isInteger(runs) || runs < 1) return { ...base, failure_code: "invalid_request" };

  const cells = benchmark.cases.flatMap((case_) =>
    Array.from({ length: runs }, (_, run_index) => ({ case_, run_index })),
  );
  type Outcome =
    | {
        kind: "scored";
        case_id: string;
        run_index: number;
        score: number;
        rollout: {
          cost_usd: number;
          duration_ms: number;
          tokens: { input: number; output: number };
        };
      }
    | { kind: "failed"; failed: FailedRun };
  const outcomes = await runPool<Outcome>(
    cells.map(({ case_, run_index }) => async () => {
      try {
        const {
          output,
          cost_usd,
          duration_ms,
          tokens: { input, output: outputTokens },
        } = await rollout.run({
          // A copy per cell, so an in-place edit by the rollout port — even one that
          // throws — cannot change the candidate snapshot the tree holds.
          files: { ...files },
          agent_state_version: agentStateVersion,
          // Only id and prompt cross the boundary: extra fields a caller attached
          // to a case (a rubric, say) must never reach the rollout port.
          case: { id: case_.id, prompt: case_.prompt },
          run_index,
        });
        const { score } = await evaluator.judge({
          case_id: case_.id,
          prompt: case_.prompt,
          output,
          run_index,
        });
        if (!Number.isFinite(score) || score < 0 || score > 100) {
          throw new Error(`judge score out of range: ${score}`);
        }
        return {
          kind: "scored",
          case_id: case_.id,
          run_index,
          score,
          rollout: { cost_usd, duration_ms, tokens: { input, output: outputTokens } },
        };
      } catch (error) {
        const failed: FailedRun = {
          case_id: case_.id,
          run_index,
          failure_code: "evaluation_failed",
          reason: error instanceof Error ? error.message : String(error),
        };
        return { kind: "failed", failed };
      }
    }),
    concurrency,
  );

  const failedRuns = outcomes.flatMap((o) => (o.kind === "failed" ? [o.failed] : []));
  if (failedRuns.length > 0) {
    return { ...base, failure_code: "evaluation_failed", failed_runs: failedRuns };
  }
  const scored = outcomes.flatMap((o) => (o.kind === "scored" ? [o] : []));
  const perCase: CaseResult[] = benchmark.cases.map((case_) => {
    const scores = scored
      .filter((o) => o.case_id === case_.id)
      .sort((a, b) => a.run_index - b.run_index)
      .map((o) => o.score);
    const mean = scores.reduce((sum, s) => sum + s, 0) / scores.length;
    return {
      case_id: case_.id,
      scores,
      mean,
      stddev: stddev(scores, mean),
      min: Math.min(...scores),
      max: Math.max(...scores),
    };
  });
  const metrics: Metrics = {
    score: perCase.reduce((sum, c) => sum + c.mean, 0) / perCase.length,
    cost_usd: scored.reduce((sum, o) => sum + o.rollout.cost_usd, 0),
    duration_ms: scored.reduce((sum, o) => sum + o.rollout.duration_ms, 0),
    tokens: {
      input: scored.reduce((sum, o) => sum + o.rollout.tokens.input, 0),
      output: scored.reduce((sum, o) => sum + o.rollout.tokens.output, 0),
    },
  };
  const id = await evaluationId({
    benchmark_content_sha256: benchmarkSha,
    bundle_sha256: base.bundle_sha256,
    agent_state_version: agentStateVersion,
    runs_per_case: runs,
    metrics,
  });
  return { ...base, evaluation_id: id, metrics, per_case: perCase, failure_code: null };
}

export interface UpdateOptions {
  tree: CandidateTree;
  benchmark: Benchmark;
  baseline: EvaluationRecord;
  challenger: EvaluationRecord;
  runtime: Runtime;
  gate_policy?: GatePolicy;
  override?: GateOverride | null;
}

function completeOverride(override: GateOverride | null | undefined): override is GateOverride {
  return (
    !!override &&
    [override.approved_by, override.approved_at, override.reason].every(
      (value) => typeof value === "string" && value.length > 0,
    ) &&
    Array.isArray(override.acknowledged_regressions) &&
    Array.from(override.acknowledged_regressions).every((id) => typeof id === "string")
  );
}

/** The version a record's agent_state_version names, or null when it names none. */
function recordVersion(agentStateVersion: string): number | null {
  if (typeof agentStateVersion !== "string") return null;
  const match = /^v([1-9]\d*)$/.exec(agentStateVersion);
  return match ? Number(match[1]) : null;
}

/**
 * The deterministic gate (PRFC-0028's checklist, reduced to what a direct rollout has):
 * records bound to the tree's candidate snapshots, complete matrices, one published
 * benchmark on both sides, symmetric runs_per_case >= 2, intact evaluation IDs, complete
 * per-case evidence whose means and overall score agree with the individual runs, then
 * score_strict / pareto / a complete user override. Approval rolls the tree to the
 * challenger and seals a proof. Malformed input leaves the tree unchanged.
 */
export async function update(options: UpdateOptions): Promise<UpdateResult> {
  // Keep the live tree, but own every value read across digest awaits.
  const { tree } = options;
  const baseline = structuredClone(options.baseline);
  const challenger = structuredClone(options.challenger);
  const benchmark = structuredClone(options.benchmark);
  const runtime = structuredClone(options.runtime);
  const override = structuredClone(options.override);
  const { gate_policy: policy = "score_strict" } = options;
  const challengerVersion = recordVersion(challenger?.agent_state_version);
  const invalid = (reason: string): UpdateResult => ({
    approved: false,
    proof: null,
    regressions: [],
    reasons: [reason],
  });
  if (challengerVersion === null || !tree.has(challengerVersion)) return invalid("unknown_version");
  if (tree.get(challengerVersion).status === "rejected") return invalid("version_rejected");

  if (
    (policy !== "score_strict" && policy !== "pareto") ||
    typeof runtime?.provider !== "string" ||
    typeof runtime?.model_id !== "string"
  )
    return invalid("invalid_request");
  if (
    typeof benchmark?.id !== "string" ||
    !Array.isArray(benchmark.cases) ||
    !benchmark.cases.length ||
    Array.from(benchmark.cases).some(
      (c) => typeof c?.id !== "string" || !c.id || typeof c.prompt !== "string" || !c.prompt,
    )
  )
    return invalid("benchmark_mismatch");

  // Resolve both versions before yielding. An unrelated commit must not turn an
  // unknown version into a match halfway through validation.
  const baselineVersion = recordVersion(baseline?.agent_state_version);
  if (baselineVersion === null || !tree.has(baselineVersion)) return invalid("candidate_mismatch");
  const [baseHash, candidateHash] = await Promise.all([
    stateSha256(tree.get(baselineVersion).files),
    stateSha256(tree.get(challengerVersion).files),
  ]);
  if (baseline.agent_state_sha256 !== baseHash || challenger.agent_state_sha256 !== candidateHash)
    return invalid("candidate_mismatch");

  const refuse = (reasons: string[], regressions: Regression[] = []): UpdateResult => {
    // The root is never rejected: it is the fallback every retreat depends on.
    if (challengerVersion !== 1 && tree.get(challengerVersion).status !== "rejected") {
      tree.reject(challengerVersion, reasons.join("; "));
    }
    return { approved: false, proof: null, regressions, reasons };
  };

  let failed = false;
  // A malformed replay says nothing about the candidate. Only an actual
  // failed evaluation or a policy refusal consumes its version.
  for (const record of [baseline, challenger]) {
    if (
      record.benchmark_id !== benchmark.id ||
      record.benchmark_content_sha256 !== baseline.benchmark_content_sha256
    )
      return invalid("benchmark_mismatch");
    if (
      !Number.isInteger(record.runs_per_case) ||
      record.runs_per_case < 2 ||
      record.runs_per_case !== baseline.runs_per_case
    )
      return invalid("runs_asymmetry");
    if (!Array.isArray(record.failed_runs) || typeof record.failure_code === "undefined")
      return invalid("incomplete_matrix");
    if (record.failure_code !== null || record.failed_runs.length) {
      if (
        record.metrics !== null ||
        record.evaluation_id !== null ||
        !["invalid_request", "benchmark_invalid", "version_changed", "evaluation_failed"].includes(
          record.failure_code ?? "",
        ) ||
        !Array.isArray(record.per_case) ||
        record.per_case.length !== 0 ||
        typeof record.bundle_sha256 !== "string"
      )
        return invalid("incomplete_matrix");
      failed = true;
      continue;
    }
    const m = record.metrics;
    if (
      !m ||
      ![m.score, m.cost_usd, m.duration_ms, m.tokens?.input, m.tokens?.output].every(
        Number.isFinite,
      )
    )
      return invalid("incomplete_matrix");
    if (typeof record.bundle_sha256 !== "string" || typeof record.evaluation_id !== "string")
      return invalid("evaluation_id_mismatch");
  }
  if ((await benchmarkContentSha256(benchmark)) !== baseline.benchmark_content_sha256)
    return invalid("benchmark_mismatch");
  if (benchmark.status !== "published") return invalid("benchmark_not_published");
  if (failed) return refuse(["incomplete_matrix"]);

  const b = baseline.metrics!;
  const c = challenger.metrics!;
  for (const record of [baseline, challenger]) {
    const recomputed = await evaluationId({
      benchmark_content_sha256: record.benchmark_content_sha256,
      bundle_sha256: record.bundle_sha256,
      agent_state_version: record.agent_state_version,
      runs_per_case: record.runs_per_case,
      metrics: record.metrics!,
    });
    if (recomputed !== record.evaluation_id) return invalid("evaluation_id_mismatch");
  }

  // The evaluation ID seals the metrics, not the per-case evidence: a record with
  // intact metrics but missing, duplicated or short per_case entries must not pass.
  const expectedIds = benchmark.cases.map((c) => c.id);
  for (const record of [baseline, challenger]) {
    if (!Array.isArray(record.per_case)) return invalid("incomplete_evidence");
    const ids = Array.from(record.per_case, (entry) => entry?.case_id);
    if (
      ids.length !== expectedIds.length ||
      new Set(ids).size !== ids.length ||
      expectedIds.some((id) => !ids.includes(id)) ||
      record.per_case.some(
        (entry) =>
          !Array.isArray(entry.scores) ||
          entry.scores.length !== record.runs_per_case ||
          ![entry.min, entry.max, entry.stddev].every(Number.isFinite),
      )
    ) {
      return invalid("incomplete_evidence");
    }
  }

  // Every individual run must be a finite score in 0–100 before its mean is trusted:
  // a record with an out-of-range score is void whatever its means say.
  for (const record of [baseline, challenger]) {
    for (const entry of record.per_case) {
      // Array iterators visit holes as undefined, unlike some() and reduce().
      for (const s of entry.scores) {
        if (!Number.isFinite(s) || s < 0 || s > 100) return invalid("invalid_score");
      }
    }
  }

  // Nor may the evidence contradict the metrics: every per-case mean and the overall
  // score are recomputed from the individual runs, in benchmark order, left to right.
  for (const record of [baseline, challenger]) {
    const byId = new Map(record.per_case.map((entry) => [entry.case_id, entry]));
    for (const entry of record.per_case) {
      const mean = entry.scores.reduce((sum, s) => sum + s, 0) / entry.scores.length;
      if (mean !== entry.mean) return invalid("inconsistent_evidence");
    }
    const score = expectedIds.reduce((sum, id) => sum + byId.get(id)!.mean, 0) / expectedIds.length;
    if (score !== record.metrics!.score) return invalid("inconsistent_evidence");
  }

  const challengerCases = new Map(challenger.per_case.map((entry) => [entry.case_id, entry]));
  const regressions: Regression[] = baseline.per_case.flatMap((entry) => {
    const other = challengerCases.get(entry.case_id);
    return other && other.mean < entry.mean
      ? [{ case_id: entry.case_id, baseline_score: entry.mean, candidate_score: other.mean }]
      : [];
  });
  const delta = {
    score: c.score - b.score,
    cost_usd: c.cost_usd - b.cost_usd,
    duration_ms: c.duration_ms - b.duration_ms,
  };
  const tokensRegress = c.tokens.input > b.tokens.input || c.tokens.output > b.tokens.output;
  const tokensImprove = c.tokens.input < b.tokens.input || c.tokens.output < b.tokens.output;
  const metricRegresses =
    delta.score < 0 || delta.cost_usd > 0 || delta.duration_ms > 0 || tokensRegress;
  const metricImproves =
    delta.score > 0 || delta.cost_usd < 0 || delta.duration_ms < 0 || tokensImprove;
  const paretoImproved = !metricRegresses && metricImproves;

  const reasons: string[] = [];
  let decision: VerificationProof["gate_decision"];
  if (override != null) {
    if (!completeOverride(override)) return { ...invalid("override_incomplete"), regressions };
    // An override speaks for the regressions it acknowledges; unlisted ones are not waived.
    const acknowledged = new Set(override.acknowledged_regressions);
    if (regressions.some((r) => !acknowledged.has(r.case_id))) {
      return refuse(["override_unacknowledged"], regressions);
    }
    decision = "override_by_user";
  } else if (policy === "score_strict") {
    if (delta.score <= 0) reasons.push("score_did_not_improve");
    if (regressions.length > 0) reasons.push("per_case_regressions");
    decision = reasons.length === 0 ? "approved" : "rejected";
  } else {
    if (!paretoImproved) reasons.push("not_pareto_improved");
    if (regressions.length > 0) reasons.push("per_case_regressions");
    decision = reasons.length === 0 ? "approved" : "rejected";
  }
  if (decision === "rejected") return refuse(reasons, regressions);

  const side = (record: EvaluationRecord): VerificationProof["baseline"] => ({
    evaluation_id: record.evaluation_id!,
    agent_state_version: record.agent_state_version,
    benchmark_content_sha256: record.benchmark_content_sha256,
    bundle_sha256: record.bundle_sha256,
    metrics: record.metrics!,
    runs_per_case: record.runs_per_case,
  });
  const unsigned: Omit<VerificationProof, "proof_sha256"> = {
    proof_version: "1",
    benchmark_id: benchmark.id,
    benchmark_content_sha256: baseline.benchmark_content_sha256,
    benchmark_status: "published",
    comparison_basis: "same_model_same_runs",
    runtime,
    baseline: side(baseline),
    candidate: side(challenger),
    delta,
    gate_policy: policy,
    pareto_improved: paretoImproved,
    regressions: structuredClone(regressions),
    gate_decision: decision,
    override: decision === "override_by_user" ? (override ?? null) : null,
  };
  const proof: VerificationProof = { ...unsigned, proof_sha256: await proofSha256(unsigned) };
  // Promotion happens only after the proof is fully constructed and serialized: a runtime
  // that fails JCS throws here, leaving current/effective/evaluations/rollback untouched and
  // the approval retryable.
  // Versions and their files are immutable, but a host can withdraw a version
  // while the gate is hashing. Check again without yielding before promotion.
  if (tree.get(challengerVersion).status === "rejected") return invalid("version_rejected");
  promoteApproved(tree, challengerVersion);
  return { approved: true, proof, regressions, reasons: [] };
}
