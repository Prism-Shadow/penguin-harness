/**
 * Scripted runs for the `/rsi-api` hero player and access-level profiles for the architecture
 * diagram. Every field name, route, status code, visibility rule, and verification step matches
 * `rfcs/PRFC-0028-rsi-api.md`.
 */
import type {
  AccessLevel,
  ArchitectureStepId,
  ConnectionMode,
  DomainName,
  GapEntry,
  GateDecision,
  GatePolicy,
  HarnessType,
  HookRunStatus,
  HookTrustStatus,
  RecoveryActionId,
  RsiDomainFamily,
  RsiErrorCode,
  RsiErrorPhase,
  RsiMethodId,
  RsiScenarioId,
  SkillEvidenceEntry,
  SkillTrustState,
  SyncStateValue,
  VerificationCheckStepId,
  VisibilityMap,
} from "./rsi-api-protocol";

export type StepAvailability = "available" | "conditional" | "unsupported_501";

export type RsiWireStep =
  | {
      kind: "http";
      id: string;
      at: string;
      methodId: RsiMethodId;
      family: RsiDomainFamily;
      httpMethod: "GET" | "POST" | "DELETE";
      route: string;
      status: number;
      errorCode?: RsiErrorCode;
      payload:
        | {
            type: "harness_info";
            source_id: string;
            harness_type: HarnessType;
            access_level: AccessLevel;
            connection_modes: readonly ConnectionMode[];
            source_replay: boolean;
            default_visibility: VisibilityMap;
          }
        | {
            type: "traces_push";
            session_id: string;
            accepted: "stored" | "duplicate" | "stale_ignored";
            stored_revision: number;
            content_sha256: string;
            metadata_sha256: string;
            sync_state: SyncStateValue;
            visibility: VisibilityMap;
            omitted_fields: readonly string[];
            gaps: readonly GapEntry[];
            active_skills?: readonly string[];
            skill_evidence?: readonly SkillEvidenceEntry[];
          }
        | {
            type: "hooks_status";
            hook_id: string;
            hook_status: HookRunStatus;
            trust_status: HookTrustStatus;
            current_hash: string;
            trusted_hash: string;
            source_revision: number;
            pending_count: number;
            buffer_bytes: number;
            last_acked_revision: number;
            sync_state: SyncStateValue;
            action_required: string;
          }
        | {
            type: "skills_pull";
            skill_name: string;
            v0_hash: string;
            file_count: number;
          }
        | {
            type: "skills_push_ok";
            applied: readonly string[];
            base_hash: string;
            v1_hash: string;
            backup_id: string;
            trust_state: SkillTrustState;
            staging_atomic: true;
          }
        | {
            type: "skills_push_conflict";
            code: "skill_conflict_detected";
            phase: RsiErrorPhase;
            retryable: true;
            expected_base_hash: string;
            actual_current_hash: string;
            recovery: RecoveryActionId;
          }
        | {
            type: "skills_rollback";
            backup_id: string;
            expected_current_hashes: Record<string, string>;
            restored: readonly string[];
            restored_hash: string;
            already_restored: false;
          };
    }
  | {
      kind: "proof_check";
      id: string;
      at: string;
      family: "skills";
      route: string;
      benchmark_id: string;
      benchmark_content_sha256: string;
      checks: readonly VerificationCheckStepId[];
      steps_passed: number;
      steps_total: number;
      baseline_score: number;
      candidate_score: number;
      delta_score: number;
      baseline_cost_usd: number;
      candidate_cost_usd: number;
      regressions: readonly [];
      gate_policy: GatePolicy;
      gate_decision: GateDecision;
      candidate_hash: string;
      proof_sha256: string;
      baseline_tokens: { input: number; output: number };
      candidate_tokens: { input: number; output: number };
      coverage_sessions: number;
    };

export interface RsiScenario {
  id: RsiScenarioId;
  contextLines: readonly string[];
  steps: readonly RsiWireStep[];
}

export const ALL_DOMAINS: readonly DomainName[] = [
  "messages",
  "tool_calls",
  "skill_usage",
  "subagents",
  "raw_log",
];

export const PROOF_STEP_IDS: readonly VerificationCheckStepId[] = [
  "version_compatible",
  "proof_integrity",
  "benchmark_locked",
  "gate_satisfied",
  "coverage_and_symmetry",
  "target_matched",
  "assets_aligned",
  "evaluation_ids_consistent",
];

type DraftStep =
  | Omit<Extract<RsiWireStep, { kind: "http" }>, "at">
  | Omit<Extract<RsiWireStep, { kind: "proof_check" }>, "at">;

function timed(
  startIso: string,
  script: readonly (readonly [gapMs: number, step: DraftStep])[],
): RsiWireStep[] {
  let clock = Date.parse(startIso);
  return script.map(([gapMs, step]) => {
    clock += gapMs;
    return { ...step, at: new Date(clock).toISOString() } as RsiWireStep;
  });
}

const WHITE_BOX_VISIBILITY: VisibilityMap = {
  messages: "available",
  tool_calls: "available",
  skill_usage: "available",
  subagents: "available",
  raw_log: "available",
};

const GRAY_BOX_VISIBILITY: VisibilityMap = {
  messages: "available",
  tool_calls: "available",
  skill_usage: "partial",
  subagents: "unavailable",
  raw_log: "unknown",
};

const BLACK_BOX_VISIBILITY: VisibilityMap = {
  messages: "partial",
  tool_calls: "unavailable",
  skill_usage: "unavailable",
  subagents: "unavailable",
  raw_log: "unknown",
};

const VERIFIED_PUSH_STEPS = timed("2026-11-27T10:15:00.000Z", [
  [
    0,
    {
      kind: "http",
      id: "vp-1",
      methodId: "harness.info",
      family: "discovery",
      httpMethod: "GET",
      route: "/v1/info",
      status: 200,
      payload: {
        type: "harness_info",
        source_id: "codex-dev-laptop",
        harness_type: "codex",
        access_level: "white_box",
        connection_modes: ["push", "pull"],
        source_replay: true,
        default_visibility: WHITE_BOX_VISIBILITY,
      },
    },
  ],
  [
    560,
    {
      kind: "http",
      id: "vp-2",
      methodId: "traces.push",
      family: "traces",
      httpMethod: "POST",
      route: "/v1/traces/push",
      status: 200,
      payload: {
        type: "traces_push",
        session_id: "ses_20261127_codex_01",
        accepted: "stored",
        stored_revision: 12,
        content_sha256: "a3f19c8e",
        metadata_sha256: "7b204d1f",
        sync_state: "synced",
        visibility: WHITE_BOX_VISIBILITY,
        omitted_fields: [],
        gaps: [],
        active_skills: ["review-helper"],
        skill_evidence: [
          {
            name: "review-helper",
            layer: "used",
            method: "explicit_invocation",
            confidence: "deterministic",
          },
        ],
      },
    },
  ],
  [
    620,
    {
      kind: "http",
      id: "vp-3",
      methodId: "skills.pull",
      family: "skills",
      httpMethod: "POST",
      route: "/v1/skills/pull",
      status: 200,
      payload: {
        type: "skills_pull",
        skill_name: "review-helper",
        v0_hash: "dc13b8f4",
        file_count: 3,
      },
    },
  ],
  [
    950,
    {
      kind: "proof_check",
      id: "vp-4",
      family: "skills",
      route: "Proof 8-step check",
      benchmark_id: "code-review-basic",
      benchmark_content_sha256: "69b2080f",
      checks: PROOF_STEP_IDS,
      steps_passed: 8,
      steps_total: 8,
      baseline_score: 62.5,
      candidate_score: 81.0,
      delta_score: 18.5,
      baseline_cost_usd: 0.012,
      candidate_cost_usd: 0.01,
      regressions: [],
      gate_policy: "score_strict",
      gate_decision: "approved",
      candidate_hash: "47699a76",
      proof_sha256: "85a28ed4",
      baseline_tokens: { input: 18000, output: 4200 },
      candidate_tokens: { input: 17200, output: 3900 },
      coverage_sessions: 8,
    },
  ],
  [
    680,
    {
      kind: "http",
      id: "vp-5",
      methodId: "skills.push",
      family: "skills",
      httpMethod: "POST",
      route: "/v1/skills/push",
      status: 200,
      payload: {
        type: "skills_push_ok",
        applied: ["review-helper"],
        base_hash: "dc13b8f4",
        v1_hash: "47699a76",
        backup_id: "bk_20261127_01",
        trust_state: "active",
        staging_atomic: true,
      },
    },
  ],
]);

const PARTIAL_GAPS_STEPS = timed("2026-11-27T10:18:00.000Z", [
  [
    0,
    {
      kind: "http",
      id: "pg-1",
      methodId: "harness.info",
      family: "discovery",
      httpMethod: "GET",
      route: "/v1/info",
      status: 200,
      payload: {
        type: "harness_info",
        source_id: "claude-workstation",
        harness_type: "claude_code",
        access_level: "gray_box",
        connection_modes: ["push", "pull"],
        source_replay: false,
        default_visibility: GRAY_BOX_VISIBILITY,
      },
    },
  ],
  [
    680,
    {
      kind: "http",
      id: "pg-2",
      methodId: "traces.push",
      family: "traces",
      httpMethod: "POST",
      route: "/v1/traces/push",
      status: 200,
      payload: {
        type: "traces_push",
        session_id: "ses_20261127_cc_07",
        accepted: "stored",
        stored_revision: 7,
        content_sha256: "4e91c20b",
        metadata_sha256: "1c83f05a",
        sync_state: "synced",
        visibility: GRAY_BOX_VISIBILITY,
        omitted_fields: ["child_sessions", "raw_path"],
        gaps: [
          {
            domain: "skill_usage",
            reason: "heuristic_only",
            detail: { returned: 1, note: "shell_read heuristic" },
          },
          {
            domain: "subagents",
            reason: "policy",
            recovery: "accept_degradation",
          },
          {
            domain: "raw_log",
            reason: "unreported",
            recovery: "manual_handle",
          },
        ],
        active_skills: ["review-helper"],
        skill_evidence: [
          {
            name: "review-helper",
            layer: "loaded",
            method: "shell_read",
            confidence: "heuristic",
          },
        ],
      },
    },
  ],
  [
    740,
    {
      kind: "http",
      id: "pg-3",
      methodId: "hooks.status",
      family: "hooks",
      httpMethod: "GET",
      route: "/v1/hooks/status",
      status: 200,
      payload: {
        type: "hooks_status",
        hook_id: "hk_cc_trace",
        hook_status: "pending_trust",
        trust_status: "modified",
        current_hash: "f20c9a11",
        trusted_hash: "8d11e02b",
        source_revision: 10,
        pending_count: 3,
        buffer_bytes: 24576,
        last_acked_revision: 7,
        sync_state: "pending",
        action_required: "trust_hook",
      },
    },
  ],
]);

const CONFLICT_ROLLBACK_STEPS = timed("2026-11-27T10:22:00.000Z", [
  [
    0,
    {
      kind: "http",
      id: "cr-1",
      methodId: "skills.push",
      family: "skills",
      httpMethod: "POST",
      route: "/v1/skills/push",
      status: 409,
      errorCode: "skill_conflict_detected",
      payload: {
        type: "skills_push_conflict",
        code: "skill_conflict_detected",
        phase: "push",
        retryable: true,
        expected_base_hash: "dc13b8f4",
        actual_current_hash: "e47a19c2",
        recovery: "manual_merge",
      },
    },
  ],
  [
    720,
    {
      kind: "http",
      id: "cr-2",
      methodId: "skills.pull",
      family: "skills",
      httpMethod: "POST",
      route: "/v1/skills/pull",
      status: 200,
      payload: {
        type: "skills_pull",
        skill_name: "review-helper",
        v0_hash: "e47a19c2",
        file_count: 3,
      },
    },
  ],
  [
    780,
    {
      kind: "http",
      id: "cr-3",
      methodId: "skills.push",
      family: "skills",
      httpMethod: "POST",
      route: "/v1/skills/push",
      status: 200,
      payload: {
        type: "skills_push_ok",
        applied: ["review-helper"],
        base_hash: "e47a19c2",
        v1_hash: "47699a76",
        backup_id: "bk_20261127_02",
        trust_state: "active",
        staging_atomic: true,
      },
    },
  ],
  [
    820,
    {
      kind: "http",
      id: "cr-4",
      methodId: "skills.rollback",
      family: "skills",
      httpMethod: "POST",
      route: "/v1/skills/rollback",
      status: 200,
      payload: {
        type: "skills_rollback",
        backup_id: "bk_20261127_02",
        expected_current_hashes: { "review-helper": "47699a76" },
        restored: ["review-helper"],
        restored_hash: "e47a19c2",
        already_restored: false,
      },
    },
  ],
]);

export const RSI_SCENARIOS: readonly RsiScenario[] = [
  {
    id: "verified_push",
    contextLines: [
      'source: "codex-dev-laptop"  access: "white_box"',
      'skill: "review-helper"  benchmark: "code-review-basic"',
    ],
    steps: VERIFIED_PUSH_STEPS,
  },
  {
    id: "partial_gaps",
    contextLines: [
      'source: "claude-workstation"  access: "gray_box"',
      'delivery: "local_buffer"  source_replay: false',
    ],
    steps: PARTIAL_GAPS_STEPS,
  },
  {
    id: "conflict_rollback",
    contextLines: [
      'source: "codex-dev-laptop"  skill: "review-helper"',
      'lock: base_hashes  mode: "merge"  backup: true',
    ],
    steps: CONFLICT_ROLLBACK_STEPS,
  },
];

export interface ArchitectureStepSpec {
  id: ArchitectureStepId;
  methods: readonly RsiMethodId[];
  family: RsiDomainFamily;
  availability: StepAvailability;
}

export interface ArchitectureProfile {
  accessLevel: AccessLevel;
  steps: readonly ArchitectureStepSpec[];
  visibility: VisibilityMap;
  skillAttributionAllowed: boolean;
  writebackAllowed: boolean;
}

export const ARCHITECTURE_PROFILES: Record<AccessLevel, ArchitectureProfile> = {
  white_box: {
    accessLevel: "white_box",
    steps: [
      { id: 1, methods: ["harness.info"], family: "discovery", availability: "available" },
      {
        id: 2,
        methods: ["traces.list", "traces.pull"],
        family: "traces",
        availability: "available",
      },
      {
        id: 3,
        methods: ["hooks.install", "hooks.status", "hooks.uninstall", "traces.push"],
        family: "hooks",
        availability: "available",
      },
      { id: 4, methods: [], family: "traces", availability: "available" },
      { id: 5, methods: ["skills.pull"], family: "skills", availability: "available" },
      {
        id: 6,
        methods: ["skills.push", "skills.rollback", "eval.run"],
        family: "skills",
        availability: "available",
      },
    ],
    visibility: WHITE_BOX_VISIBILITY,
    skillAttributionAllowed: true,
    writebackAllowed: true,
  },
  gray_box: {
    accessLevel: "gray_box",
    steps: [
      { id: 1, methods: ["harness.info"], family: "discovery", availability: "available" },
      {
        id: 2,
        methods: ["traces.list", "traces.pull"],
        family: "traces",
        availability: "available",
      },
      {
        id: 3,
        methods: ["hooks.install", "hooks.status", "hooks.uninstall", "traces.push"],
        family: "hooks",
        availability: "conditional",
      },
      { id: 4, methods: [], family: "traces", availability: "available" },
      { id: 5, methods: ["skills.pull"], family: "skills", availability: "conditional" },
      {
        id: 6,
        methods: ["skills.push", "skills.rollback"],
        family: "skills",
        availability: "conditional",
      },
    ],
    visibility: GRAY_BOX_VISIBILITY,
    skillAttributionAllowed: true,
    writebackAllowed: true,
  },
  black_box: {
    accessLevel: "black_box",
    steps: [
      { id: 1, methods: ["harness.info"], family: "discovery", availability: "available" },
      {
        id: 2,
        methods: ["traces.list", "traces.pull"],
        family: "traces",
        availability: "available",
      },
      {
        id: 3,
        methods: ["hooks.install", "hooks.status", "hooks.uninstall", "traces.push"],
        family: "hooks",
        availability: "unsupported_501",
      },
      { id: 4, methods: [], family: "traces", availability: "available" },
      { id: 5, methods: ["skills.pull"], family: "skills", availability: "unsupported_501" },
      {
        id: 6,
        methods: ["skills.push", "skills.rollback", "eval.run"],
        family: "skills",
        availability: "unsupported_501",
      },
    ],
    visibility: BLACK_BOX_VISIBILITY,
    skillAttributionAllowed: false,
    writebackAllowed: false,
  },
};
