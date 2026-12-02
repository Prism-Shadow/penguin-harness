/**
 * Core protocol types for RSI API v1 (`/v1`): capability discovery, Hook lifecycle,
 * versioned `SessionSnapshot` sync with 5-domain/4-state visibility and explicit gaps,
 * atomic `SkillBundle` transfer, 8-step `VerificationProof`, and closed `RsiError` envelopes.
 *
 * Pure TypeScript with zero runtime or React dependencies so the replay engine, catalog,
 * quickstart snippets, UI components, and tests share one exact source of truth.
 */

export type ProtocolVersion = "v1";

/** Access tier summary reported by `harness.info`. */
export type AccessLevel = "white_box" | "gray_box" | "black_box";

/** Five orthogonal observability domains inside every `SessionSnapshot`. */
export type DomainName = "messages" | "tool_calls" | "skill_usage" | "subagents" | "raw_log";

/** Four explicit visibility states; `unknown` must never be coerced to `[]` or `0`. */
export type VisibilityState = "available" | "partial" | "unavailable" | "unknown";

/** Protocol groupings used by the contract browser, tones, and wire legend. */
export type RsiDomainFamily = "discovery" | "hooks" | "traces" | "skills" | "extension" | "model";

/** All 11 standard RSI API v1 methods (`9 core + 2 optional extensions`). */
export type RsiMethodId =
  | "harness.info"
  | "hooks.install"
  | "hooks.status"
  | "hooks.uninstall"
  | "traces.list"
  | "traces.pull"
  | "traces.push"
  | "skills.pull"
  | "skills.push"
  | "skills.rollback"
  | "eval.run";

/** All 4 core payload/envelope models documented in the contract browser. */
export type RsiModelId = "SessionSnapshot" | "SkillBundle" | "VerificationProof" | "RsiError";

/** All 15 entries shown in the interactive contract browser. */
export type CatalogItemId = RsiMethodId | RsiModelId;

/** Three scripted scenarios replayed by the hero player. */
export type RsiScenarioId = "verified_push" | "partial_gaps" | "conflict_rollback";

/** Six closed-loop architecture steps (1 through 6). */
export type ArchitectureStepId = 1 | 2 | 3 | 4 | 5 | 6;

export type HarnessType = "codex" | "claude_code" | "opencode" | "penguin" | "custom";

export type ConnectionMode = "push" | "pull";

export type NormalizationKind = "native" | "normalized" | "unknown";

export type SessionStatus = "running" | "idle" | "completed" | "interrupted" | "unknown";

export type HookEventName =
  | "session_start"
  | "user_prompt"
  | "pre_tool_use"
  | "post_tool_use"
  | "stop"
  | "interrupt"
  | "pre_compact"
  | "post_compact"
  | "session_end"
  | "subagent_start"
  | "subagent_end";

export type HookDeliveryMode = "native_log" | "local_buffer";

export type HookRunStatus = "not_installed" | "pending_trust" | "active" | "broken";

export type HookTrustStatus = "managed" | "trusted" | "untrusted" | "modified" | "unknown";

export type SyncStateValue = "synced" | "pending" | "stale";

export type SkillTrustState = "active" | "pending_trust" | "rejected";

export type GatePolicy = "score_strict" | "pareto";

export type GateDecision = "approved" | "override_by_user";

export type EvalEnvironment = "target_harness" | "platform_mirror";

export type VisibilityMap = Record<DomainName, VisibilityState>;

/** Deterministic 8-step checks every thin Adapter performs before accepting `skills.push`. */
export type VerificationCheckStepId =
  | "version_compatible"
  | "proof_integrity"
  | "benchmark_locked"
  | "gate_satisfied"
  | "coverage_and_symmetry"
  | "target_matched"
  | "assets_aligned"
  | "evaluation_ids_consistent";

/** Three revision arbitration branches on `traces.push` / internal snapshot merge. */
export type RevisionMergeBranchId =
  "revision_lt_stored" | "revision_eq_stored" | "revision_gt_stored";

/** Six deterministic recovery categories mapped from `RsiError`. */
export type RecoveryActionId =
  | "pull_backfill"
  | "repush_rebuild"
  | "reauthorize"
  | "manual_handle"
  | "accept_degradation"
  | "manual_merge";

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

export type GapReason =
  | "unsupported"
  | "policy"
  | "denied"
  | "not_captured"
  | "truncated"
  | "heuristic_only"
  | "unreported"
  | "source_error";

export interface GapDetail {
  returned?: number;
  total_known?: number;
  lost_from?: string;
  lost_to?: string;
  note?: string;
}

export interface GapEntry {
  domain: DomainName;
  reason: GapReason;
  detail?: GapDetail;
  recovery?: RecoveryActionId;
}

export interface SyncState {
  state: SyncStateValue;
  stored_revision?: number;
  last_synced_at?: string;
}

export interface DeliveryStatus {
  source_revision: number;
  pending_count: number;
  buffer_bytes: number;
  last_acked_revision?: number;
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

export interface ChildRef {
  session_id: string;
  source_id?: string;
  relation: string;
  readable: boolean;
  reason?: string;
}

export interface SessionIntegrity {
  dropped_lines: number;
  torn_tail: boolean;
}

export interface HarnessCapabilities {
  traces: {
    list: boolean;
    pull: boolean;
    push: boolean;
    source_replay: boolean;
  };
  skills: {
    pull: boolean;
    push: boolean;
    rollback: boolean;
    needs_manual_approval: boolean;
    scopes: readonly string[];
    writable: boolean;
  };
  hooks: {
    install: boolean;
    events: readonly HookEventName[];
  };
  eval: {
    run: boolean;
  };
}

export interface HarnessInfo {
  protocol_version: ProtocolVersion;
  source_id: string;
  harness_type: HarnessType;
  harness_version?: string;
  connection_modes: readonly ConnectionMode[];
  access_level: AccessLevel;
  capabilities: HarnessCapabilities;
  default_visibility: VisibilityMap;
}

export interface HookStatus {
  hook_id: string;
  status: HookRunStatus;
  trust_status: HookTrustStatus;
  current_hash: string;
  trusted_hash?: string;
  is_managed: boolean;
  installed_paths: readonly string[];
  config_backup_paths: readonly string[];
  delivery: DeliveryStatus;
  action_required?: string;
}

export interface SnapshotRecordPreview {
  timestamp: string;
  type: "session_meta" | "model_msg" | "event_msg";
  payload: Record<string, unknown>;
  origin?: readonly string[];
}

export interface SessionSnapshot {
  session_id: string;
  source_id: string;
  harness_type: HarnessType;
  harness_version?: string;
  normalization?: NormalizationKind;
  workspace?: string;
  parent_session_id?: string | null;
  forked_from_id?: string | null;
  child_sessions?: readonly ChildRef[];
  started_at: string;
  started_at_source: string;
  updated_at: string;
  ended_at?: string;
  status: SessionStatus;
  revision: number;
  content_sha256: string;
  metadata_sha256: string;
  records?: readonly SnapshotRecordPreview[];
  contexts?: readonly Record<string, unknown>[];
  tasks?: readonly Record<string, unknown>[];
  summary?: Record<string, unknown>;
  active_skills?: readonly string[];
  skill_evidence?: readonly SkillEvidenceEntry[];
  visibility: VisibilityMap;
  gaps?: readonly GapEntry[];
  sync?: SyncState;
  integrity?: SessionIntegrity;
  raw_path?: readonly string[];
}

export interface SkillFileEntry {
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
  files: readonly SkillFileEntry[];
}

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

export interface ProofDataCoverage {
  /** Benchmark sessions the evaluation covered. Full coverage requires `available === sessions`. */
  sessions: number;
  excluded_sessions: number;
  domains: Record<DomainName, Record<VisibilityState, number>>;
}

export interface ProofMetrics {
  score: number;
  cost_usd?: number | null;
  duration_ms?: number | null;
  /** Part of the `evaluation_id` fingerprint. */
  tokens: { input: number; output: number };
}

export interface ProofSide {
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

export interface RegressionEntry {
  case_id: string;
  baseline_score: number;
  candidate_score: number;
  reason?: string;
}

export interface ProofOverride {
  approved_by: string;
  approved_at: string;
  reason: string;
  acknowledged_regressions: readonly string[];
}

export interface ProofSignature {
  alg: "ed25519";
  key_id: string;
  /** Base64url (unpadded) 64-byte raw Ed25519 signature over `"rsi-proof-sig-v1\0" || proof_sha256`. */
  value: string;
}

export interface VerificationProof {
  proof_version: "1";
  proof_sha256: string;
  target: ProofTarget;
  benchmark_id: string;
  benchmark_content_sha256: string;
  benchmark_status: "published";
  comparison_basis: "same_model_same_runs";
  runtime: ProofRuntime;
  eval_environment: EvalEnvironment;
  evaluator: ProofEvaluator;
  baseline: ProofSide;
  candidate: ProofSide;
  delta: {
    score: number;
    cost_usd?: number | null;
    duration_ms?: number | null;
  };
  pareto_improved: boolean;
  regressions: readonly RegressionEntry[];
  gate_policy: GatePolicy;
  gate_decision: GateDecision;
  override: ProofOverride | null;
  candidate_hashes: Record<string, string>;
  signature?: ProofSignature;
}

export interface RsiErrorEnvelope {
  error: {
    code: RsiErrorCode;
    message: string;
    phase: RsiErrorPhase;
    retryable: boolean;
    repair_hint: string;
    details: Record<string, unknown>;
  };
}
