/**
 * Contract integrity tests for `/rsi-api` data:
 * - The 3 hero scenarios (`verified_push`, `partial_gaps`, `conflict_rollback`) follow RSI API v1
 *   routes, monotonic timestamps, 5-domain visibility invariants (`unknown` never emits `[]` or
 *   `0`, `partial` always records a content gap, sync pending stays separate from content gaps),
 *   and 8-step `VerificationProof` / optimistic lock / rollback receipts.
 * - `ARCHITECTURE_PROFILES` covers `white_box`, `gray_box`, `black_box` across all 6 steps and 5
 *   domains, with `black_box` rejecting steps 3/5/6 (`unsupported_501`) and skill attribution.
 * - `RSI_CATALOG_GROUPS` & `RSI_CATALOG_DOCS` cover all 11 methods + 4 models (15 entries) with
 *   valid JSON examples, complete `VerificationProof` required fields, and resolvable field docs.
 * - `RSI_SERVER_URL`, `RSI_ADAPTER_URL`, `RSI_CURL_FLOW`, `RSI_TS_ADAPTER`, and `RSI_CURL_RESPONSE`
 *   match the standalone `/v1` contract (L3 :7373, L2 :7374).
 */
import { describe, expect, it } from "vitest";
import {
  computeEvaluationId,
  computeProofSha256,
  validateAndDecodeSkillBundle,
  validateEvalRunRequest,
  validateHookInstallRequest,
  verifyVerificationProof,
  type HookStatus,
  type VerificationProof as WireVerificationProof,
} from "@prismshadow/rsi-protocol";
import {
  ALL_DOMAINS,
  ARCHITECTURE_PROFILES,
  PROOF_STEP_IDS,
  RSI_SCENARIOS,
} from "../src/lib/rsi-api-demo";
import {
  ERROR_RECOVERY_ACTIONS,
  PROOF_CHECKLIST_STEPS,
  REVISION_MERGE_BRANCHES,
  RSI_CATALOG_DOCS,
  RSI_CATALOG_GROUPS,
  rsiExampleOf,
} from "../src/lib/rsi-api-catalog";
import {
  RSI_ADAPTER_URL,
  RSI_CURL_FLOW,
  RSI_CURL_RESPONSE,
  RSI_SERVER_URL,
  RSI_TOPOLOGIES,
  RSI_TS_ADAPTER,
} from "../src/lib/rsi-api-quickstart";
import type {
  AccessLevel,
  ArchitectureStepId,
  CatalogItemId,
  VerificationProof,
} from "../src/lib/rsi-api-protocol";
import {
  familyOfMethod,
  RSI_ERROR_TONE,
  RSI_FAMILY_TONES,
  toneForFamily,
  VISIBILITY_TONES,
} from "../src/lib/rsi-api-tones";

describe("RSI API scripted scenarios", () => {
  it("defines the exact three scenarios in order with monotonic timestamps", () => {
    expect(RSI_SCENARIOS.map((s) => s.id)).toEqual([
      "verified_push",
      "partial_gaps",
      "conflict_rollback",
    ]);

    for (const scenario of RSI_SCENARIOS) {
      expect(scenario.steps.length).toBeGreaterThanOrEqual(3);
      const times = scenario.steps.map((step) => Date.parse(step.at));
      expect(times.every((t, i) => Number.isFinite(t) && (i === 0 || t >= times[i - 1]!))).toBe(
        true,
      );
    }
  });

  it("enforces 5-domain visibility and gap invariants (unknown never emits [] or 0)", () => {
    for (const scenario of RSI_SCENARIOS) {
      for (const step of scenario.steps) {
        if (step.kind !== "http") continue;
        if (step.payload.type === "harness_info") {
          expect(Object.keys(step.payload.default_visibility).sort()).toEqual(
            [...ALL_DOMAINS].sort(),
          );
        }
        if (step.payload.type === "traces_push") {
          const { visibility, gaps, omitted_fields } = step.payload;
          expect(Object.keys(visibility).sort()).toEqual([...ALL_DOMAINS].sort());

          for (const domain of ALL_DOMAINS) {
            const state = visibility[domain];
            if (state === "partial") {
              expect(gaps.some((g) => g.domain === domain)).toBe(true);
            }
            if (state === "unavailable" || state === "unknown") {
              expect(gaps.some((g) => g.domain === domain)).toBe(true);
              expect(omitted_fields.length).toBeGreaterThan(0);
            }
          }

          if (visibility.raw_log === "unknown") {
            expect(omitted_fields).toContain("raw_path");
            expect(JSON.stringify(step.payload)).not.toContain('"raw_log":[]');
            expect(JSON.stringify(step.payload)).not.toContain('"raw_log":0');
            expect(JSON.stringify(step.payload)).not.toContain('"raw_path":[]');
          }
        }
      }
    }
  });

  it("matches verified_push, partial_gaps, and conflict_rollback exact protocol assertions", () => {
    const verified = RSI_SCENARIOS.find((s) => s.id === "verified_push")!;
    expect(verified.steps.map((s) => s.route)).toEqual([
      "/v1/info",
      "/v1/traces/push",
      "/v1/skills/pull",
      "Proof 8-step check",
      "/v1/skills/push",
    ]);
    const proofStep = verified.steps[3]!;
    expect(proofStep.kind).toBe("proof_check");
    if (proofStep.kind === "proof_check") {
      expect(proofStep.checks).toEqual(PROOF_STEP_IDS);
      expect(proofStep.steps_passed).toBe(8);
      expect(proofStep.baseline_score).toBe(62.5);
      expect(proofStep.candidate_score).toBe(81.0);
      expect(proofStep.regressions).toEqual([]);
      expect(proofStep.gate_decision).toBe("approved");
      expect(proofStep.baseline_tokens).toEqual({ input: 18000, output: 4200 });
      expect(proofStep.candidate_tokens).toEqual({ input: 17200, output: 3900 });
      expect(proofStep.coverage_sessions).toBe(8);
    }
    const pushStep = verified.steps[4]!;
    expect(pushStep.kind).toBe("http");
    if (pushStep.kind === "http" && pushStep.payload.type === "skills_push_ok") {
      expect(pushStep.payload.backup_id).toBe("bk_20261127_01");
      expect(pushStep.payload.trust_state).toBe("active");
    }

    const partial = RSI_SCENARIOS.find((s) => s.id === "partial_gaps")!;
    expect(partial.steps.map((s) => s.route)).toEqual([
      "/v1/info",
      "/v1/traces/push",
      "/v1/hooks/status",
    ]);
    const traceStep = partial.steps[1]!;
    if (traceStep.kind === "http" && traceStep.payload.type === "traces_push") {
      expect(traceStep.payload.visibility).toEqual({
        messages: "available",
        tool_calls: "available",
        skill_usage: "partial",
        subagents: "unavailable",
        raw_log: "unknown",
      });
      expect(traceStep.payload.skill_evidence?.[0]).toMatchObject({
        method: "shell_read",
        confidence: "heuristic",
      });
      expect(traceStep.payload.gaps.find((gap) => gap.domain === "raw_log")?.reason).toBe(
        "unreported",
      );
    }
    const hookStep = partial.steps[2]!;
    if (hookStep.kind === "http" && hookStep.payload.type === "hooks_status") {
      expect(hookStep.payload.hook_status).toBe("pending_trust");
      expect(hookStep.payload.pending_count).toBe(3);
      expect(hookStep.payload.sync_state).toBe("pending");
    }

    const conflict = RSI_SCENARIOS.find((s) => s.id === "conflict_rollback")!;
    expect(conflict.steps.map((s) => s.route)).toEqual([
      "/v1/skills/push",
      "/v1/skills/pull",
      "/v1/skills/push",
      "/v1/skills/rollback",
    ]);
    expect(conflict.steps[0]).toMatchObject({
      status: 409,
      errorCode: "skill_conflict_detected",
    });
    expect(conflict.steps[2]).toMatchObject({
      status: 200,
      payload: { backup_id: "bk_20261127_02" },
    });
    expect(conflict.steps[3]).toMatchObject({
      status: 200,
      payload: { restored: ["review-helper"] },
    });
  });
});

describe("ARCHITECTURE_PROFILES", () => {
  const levels: AccessLevel[] = ["white_box", "gray_box", "black_box"];
  const stepIds: ArchitectureStepId[] = [1, 2, 3, 4, 5, 6];

  it("maps all 6 steps and 5 domains for white_box, gray_box, and black_box", () => {
    for (const level of levels) {
      const profile = ARCHITECTURE_PROFILES[level];
      expect(profile.accessLevel).toBe(level);
      expect(profile.steps.map((s) => s.id)).toEqual(stepIds);
      expect(Object.keys(profile.visibility).sort()).toEqual([...ALL_DOMAINS].sort());
    }

    expect(ARCHITECTURE_PROFILES.white_box.steps.every((s) => s.availability === "available")).toBe(
      true,
    );
    expect(ARCHITECTURE_PROFILES.gray_box.visibility.skill_usage).toBe("partial");
    expect(ARCHITECTURE_PROFILES.black_box.skillAttributionAllowed).toBe(false);
    expect(ARCHITECTURE_PROFILES.black_box.writebackAllowed).toBe(false);
    expect(
      ARCHITECTURE_PROFILES.black_box.steps
        .filter((s) => s.id === 3 || s.id === 5 || s.id === 6)
        .every((s) => s.availability === "unsupported_501"),
    ).toBe(true);
  });
});

describe("RSI_CATALOG_GROUPS and RSI_CATALOG_DOCS", () => {
  const expectedIds: CatalogItemId[] = [
    "harness.info",
    "hooks.install",
    "hooks.status",
    "hooks.uninstall",
    "traces.list",
    "traces.pull",
    "traces.push",
    "skills.pull",
    "skills.push",
    "skills.rollback",
    "eval.run",
    "SessionSnapshot",
    "SkillBundle",
    "VerificationProof",
    "RsiError",
  ];

  it("covers all 11 methods + 4 models without duplicates or omissions", () => {
    const grouped = RSI_CATALOG_GROUPS.flatMap((g) => [...g.items]);
    expect(grouped).toHaveLength(15);
    expect(new Set(grouped).size).toBe(15);
    expect(grouped.sort()).toEqual([...expectedIds].sort());
    expect(Object.keys(RSI_CATALOG_DOCS).sort()).toEqual([...expectedIds].sort());
  });

  it("gives every entry a valid JSON example and resolvable field examples", () => {
    for (const id of expectedIds) {
      const doc = RSI_CATALOG_DOCS[id];
      const roundTrip = JSON.parse(JSON.stringify(doc.example)) as Record<string, unknown>;
      expect(roundTrip).toEqual(doc.example);
      expect(doc.fields.length).toBeGreaterThan(0);
      for (const field of doc.fields) {
        const example = rsiExampleOf(doc, field);
        expect(example, `${id}.${field.path} should resolve an example`).not.toBeNull();
      }
      if (doc.kind === "method") {
        expect(doc.httpMethod).toBeDefined();
        expect(doc.route).toMatch(/^\/v1\//);
        if (doc.id === "traces.push") expect(doc.provider).toBe("rsi_receiver");
        else expect(doc.provider).toBe("adapter");
      }
    }
  });

  it("includes every required VerificationProof field in its JSON example", () => {
    const proof = RSI_CATALOG_DOCS.VerificationProof.example as unknown as VerificationProof;
    expect(proof.proof_version).toBe("1");
    expect(proof.proof_sha256).toBeTruthy();
    expect(proof.benchmark_status).toBe("published");
    expect(proof.comparison_basis).toBe("same_model_same_runs");
    expect(proof.runtime).toMatchObject({
      provider: expect.any(String),
      model_id: expect.any(String),
      thinking: expect.any(String),
    });
    expect(proof.evaluator).toMatchObject({
      kind: expect.any(String),
      version: expect.any(String),
      isolation: expect.any(String),
    });
    for (const side of [proof.baseline, proof.candidate]) {
      expect(side.evaluation_id).toBeTruthy();
      expect(side.time).toBeTruthy();
      expect(side.agent_state_version).toBeTruthy();
      expect(side.benchmark_content_sha256).toBe(proof.benchmark_content_sha256);
      expect(side.runs_per_case).toBeGreaterThanOrEqual(2);
      expect(side.data_coverage.sessions).toBe(8);
      expect(side.data_coverage.excluded_sessions).toBe(0);
      expect(Object.keys(side.data_coverage.domains).sort()).toEqual([...ALL_DOMAINS].sort());
    }
    expect(proof.baseline.metrics.tokens).toEqual({ input: 18000, output: 4200 });
    expect(proof.candidate.metrics.tokens).toEqual({ input: 17200, output: 3900 });
  });

  it("defines 8 proof checklist steps, 3 revision merge branches, and 6 recovery actions", () => {
    expect(PROOF_CHECKLIST_STEPS.map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(PROOF_CHECKLIST_STEPS.map((s) => s.id)).size).toBe(8);
    expect(REVISION_MERGE_BRANCHES.map((b) => b.id)).toEqual([
      "revision_lt_stored",
      "revision_eq_stored",
      "revision_gt_stored",
    ]);
    expect(ERROR_RECOVERY_ACTIONS).toHaveLength(6);
    expect(new Set(ERROR_RECOVERY_ACTIONS.map((a) => a.id)).size).toBe(6);
  });
});

describe("RSI catalog matches the real rsi-protocol contracts", () => {
  it("accepts the hooks.install example through validateHookInstallRequest", () => {
    const request = RSI_CATALOG_DOCS["hooks.install"].example.request;
    const parsed = validateHookInstallRequest(request);
    expect(parsed.hook_id).toBe("hk_codex_trace");
    expect(parsed.event).toBe("Stop");
    expect(parsed.delivery.mode).toBe("local_buffer");
  });

  it("shapes the hooks.status example as a HookStatus array", () => {
    const example = RSI_CATALOG_DOCS["hooks.status"].example as unknown as {
      hooks: HookStatus[];
    };
    expect(Array.isArray(example.hooks)).toBe(true);
    expect(example.hooks.length).toBeGreaterThan(0);
    for (const hook of example.hooks) {
      expect(hook.hook_id).toBeTruthy();
      expect(hook.status).toBeTruthy();
      expect(hook.delivery).toBeTruthy();
    }
  });

  it("passes the real 8-step verifier after evaluation ids and proof_sha256 are recomputed", () => {
    const example = RSI_CATALOG_DOCS.VerificationProof.example as unknown as WireVerificationProof;
    const proof = structuredClone(example);
    for (const side of ["baseline", "candidate"] as const) {
      proof[side].evaluation_id = computeEvaluationId({
        benchmark_content_sha256: proof[side].benchmark_content_sha256,
        bundle_sha256: proof[side].bundle_sha256,
        agent_state_version: proof[side].agent_state_version,
        runs_per_case: proof[side].runs_per_case,
        metrics: proof[side].metrics,
      });
    }
    proof.proof_sha256 = computeProofSha256(proof);

    const skillNames = Object.keys(proof.candidate_hashes);
    expect(skillNames).toHaveLength(1);
    const name = skillNames[0]!;
    const verdict = verifyVerificationProof(proof, {
      target: proof.target,
      skills: [{ name, bundle_sha256: proof.candidate.bundle_sha256! }],
      base_hashes: { [name]: proof.baseline.bundle_sha256! },
    });
    expect(verdict).toEqual({ ok: true });
  });

  it("documents eval.run artifacts, candidate_hashes, and the async job response", () => {
    const doc = RSI_CATALOG_DOCS["eval.run"];
    const response = doc.example.response as Record<string, unknown>;
    expect(response.artifacts).toEqual([
      {
        rel_path: expect.any(String),
        bytes: expect.any(Number),
        sha256: expect.any(String),
      },
    ]);
    expect(response.candidate_hashes).toMatchObject({
      "review-helper": expect.any(String),
    });
    const paths = doc.fields.map((field) => field.path);
    expect(paths).toContain("response.artifacts");
    expect(paths).toContain("response.candidate_hashes");
    expect(paths).toContain("response.job_id");
  });

  it("shapes hooks.uninstall as a route-parameter DELETE with a purge flag", () => {
    const doc = RSI_CATALOG_DOCS["hooks.uninstall"];
    const request = doc.example.request as Record<string, unknown>;
    const response = doc.example.response as Record<string, unknown>;
    expect(Object.keys(request).sort()).toEqual(["purge_buffer"]);
    expect(Object.keys(response).sort()).toEqual(["hook_id", "purged_count", "removed"]);
  });

  it("shapes skills.push diffs without changed_files", () => {
    const response = RSI_CATALOG_DOCS["skills.push"].example.response as {
      diffs: Record<string, unknown>[];
    };
    expect(response.diffs[0]).toHaveProperty("added");
    expect(response.diffs[0]).toHaveProperty("modified");
    expect(response.diffs[0]).toHaveProperty("removed");
    expect(response.diffs[0]).not.toHaveProperty("changed_files");
  });

  it("shapes skills.rollback without backup_id or restored_at", () => {
    const response = RSI_CATALOG_DOCS["skills.rollback"].example.response as Record<
      string,
      unknown
    >;
    expect(Object.keys(response)).toEqual(
      expect.arrayContaining(["restored", "removed", "current_hashes", "trust_state"]),
    );
    expect(response).not.toHaveProperty("backup_id");
    expect(response).not.toHaveProperty("restored_at");
  });

  it("shapes traces.list with page/page_size/workspace requests and session pages", () => {
    const doc = RSI_CATALOG_DOCS["traces.list"];
    const request = doc.example.request as Record<string, unknown>;
    const response = doc.example.response as Record<string, unknown>;
    expect(Object.keys(request).sort()).toEqual(["page", "page_size", "workspace"]);
    expect(Object.keys(response).sort()).toEqual(["has_more", "page", "page_size", "sessions"]);
  });

  it("shapes traces.push snapshot requests and sync responses", () => {
    const doc = RSI_CATALOG_DOCS["traces.push"];
    const request = doc.example.request as Record<string, unknown>;
    const response = doc.example.response as Record<string, unknown>;
    expect(request).toHaveProperty("source_id");
    expect(request).not.toHaveProperty("base_revision");
    expect(request).not.toHaveProperty("delivery");
    expect(response).toHaveProperty("sync");
    expect(response).not.toHaveProperty("content_sha256");
  });

  it("limits harness.info hook events to Stop and SessionEnd", () => {
    const info = RSI_CATALOG_DOCS["harness.info"].example as {
      capabilities: { hooks: { events: string[] } };
    };
    expect(info.capabilities.hooks.events).toEqual(["Stop", "SessionEnd"]);
  });

  it("sends candidate_skills as SkillBundle objects in eval.run", () => {
    const request = RSI_CATALOG_DOCS["eval.run"].example.request as {
      candidate_skills: Record<string, unknown>[];
    };
    const [bundle] = request.candidate_skills;
    expect(typeof bundle).toBe("object");
    expect(bundle).toHaveProperty("name");
    expect(bundle).toHaveProperty("content_sha256");
    expect(bundle).toHaveProperty("files");
  });

  it("passes the SkillBundle example through the real bundle validator", () => {
    expect(validateAndDecodeSkillBundle(RSI_CATALOG_DOCS.SkillBundle.example).ok).toBe(true);
  });

  it("passes the eval.run request example through validateEvalRunRequest", () => {
    expect(() =>
      validateEvalRunRequest(RSI_CATALOG_DOCS["eval.run"].example.request),
    ).not.toThrow();
  });
});

describe("tones and quickstart snippets", () => {
  it("provides dark-mode safe tones for all domain families, errors, and visibility states", () => {
    expect(familyOfMethod("harness.info")).toBe("discovery");
    expect(familyOfMethod("hooks.status")).toBe("hooks");
    expect(familyOfMethod("traces.push")).toBe("traces");
    expect(familyOfMethod("skills.push")).toBe("skills");
    expect(familyOfMethod("eval.run")).toBe("extension");
    expect(toneForFamily("error")).toEqual(RSI_ERROR_TONE);
    expect(Object.keys(RSI_FAMILY_TONES)).toHaveLength(6);
    expect(Object.keys(VISIBILITY_TONES)).toHaveLength(4);
  });

  it("exports valid quickstart endpoints, curl flow, TS skeleton, and JSON response excerpt", () => {
    expect(RSI_SERVER_URL).toBe("http://127.0.0.1:7373/v1");
    expect(RSI_ADAPTER_URL).toBe("http://127.0.0.1:7374/v1");
    expect(RSI_CURL_FLOW).toContain(`${RSI_ADAPTER_URL}/info`);
    expect(RSI_CURL_FLOW).toContain(`${RSI_SERVER_URL}/traces/push`);
    expect(RSI_CURL_FLOW).toContain(`${RSI_ADAPTER_URL}/skills/push`);
    expect(RSI_CURL_FLOW).not.toContain("7364");
    expect(RSI_CURL_FLOW).not.toContain("/api/rsi/v1");
    expect(RSI_TS_ADAPTER).toContain('const BASE = "/v1"');
    expect(RSI_TS_ADAPTER).toContain("startRsiAdapter(port = 7374)");
    expect(RSI_TS_ADAPTER).not.toContain("7364");
    expect(RSI_TS_ADAPTER).not.toContain("/api/rsi/v1");
    expect(RSI_TS_ADAPTER).not.toContain('phase: "common"');
    expect(RSI_TOPOLOGIES.map((t) => t.id)).toEqual(["bidirectional", "outbound_only"]);
    expect(RSI_TOPOLOGIES[0]?.bindAddress).toBe("127.0.0.1:7373 (L3) / 127.0.0.1:7374 (L2)");
    expect(() => JSON.parse(RSI_CURL_RESPONSE)).not.toThrow();
  });
});
