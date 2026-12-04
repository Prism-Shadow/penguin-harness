/**
 * RSI API v1 wire types (PRFC-0028, `/v1`).
 *
 * Every field and error code is `snake_case` and every time is UTC ISO 8601, because these are the
 * bytes on the wire and the bytes the digests cover. The session records are AMSP's own: this
 * package reuses `AmspRecord` rather than keeping a second definition. Nothing here has runtime
 * content, so importing this entry costs nothing.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";

export type { AmspRecord };

export type RsiProtocolVersion = "v1";

export type HarnessType = "codex" | "claude_code" | "opencode" | "penguin" | "custom";

export type ConnectionMode = "push" | "pull";

export type AccessLevel = "white_box" | "gray_box" | "black_box";

/** The five telemetry domains every snapshot declares a state for. */
export type DomainName = "messages" | "tool_calls" | "skill_usage" | "subagents" | "raw_log";

/**
 * What the source let the adapter see of one domain. `available` is the only state in which an
 * empty value (`active_skills: []`) means "checked, none"; every other state omits the field.
 */
export type DomainState = "available" | "partial" | "unavailable" | "unknown";

/**
 * Why a domain is not whole. `unsupported`, `policy` and `denied` go with `unavailable`;
 * `unreported` and `source_error` with `unknown`; `truncated`, `not_captured` and
 * `heuristic_only` with `partial`.
 */
export type GapReason =
  | "unsupported"
  | "policy"
  | "denied"
  | "not_captured"
  | "truncated"
  | "heuristic_only"
  | "unreported"
  | "source_error";

/** `running`..`unknown`; there is deliberately no `failed`: a harness does not report one. */
export type SessionStatus = "running" | "idle" | "completed" | "interrupted" | "unknown";

export type NormalizationKind = "native" | "normalized" | "unknown";

export type SyncStateValue = "synced" | "pending" | "stale";

export type HookRunStatus = "not_installed" | "pending_trust" | "active" | "broken";

export type HookTrustStatus = "managed" | "trusted" | "untrusted" | "modified" | "unknown";

export type SkillTrustState = "active" | "pending_trust" | "rejected";

export type GatePolicy = "score_strict" | "pareto";

export type GateDecision = "approved" | "override_by_user";

export type EvalEnvironment = "target_harness" | "platform_mirror";

export type RolloutStage = "canary" | "full";

export type VisibilityMap = Record<DomainName, DomainState>;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type RsiErrorPhase =
  | "discovery"
  | "pull_traces"
  | "push_traces"
  | "hook"
  | "skills"
  | "push"
  | "rollback"
  | "eval"
  | "internal";

export type RsiErrorCode =
  | "invalid_request"
  | "protocol_version_unsupported"
  | "unauthorized"
  | "permission_denied"
  | "unsupported_capability"
  | "payload_too_large"
  | "skill_too_large"
  | "session_not_found"
  | "revision_not_found"
  | "hook_not_found"
  | "job_not_found"
  | "backup_not_found"
  | "session_unreadable"
  | "hook_trust_pending"
  | "hook_write_denied"
  | "hook_config_corrupted"
  | "source_unavailable"
  | "normalization_failed"
  | "not_synced_yet"
  | "revision_gap"
  | "revision_conflict"
  | "snapshot_stale"
  | "revision_pinned"
  | "verification_gate_failed"
  | "skill_invalid_format"
  | "unsupported_data"
  | "skill_conflict_detected"
  | "request_id_conflict"
  | "target_write_denied"
  | "rollback_failed";

/** The one error body of the protocol. `details` and `repair_hint` never carry scoring rubrics. */
export interface RsiErrorEnvelope {
  error: {
    code: RsiErrorCode;
    message: string;
    phase: RsiErrorPhase;
    retryable: boolean;
    repair_hint: string;
    details?: Record<string, unknown>;
  };
}

// ---------------------------------------------------------------------------
// Discovery and hooks
// ---------------------------------------------------------------------------

export interface HarnessCapabilities {
  traces: { list: boolean; pull: boolean; push: boolean; source_replay: boolean };
  skills: {
    pull: boolean;
    push: boolean;
    rollback: boolean;
    needs_manual_approval: boolean;
    scopes: string[];
    writable: boolean;
  };
  hooks: { install: boolean; events: string[] };
  eval: { run: boolean };
}

export interface HarnessInfo {
  protocol_version: RsiProtocolVersion;
  /** Stable across restarts: machine + harness home + profile, never the cwd. */
  source_id: string;
  harness_type: HarnessType;
  harness_version?: string;
  connection_modes: ConnectionMode[];
  access_level: AccessLevel;
  capabilities: HarnessCapabilities;
  default_visibility: VisibilityMap;
}

/** What an outbound-only (`["push"]`) source sends with its first push in place of `harness.info`. */
export type ConnectionSummary = Omit<HarnessInfo, "protocol_version" | "source_id">;

/** Filled by the adapter only: the local queue, never the database's freshness. */
export interface DeliveryStatus {
  source_revision: number;
  pending_count: number;
  buffer_bytes: number;
  last_acked_revision?: number;
}

export interface HookStatus {
  hook_id: string;
  status: HookRunStatus;
  trust_status: HookTrustStatus;
  current_hash: string;
  trusted_hash?: string;
  is_managed: boolean;
  installed_paths: string[];
  config_backup_paths: string[];
  delivery: DeliveryStatus;
  action_required?: string;
}

// ---------------------------------------------------------------------------
// Hooks (hooks.install / hooks.status / hooks.uninstall)
// ---------------------------------------------------------------------------

/** The native events the install request may name. `hooks/list` spells them camelCase. */
export type HookEventName = "Stop" | "SessionEnd";

/** `local_buffer` feeds the adapter's spool; `native_log` reads the host's own log. */
export type HookDeliveryMode = "local_buffer" | "native_log";

export interface HookDeliveryRequest {
  mode: HookDeliveryMode;
}

export interface HookInstallRequest {
  hook_id: string;
  event: HookEventName;
  delivery: HookDeliveryRequest;
  /** Observe what would change; creates neither a backup nor a row. */
  dry_run?: boolean;
}

export interface HookInstallResponse {
  changed: boolean;
  dry_run: boolean;
  /** Synthetic for a dry run: the current observation plus the proposed changes. */
  hook: HookStatus;
  /** Redacted field-level changes; empty when the request is a no-op. */
  changes: string[];
}

export interface HookStatusResponse {
  hooks: HookStatus[];
}

export interface HookUninstallRequest {
  /** Default false: removing a hook keeps its unconsumed notifications. */
  purge_buffer?: boolean;
}

export interface HookUninstallResponse {
  hook_id: string;
  removed: boolean;
  purged_count: number;
}

// ---------------------------------------------------------------------------
// Eval
// ---------------------------------------------------------------------------

export type EvalStatus = "completed" | "failed" | "timeout";

export type EvalJobState = "queued" | "running" | "completed" | "failed" | "timeout";

/** One file the evaluation left in its workspace, measured and hashed. */
export interface EvalArtifact {
  rel_path: string;
  bytes: number;
  sha256: string;
}

/** One post-run workspace file included in a case workspace diff. */
export interface EvalWorkspaceFileOutput {
  rel_path: string;
  encoding: "utf8" | "base64" | null;
  content: string;
  bytes: number;
  sha256: string;
  truncated?: boolean;
}

/** Workspace paths and file payloads changed during an eval run. */
export interface EvalWorkspaceDiff {
  changed_paths: string[];
  removed_paths: string[];
  output_files: EvalWorkspaceFileOutput[];
}

export interface EvalRunRequest {
  case_id: string;
  prompt: string;
  workspace_files?: SkillBundleFile[];
  candidate_skills?: SkillBundle[];
  /** Seconds; defaults to 600 and is capped at 1800. */
  timeout_s?: number;
  /** true returns `{ job_id, state: "queued" }` instead of waiting. */
  async?: boolean;
}

export interface EvalRunResult {
  status: EvalStatus;
  session_id: string;
  duration_ms: number;
  cost_usd?: number;
  artifacts: EvalArtifact[];
  /** The agent's final message, when the harness emitted one. */
  final_output?: string;
  /** The applied candidate Skill name → its bundle digest. */
  candidate_hashes: Record<string, string>;
  workspace_diff?: EvalWorkspaceDiff;
}

export interface EvalJobAccepted {
  job_id: string;
  state: "queued";
}

export interface EvalJob {
  job_id: string;
  state: EvalJobState;
  created_at: string;
  updated_at: string;
  result?: EvalRunResult;
  error?: { code: RsiErrorCode; message: string };
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

export interface GapDetail {
  returned?: number;
  total_known?: number;
  lost_from?: string;
  lost_to?: string;
  note?: string;
}

export interface VisibilityGap {
  domain: DomainName;
  reason: GapReason;
  detail?: GapDetail;
}

export interface ChildRef {
  session_id: string;
  source_id?: string;
  relation: string;
  readable: boolean;
  reason?: string;
}

export interface SkillEvidenceEntry {
  name: string;
  layer: "installed" | "loaded" | "used";
  method:
    | "asset_scan"
    | "source_metadata"
    | "prompt_roster"
    | "use_skills_marker"
    | "tool_read"
    | "shell_read"
    | "explicit_invocation";
  confidence: "deterministic" | "heuristic";
}

/** Filled by the receiver only: how fresh the stored copy is. */
export interface SyncState {
  state: SyncStateValue;
  stored_revision?: number;
  last_synced_at?: string;
}

export interface SessionIntegrity {
  dropped_lines: number;
  torn_tail: boolean;
}

/** A snapshot without its records: what a `delta` push and a metadata-only update carry. */
export interface SnapshotHeader {
  session_id: string;
  source_id: string;
  harness_type: HarnessType;
  harness_version?: string;
  normalization?: NormalizationKind;
  workspace?: string;
  parent_session_id?: string | null;
  forked_from_id?: string | null;
  child_sessions?: ChildRef[];
  started_at: string;
  started_at_source: string;
  updated_at: string;
  ended_at?: string;
  status: SessionStatus;
  /** Monotonic, `>= 1`, allocated by the source's single writer. */
  revision: number;
  content_sha256: string;
  metadata_sha256: string;
  contexts?: Record<string, unknown>[];
  tasks?: Record<string, unknown>[];
  summary?: Record<string, unknown>;
  active_skills?: string[];
  skill_evidence?: SkillEvidenceEntry[];
  visibility: VisibilityMap;
  gaps?: VisibilityGap[];
  sync?: SyncState;
  integrity?: SessionIntegrity;
  raw_path?: string[];
}

export interface SessionSnapshot extends SnapshotHeader {
  records: AmspRecord[];
}

// ---------------------------------------------------------------------------
// Traces
// ---------------------------------------------------------------------------

export interface TracesListRequest {
  page?: number;
  page_size?: number;
  workspace?: string;
}

export interface TraceListItem {
  session_id: string;
  source_id: string;
  harness_type: HarnessType;
  status: SessionStatus;
  started_at: string;
  source_updated_at: string;
  workspace?: string;
  parent_session_id?: string | null;
}

export interface TracesListResponse {
  sessions: TraceListItem[];
  page: number;
  page_size: number;
  has_more: boolean;
}

export interface TracesPullRequest {
  session_id: string;
  include_raw_path?: boolean;
}

export interface TracesPullResponse {
  snapshot: SessionSnapshot;
}

export type TracesPushPayload =
  | {
      mode: "snapshot";
      source_id: string;
      strict?: boolean;
      connection?: ConnectionSummary;
      snapshot: SessionSnapshot;
    }
  | {
      mode: "delta";
      source_id: string;
      strict?: boolean;
      connection?: ConnectionSummary;
      base_revision: number;
      header: SnapshotHeader;
      append_records: AmspRecord[];
    };

export interface TracesPushResponse {
  accepted: "stored" | "duplicate" | "stale_ignored";
  stored_revision: number;
  sync: SyncState;
}

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

export interface SkillBundleFile {
  rel_path: string;
  encoding: "utf8" | "base64";
  content: string;
}

export interface SkillBundle {
  name: string;
  kind: "skill";
  description?: string;
  version?: string;
  content_sha256: string;
  files: SkillBundleFile[];
}

/** A bundle file after decoding: the exact bytes that land on disk. */
export interface SkillBundleRawFile {
  rel_path: string;
  bytes: Uint8Array;
}

export interface SkillsPullRequest {
  agent_id?: string;
  names?: string[];
}

export interface SkillsPullResponse {
  pulled_at: string;
  skills: SkillBundle[];
}

export interface SkillConflict {
  name: string;
  base_hash: string;
  current_hash: string;
}

export interface SkillDiff {
  name: string;
  added: string[];
  modified: string[];
  removed: string[];
}

export interface SkillsPushRequest {
  agent_id?: string;
  mode: "merge";
  skills: SkillBundle[];
  /** `"absent"` for a Skill the target does not have yet. */
  base_hashes: Record<string, string>;
  request_id: string;
  verification: VerificationProof;
  rollout_stage: RolloutStage;
  backup_before_write: true;
  dry_run?: boolean;
}

export interface SkillsPushResponse {
  backup_id?: string;
  applied: string[];
  skipped: string[];
  conflicts: SkillConflict[];
  diffs: SkillDiff[];
  bundle_hashes: Record<string, string>;
  trust_state: SkillTrustState;
  already_applied?: boolean;
}

export interface SkillsRollbackRequest {
  agent_id?: string;
  backup_id: string;
  names?: string[];
  expected_current_hashes: Record<string, string>;
}

export interface SkillsRollbackResponse {
  restored: string[];
  removed: string[];
  current_hashes: Record<string, string>;
  trust_state: SkillTrustState;
  already_restored?: boolean;
}

// ---------------------------------------------------------------------------
// VerificationProof
// ---------------------------------------------------------------------------

export interface ProofTarget {
  agent_id: string;
  source_id: string;
  harness_type: HarnessType;
}

export interface ProofRuntime {
  provider: string;
  model_id: string;
  thinking: string;
}

export interface ProofEvaluator {
  kind: string;
  version: string;
  isolation: string;
}

/** The evaluation's measurements. `tokens` is part of the `evaluation_id` fingerprint. */
export interface ProofMetrics {
  score: number;
  cost_usd?: number | null;
  duration_ms?: number | null;
  tokens: { input: number; output: number };
}

export interface ProofDataCoverage {
  /** Benchmark sessions the evaluation covered; `available === sessions` is the full-coverage test. */
  sessions: number;
  excluded_sessions: number;
  domains: Record<DomainName, Record<DomainState, number>>;
}

/** One side (baseline `v0` or candidate `v1`) of the comparison. */
export interface ProofEvaluation {
  evaluation_id: string;
  time: string;
  agent_state_version: string;
  benchmark_content_sha256: string;
  /** `null` when the evaluated agent state has no such Skill yet (a new Skill's baseline). */
  bundle_sha256: string | null;
  metrics: ProofMetrics;
  runs_per_case: number;
  data_coverage: ProofDataCoverage;
}

export interface ProofDelta {
  score: number;
  cost_usd?: number | null;
  duration_ms?: number | null;
}

export interface ProofRegression {
  case_id: string;
  baseline_score: number;
  candidate_score: number;
  reason?: string;
}

export interface ProofOverride {
  approved_by: string;
  approved_at: string;
  reason: string;
  acknowledged_regressions: string[];
}

export type ProofSignatureAlgorithm = "ed25519";

export interface ProofSignature {
  alg: ProofSignatureAlgorithm;
  key_id: string;
  /** Base64url (unpadded) 64-byte raw Ed25519 signature over `"rsi-proof-sig-v1\0" || proof_sha256`. */
  value: string;
}

export interface VerificationProof {
  proof_version: "1";
  target: ProofTarget;
  benchmark_id: string;
  benchmark_content_sha256: string;
  /** Anything but `"published"` fails step 3; the type stays open so a draft can be represented. */
  benchmark_status: string;
  comparison_basis: "same_model_same_runs";
  runtime: ProofRuntime;
  eval_environment: EvalEnvironment;
  evaluator: ProofEvaluator;
  baseline: ProofEvaluation;
  candidate: ProofEvaluation;
  delta: ProofDelta;
  gate_policy: GatePolicy;
  pareto_improved: boolean;
  regressions: ProofRegression[];
  gate_decision: GateDecision;
  override: ProofOverride | null;
  candidate_hashes: Record<string, string>;
  proof_sha256: string;
  signature?: ProofSignature;
}
