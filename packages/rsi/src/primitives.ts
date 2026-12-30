/**
 * The three primitives. sample proposes candidates through a MutationPort and commits them
 * as tree versions; evaluate runs the full case×runs matrix through a RolloutPort and an
 * EvaluatorPort; update gates a challenger against a baseline and, on approval, rolls the
 * tree forward and seals a VerificationProof. All three are pure over their ports.
 */
import { benchmarkContentSha256, evaluationId, proofSha256, stateSha256 } from "./canonical.js";
import { promoteApproved, type CandidateTree } from "./candidate-tree.js";
import { copyFiles, copyMetrics } from "./copy.js";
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function validateRolloutResult(raw: unknown): {
  output: string;
  usage: {
    cost_usd: number;
    duration_ms: number;
    tokens: { input: number; output: number };
  };
} {
  if (!isPlainObject(raw)) {
    throw new Error("invalid rollout result: must be an object");
  }
  const { output, cost_usd, duration_ms, tokens } = raw;
  if (typeof output !== "string") {
    throw new Error("invalid rollout output: must be a string");
  }
  if (!isNonNegativeFinite(cost_usd)) {
    throw new Error(`invalid rollout usage: cost_usd must be a non-negative finite number`);
  }
  if (!isNonNegativeFinite(duration_ms)) {
    throw new Error(`invalid rollout usage: duration_ms must be a non-negative finite number`);
  }
  if (!isPlainObject(tokens)) {
    throw new Error("invalid rollout usage: tokens must be an object");
  }
  const { input, output: outputTokens } = tokens;
  if (!isNonNegativeInteger(input)) {
    throw new Error("invalid rollout usage: tokens.input must be a safe non-negative integer");
  }
  if (!isNonNegativeInteger(outputTokens)) {
    throw new Error("invalid rollout usage: tokens.output must be a safe non-negative integer");
  }
  return {
    output,
    usage: {
      cost_usd: normalizeZero(cost_usd),
      duration_ms: normalizeZero(duration_ms),
      tokens: {
        input: normalizeZero(input),
        output: normalizeZero(outputTokens),
      },
    },
  };
}

function validMetricsUsage(m: Metrics): boolean {
  return (
    m.cost_usd >= 0 &&
    m.duration_ms >= 0 &&
    Number.isSafeInteger(m.tokens.input) &&
    m.tokens.input >= 0 &&
    Number.isSafeInteger(m.tokens.output) &&
    m.tokens.output >= 0
  );
}

function validFailedRuns(
  items: readonly unknown[],
  caseIds: ReadonlySet<string>,
  runsPerCase: number,
): boolean {
  if (items.length === 0) return false;
  const seen = new Map<string, Set<number>>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (
      !isPlainObject(item) ||
      typeof item.case_id !== "string" ||
      !caseIds.has(item.case_id) ||
      !isNonNegativeInteger(item.run_index) ||
      item.run_index >= runsPerCase ||
      item.failure_code !== "evaluation_failed" ||
      typeof item.reason !== "string"
    ) {
      return false;
    }
    let runs = seen.get(item.case_id);
    if (!runs) {
      runs = new Set<number>();
      seen.set(item.case_id, runs);
    }
    if (runs.has(item.run_index)) return false;
    runs.add(item.run_index);
  }
  return true;
}

/** Runs tasks with at most `concurrency` in flight, results in task order. */
export async function runPool<T>(
  tasks: ReadonlyArray<() => Promise<T>>,
  concurrency: number = DEFAULT_CONCURRENCY,
): Promise<T[]> {
  if (!isPositiveInteger(concurrency)) {
    throw new Error("concurrency must be a positive integer");
  }
  const cap = Math.min(MAX_CONCURRENCY, concurrency);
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
  const {
    tree,
    mutation,
    bank,
    parent_version: parentVersion,
    count = 1,
    concurrency = DEFAULT_CONCURRENCY,
    seed: baseSeed,
    round,
    history: rawHistory,
  } = options;
  if (!isPositiveInteger(count)) throw new Error("count must be a positive integer");
  if (!isPositiveInteger(concurrency)) throw new Error("concurrency must be a positive integer");
  if (!isNonNegativeInteger(round)) throw new Error("round must be a non-negative integer");
  if (parentVersion !== undefined && !isPositiveInteger(parentVersion)) {
    throw new Error("parent_version must be a positive integer");
  }
  const parent = tree.get(parentVersion ?? tree.current().version);
  const rng = mulberry32(baseSeed);
  const seeds = Array.from({ length: count }, () => Math.floor(rng() * 4294967296));
  const lessons = bank.list();
  // Project once before any port runs. Each proposal receives its own copy below.
  const history = (rawHistory ?? []).map(({ agent_state_version, metrics }) => ({
    agent_state_version,
    metrics: metrics === null ? null : copyMetrics(metrics),
  }));
  const proposals = await runPool(
    seeds.map((seed) => async () => {
      const files = await mutation.propose({
        // A copy, so an in-place edit by the mutation port cannot corrupt the parent.
        parent: {
          agent_state_version: parent.agent_state_version,
          files: copyFiles(parent.files),
        },
        // Copies per proposal, so an in-place edit — even one followed by a throw —
        // cannot rewrite the bank's entries for later proposals or readers.
        lessons: lessons.map((entry) => ({ ...entry })),
        history: structuredClone(history),
        seed,
        round,
      });
      return copyFiles(files);
    }),
    concurrency,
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
  // Use explicit IEEE-754 multiplication (diff * diff) with left-to-right summation so
  // TypeScript and Python produce bit-for-bit identical floats without libm pow() drift.
  let sumSq = 0;
  for (const value of values) {
    const diff = value - mean;
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / values.length);
}

/**
 * Runs every case `runs_per_case` times and grades each output. Any missing cell — a rollout
 * or judge error, invalid rollout usage, an out-of-range score — voids the whole matrix:
 * metrics and evaluation_id come back null with a failure_code, never a partial average (PRFC-0019).
 */
export async function evaluate(options: EvaluateOptions): Promise<EvaluationRecord> {
  const {
    benchmark: rawBenchmark,
    candidate: rawCandidate,
    runs_per_case: runs = 2,
    rollout,
    evaluator,
    concurrency = DEFAULT_CONCURRENCY,
    bundle_sha256 = "absent",
  } = options;
  // Capture the candidate once at entry: every cell evaluates this same snapshot, so a
  // caller editing its candidate after the first run cannot mix scoring or seal a stale hash.
  const agentStateVersion = rawCandidate.agent_state_version;
  const files = copyFiles(rawCandidate.files);
  // Capture the benchmark once at entry, before any async yield, callback or digest: the id
  // and an ordered copy of every case (id, prompt and any other field the digest hashes) are
  // detached from the caller, so a mid-run edit to a prompt, a case id, the array or the
  // caller's options object cannot mix scoring or invalidate the run under the sealed digest.
  // Every later read uses this snapshot, never the caller.
  const benchmarkIsObject = isPlainObject(rawBenchmark);
  const rawCases = benchmarkIsObject ? rawBenchmark.cases : undefined;
  const hasCasesArray = Array.isArray(rawCases);
  let cloneFailed = false;
  let clonedCases: Benchmark["cases"] = [];
  if (hasCasesArray) {
    try {
      clonedCases = Array.from(rawCases, (c) => structuredClone(c));
    } catch {
      cloneFailed = true;
      clonedCases = [];
    }
  }
  let rawId: unknown = "";
  let rawStatus: unknown = "draft";
  if (benchmarkIsObject) {
    try {
      rawId = structuredClone(rawBenchmark.id);
      rawStatus = structuredClone(rawBenchmark.status);
    } catch {
      cloneFailed = true;
    }
  }
  const benchmark: Benchmark = {
    id: rawId as string,
    status: rawStatus as Benchmark["status"],
    cases: clonedCases,
  };
  let benchmarkSha = "";
  if (!cloneFailed) {
    try {
      benchmarkSha = await benchmarkContentSha256(benchmark);
    } catch {
      benchmarkSha = "";
    }
  }
  // Sealed before any cell runs: the record names the snapshot it was asked to evaluate.
  const stateSha = await stateSha256(files);
  const base = {
    evaluation_id: null,
    benchmark_id: benchmark.id,
    benchmark_content_sha256: benchmarkSha,
    agent_state_version: agentStateVersion,
    agent_state_sha256: stateSha,
    bundle_sha256,
    runs_per_case: runs,
    metrics: null,
    per_case: [],
    failed_runs: [],
  };
  if (
    cloneFailed ||
    !benchmarkIsObject ||
    typeof benchmark.id !== "string" ||
    !benchmark.id ||
    !hasCasesArray ||
    benchmark.cases.length === 0 ||
    benchmark.cases.some(
      (c) =>
        !isPlainObject(c) ||
        typeof c.id !== "string" ||
        !c.id ||
        typeof c.prompt !== "string" ||
        !c.prompt,
    ) ||
    new Set(benchmark.cases.map((c) => c.id)).size !== benchmark.cases.length ||
    !benchmarkSha
  ) {
    return { ...base, failure_code: "benchmark_invalid" };
  }
  if (
    !isPositiveInteger(runs) ||
    !isPositiveInteger(concurrency) ||
    typeof bundle_sha256 !== "string" ||
    !bundle_sha256
  ) {
    return { ...base, failure_code: "invalid_request" };
  }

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
        const raw = await rollout.run({
          // A copy per cell, so an in-place edit by the rollout port — even one that
          // throws — cannot change the candidate snapshot the tree holds.
          files: copyFiles(files),
          agent_state_version: agentStateVersion,
          // Only id and prompt cross the boundary: extra fields a caller attached
          // to a case (a rubric, say) must never reach the rollout port.
          case: { id: case_.id, prompt: case_.prompt },
          run_index,
        });
        // Snapshot and validate usage immediately on rollout return, before grading,
        // so negative values cannot cancel out and null/unknown cost is never treated as 0.
        const { output, usage } = validateRolloutResult(raw);
        const judged = await evaluator.judge({
          case_id: case_.id,
          prompt: case_.prompt,
          output,
          run_index,
        });
        if (!isPlainObject(judged)) {
          throw new Error("judge result must be an object");
        }
        const { score } = judged;
        if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) {
          throw new Error(`judge score out of range: ${score}`);
        }
        return {
          kind: "scored",
          case_id: case_.id,
          run_index,
          score: normalizeZero(score),
          rollout: usage,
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
  if (
    ![
      metrics.score,
      metrics.cost_usd,
      metrics.duration_ms,
      metrics.tokens.input,
      metrics.tokens.output,
    ].every(Number.isFinite) ||
    !validMetricsUsage(metrics)
  ) {
    return {
      ...base,
      failure_code: "evaluation_failed",
      failed_runs: [
        {
          case_id: benchmark.cases[0]!.id,
          run_index: 0,
          failure_code: "evaluation_failed",
          reason: "aggregated rollout usage overflowed finite bounds",
        },
      ],
    };
  }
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
    isPlainObject(override) &&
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
  let benchmark: Benchmark;
  let benchmarkCloneFailed = false;
  try {
    benchmark = structuredClone(options.benchmark);
  } catch {
    benchmark = null as unknown as Benchmark;
    benchmarkCloneFailed = true;
  }
  const runtime = structuredClone(options.runtime);
  const override = structuredClone(options.override);
  const { gate_policy: policy = "score_strict" } = options;
  const challengerVersion = isPlainObject(challenger)
    ? recordVersion(challenger.agent_state_version)
    : null;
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
    !isPlainObject(runtime) ||
    typeof runtime.provider !== "string" ||
    !runtime.provider ||
    typeof runtime.model_id !== "string" ||
    !runtime.model_id
  )
    return invalid("invalid_request");
  if (
    benchmarkCloneFailed ||
    !isPlainObject(benchmark) ||
    typeof benchmark.id !== "string" ||
    !benchmark.id ||
    !Array.isArray(benchmark.cases) ||
    !benchmark.cases.length ||
    Array.from(benchmark.cases).some(
      (c) =>
        !isPlainObject(c) ||
        typeof c.id !== "string" ||
        !c.id ||
        typeof c.prompt !== "string" ||
        !c.prompt,
    ) ||
    new Set(benchmark.cases.map((c) => c.id)).size !== benchmark.cases.length
  )
    return invalid("benchmark_mismatch");

  // Resolve both versions before yielding. An unrelated commit must not turn an
  // unknown version into a match halfway through validation.
  const baselineVersion = isPlainObject(baseline)
    ? recordVersion(baseline.agent_state_version)
    : null;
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

  const expectedIds = benchmark.cases.map((c) => c.id);
  const expectedIdSet = new Set(expectedIds);

  // Only a genuine evaluation_failed record with intact failed_runs evidence can
  // retire the challenger, and only after the other record passes every applicable
  // check. Non-evaluation failures (invalid_request, benchmark_invalid,
  // version_changed) and missing/corrupted failure evidence leave the tree unchanged.
  const completeRecords: EvaluationRecord[] = [];
  for (const record of [baseline, challenger]) {
    if (
      record.benchmark_id !== benchmark.id ||
      record.benchmark_content_sha256 !== baseline.benchmark_content_sha256
    )
      return invalid("benchmark_mismatch");
    if (
      !Number.isSafeInteger(record.runs_per_case) ||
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
        record.failure_code !== "evaluation_failed" ||
        !Array.isArray(record.per_case) ||
        record.per_case.length !== 0 ||
        typeof record.bundle_sha256 !== "string" ||
        !record.bundle_sha256 ||
        !validFailedRuns(record.failed_runs, expectedIdSet, record.runs_per_case)
      )
        return invalid("incomplete_matrix");
      continue;
    }
    const m = record.metrics;
    if (
      !isPlainObject(m) ||
      !isPlainObject(m.tokens) ||
      ![m.score, m.cost_usd, m.duration_ms, m.tokens.input, m.tokens.output].every(Number.isFinite)
    )
      return invalid("incomplete_matrix");
    if (!validMetricsUsage(m)) return invalid("invalid_usage");
    if (
      typeof record.bundle_sha256 !== "string" ||
      !record.bundle_sha256 ||
      typeof record.evaluation_id !== "string"
    )
      return invalid("evaluation_id_mismatch");
    completeRecords.push(record);
  }
  let benchmarkSha: string;
  try {
    benchmarkSha = await benchmarkContentSha256(benchmark);
  } catch {
    return invalid("benchmark_mismatch");
  }
  if (benchmarkSha !== baseline.benchmark_content_sha256) return invalid("benchmark_mismatch");
  if (benchmark.status !== "published") return invalid("benchmark_not_published");

  for (const record of completeRecords) {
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
  for (const record of completeRecords) {
    if (!Array.isArray(record.per_case)) return invalid("incomplete_evidence");
    const ids = Array.from(record.per_case, (entry) =>
      isPlainObject(entry) && typeof entry.case_id === "string" ? entry.case_id : undefined,
    );
    if (
      ids.length !== expectedIds.length ||
      new Set(ids).size !== ids.length ||
      expectedIds.some((id) => !ids.includes(id)) ||
      record.per_case.some(
        (entry) =>
          !isPlainObject(entry) ||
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
  for (const record of completeRecords) {
    for (const entry of record.per_case) {
      // Array iterators visit holes as undefined, unlike some() and reduce().
      for (const s of entry.scores) {
        if (!Number.isFinite(s) || s < 0 || s > 100) return invalid("invalid_score");
      }
    }
  }

  // Nor may the evidence contradict the metrics: every per-case mean, spread and the overall
  // score are recomputed from the individual runs, in benchmark order, left to right.
  for (const record of completeRecords) {
    const byId = new Map(record.per_case.map((entry) => [entry.case_id, entry]));
    for (const entry of record.per_case) {
      const mean = entry.scores.reduce((sum, s) => sum + s, 0) / entry.scores.length;
      if (
        mean !== entry.mean ||
        Math.min(...entry.scores) !== entry.min ||
        Math.max(...entry.scores) !== entry.max ||
        stddev(entry.scores, mean) !== entry.stddev
      ) {
        return invalid("inconsistent_evidence");
      }
    }
    const score = expectedIds.reduce((sum, id) => sum + byId.get(id)!.mean, 0) / expectedIds.length;
    if (score !== record.metrics!.score) return invalid("inconsistent_evidence");
  }

  if (completeRecords.length < 2) return refuse(["incomplete_matrix"]);

  const b = baseline.metrics!;
  const c = challenger.metrics!;
  const baselineCases = new Map(baseline.per_case.map((entry) => [entry.case_id, entry]));
  const challengerCases = new Map(challenger.per_case.map((entry) => [entry.case_id, entry]));
  const regressions: Regression[] = expectedIds.flatMap((caseId) => {
    const entry = baselineCases.get(caseId)!;
    const other = challengerCases.get(caseId)!;
    return other.mean < entry.mean
      ? [{ case_id: caseId, baseline_score: entry.mean, candidate_score: other.mean }]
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
