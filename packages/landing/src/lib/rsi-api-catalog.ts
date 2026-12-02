/**
 * Structured contract catalog for `/rsi-api`: all 11 standard methods + 4 core models, grouped
 * into 6 families (`RSI_CATALOG_GROUPS`), with HTTP metadata, complete valid JSON examples,
 * field specs (`path`, `type`, `required`, `example?`), and structured reference tables for the
 * 8-step `VerificationProof` checklist, 3-branch `SessionSnapshot` revision merge, and 6 `RsiError`
 * recovery actions.
 *
 * Language-neutral: human descriptions and localized labels live in `strings.ts` / `strings-en.ts`
 * keyed by the exact IDs and field paths exported here.
 */
import type {
  CatalogItemId,
  HarnessInfo,
  RecoveryActionId,
  RevisionMergeBranchId,
  RsiDomainFamily,
  RsiErrorCode,
  RsiErrorEnvelope,
  SessionSnapshot,
  SkillBundle,
  VerificationCheckStepId,
  VerificationProof,
} from "./rsi-api-protocol";

export interface CatalogGroup {
  id: RsiDomainFamily;
  items: readonly CatalogItemId[];
}

export const RSI_CATALOG_GROUPS: readonly CatalogGroup[] = [
  { id: "discovery", items: ["harness.info"] },
  { id: "hooks", items: ["hooks.install", "hooks.status", "hooks.uninstall"] },
  { id: "traces", items: ["traces.list", "traces.pull", "traces.push"] },
  { id: "skills", items: ["skills.pull", "skills.push", "skills.rollback"] },
  { id: "extension", items: ["eval.run"] },
  {
    id: "model",
    items: ["SessionSnapshot", "SkillBundle", "VerificationProof", "RsiError"],
  },
];

export interface CatalogFieldDoc {
  path: string;
  type: string;
  required: boolean;
  example?: string;
}

export type CatalogProvider = "adapter" | "rsi_receiver" | "shared";

export interface RsiCatalogDoc<Id extends CatalogItemId = CatalogItemId> {
  id: Id;
  kind: "method" | "model";
  family: RsiDomainFamily;
  httpMethod?: "GET" | "POST" | "DELETE";
  route?: string;
  provider: CatalogProvider;
  idempotency: string;
  scope: string;
  example: Record<string, unknown>;
  fields: readonly CatalogFieldDoc[];
}

export interface ProofChecklistStepDoc {
  step: number;
  id: VerificationCheckStepId;
  errorCode: "verification_gate_failed";
}

export const PROOF_CHECKLIST_STEPS: readonly ProofChecklistStepDoc[] = [
  { step: 1, id: "version_compatible", errorCode: "verification_gate_failed" },
  { step: 2, id: "proof_integrity", errorCode: "verification_gate_failed" },
  { step: 3, id: "benchmark_locked", errorCode: "verification_gate_failed" },
  { step: 4, id: "gate_satisfied", errorCode: "verification_gate_failed" },
  { step: 5, id: "coverage_and_symmetry", errorCode: "verification_gate_failed" },
  { step: 6, id: "target_matched", errorCode: "verification_gate_failed" },
  { step: 7, id: "assets_aligned", errorCode: "verification_gate_failed" },
  { step: 8, id: "evaluation_ids_consistent", errorCode: "verification_gate_failed" },
];

export interface RevisionMergeBranchDoc {
  id: RevisionMergeBranchId;
  relation: "revision < stored" | "revision == stored" | "revision > stored";
  snapshotResult: string;
  deltaResult: string;
  errorCodes: readonly RsiErrorCode[];
}

export const REVISION_MERGE_BRANCHES: readonly RevisionMergeBranchDoc[] = [
  {
    id: "revision_lt_stored",
    relation: "revision < stored",
    snapshotResult: 'accepted: "stale_ignored" (strict: 409 snapshot_stale)',
    deltaResult: 'accepted: "stale_ignored" (strict: 409 snapshot_stale)',
    errorCodes: ["snapshot_stale"],
  },
  {
    id: "revision_eq_stored",
    relation: "revision == stored",
    snapshotResult: 'same hashes -> "duplicate"; hash mismatch -> 409 revision_conflict',
    deltaResult: 'same hashes -> "duplicate"; hash mismatch -> 409 revision_conflict',
    errorCodes: ["revision_conflict"],
  },
  {
    id: "revision_gt_stored",
    relation: "revision > stored",
    snapshotResult: "atomic full replace (required when visibility changes)",
    deltaResult: "requires base_revision == stored (409 revision_gap) + hash check",
    errorCodes: ["revision_gap", "revision_conflict"],
  },
];

export interface ErrorRecoveryActionDoc {
  id: RecoveryActionId;
  actor: "agent" | "user" | "shared";
  httpStatuses: readonly number[];
  codes: readonly RsiErrorCode[];
}

export const ERROR_RECOVERY_ACTIONS: readonly ErrorRecoveryActionDoc[] = [
  {
    id: "pull_backfill",
    actor: "agent",
    httpStatuses: [503, 409],
    codes: ["source_unavailable", "not_synced_yet"],
  },
  {
    id: "repush_rebuild",
    actor: "agent",
    httpStatuses: [409],
    codes: ["revision_gap"],
  },
  {
    id: "reauthorize",
    actor: "user",
    httpStatuses: [401, 403],
    codes: ["unauthorized", "permission_denied"],
  },
  {
    id: "manual_handle",
    actor: "user",
    httpStatuses: [409, 422, 500],
    codes: ["hook_trust_pending", "verification_gate_failed", "revision_pinned", "rollback_failed"],
  },
  {
    id: "accept_degradation",
    actor: "shared",
    httpStatuses: [501, 403],
    codes: ["unsupported_capability", "hook_write_denied", "target_write_denied"],
  },
  {
    id: "manual_merge",
    actor: "user",
    httpStatuses: [409],
    codes: ["revision_conflict", "skill_conflict_detected", "request_id_conflict"],
  },
];

const HARNESS_INFO_EXAMPLE: HarnessInfo = {
  protocol_version: "v1",
  source_id: "codex-dev-laptop",
  harness_type: "codex",
  harness_version: "0.172.0",
  connection_modes: ["push", "pull"],
  access_level: "white_box",
  capabilities: {
    traces: { list: true, pull: true, push: true, source_replay: true },
    skills: {
      pull: true,
      push: true,
      rollback: true,
      needs_manual_approval: false,
      scopes: ["user", "repo"],
      writable: true,
    },
    hooks: {
      install: true,
      events: ["Stop", "SessionEnd"],
    },
    eval: { run: true },
  },
  default_visibility: {
    messages: "available",
    tool_calls: "available",
    skill_usage: "available",
    subagents: "available",
    raw_log: "available",
  },
};

const SESSION_SNAPSHOT_EXAMPLE: SessionSnapshot = {
  session_id: "ses_20261127_codex_01",
  source_id: "codex-dev-laptop",
  harness_type: "codex",
  harness_version: "0.172.0",
  normalization: "normalized",
  workspace: "/work/parser",
  parent_session_id: null,
  forked_from_id: null,
  child_sessions: [
    {
      session_id: "ses_sub_01",
      source_id: "codex-dev-laptop",
      relation: "subagent",
      readable: true,
    },
  ],
  started_at: "2026-11-27T10:12:00Z",
  started_at_source: "2026-11-27T10:12:00Z",
  updated_at: "2026-11-27T10:14:42Z",
  ended_at: "2026-11-27T10:14:42Z",
  status: "completed",
  revision: 12,
  content_sha256: "a3f19c8e4d21b0f82c10e9a45f61d3b2c8a71904e5210c84b3d2e1f09a8b7c6d",
  metadata_sha256: "7b204d1f9e3a8c5012f4a7b8c9d0e1f23456789abcdef0123456789abcdef012",
  records: [
    {
      timestamp: "2026-11-27T10:12:00Z",
      type: "session_meta",
      payload: { session_id: "ses_20261127_codex_01", model_id: "gpt-5" },
    },
    {
      timestamp: "2026-11-27T10:12:04Z",
      type: "model_msg",
      payload: { type: "text", role: "user", text: "Fix the failing parser test." },
    },
  ],
  active_skills: ["review-helper"],
  skill_evidence: [
    {
      name: "review-helper",
      layer: "used",
      method: "explicit_invocation",
      confidence: "deterministic",
    },
  ],
  visibility: {
    messages: "available",
    tool_calls: "available",
    skill_usage: "available",
    subagents: "available",
    raw_log: "available",
  },
  gaps: [],
  sync: {
    state: "synced",
    stored_revision: 12,
    last_synced_at: "2026-11-27T10:14:43Z",
  },
  integrity: { dropped_lines: 0, torn_tail: false },
};

const SKILL_BUNDLE_EXAMPLE: SkillBundle = {
  name: "review-helper",
  kind: "skill",
  description: "Reproduce failing checks first and isolate edits to task files.",
  version: "1.1.0",
  content_sha256: "47699a76892471a66fc0ffff45e33e7f65ee3e3867c636252468dada8b901b4c",
  files: [
    {
      rel_path: "SKILL.md",
      encoding: "utf8",
      content: "---\nname: review-helper\n---\nReproduce failures before editing.\n",
    },
    {
      rel_path: "references/checklist.md",
      encoding: "utf8",
      content: "- Run target test file\n- Keep diff minimal\n",
    },
  ],
};

const COMPLETE_COVERAGE = {
  sessions: 8,
  excluded_sessions: 0,
  domains: {
    messages: { available: 8, partial: 0, unavailable: 0, unknown: 0 },
    tool_calls: { available: 8, partial: 0, unavailable: 0, unknown: 0 },
    skill_usage: { available: 8, partial: 0, unavailable: 0, unknown: 0 },
    subagents: { available: 8, partial: 0, unavailable: 0, unknown: 0 },
    raw_log: { available: 8, partial: 0, unavailable: 0, unknown: 0 },
  },
} as const;

const VERIFICATION_PROOF_EXAMPLE: VerificationProof = {
  proof_version: "1",
  proof_sha256: "85a28ed419c7b30f2e61d4a8c09f5e7b31a2c4d6e8f09123456789abcdef1234",
  target: {
    agent_id: "default_agent",
    source_id: "codex-dev-laptop",
    harness_type: "codex",
  },
  benchmark_id: "code-review-basic",
  benchmark_content_sha256: "69b2080fc14a9e3b2d71058c4f6a2e9d0b1c3e5f7a9b2d4c6e8f0a1b3c5d7e9f",
  benchmark_status: "published",
  comparison_basis: "same_model_same_runs",
  runtime: {
    provider: "openai",
    model_id: "gpt-5",
    thinking: "medium",
  },
  eval_environment: "target_harness",
  evaluator: {
    kind: "codex-cli-runner",
    version: "0.172.0",
    isolation: "ephemeral_codex_home",
  },
  baseline: {
    evaluation_id: "eval_v0_5f8a21c0",
    time: "2026-11-27T10:05:10Z",
    agent_state_version: "codex-0.172.0",
    benchmark_content_sha256: "69b2080fc14a9e3b2d71058c4f6a2e9d0b1c3e5f7a9b2d4c6e8f0a1b3c5d7e9f",
    bundle_sha256: "dc13b8f402a91c6e8d4f3b2a1c0e9d8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d",
    metrics: {
      score: 62.5,
      cost_usd: 0.012,
      duration_ms: 18400,
      tokens: { input: 18000, output: 4200 },
    },
    runs_per_case: 2,
    data_coverage: COMPLETE_COVERAGE,
  },
  candidate: {
    evaluation_id: "eval_v1_92d41e7b",
    time: "2026-11-27T10:14:02Z",
    agent_state_version: "codex-0.172.0",
    benchmark_content_sha256: "69b2080fc14a9e3b2d71058c4f6a2e9d0b1c3e5f7a9b2d4c6e8f0a1b3c5d7e9f",
    bundle_sha256: "47699a76892471a66fc0ffff45e33e7f65ee3e3867c636252468dada8b901b4c",
    metrics: {
      score: 81.0,
      cost_usd: 0.01,
      duration_ms: 14200,
      tokens: { input: 17200, output: 3900 },
    },
    runs_per_case: 2,
    data_coverage: COMPLETE_COVERAGE,
  },
  delta: { score: 18.5, cost_usd: -0.002, duration_ms: -4200 },
  pareto_improved: true,
  regressions: [],
  gate_policy: "score_strict",
  gate_decision: "approved",
  override: null,
  candidate_hashes: {
    "review-helper": "47699a76892471a66fc0ffff45e33e7f65ee3e3867c636252468dada8b901b4c",
  },
  signature: {
    alg: "ed25519",
    key_id: "l3-rsi-signing-2026.11",
    value: "aEv0ZoGP0uRJPdF5IhhIy0e4oqKvaKqt9lNTk9NQ0-U6azlCRW_uFWdPi_H2u9gTdwckFcoaCv9k3EISYacG6A",
  },
};

const RSI_ERROR_EXAMPLE: RsiErrorEnvelope = {
  error: {
    code: "skill_conflict_detected",
    message: "Target skill review-helper changed outside RSI since base_hashes snapshot.",
    phase: "push",
    retryable: true,
    repair_hint: "Run POST /skills/pull to refresh v0 hashes, verify diff, then retry push.",
    details: {
      skill: "review-helper",
      expected_base_hash: "dc13b8f4...",
      actual_current_hash: "e47a19c2...",
    },
  },
};

export const RSI_CATALOG_DOCS: { [Id in CatalogItemId]: RsiCatalogDoc<Id> } = {
  "harness.info": {
    id: "harness.info",
    kind: "method",
    family: "discovery",
    httpMethod: "GET",
    route: "/v1/info",
    provider: "adapter",
    idempotency: "idempotent",
    scope: "control:read",
    example: HARNESS_INFO_EXAMPLE as unknown as Record<string, unknown>,
    fields: [
      { path: "protocol_version", type: '"v1"', required: true },
      { path: "source_id", type: "string", required: true },
      {
        path: "harness_type",
        type: '"codex" | "claude_code" | "opencode" | "penguin" | "custom"',
        required: true,
      },
      { path: "harness_version", type: "string", required: false },
      { path: "connection_modes", type: 'Array<"push" | "pull">', required: true },
      { path: "access_level", type: '"white_box" | "gray_box" | "black_box"', required: true },
      { path: "capabilities", type: "HarnessCapabilities", required: true },
      { path: "default_visibility", type: "Record<DomainName, VisibilityState>", required: true },
    ],
  },

  "hooks.install": {
    id: "hooks.install",
    kind: "method",
    family: "hooks",
    httpMethod: "POST",
    route: "/v1/hooks",
    provider: "adapter",
    idempotency: "hook_id",
    scope: "control + hooks:manage",
    example: {
      request: {
        hook_id: "hk_codex_trace",
        event: "Stop",
        delivery: { mode: "local_buffer" },
        dry_run: false,
      },
      response: {
        changed: true,
        dry_run: false,
        hook: {
          hook_id: "hk_codex_trace",
          status: "pending_trust",
          trust_status: "untrusted",
          current_hash: "7ba8dbc5cccd092abd2984c326a9f9e97c02f918a0816ec355409d05d3c292d3",
          is_managed: false,
          installed_paths: ["~/.codex/hooks.json"],
          config_backup_paths: ["~/.codex/hooks.json.bak.20261127"],
          delivery: { source_revision: 12, pending_count: 0, buffer_bytes: 0 },
          action_required: "trust_hook",
        },
        changes: ["added Stop hook hk_codex_trace to ~/.codex/hooks.json"],
      },
    },
    fields: [
      { path: "request.hook_id", type: "string", required: true },
      { path: "request.event", type: '"Stop" | "SessionEnd"', required: true },
      { path: "request.delivery", type: '{ mode: "local_buffer" }', required: true },
      { path: "request.dry_run", type: "boolean", required: false },
      { path: "response.changed", type: "boolean", required: true },
      { path: "response.dry_run", type: "boolean", required: true },
      { path: "response.hook.hook_id", type: "string", required: true },
      {
        path: "response.hook.status",
        type: '"not_installed" | "pending_trust" | "active" | "broken"',
        required: true,
      },
      {
        path: "response.hook.trust_status",
        type: '"managed" | "trusted" | "untrusted" | "modified" | "unknown"',
        required: true,
      },
      { path: "response.hook.delivery", type: "DeliveryStatus", required: true },
      { path: "response.changes", type: "string[]", required: true },
    ],
  },

  "hooks.status": {
    id: "hooks.status",
    kind: "method",
    family: "hooks",
    httpMethod: "GET",
    route: "/v1/hooks/status",
    provider: "adapter",
    idempotency: "idempotent",
    scope: "control + hooks:read",
    example: {
      hooks: [
        {
          hook_id: "hk_cc_trace",
          status: "pending_trust",
          trust_status: "modified",
          current_hash: "d1fef5f7caf25bd91cbcc9164c6d60ba441dc2a58543603df2de8058c0442eb4",
          trusted_hash: "8d564f57bc14f66c3f773033f5c9afeca6e938c5a01b6f8dd44333bfa19152ea",
          is_managed: false,
          installed_paths: ["~/.claude/settings.json"],
          config_backup_paths: ["~/.claude/settings.json.bak.20261127"],
          delivery: {
            source_revision: 10,
            pending_count: 3,
            buffer_bytes: 24576,
            last_acked_revision: 7,
          },
          action_required: "trust_hook",
        },
      ],
    },
    fields: [
      { path: "hooks[].hook_id", type: "string", required: true },
      {
        path: "hooks[].status",
        type: '"not_installed" | "pending_trust" | "active" | "broken"',
        required: true,
      },
      {
        path: "hooks[].trust_status",
        type: '"managed" | "trusted" | "untrusted" | "modified" | "unknown"',
        required: true,
      },
      { path: "hooks[].current_hash", type: "string", required: true },
      { path: "hooks[].trusted_hash", type: "string", required: false },
      { path: "hooks[].is_managed", type: "boolean", required: true },
      { path: "hooks[].delivery", type: "DeliveryStatus", required: true },
      { path: "hooks[].action_required", type: "string", required: false },
    ],
  },

  "hooks.uninstall": {
    id: "hooks.uninstall",
    kind: "method",
    family: "hooks",
    httpMethod: "DELETE",
    route: "/v1/hooks/:hook_id",
    provider: "adapter",
    idempotency: "idempotent",
    scope: "control + hooks:manage",
    example: {
      request: {
        purge_buffer: false,
      },
      response: {
        hook_id: "hk_codex_trace",
        removed: true,
        purged_count: 0,
      },
    },
    fields: [
      { path: "request.purge_buffer", type: "boolean", required: false },
      { path: "response.hook_id", type: "string", required: true },
      { path: "response.removed", type: "boolean", required: true },
      { path: "response.purged_count", type: "number", required: true },
    ],
  },

  "traces.list": {
    id: "traces.list",
    kind: "method",
    family: "traces",
    httpMethod: "POST",
    route: "/v1/traces/list",
    provider: "adapter",
    idempotency: "idempotent",
    scope: "control:read",
    example: {
      request: {
        page: 1,
        page_size: 50,
        workspace: "/work/parser",
      },
      response: {
        sessions: [
          {
            session_id: "ses_20261127_codex_01",
            source_id: "codex-dev-laptop",
            harness_type: "codex",
            status: "completed",
            started_at: "2026-11-27T10:12:00Z",
            source_updated_at: "2026-11-27T10:14:42Z",
            workspace: "/work/parser",
            parent_session_id: null,
          },
        ],
        page: 1,
        page_size: 50,
        has_more: false,
      },
    },
    fields: [
      { path: "request.page", type: "number", required: false },
      { path: "request.page_size", type: "number (1..200)", required: false },
      { path: "request.workspace", type: "string", required: false },
      { path: "response.sessions", type: "TraceListItem[]", required: true },
      { path: "response.sessions[].session_id", type: "string", required: true },
      { path: "response.sessions[].source_id", type: "string", required: true },
      { path: "response.sessions[].harness_type", type: "HarnessType", required: true },
      {
        path: "response.sessions[].status",
        type: '"running" | "idle" | "completed" | "interrupted" | "unknown"',
        required: true,
      },
      { path: "response.sessions[].started_at", type: "string (ISO 8601)", required: true },
      { path: "response.sessions[].source_updated_at", type: "string (ISO 8601)", required: true },
      { path: "response.sessions[].workspace", type: "string", required: false },
      {
        path: "response.sessions[].parent_session_id",
        type: "string | null",
        required: false,
      },
      { path: "response.page", type: "number", required: true },
      { path: "response.page_size", type: "number", required: true },
      { path: "response.has_more", type: "boolean", required: true },
    ],
  },

  "traces.pull": {
    id: "traces.pull",
    kind: "method",
    family: "traces",
    httpMethod: "POST",
    route: "/v1/traces/pull",
    provider: "adapter",
    idempotency: "idempotent",
    scope: "control:read",
    example: {
      request: {
        session_id: "ses_20261127_codex_01",
        include_raw_path: false,
      },
      response: {
        snapshot: SESSION_SNAPSHOT_EXAMPLE,
      },
    },
    fields: [
      { path: "request.session_id", type: "string", required: true },
      { path: "request.include_raw_path", type: "boolean", required: false },
      { path: "response.snapshot", type: "SessionSnapshot", required: true },
    ],
  },

  "traces.push": {
    id: "traces.push",
    kind: "method",
    family: "traces",
    httpMethod: "POST",
    route: "/v1/traces/push",
    provider: "rsi_receiver",
    idempotency: "revision + content_sha256 + metadata_sha256",
    scope: "ingest:write (source_id bound)",
    example: {
      request: {
        mode: "snapshot",
        source_id: "codex-dev-laptop",
        strict: false,
        snapshot: SESSION_SNAPSHOT_EXAMPLE,
      },
      response: {
        accepted: "stored",
        stored_revision: 12,
        sync: {
          state: "synced",
          stored_revision: 12,
          last_synced_at: "2026-11-27T10:14:43Z",
        },
      },
    },
    fields: [
      { path: "request.mode", type: '"delta" | "snapshot"', required: true },
      { path: "request.source_id", type: "string", required: true },
      { path: "request.strict", type: "boolean", required: false },
      { path: "request.snapshot", type: "SessionSnapshot (snapshot mode)", required: true },
      {
        path: "request.base_revision",
        type: "number (delta mode)",
        required: false,
        example: "11",
      },
      {
        path: "request.header",
        type: "SnapshotHeader (delta mode)",
        required: false,
        example: '{ "session_id": "…", "revision": 12, "visibility": { … } }',
      },
      {
        path: "request.append_records",
        type: "AmspRecord[] (delta mode)",
        required: false,
        example: "[{ … }]",
      },
      {
        path: "request.connection",
        type: "ConnectionSummary",
        required: false,
        example: '{ "harness_type": "codex", "connection_modes": ["push", "pull"] }',
      },
      {
        path: "response.accepted",
        type: '"stored" | "duplicate" | "stale_ignored"',
        required: true,
      },
      { path: "response.stored_revision", type: "number", required: true },
      { path: "response.sync", type: "SyncState", required: true },
    ],
  },

  "skills.pull": {
    id: "skills.pull",
    kind: "method",
    family: "skills",
    httpMethod: "POST",
    route: "/v1/skills/pull",
    provider: "adapter",
    idempotency: "idempotent",
    scope: "control:read",
    example: {
      request: {
        agent_id: "default_agent",
        names: ["review-helper"],
      },
      response: {
        pulled_at: "2026-11-27T10:15:10Z",
        skills: [SKILL_BUNDLE_EXAMPLE],
      },
    },
    fields: [
      { path: "request.agent_id", type: "string", required: false },
      { path: "request.names", type: "string[]", required: false },
      { path: "response.pulled_at", type: "string (ISO 8601)", required: true },
      { path: "response.skills", type: "SkillBundle[]", required: true },
    ],
  },

  "skills.push": {
    id: "skills.push",
    kind: "method",
    family: "skills",
    httpMethod: "POST",
    route: "/v1/skills/push",
    provider: "adapter",
    idempotency: "request_id",
    scope: "control + skills:write",
    example: {
      request: {
        agent_id: "default_agent",
        mode: "merge",
        skills: [SKILL_BUNDLE_EXAMPLE],
        base_hashes: { "review-helper": VERIFICATION_PROOF_EXAMPLE.baseline.bundle_sha256 },
        request_id: "req_20261127_001",
        verification: VERIFICATION_PROOF_EXAMPLE,
        rollout_stage: "canary",
        backup_before_write: true,
        dry_run: false,
      },
      response: {
        backup_id: "bk_20261127_01",
        applied: ["review-helper"],
        skipped: [],
        conflicts: [],
        diffs: [{ name: "review-helper", added: [], modified: ["SKILL.md"], removed: [] }],
        bundle_hashes: { "review-helper": SKILL_BUNDLE_EXAMPLE.content_sha256 },
        trust_state: "active",
        already_applied: false,
      },
    },
    fields: [
      { path: "request.agent_id", type: "string", required: false },
      { path: "request.mode", type: '"merge"', required: true },
      { path: "request.skills", type: "[SkillBundle]", required: true },
      { path: "request.base_hashes", type: "Record<string, string>", required: true },
      { path: "request.request_id", type: "string", required: true },
      { path: "request.verification", type: "VerificationProof", required: true },
      { path: "request.rollout_stage", type: "string", required: true },
      { path: "request.backup_before_write", type: "true", required: true },
      { path: "request.dry_run", type: "boolean", required: false },
      { path: "response.backup_id", type: "string", required: false },
      { path: "response.applied", type: "string[]", required: true },
      { path: "response.skipped", type: "string[]", required: true },
      { path: "response.conflicts", type: "SkillConflict[]", required: true },
      { path: "response.diffs", type: "SkillDiff[]", required: true },
      { path: "response.diffs[].name", type: "string", required: true },
      { path: "response.diffs[].added", type: "string[]", required: true },
      { path: "response.diffs[].modified", type: "string[]", required: true },
      { path: "response.diffs[].removed", type: "string[]", required: true },
      { path: "response.bundle_hashes", type: "Record<string, string>", required: true },
      {
        path: "response.trust_state",
        type: '"active" | "pending_trust" | "rejected"',
        required: true,
      },
      { path: "response.already_applied", type: "boolean", required: false },
    ],
  },

  "skills.rollback": {
    id: "skills.rollback",
    kind: "method",
    family: "skills",
    httpMethod: "POST",
    route: "/v1/skills/rollback",
    provider: "adapter",
    idempotency: "backup_id",
    scope: "control + skills:write",
    example: {
      request: {
        backup_id: "bk_20261127_02",
        names: ["review-helper"],
        expected_current_hashes: {
          "review-helper": SKILL_BUNDLE_EXAMPLE.content_sha256,
        },
      },
      response: {
        restored: ["review-helper"],
        removed: [],
        current_hashes: {
          "review-helper": VERIFICATION_PROOF_EXAMPLE.baseline.bundle_sha256,
        },
        trust_state: "active",
        already_restored: false,
      },
    },
    fields: [
      { path: "request.backup_id", type: "string", required: true },
      { path: "request.names", type: "string[]", required: false },
      { path: "request.expected_current_hashes", type: "Record<string, string>", required: true },
      { path: "response.restored", type: "string[]", required: true },
      { path: "response.removed", type: "string[]", required: true },
      { path: "response.current_hashes", type: "Record<string, string>", required: true },
      {
        path: "response.trust_state",
        type: '"active" | "pending_trust" | "rejected"',
        required: true,
      },
      { path: "response.already_restored", type: "boolean", required: false },
    ],
  },

  "eval.run": {
    id: "eval.run",
    kind: "method",
    family: "extension",
    httpMethod: "POST",
    route: "/v1/eval/run",
    provider: "adapter",
    idempotency: "non-idempotent",
    scope: "control + eval:run",
    example: {
      request: {
        case_id: "case_parser_fix_01",
        prompt: "Fix the failing parser unit test without modifying unrelated files.",
        candidate_skills: [SKILL_BUNDLE_EXAMPLE],
        timeout_s: 120,
        async: false,
      },
      response: {
        status: "completed",
        session_id: "ses_eval_20261127_04",
        duration_ms: 14200,
        cost_usd: 0.01,
        artifacts: [
          {
            rel_path: "src/parser.ts",
            bytes: 4120,
            sha256: "2ed2bb651b381a47c29e8e9beeceb0ec45b7eb226ca61e4c1a0a531f27f6a41a",
          },
        ],
        candidate_hashes: {
          "review-helper": SKILL_BUNDLE_EXAMPLE.content_sha256,
        },
      },
    },
    fields: [
      { path: "request.case_id", type: "string", required: true },
      { path: "request.prompt", type: "string", required: true },
      { path: "request.candidate_skills", type: "SkillBundle[]", required: false },
      { path: "request.timeout_s", type: "number", required: false },
      { path: "request.async", type: "boolean", required: false },
      { path: "response.status", type: '"completed" | "failed" | "timeout"', required: true },
      { path: "response.session_id", type: "string", required: true },
      { path: "response.duration_ms", type: "number", required: true },
      { path: "response.cost_usd", type: "number", required: false },
      { path: "response.artifacts", type: "EvalArtifact[]", required: true },
      { path: "response.artifacts[].rel_path", type: "string", required: true },
      { path: "response.artifacts[].bytes", type: "number", required: true },
      { path: "response.artifacts[].sha256", type: "string", required: true },
      { path: "response.candidate_hashes", type: "Record<string, string>", required: true },
      {
        path: "response.job_id",
        type: "string",
        required: false,
        example: '"job_eval_20261127_04"',
      },
      { path: "response.state", type: '"queued"', required: false, example: '"queued"' },
    ],
  },

  SessionSnapshot: {
    id: "SessionSnapshot",
    kind: "model",
    family: "model",
    provider: "shared",
    idempotency: "(source_id, session_id, revision)",
    scope: "ingest:write / control:read",
    example: SESSION_SNAPSHOT_EXAMPLE as unknown as Record<string, unknown>,
    fields: [
      { path: "session_id", type: "string", required: true },
      { path: "source_id", type: "string", required: true },
      { path: "harness_type", type: "HarnessType", required: true },
      { path: "harness_version", type: "string", required: false },
      { path: "workspace", type: "string", required: false },
      { path: "forked_from_id", type: "string | null", required: false },
      { path: "started_at_source", type: "string (ISO 8601)", required: true },
      { path: "child_sessions", type: "ChildRef[]", required: false },
      { path: "child_sessions[].source_id", type: "string", required: false },
      { path: "child_sessions[].relation", type: "string", required: true },
      { path: "normalization", type: '"native" | "normalized" | "unknown"', required: false },
      {
        path: "status",
        type: '"running" | "idle" | "completed" | "interrupted" | "unknown"',
        required: true,
      },
      { path: "revision", type: "integer >= 1", required: true },
      { path: "content_sha256", type: "string", required: true },
      { path: "metadata_sha256", type: "string", required: true },
      { path: "records", type: "AmspRecord[]", required: true },
      { path: "visibility", type: "Record<DomainName, VisibilityState>", required: true },
      { path: "gaps", type: "GapEntry[]", required: false },
      { path: "active_skills", type: "string[]", required: false },
      { path: "skill_evidence", type: "SkillEvidenceEntry[]", required: false },
      { path: "sync", type: "SyncState", required: false },
      { path: "integrity", type: "SessionIntegrity", required: false },
    ],
  },

  SkillBundle: {
    id: "SkillBundle",
    kind: "model",
    family: "model",
    provider: "shared",
    idempotency: "content_sha256",
    scope: "control:read / skills:write",
    example: SKILL_BUNDLE_EXAMPLE as unknown as Record<string, unknown>,
    fields: [
      { path: "name", type: "string (^[A-Za-z0-9_-]+$)", required: true },
      { path: "kind", type: '"skill"', required: true },
      { path: "description", type: "string", required: false },
      { path: "version", type: "string", required: false },
      { path: "content_sha256", type: "string", required: true },
      { path: "files", type: "SkillFileEntry[]", required: true },
      { path: "files[].rel_path", type: "string (NFC, /)", required: true },
      { path: "files[].encoding", type: '"utf8" | "base64"', required: true },
      { path: "files[].content", type: "string", required: true },
    ],
  },

  VerificationProof: {
    id: "VerificationProof",
    kind: "model",
    family: "model",
    provider: "shared",
    idempotency: "proof_sha256 (RFC 8785 JCS)",
    scope: "control + skills:write",
    example: VERIFICATION_PROOF_EXAMPLE as unknown as Record<string, unknown>,
    fields: [
      { path: "proof_version", type: '"1"', required: true },
      { path: "proof_sha256", type: "string (JCS SHA-256)", required: true },
      { path: "target", type: "{ agent_id, source_id, harness_type }", required: true },
      { path: "benchmark_id", type: "string", required: true },
      { path: "benchmark_content_sha256", type: "string", required: true },
      { path: "benchmark_status", type: '"published"', required: true },
      { path: "comparison_basis", type: '"same_model_same_runs"', required: true },
      { path: "runtime", type: "{ provider, model_id, thinking }", required: true },
      { path: "eval_environment", type: '"target_harness" | "platform_mirror"', required: true },
      { path: "evaluator", type: "{ kind, version, isolation }", required: true },
      { path: "baseline", type: "ProofSide", required: true },
      { path: "candidate", type: "ProofSide", required: true },
      { path: "baseline.bundle_sha256", type: "string | null", required: true },
      { path: "candidate.bundle_sha256", type: "string | null", required: true },
      {
        path: "baseline.metrics.tokens",
        type: "{ input: number, output: number }",
        required: true,
      },
      {
        path: "candidate.metrics.tokens",
        type: "{ input: number, output: number }",
        required: true,
      },
      { path: "baseline.data_coverage.sessions", type: "number", required: true },
      { path: "candidate.data_coverage.sessions", type: "number", required: true },
      { path: "delta", type: "{ score, cost_usd?, duration_ms? }", required: true },
      { path: "pareto_improved", type: "boolean", required: true },
      { path: "regressions", type: "RegressionEntry[]", required: true },
      { path: "gate_policy", type: '"score_strict" | "pareto"', required: true },
      { path: "gate_decision", type: '"approved" | "override_by_user"', required: true },
      { path: "override", type: "ProofOverride | null", required: false },
      { path: "candidate_hashes", type: "Record<string, string>", required: true },
      { path: "signature", type: "ProofSignature", required: false },
      { path: "signature.key_id", type: "string", required: true },
      { path: "signature.value", type: "string (base64url, 86 chars)", required: true },
    ],
  },

  RsiError: {
    id: "RsiError",
    kind: "model",
    family: "model",
    provider: "shared",
    idempotency: "n/a",
    scope: "all endpoints",
    example: RSI_ERROR_EXAMPLE as unknown as Record<string, unknown>,
    fields: [
      { path: "error.code", type: "RsiErrorCode", required: true },
      { path: "error.message", type: "string", required: true },
      { path: "error.phase", type: "RsiErrorPhase", required: true },
      { path: "error.retryable", type: "boolean", required: true },
      { path: "error.repair_hint", type: "string", required: true },
      { path: "error.details", type: "object (no private rubric)", required: true },
    ],
  },
};

export function valueAt(source: unknown, path: string): unknown {
  let current: unknown[] = [source];
  for (const part of path.split(".")) {
    const many = part.endsWith("[]");
    const key = many ? part.slice(0, -2) : part;
    const next: unknown[] = [];
    for (const value of current) {
      if (value === null || typeof value !== "object") continue;
      const field = (value as Record<string, unknown>)[key];
      if (field === undefined) continue;
      if (many && Array.isArray(field)) next.push(...field);
      else next.push(field);
    }
    current = next;
  }
  return current[0];
}

export function rsiExampleOf(doc: RsiCatalogDoc, field: CatalogFieldDoc): string | null {
  if (field.example !== undefined) return field.example;
  const value = valueAt(doc.example, field.path);
  return value === undefined ? null : JSON.stringify(value);
}
