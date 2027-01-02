/**
 * The wire vocabulary of the RSI Simple APIs, aligned with PRFC-0028 (UEP): metrics,
 * evaluation records and verification proofs use the same field names and the same
 * canonical-hash formulas, so a record produced here can be checked by a UEP adapter.
 */

/** What one evaluation aggregates. `score` is 0–100; the rest are sums over all runs. */
export interface Metrics {
  score: number;
  cost_usd: number;
  duration_ms: number;
  tokens: { input: number; output: number };
}

/**
 * One benchmark case as the candidate sees it: a prompt and nothing else. The rubric lives
 * with the EvaluatorPort, never in the case, so a mutation cannot read what it is graded on.
 */
export interface BenchmarkCase {
  id: string;
  prompt: string;
}

/** A benchmark's content is its id and cases; `status` gates the update proof, not the hash. */
export interface Benchmark {
  id: string;
  status: "draft" | "published";
  cases: BenchmarkCase[];
}

/** The failure codes of PRFC-0019's evaluation contract. */
export type FailureCode =
  "invalid_request" | "benchmark_invalid" | "version_changed" | "evaluation_failed";

/** One case's completed run scores and their spread. */
export interface CaseResult {
  case_id: string;
  scores: number[];
  mean: number;
  stddev: number;
  min: number;
  max: number;
}

/** A run that could not produce a score; its matrix cell is missing, never averaged in. */
export interface FailedRun {
  case_id: string;
  run_index: number;
  failure_code: FailureCode;
  reason: string;
}

/**
 * The result of evaluating one candidate on one benchmark. A complete case×runs matrix
 * yields metrics and an evaluation_id; any missing cell yields null for both and a
 * failure_code — an incomplete matrix is never averaged (PRFC-0019).
 */
export interface EvaluationRecord {
  evaluation_id: string | null;
  benchmark_id: string;
  benchmark_content_sha256: string;
  agent_state_version: string;
  /** The rsi-state-v1 hash of the evaluated file set; binds the record to that exact snapshot. */
  agent_state_sha256: string;
  /** "absent" when no Skill bundle rides along with the agent state. */
  bundle_sha256: string;
  runs_per_case: number;
  metrics: Metrics | null;
  per_case: CaseResult[];
  failure_code: FailureCode | null;
  failed_runs: FailedRun[];
}

/** One node of the candidate tree: a versioned agent-state file set. */
export interface Candidate {
  /** Monotonic, never reused — even after a rejection or a rollback (PRFC-0019). */
  version: number;
  parent_version: number | null;
  /** The wire name of the version, `v<version>`, as the evaluation formulas spell it. */
  agent_state_version: string;
  files: Record<string, string>;
  status: "committed" | "rejected";
  note: string;
  reject_reason: string | null;
}

/** One append-only lesson of the experience bank. */
export interface ExperienceEntry {
  /** The rsi-experience-v1 content hash; identical content appends once. */
  id: string;
  text: string;
  agent_state_version: string | null;
  benchmark_id: string | null;
}

export type GatePolicy = "score_strict" | "pareto";

/** A per-case regression: the challenger scored below the baseline on this case. */
export interface Regression {
  case_id: string;
  baseline_score: number;
  candidate_score: number;
}

/** A user override of the gate, complete or absent (PRFC-0028 step 4). */
export interface GateOverride {
  approved_by: string;
  approved_at: string;
  reason: string;
  acknowledged_regressions: string[];
}

/** The model both sides were evaluated under; a proof compares like with like. */
export interface Runtime {
  provider: string;
  model_id: string;
}

/** One side of a proof: the evaluation being compared, reduced to its identity and metrics. */
export interface ProofSide {
  evaluation_id: string;
  agent_state_version: string;
  benchmark_content_sha256: string;
  bundle_sha256: string;
  metrics: Metrics;
  runs_per_case: number;
}

/**
 * The VerificationProof subset of PRFC-0028 the Simple APIs produce: the same integrity
 * hash, gate policies and delta vocabulary, without the session-coverage domains a direct
 * rollout does not have. `proof_sha256` covers the JCS of the proof without itself.
 */
export interface VerificationProof {
  proof_version: "1";
  benchmark_id: string;
  benchmark_content_sha256: string;
  benchmark_status: "published";
  comparison_basis: "same_model_same_runs";
  runtime: Runtime;
  baseline: ProofSide;
  candidate: ProofSide;
  delta: { score: number; cost_usd: number; duration_ms: number };
  gate_policy: GatePolicy;
  pareto_improved: boolean;
  regressions: Regression[];
  gate_decision: "approved" | "rejected" | "override_by_user";
  override: GateOverride | null;
  proof_sha256: string;
}

/** What update returns: the decision, the proof when approved, and why when not. */
export interface UpdateResult {
  approved: boolean;
  proof: VerificationProof | null;
  regressions: Regression[];
  reasons: string[];
}
