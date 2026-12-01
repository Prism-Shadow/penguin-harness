/**
 * Pure state fold and step pacing for the `/rsi-api` hero replay player.
 * Both panes (`rsiStepLine` on the left wire log and `foldRsiScenario` on the right assembled
 * gate/state panel) derive deterministically from the first `count` steps of a scenario.
 */
import type {
  AccessLevel,
  ConnectionMode,
  GapEntry,
  GateDecision,
  GatePolicy,
  HarnessType,
  HookRunStatus,
  HookTrustStatus,
  RecoveryActionId,
  RsiDomainFamily,
  RsiErrorCode,
  RsiScenarioId,
  SkillEvidenceEntry,
  SkillTrustState,
  SyncStateValue,
  VerificationCheckStepId,
  VisibilityMap,
} from "./rsi-api-protocol";
import type { RsiWireStep } from "./rsi-api-demo";

export interface RsiSourceSummary {
  sourceId: string;
  harnessType: HarnessType;
  accessLevel: AccessLevel;
  connectionModes: readonly ConnectionMode[];
  sourceReplay: boolean;
}

export interface RsiSyncSummary {
  state: SyncStateValue;
  storedRevision: number | null;
  pendingCount: number | null;
  bufferBytes: number | null;
  hookStatus: HookRunStatus | null;
  trustStatus: HookTrustStatus | null;
  actionRequired: string | null;
}

export interface RsiProofSummary {
  benchmarkId: string;
  stepsPassed: number;
  stepsTotal: number;
  passedChecks: readonly VerificationCheckStepId[];
  baselineScore: number;
  candidateScore: number;
  deltaScore: number;
  baselineCostUsd: number;
  candidateCostUsd: number;
  regressionsCount: number;
  gatePolicy: GatePolicy;
  gateDecision: GateDecision;
  proofSha256: string;
}

export interface RsiConflictState {
  code: RsiErrorCode;
  expectedBaseHash: string;
  actualCurrentHash: string;
  recovery: RecoveryActionId;
  resolvedByPullHash: string | null;
}

export interface RsiWriteReceipt {
  skillName: string;
  v0Hash: string | null;
  v1Hash: string | null;
  backupId: string | null;
  trustState: SkillTrustState | null;
  restored: readonly string[];
  alreadyRestored: boolean | null;
  stagingAtomicApplied: boolean;
}

export interface RsiReplayState {
  scenarioId: RsiScenarioId;
  stepCount: number;
  totalSteps: number;
  done: boolean;
  lastStatus: number | "PASS" | null;
  source: RsiSourceSummary | null;
  visibility: VisibilityMap | null;
  omittedFields: readonly string[];
  gaps: readonly GapEntry[];
  activeSkills: readonly string[] | null;
  skillEvidence: readonly SkillEvidenceEntry[];
  sync: RsiSyncSummary | null;
  proof: RsiProofSummary | null;
  conflict: RsiConflictState | null;
  receipt: RsiWriteReceipt | null;
}

export interface RsiStepLine {
  id: string;
  index: number;
  family: RsiDomainFamily | "error";
  methodLabel: string;
  route: string;
  statusLabel: string;
  isError: boolean;
  summary: string;
}

export const FIRST_RSI_STEP_MS = 450;
export const MIN_RSI_STEP_MS = 500;
export const MAX_RSI_STEP_MS = 1200;

export function rsiStepDelays(steps: readonly RsiWireStep[]): number[] {
  return steps.map((step, i) => {
    if (i === 0) return FIRST_RSI_STEP_MS;
    const prev = Date.parse(steps[i - 1]!.at);
    const curr = Date.parse(step.at);
    return Math.min(MAX_RSI_STEP_MS, Math.max(MIN_RSI_STEP_MS, curr - prev));
  });
}

export function rsiStepLine(step: RsiWireStep, index: number): RsiStepLine {
  if (step.kind === "proof_check") {
    return {
      id: step.id,
      index,
      family: step.family,
      methodLabel: "GATE",
      route: step.route,
      statusLabel: "PASS",
      isError: false,
      summary: `${step.steps_passed}/${step.steps_total}  ${step.baseline_score} -> ${step.candidate_score}`,
    };
  }

  const isError = step.status >= 400;
  let summary = "";
  switch (step.payload.type) {
    case "harness_info":
      summary = `${step.payload.access_level}  ${step.payload.source_id}`;
      break;
    case "traces_push":
      summary = `${step.payload.accepted} rev ${step.payload.stored_revision}`;
      break;
    case "hooks_status":
      summary = `${step.payload.hook_status}  pending ${step.payload.pending_count}`;
      break;
    case "skills_pull":
      summary = `${step.payload.skill_name}  v0 ${step.payload.v0_hash}`;
      break;
    case "skills_push_ok":
      summary = `${step.payload.backup_id}  ${step.payload.trust_state}`;
      break;
    case "skills_push_conflict":
      summary = step.payload.code;
      break;
    case "skills_rollback":
      summary = `restored ${step.payload.restored.join(", ")}`;
      break;
  }

  return {
    id: step.id,
    index,
    family: isError ? "error" : step.family,
    methodLabel: step.httpMethod,
    route: step.route,
    statusLabel: String(step.status),
    isError,
    summary,
  };
}

export function foldRsiScenario(
  steps: readonly RsiWireStep[],
  count: number,
  scenarioId: RsiScenarioId = "verified_push",
): RsiReplayState {
  const shown = Math.max(0, Math.min(count, steps.length));
  const state: RsiReplayState = {
    scenarioId,
    stepCount: shown,
    totalSteps: steps.length,
    done: steps.length > 0 && shown === steps.length,
    lastStatus: null,
    source: null,
    visibility: null,
    omittedFields: [],
    gaps: [],
    activeSkills: null,
    skillEvidence: [],
    sync: null,
    proof: null,
    conflict: null,
    receipt: null,
  };

  for (const step of steps.slice(0, shown)) {
    if (step.kind === "proof_check") {
      state.lastStatus = "PASS";
      state.proof = {
        benchmarkId: step.benchmark_id,
        stepsPassed: step.steps_passed,
        stepsTotal: step.steps_total,
        passedChecks: step.checks,
        baselineScore: step.baseline_score,
        candidateScore: step.candidate_score,
        deltaScore: step.delta_score,
        baselineCostUsd: step.baseline_cost_usd,
        candidateCostUsd: step.candidate_cost_usd,
        regressionsCount: step.regressions.length,
        gatePolicy: step.gate_policy,
        gateDecision: step.gate_decision,
        proofSha256: step.proof_sha256,
      };
      continue;
    }

    state.lastStatus = step.status;
    const p = step.payload;
    switch (p.type) {
      case "harness_info":
        state.source = {
          sourceId: p.source_id,
          harnessType: p.harness_type,
          accessLevel: p.access_level,
          connectionModes: p.connection_modes,
          sourceReplay: p.source_replay,
        };
        state.visibility = p.default_visibility;
        break;

      case "traces_push":
        state.visibility = p.visibility;
        state.omittedFields = p.omitted_fields;
        state.gaps = p.gaps;
        state.activeSkills = p.active_skills ?? null;
        state.skillEvidence = p.skill_evidence ?? [];
        state.sync = {
          state: p.sync_state,
          storedRevision: p.stored_revision,
          pendingCount: state.sync?.pendingCount ?? 0,
          bufferBytes: state.sync?.bufferBytes ?? 0,
          hookStatus: state.sync?.hookStatus ?? null,
          trustStatus: state.sync?.trustStatus ?? null,
          actionRequired: state.sync?.actionRequired ?? null,
        };
        break;

      case "hooks_status":
        state.sync = {
          state: p.sync_state,
          storedRevision: p.last_acked_revision,
          pendingCount: p.pending_count,
          bufferBytes: p.buffer_bytes,
          hookStatus: p.hook_status,
          trustStatus: p.trust_status,
          actionRequired: p.action_required,
        };
        break;

      case "skills_pull":
        if (state.conflict !== null) {
          state.conflict = { ...state.conflict, resolvedByPullHash: p.v0_hash };
        }
        state.receipt = {
          skillName: p.skill_name,
          v0Hash: p.v0_hash,
          v1Hash: state.receipt?.v1Hash ?? null,
          backupId: state.receipt?.backupId ?? null,
          trustState: state.receipt?.trustState ?? null,
          restored: state.receipt?.restored ?? [],
          alreadyRestored: state.receipt?.alreadyRestored ?? null,
          stagingAtomicApplied: state.receipt?.stagingAtomicApplied ?? false,
        };
        break;

      case "skills_push_conflict":
        state.conflict = {
          code: p.code,
          expectedBaseHash: p.expected_base_hash,
          actualCurrentHash: p.actual_current_hash,
          recovery: p.recovery,
          resolvedByPullHash: null,
        };
        break;

      case "skills_push_ok":
        state.receipt = {
          skillName: p.applied[0] ?? state.receipt?.skillName ?? "review-helper",
          v0Hash: p.base_hash,
          v1Hash: p.v1_hash,
          backupId: p.backup_id,
          trustState: p.trust_state,
          restored: state.receipt?.restored ?? [],
          alreadyRestored: state.receipt?.alreadyRestored ?? null,
          stagingAtomicApplied: p.staging_atomic,
        };
        break;

      case "skills_rollback":
        state.receipt = {
          skillName: p.restored[0] ?? state.receipt?.skillName ?? "review-helper",
          v0Hash: state.receipt?.v0Hash ?? null,
          v1Hash: state.receipt?.v1Hash ?? null,
          backupId: p.backup_id,
          trustState: state.receipt?.trustState ?? "active",
          restored: p.restored,
          alreadyRestored: p.already_restored,
          stagingAtomicApplied: state.receipt?.stagingAtomicApplied ?? true,
        };
        break;
    }
  }

  return state;
}
