import {
  computeEvaluationId,
  computeProofSha256,
  DOMAIN_NAMES,
  signVerificationProof,
  verifyVerificationProof,
  type EvalEnvironment,
  type GatePolicy,
  type ProofDataCoverage,
  type ProofEvaluation,
  type ProofEvaluator,
  type ProofMetrics,
  type ProofOverride,
  type ProofRegression,
  type ProofRuntime,
  type ProofTarget,
  type VerificationProof,
} from "@prismshadow/rsi-protocol";
import type { ProofKeyStore } from "./key-store.js";

export interface CaseScoreComparison {
  case_id: string;
  baseline_score: number;
  candidate_score: number;
  reason?: string;
}

export interface SideEvaluationInput {
  time: string;
  agent_state_version: string;
  bundle_sha256: string | null;
  metrics: ProofMetrics;
  runs_per_case: number;
  data_coverage: ProofDataCoverage;
  /** Actual runs captured per case; every compared case must appear here. */
  case_runs: Readonly<Record<string, number>>;
}

export interface IssueProofInput {
  target: ProofTarget;
  benchmark_id: string;
  benchmark_content_sha256: string;
  benchmark_status: string;
  runtime: ProofRuntime;
  eval_environment: EvalEnvironment;
  evaluator: ProofEvaluator;
  skill_name: string;
  candidate_bundle_sha256: string;
  base_hash: string;
  baseline: SideEvaluationInput;
  candidate: SideEvaluationInput;
  case_scores: readonly CaseScoreComparison[];
  gate_policy: GatePolicy;
  override?: ProofOverride | null;
}

export type IssueProofResult =
  | {
      ok: true;
      proof: VerificationProof;
      delta: { score: number; cost_usd?: number | null; duration_ms?: number | null };
      regressions: ProofRegression[];
      pareto_improved: boolean;
    }
  | {
      ok: false;
      reasons: string[];
      delta: { score: number; cost_usd?: number | null; duration_ms?: number | null };
      regressions: ProofRegression[];
      pareto_improved: boolean;
    };

function roundDelta(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function nullableDelta(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a === undefined || a === null || b === undefined || b === null) return null;
  return roundDelta(b - a);
}

function isParetoImproved(
  baseline: ProofMetrics,
  candidate: ProofMetrics,
  regressions: readonly ProofRegression[],
): boolean {
  if (regressions.length > 0) return false;
  if (candidate.score < baseline.score) return false;
  let improved = candidate.score > baseline.score;

  if (baseline.cost_usd !== null && baseline.cost_usd !== undefined) {
    if (candidate.cost_usd === null || candidate.cost_usd === undefined) return false;
    if (candidate.cost_usd > baseline.cost_usd) return false;
    if (candidate.cost_usd < baseline.cost_usd) improved = true;
  }
  if (baseline.duration_ms !== null && baseline.duration_ms !== undefined) {
    if (candidate.duration_ms === null || candidate.duration_ms === undefined) return false;
    if (candidate.duration_ms > baseline.duration_ms) return false;
    if (candidate.duration_ms < baseline.duration_ms) improved = true;
  }
  return improved;
}

function buildSide(benchmarkSha: string, side: SideEvaluationInput): ProofEvaluation {
  return {
    evaluation_id: computeEvaluationId({
      benchmark_content_sha256: benchmarkSha,
      bundle_sha256: side.bundle_sha256,
      agent_state_version: side.agent_state_version,
      runs_per_case: side.runs_per_case,
      metrics: side.metrics,
    }),
    time: side.time,
    agent_state_version: side.agent_state_version,
    benchmark_content_sha256: benchmarkSha,
    bundle_sha256: side.bundle_sha256,
    metrics: side.metrics,
    runs_per_case: side.runs_per_case,
    data_coverage: side.data_coverage,
  };
}

function validateCoverageAndSymmetry(
  baseline: SideEvaluationInput,
  candidate: SideEvaluationInput,
  caseIds: readonly string[],
): string[] {
  const reasons: string[] = [];
  for (const [label, side] of [
    ["baseline", baseline],
    ["candidate", candidate],
  ] as const) {
    const cov = side.data_coverage;
    if (cov.sessions < 1) reasons.push(`${label}:sessions_empty`);
    if (cov.excluded_sessions !== 0) reasons.push(`${label}:sessions_excluded`);
    for (const domain of DOMAIN_NAMES) {
      const counts = cov.domains[domain];
      const sum = counts.available + counts.partial + counts.unavailable + counts.unknown;
      if (sum !== cov.sessions) reasons.push(`${label}:coverage_counts_inconsistent:${domain}`);
    }
    for (const domain of ["messages", "tool_calls"] as const) {
      if (cov.domains[domain].available !== cov.sessions) {
        reasons.push(`${label}:domain_not_fully_available:${domain}`);
      }
    }
    if (side.runs_per_case < 2) reasons.push(`${label}:runs_per_case_below_two`);
    for (const caseId of caseIds) {
      const runs = side.case_runs[caseId];
      if (runs === undefined) {
        reasons.push(`${label}:case_runs_missing:${caseId}`);
      } else if (runs !== side.runs_per_case) {
        reasons.push(`${label}:case_runs_mismatch:${caseId}`);
      }
    }
  }
  if (baseline.data_coverage.sessions !== candidate.data_coverage.sessions) {
    reasons.push("sessions_asymmetric");
  }
  for (const domain of DOMAIN_NAMES) {
    const baselineCounts = baseline.data_coverage.domains[domain];
    const candidateCounts = candidate.data_coverage.domains[domain];
    if (
      baselineCounts.available !== candidateCounts.available ||
      baselineCounts.partial !== candidateCounts.partial ||
      baselineCounts.unavailable !== candidateCounts.unavailable ||
      baselineCounts.unknown !== candidateCounts.unknown
    ) {
      reasons.push(`coverage_asymmetric:${domain}`);
    }
  }
  if (baseline.runs_per_case !== candidate.runs_per_case) {
    reasons.push("runs_per_case_asymmetric");
  }
  return reasons;
}

function overrideCoversAll(
  override: ProofOverride | null | undefined,
  regressions: readonly ProofRegression[],
): override is ProofOverride {
  if (override === undefined || override === null) return false;
  if (
    override.approved_by.trim() === "" ||
    override.approved_at.trim() === "" ||
    override.reason.trim() === ""
  ) {
    return false;
  }
  const acked = new Set(override.acknowledged_regressions);
  return regressions.every((r) => acked.has(r.case_id));
}

export function issueVerificationProof(
  input: IssueProofInput,
  keyStore: ProofKeyStore,
): IssueProofResult {
  const delta = {
    score: roundDelta(input.candidate.metrics.score - input.baseline.metrics.score),
    cost_usd: nullableDelta(input.baseline.metrics.cost_usd, input.candidate.metrics.cost_usd),
    duration_ms: nullableDelta(
      input.baseline.metrics.duration_ms,
      input.candidate.metrics.duration_ms,
    ),
  };
  const regressions: ProofRegression[] = input.case_scores
    .filter((entry) => entry.candidate_score < entry.baseline_score)
    .map((entry) => ({
      case_id: entry.case_id,
      baseline_score: entry.baseline_score,
      candidate_score: entry.candidate_score,
      ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
    }));
  const paretoImproved = isParetoImproved(
    input.baseline.metrics,
    input.candidate.metrics,
    regressions,
  );

  const reasons: string[] = [];
  const caseIds = input.case_scores.map((entry) => entry.case_id);
  if (new Set(caseIds).size !== caseIds.length) {
    reasons.push("case_scores_duplicate");
  }
  if (input.benchmark_status !== "published") {
    reasons.push(`benchmark_not_published:${input.benchmark_status}`);
  }
  if (input.candidate.bundle_sha256 !== input.candidate_bundle_sha256) {
    reasons.push("candidate_bundle_mismatch");
  }
  if ((input.baseline.bundle_sha256 ?? "absent") !== input.base_hash) {
    reasons.push("baseline_bundle_mismatch");
  }
  if (
    [input.runtime.provider, input.runtime.model_id, input.runtime.thinking].some(
      (value) => value.trim() === "",
    )
  ) {
    reasons.push("runtime_incomplete");
  }

  const coverageReasons = validateCoverageAndSymmetry(input.baseline, input.candidate, caseIds);
  reasons.push(...coverageReasons);

  if (regressions.length > 0) {
    reasons.push(`regressions_present:${regressions.length}`);
  }
  if (input.gate_policy === "score_strict") {
    if (!(delta.score > 0)) reasons.push("score_not_improved");
  } else if (!paretoImproved) {
    reasons.push("pareto_not_improved");
  }

  const hasOverride = input.override !== undefined && input.override !== null;
  let gateDecision: "approved" | "override_by_user";
  let effectiveOverride: ProofOverride | null = null;

  if (reasons.length === 0 && !hasOverride) {
    gateDecision = "approved";
  } else if (hasOverride) {
    const hardBlockers = reasons.filter(
      (r) =>
        r.startsWith("benchmark_not_published") ||
        r === "candidate_bundle_mismatch" ||
        r === "baseline_bundle_mismatch" ||
        r === "runtime_incomplete" ||
        r === "case_scores_duplicate",
    );
    if (hardBlockers.length > 0) {
      return {
        ok: false,
        reasons: hardBlockers,
        delta,
        regressions,
        pareto_improved: paretoImproved,
      };
    }
    if (!overrideCoversAll(input.override, regressions)) {
      return {
        ok: false,
        reasons: ["override_incomplete_or_unacknowledged_regression"],
        delta,
        regressions,
        pareto_improved: paretoImproved,
      };
    }
    gateDecision = "override_by_user";
    effectiveOverride = input.override;
  } else {
    return { ok: false, reasons, delta, regressions, pareto_improved: paretoImproved };
  }

  const unsigned = {
    proof_version: "1" as const,
    target: input.target,
    benchmark_id: input.benchmark_id,
    benchmark_content_sha256: input.benchmark_content_sha256,
    benchmark_status: input.benchmark_status,
    comparison_basis: "same_model_same_runs" as const,
    runtime: input.runtime,
    eval_environment: input.eval_environment,
    evaluator: input.evaluator,
    baseline: buildSide(input.benchmark_content_sha256, input.baseline),
    candidate: buildSide(input.benchmark_content_sha256, input.candidate),
    delta,
    gate_policy: input.gate_policy,
    pareto_improved: paretoImproved,
    regressions,
    gate_decision: gateDecision,
    override: effectiveOverride,
    candidate_hashes: { [input.skill_name]: input.candidate_bundle_sha256 },
  };
  const withDigest: VerificationProof = {
    ...unsigned,
    proof_sha256: computeProofSha256(unsigned),
  };
  const signingKey = keyStore.activeKey();
  const signed = signVerificationProof(withDigest, {
    key_id: signingKey.keyId,
    privateKey: signingKey.privateKeyPem,
  });

  const verdict = verifyVerificationProof(signed, {
    target: input.target,
    skills: [{ name: input.skill_name, bundle_sha256: input.candidate_bundle_sha256 }],
    base_hashes: { [input.skill_name]: input.base_hash },
    trusted_keys: keyStore.publicKeyMap(),
    require_signature: true,
  });
  if (!verdict.ok) {
    return {
      ok: false,
      reasons: [`self_verify_failed:${verdict.step}:${verdict.reason}`],
      delta,
      regressions,
      pareto_improved: paretoImproved,
    };
  }
  return {
    ok: true,
    proof: signed,
    delta,
    regressions,
    pareto_improved: paretoImproved,
  };
}
