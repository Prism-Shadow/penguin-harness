import type { AmspRecord } from "@prismshadow/amsp/records";
import {
  computeProofSha256,
  computeSessionContentSha256,
  computeSessionMetadataSha256,
  computeSkillBundleSha256,
  type ProofVerificationContext,
  type SessionSnapshot,
  type SkillBundle,
  type VerificationProof,
  type VisibilityMap,
} from "../src/index.js";

/** PRFC-0028's complete legal VerificationProof, verbatim. */
export const PRFC_PROOF_JSON = `{
  "proof_version": "1",
  "target": { "agent_id": "default_agent", "source_id": "codex-dev-laptop", "harness_type": "codex" },
  "benchmark_id": "code-review-basic",
  "benchmark_content_sha256": "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f",
  "benchmark_status": "published",
  "comparison_basis": "same_model_same_runs",
  "runtime": { "provider": "openai", "model_id": "gpt-5.1-codex", "thinking": "medium" },
  "eval_environment": "target_harness",
  "evaluator": { "kind": "codex_exec", "version": "0.172.0", "isolation": "temporary_codex_home" },
  "baseline": {
    "evaluation_id": "b4e93e41db7fb9de7a77eafc02c22ae779a224e25ddbd1bfb0a9f788718f787a",
    "time": "2026-11-26T16:02:00.000Z",
    "agent_state_version": "as-20261126-01",
    "benchmark_content_sha256": "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f",
    "bundle_sha256": "dc13b8f4e01a12f4c8704891efce9465b2cddd89dbdd3853a192a71ffb822047",
    "metrics": { "score": 62.5, "cost_usd": 0.012, "duration_ms": 8300, "tokens": { "input": 18000, "output": 4200 } },
    "runs_per_case": 2,
    "data_coverage": {
      "sessions": 6,
      "excluded_sessions": 0,
      "domains": {
        "messages": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "tool_calls": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "skill_usage": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "subagents": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "raw_log": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 }
      }
    }
  },
  "candidate": {
    "evaluation_id": "7083dc6bb4a8c256e766382f3125b83f06ec6f3ed480c1f33633ee24d836f34c",
    "time": "2026-11-26T16:21:00.000Z",
    "agent_state_version": "as-20261126-02",
    "benchmark_content_sha256": "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f",
    "bundle_sha256": "9bc35cd58a69564b3c124abda141f2504606a247e33b5a7ab88d306f3f04aae4",
    "metrics": { "score": 81, "cost_usd": 0.01, "duration_ms": 7100, "tokens": { "input": 17200, "output": 3900 } },
    "runs_per_case": 2,
    "data_coverage": {
      "sessions": 6,
      "excluded_sessions": 0,
      "domains": {
        "messages": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "tool_calls": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "skill_usage": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "subagents": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 },
        "raw_log": { "available": 6, "partial": 0, "unavailable": 0, "unknown": 0 }
      }
    }
  },
  "delta": { "score": 18.5, "cost_usd": -0.002, "duration_ms": -1200 },
  "gate_policy": "score_strict",
  "pareto_improved": true,
  "regressions": [],
  "gate_decision": "approved",
  "override": null,
  "candidate_hashes": {
    "review-helper": "9bc35cd58a69564b3c124abda141f2504606a247e33b5a7ab88d306f3f04aae4"
  },
  "proof_sha256": "85a28ed42a5d44b4bf9e6a267cd0dbde85cad04e5fe235fed844a654213ebbbf"
}`;

export const PRFC_VECTORS = {
  benchmark_content_sha256: "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f",
  baseline_evaluation_id: "b4e93e41db7fb9de7a77eafc02c22ae779a224e25ddbd1bfb0a9f788718f787a",
  candidate_evaluation_id: "7083dc6bb4a8c256e766382f3125b83f06ec6f3ed480c1f33633ee24d836f34c",
  proof_sha256: "85a28ed42a5d44b4bf9e6a267cd0dbde85cad04e5fe235fed844a654213ebbbf",
} as const;

export function prfcProof(): VerificationProof {
  return JSON.parse(PRFC_PROOF_JSON) as VerificationProof;
}

/** The connection and request the official proof was issued for. */
export const PRFC_CONTEXT: ProofVerificationContext = {
  target: { agent_id: "default_agent", source_id: "codex-dev-laptop", harness_type: "codex" },
  skills: [
    {
      name: "review-helper",
      bundle_sha256: "9bc35cd58a69564b3c124abda141f2504606a247e33b5a7ab88d306f3f04aae4",
    },
  ],
  base_hashes: {
    "review-helper": "dc13b8f4e01a12f4c8704891efce9465b2cddd89dbdd3853a192a71ffb822047",
  },
};

/** Edit a copy of the official proof, then seal it again so only the edited rule can object. */
export function resealed(edit: (proof: Record<string, any>) => void): VerificationProof {
  const proof = prfcProof() as unknown as Record<string, any>;
  edit(proof);
  const { proof_sha256: _stale, ...unsigned } = proof;
  proof.proof_sha256 = computeProofSha256(unsigned as Omit<VerificationProof, "proof_sha256">);
  return proof as unknown as VerificationProof;
}

export const ALL_AVAILABLE: VisibilityMap = {
  messages: "available",
  tool_calls: "available",
  skill_usage: "available",
  subagents: "available",
  raw_log: "available",
};

export function record(
  type: AmspRecord["type"],
  payload: Record<string, unknown>,
  timestamp = "2026-11-26T10:00:00.000Z",
): AmspRecord {
  return { timestamp, type, payload } as unknown as AmspRecord;
}

/** One record of every kind the visibility filter has to place. */
export function fullConversation(): AmspRecord[] {
  return [
    record("session_meta", {
      session_id: "s1",
      provider: "openai",
      model_id: "gpt-5.1-codex",
      model_context_window: 400000,
      system_prompt: "You are a coding agent.",
      agent_state: "/home/dev/.agent",
      workspace: "/home/dev/repo",
      source: "cli",
    }),
    record("event_msg", { type: "task_begin" }),
    record("event_msg", { type: "request_begin" }),
    record("model_msg", { type: "text", role: "user", text: "fix the test" }),
    record("event_msg", { type: "tool_list_ready", tools: [] }),
    record("event_msg", { type: "mcp_connect_begin", server: "docs" }),
    record("event_msg", { type: "mcp_connect_end", server: "docs", ok: true }),
    record("model_msg", { type: "tool_call", name: "shell", arguments: "{}" }),
    record("event_msg", { type: "approval_decision", decision: "allow" }),
    record("model_msg", { type: "tool_call_output", status: "completed", output: "ok" }),
    record("event_msg", { type: "subagent", session_id: "child-1" }),
    record("event_msg", { type: "token_usage", input: 10 }),
    record("event_msg", { type: "hook", hook: "stop", name: "goal" }),
    record("model_msg", { type: "text", role: "assistant", text: "done" }),
    record("event_msg", { type: "request_end", status: "completed" }),
    record("event_msg", { type: "compaction_begin" }),
    record("event_msg", { type: "session_update", provider: "openai" }),
    record("event_msg", { type: "abort" }),
    record("event_msg", { type: "task_end" }),
  ];
}

/** A snapshot whose two digests are the true ones for its content. */
export function sealed(
  overrides: Partial<SessionSnapshot> & { records?: AmspRecord[] } = {},
): SessionSnapshot {
  const base: SessionSnapshot = {
    session_id: "s1",
    source_id: "codex-dev-laptop",
    harness_type: "codex",
    started_at: "2026-11-26T10:00:00.000Z",
    started_at_source: "transcript",
    updated_at: "2026-11-26T10:05:00.000Z",
    status: "completed",
    revision: 1,
    content_sha256: "",
    metadata_sha256: "",
    visibility: { ...ALL_AVAILABLE },
    records: [record("event_msg", { type: "task_begin" })],
    ...overrides,
  };
  base.content_sha256 = computeSessionContentSha256(base.records);
  base.metadata_sha256 = computeSessionMetadataSha256(base);
  return base;
}

export function skillBundle(
  name: string,
  files: Record<string, string | Uint8Array>,
  overrides: Partial<SkillBundle> = {},
): SkillBundle {
  const raw = Object.entries(files).map(([rel_path, content]) => ({
    rel_path,
    bytes: typeof content === "string" ? Buffer.from(content, "utf8") : content,
  }));
  return {
    name,
    kind: "skill",
    content_sha256: computeSkillBundleSha256(raw),
    files: Object.entries(files).map(([rel_path, content]) =>
      typeof content === "string"
        ? { rel_path, encoding: "utf8" as const, content }
        : {
            rel_path,
            encoding: "base64" as const,
            content: Buffer.from(content).toString("base64"),
          },
    ),
    ...overrides,
  };
}

export const SKILL_MD = (name: string): string =>
  `---\nname: ${name}\ndescription: demo\n---\n\n# ${name}\n`;
