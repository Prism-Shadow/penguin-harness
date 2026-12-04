/**
 * The 8-step VerificationProof gate. A failing proof is resealed after each edit, so the step
 * that reports is the rule the edit broke and not a stale digest.
 *
 * - Given PRFC-0028's official proof and the request it was issued for, all 8 steps pass.
 * - Step 1: a proof_version other than "1", a non-object, or a missing or mistyped member fails.
 * - Step 2: any edit left unsealed fails; so does a changed proof_sha256.
 * - Step 3: a benchmark that is not published, or a side measured on another Benchmark, fails.
 * - Step 4: the delta's score is candidate minus baseline within a floating tolerance; then
 *   score_strict needs a positive delta and no regressions; pareto needs pareto_improved
 *   and no regressions; override_by_user needs all four override members and then passes even with
 *   regressions.
 * - Step 5: an approved proof needs no excluded sessions, messages and tool_calls fully available,
 *   and symmetric runs_per_case >= 2; an override_by_user proof is not held to coverage.
 * - Step 6: a proof issued for another agent, source or harness fails.
 * - Step 7: the proof must cover exactly the one Skill being pushed, at the digest being pushed,
 *   replacing the baseline the caller pulled; a new Skill pairs "absent" with a null baseline bundle.
 * - Step 8: an evaluation_id that is not the fingerprint of its side's own claims fails.
 * - Given a proof that breaks several steps, the earliest step is reported.
 * - A failure's details carry identifiers only, never case ids or scores.
 */
import { describe, expect, it } from "vitest";
import {
  computeEvaluationId,
  verifyVerificationProof,
  type ProofVerificationContext,
} from "../src/index.js";
import { PRFC_CONTEXT, prfcProof, resealed } from "./helpers.js";

function failure(proof: unknown, context: ProofVerificationContext = PRFC_CONTEXT) {
  const verdict = verifyVerificationProof(proof, context);
  if (verdict.ok) throw new Error("expected the proof to be rejected");
  return verdict;
}

describe("the official proof", () => {
  it("passes all 8 steps for the request it was issued for", () => {
    expect(verifyVerificationProof(prfcProof(), PRFC_CONTEXT)).toEqual({ ok: true });
  });

  it("passes when it arrives as a freshly parsed JSON value of any key order", () => {
    const shuffled = Object.fromEntries(Object.entries(prfcProof()).reverse());
    expect(verifyVerificationProof(shuffled, PRFC_CONTEXT)).toEqual({ ok: true });
  });
});

describe("step 1: version and structure", () => {
  it.each([
    ["a string", "proof"],
    ["null", null],
    ["an array", []],
    ["an empty object", {}],
  ])("%s is not a proof", (_what, value) => {
    expect(failure(value)).toMatchObject({ step: 1, reason: "proof_version_unsupported" });
  });

  it("a proof_version other than 1 is unsupported", () => {
    const verdict = failure(resealed((p) => (p.proof_version = "2")));
    expect(verdict).toMatchObject({ step: 1, reason: "proof_version_unsupported" });
  });

  it.each([
    ["a missing runtime", (p: any) => delete p.runtime, "runtime"],
    [
      "tokens missing from the metrics",
      (p: any) => delete p.baseline.metrics.tokens,
      "baseline.metrics.tokens",
    ],
    [
      "data_coverage.sessions missing",
      (p: any) => delete p.candidate.data_coverage.sessions,
      "candidate.data_coverage.sessions",
    ],
    ["a string score", (p: any) => (p.candidate.metrics.score = "81"), "candidate.metrics.score"],
    ["an unknown gate_policy", (p: any) => (p.gate_policy = "yolo"), "gate_policy"],
    ["a non-array regressions", (p: any) => (p.regressions = {}), "regressions"],
    [
      "a domain missing from a coverage",
      (p: any) => delete p.baseline.data_coverage.domains.raw_log,
      "baseline.data_coverage.domains.raw_log",
    ],
    [
      "a negative runs_per_case",
      (p: any) => (p.baseline.runs_per_case = -1),
      "baseline.runs_per_case",
    ],
    ["an unknown harness_type", (p: any) => (p.target.harness_type = "vim"), "target.harness_type"],
  ])("%s is malformed and names where", (_what, edit, path) => {
    expect(failure(resealed(edit))).toMatchObject({
      step: 1,
      reason: "proof_malformed",
      details: { path },
    });
  });
});

describe("step 2: whole-block integrity", () => {
  it.each([
    ["a changed delta", (p: any) => (p.delta.score = 99)],
    ["a changed metric", (p: any) => (p.candidate.metrics.tokens.output = 1)],
    [
      "a swapped candidate hash",
      (p: any) => (p.candidate_hashes["review-helper"] = "0".repeat(64)),
    ],
    ["an added member", (p: any) => (p.note = "hi")],
  ])("%s without resealing fails", (_what, edit) => {
    const proof = prfcProof() as any;
    edit(proof);
    expect(failure(proof)).toMatchObject({ step: 2, reason: "proof_sha256_mismatch" });
  });

  it("a forged proof_sha256 fails", () => {
    const proof = { ...prfcProof(), proof_sha256: "f".repeat(64) };
    expect(failure(proof)).toMatchObject({ step: 2, reason: "proof_sha256_mismatch" });
  });

  it("an added member that is sealed in is accepted: the seal covers it", () => {
    expect(
      verifyVerificationProof(
        resealed((p) => (p.note = "hi")),
        PRFC_CONTEXT,
      ),
    ).toEqual({ ok: true });
  });
});

describe("step 3: the Benchmark is locked", () => {
  it("a draft Benchmark fails", () => {
    expect(failure(resealed((p) => (p.benchmark_status = "draft")))).toMatchObject({
      step: 3,
      reason: "benchmark_not_published",
    });
  });

  it.each(["baseline", "candidate"])("a %s measured on another Benchmark fails", (side) => {
    const verdict = failure(resealed((p) => (p[side].benchmark_content_sha256 = "1".repeat(64))));
    expect(verdict).toMatchObject({
      step: 3,
      reason: "benchmark_content_mismatch",
      details: { side },
    });
  });

  it("the top-level digest differing from both sides fails", () => {
    expect(failure(resealed((p) => (p.benchmark_content_sha256 = "2".repeat(64))))).toMatchObject({
      step: 3,
      reason: "benchmark_content_mismatch",
    });
  });
});

describe("step 4: the gate", () => {
  const regression = { case_id: "CASE-3", baseline_score: 80, candidate_score: 40 };

  it("score_strict with no improvement fails, and a zero delta is no improvement", () => {
    for (const diff of [0, -3]) {
      const proof = resealed((p) => {
        p.candidate.metrics.score = p.baseline.metrics.score + diff;
        p.candidate.evaluation_id = computeEvaluationId(p.candidate);
        p.delta.score = diff;
      });
      expect(failure(proof)).toMatchObject({ step: 4, reason: "score_not_improved" });
    }
  });

  it("a delta.score that is not candidate minus baseline fails before the gate", () => {
    const verdict = failure(resealed((p) => (p.delta.score = 19.5)));
    expect(verdict).toMatchObject({
      step: 4,
      reason: "delta_score_mismatch",
      details: { expected: "18.5", actual: "19.5" },
    });
  });

  it("a delta.score within the floating tolerance of the metrics passes", () => {
    const proof = resealed((p) => (p.delta.score = 18.5 + 1e-9));
    expect(verifyVerificationProof(proof, PRFC_CONTEXT)).toEqual({ ok: true });
  });

  it("score_strict with any regression fails even when the total score rose", () => {
    const verdict = failure(resealed((p) => (p.regressions = [regression])));
    expect(verdict).toMatchObject({ step: 4, reason: "regressions_present" });
  });

  it("pareto passes on pareto_improved even when the headline score did not rise", () => {
    const proof = resealed((p) => {
      p.gate_policy = "pareto";
      p.candidate.metrics.score = p.baseline.metrics.score - 1;
      p.candidate.evaluation_id = computeEvaluationId(p.candidate);
      p.delta.score = -1;
    });
    expect(verifyVerificationProof(proof, PRFC_CONTEXT)).toEqual({ ok: true });
  });

  it("pareto without pareto_improved fails, however large the score gain", () => {
    const proof = resealed((p) => {
      p.gate_policy = "pareto";
      p.pareto_improved = false;
    });
    expect(failure(proof)).toMatchObject({ step: 4, reason: "pareto_not_improved" });
  });

  it("pareto with a regression fails", () => {
    const proof = resealed((p) => {
      p.gate_policy = "pareto";
      p.regressions = [regression];
    });
    expect(failure(proof)).toMatchObject({ step: 4, reason: "regressions_present" });
  });

  const override = {
    approved_by: "alice",
    approved_at: "2026-11-26T17:00:00.000Z",
    reason: "accepting the regression on CASE-3",
    acknowledged_regressions: ["CASE-3"],
  };

  it("override_by_user with all four members passes despite a regression and no score gain", () => {
    const proof = resealed((p) => {
      p.gate_decision = "override_by_user";
      p.regressions = [regression];
      p.candidate.metrics.score = p.baseline.metrics.score - 5;
      p.candidate.evaluation_id = computeEvaluationId(p.candidate);
      p.delta.score = -5;
      p.override = override;
    });
    expect(verifyVerificationProof(proof, PRFC_CONTEXT)).toEqual({ ok: true });
  });

  it.each([
    ["no override object", (p: any) => (p.override = null)],
    ["an empty approved_by", (p: any) => (p.override = { ...override, approved_by: "" })],
    [
      "a whitespace-only approved_by",
      (p: any) => (p.override = { ...override, approved_by: "   " }),
    ],
    ["an empty reason", (p: any) => (p.override = { ...override, reason: "" })],
    ["a whitespace-only reason", (p: any) => (p.override = { ...override, reason: "\t\n" })],
    ["an empty approved_at", (p: any) => (p.override = { ...override, approved_at: "" })],
    [
      "a whitespace-only approved_at",
      (p: any) => (p.override = { ...override, approved_at: "   " }),
    ],
  ])("override_by_user with %s fails", (_what, edit) => {
    const proof = resealed((p) => {
      p.gate_decision = "override_by_user";
      edit(p);
    });
    expect(failure(proof)).toMatchObject({ step: 4, reason: "override_incomplete" });
  });

  it("override_by_user with an unacknowledged regression fails without leaking case ids", () => {
    const proof = resealed((p) => {
      p.gate_decision = "override_by_user";
      p.regressions = [{ case_id: "SECRET-CASE-9", baseline_score: 90, candidate_score: 20 }];
      p.override = { ...override, acknowledged_regressions: [] };
    });
    const verdict = failure(proof);
    expect(verdict).toMatchObject({
      step: 4,
      reason: "unacknowledged_regression",
      details: { unacknowledged: "1" },
    });
    expect(JSON.stringify(verdict)).not.toContain("SECRET-CASE-9");

    // Partial acknowledgement (2 regressions, only 1 acknowledged) still fails without leaking.
    const partial = resealed((p) => {
      p.gate_decision = "override_by_user";
      p.regressions = [
        { case_id: "CASE-A", baseline_score: 90, candidate_score: 70 },
        { case_id: "SECRET-CASE-B", baseline_score: 85, candidate_score: 50 },
      ];
      p.override = { ...override, acknowledged_regressions: ["CASE-A"] };
    });
    const partialVerdict = failure(partial);
    expect(partialVerdict).toMatchObject({
      step: 4,
      reason: "unacknowledged_regression",
      details: { unacknowledged: "1" },
    });
    expect(JSON.stringify(partialVerdict)).not.toContain("SECRET-CASE-B");

    // Acknowledging all regressions passes.
    const full = resealed((p) => {
      p.gate_decision = "override_by_user";
      p.regressions = [
        { case_id: "CASE-A", baseline_score: 90, candidate_score: 70 },
        { case_id: "CASE-B", baseline_score: 85, candidate_score: 50 },
      ];
      p.override = { ...override, acknowledged_regressions: ["CASE-B", "CASE-A"] };
    });
    expect(verifyVerificationProof(full, PRFC_CONTEXT)).toEqual({ ok: true });
  });

  it("score_strict rejects a positive delta when candidate metrics are lower than or equal to baseline", () => {
    for (const diff of [-5, 0]) {
      const proof = resealed((p) => {
        p.candidate.metrics.score = p.baseline.metrics.score + diff;
        p.candidate.evaluation_id = computeEvaluationId(p.candidate);
        p.delta.score = 10;
      });
      expect(failure(proof)).toMatchObject({ step: 4, reason: "delta_score_mismatch" });
    }
  });

  it("an empty string bundle_sha256 is rejected at step 1", () => {
    const proof = resealed((p) => {
      p.baseline.bundle_sha256 = "";
    });
    expect(failure(proof)).toMatchObject({
      step: 1,
      reason: "proof_malformed",
      details: { path: "baseline.bundle_sha256" },
    });
  });

  it("override_by_user without acknowledged_regressions is malformed (step 1)", () => {
    const proof = resealed((p) => {
      p.gate_decision = "override_by_user";
      p.override = { approved_by: "a", approved_at: "t", reason: "r" };
    });
    expect(failure(proof)).toMatchObject({
      step: 1,
      reason: "proof_malformed",
      details: { path: "override.acknowledged_regressions" },
    });
  });
});

describe("step 5: coverage and symmetry decide an automatic approval", () => {
  it("an excluded session fails", () => {
    const verdict = failure(resealed((p) => (p.candidate.data_coverage.excluded_sessions = 1)));
    expect(verdict).toMatchObject({
      step: 5,
      reason: "sessions_excluded",
      details: { side: "candidate" },
    });
  });

  it.each(["messages", "tool_calls"])("%s not available in every session fails", (domain) => {
    const verdict = failure(
      resealed((p) => {
        p.baseline.data_coverage.domains[domain] = {
          available: 5,
          partial: 1,
          unavailable: 0,
          unknown: 0,
        };
      }),
    );
    expect(verdict).toMatchObject({
      step: 5,
      reason: "domain_not_fully_available",
      details: { side: "baseline", domain },
    });
  });

  it.each(["skill_usage", "subagents", "raw_log"])(
    "a partial %s does not hold up approval",
    (domain) => {
      const proof = resealed((p) => {
        p.candidate.data_coverage.domains[domain] = {
          available: 0,
          partial: 6,
          unavailable: 0,
          unknown: 0,
        };
      });
      expect(verifyVerificationProof(proof, PRFC_CONTEXT)).toEqual({ ok: true });
    },
  );

  it("a single run per case fails on either side", () => {
    expect(failure(resealed((p) => (p.baseline.runs_per_case = 1)))).toMatchObject({
      step: 5,
      reason: "runs_per_case_below_two",
      details: { side: "baseline" },
    });
    expect(failure(resealed((p) => (p.candidate.runs_per_case = 1)))).toMatchObject({
      step: 5,
      reason: "runs_per_case_below_two",
      details: { side: "candidate" },
    });
  });

  it("different run counts on the two sides fail", () => {
    const verdict = failure(resealed((p) => (p.candidate.runs_per_case = 3)));
    expect(verdict).toMatchObject({ step: 5, reason: "runs_per_case_asymmetric" });
  });

  it("zero evaluated sessions fail even when all domain counts are zero", () => {
    const zeroDomain = { available: 0, partial: 0, unavailable: 0, unknown: 0 };
    const verdict = failure(
      resealed((p) => {
        for (const side of ["baseline", "candidate"]) {
          p[side].data_coverage = {
            sessions: 0,
            excluded_sessions: 0,
            domains: {
              messages: { ...zeroDomain },
              tool_calls: { ...zeroDomain },
              skill_usage: { ...zeroDomain },
              subagents: { ...zeroDomain },
              raw_log: { ...zeroDomain },
            },
          };
        }
      }),
    );
    expect(verdict).toMatchObject({
      step: 5,
      reason: "sessions_empty",
      details: { side: "baseline" },
    });
  });

  it("asymmetric session counts between baseline and candidate fail", () => {
    const oneAvail = { available: 1, partial: 0, unavailable: 0, unknown: 0 };
    const verdict = failure(
      resealed((p) => {
        p.candidate.data_coverage = {
          sessions: 1,
          excluded_sessions: 0,
          domains: {
            messages: { ...oneAvail },
            tool_calls: { ...oneAvail },
            skill_usage: { ...oneAvail },
            subagents: { ...oneAvail },
            raw_log: { ...oneAvail },
          },
        };
      }),
    );
    expect(verdict).toMatchObject({ step: 5, reason: "sessions_asymmetric" });
  });

  it("inconsistent domain state totals fail even when available equals sessions", () => {
    const verdict = failure(
      resealed((p) => {
        p.baseline.data_coverage.domains.messages.unavailable = 1;
      }),
    );
    expect(verdict).toMatchObject({
      step: 5,
      reason: "coverage_counts_inconsistent",
      details: { side: "baseline", domain: "messages" },
    });
  });

  it("a human override is not held to coverage", () => {
    const proof = resealed((p) => {
      p.gate_decision = "override_by_user";
      p.override = {
        approved_by: "a",
        approved_at: "t",
        reason: "r",
        acknowledged_regressions: [],
      };
      p.candidate.data_coverage.excluded_sessions = 2;
      p.candidate.data_coverage.domains.messages = {
        available: 3,
        partial: 3,
        unavailable: 0,
        unknown: 0,
      };
    });
    expect(verifyVerificationProof(proof, PRFC_CONTEXT)).toEqual({ ok: true });
  });
});

describe("step 6: the target", () => {
  it.each([
    ["agent_id", "other_agent"],
    ["source_id", "claude-laptop"],
    ["harness_type", "claude_code"],
  ])("a proof for another %s fails", (field, value) => {
    const context = { ...PRFC_CONTEXT, target: { ...PRFC_CONTEXT.target, [field]: value } };
    expect(failure(prfcProof(), context)).toMatchObject({
      step: 6,
      reason: "target_mismatch",
      details: { field },
    });
  });
});

describe("step 7: the assets", () => {
  const skill = PRFC_CONTEXT.skills[0]!;

  it("a pushed bundle whose recomputed digest differs from candidate_hashes fails", () => {
    const context = { ...PRFC_CONTEXT, skills: [{ ...skill, bundle_sha256: "3".repeat(64) }] };
    expect(failure(prfcProof(), context)).toMatchObject({
      step: 7,
      reason: "candidate_hash_mismatch",
    });
  });

  it("a proof for a different Skill name fails", () => {
    const context = {
      ...PRFC_CONTEXT,
      skills: [{ ...skill, name: "other-skill" }],
      base_hashes: { "other-skill": "absent" },
    };
    expect(failure(prfcProof(), context)).toMatchObject({
      step: 7,
      reason: "candidate_hashes_name_mismatch",
    });
  });

  it("a Skill missing from base_hashes fails", () => {
    expect(failure(prfcProof(), { ...PRFC_CONTEXT, base_hashes: {} })).toMatchObject({
      step: 7,
      reason: "base_hash_missing",
    });
  });

  it("base_hashes that are not the baseline the proof measured fail", () => {
    const context = { ...PRFC_CONTEXT, base_hashes: { "review-helper": "4".repeat(64) } };
    expect(failure(prfcProof(), context)).toMatchObject({
      step: 7,
      reason: "baseline_bundle_mismatch",
    });
  });

  it("a candidate bundle_sha256 that differs from the pushed bundle fails", () => {
    const proof = resealed((p) => {
      p.candidate.bundle_sha256 = "5".repeat(64);
    });
    expect(failure(proof)).toMatchObject({
      step: 7,
      reason: "candidate_bundle_mismatch",
      details: { name: "review-helper" },
    });
  });

  it("two Skills in one push fail: a proof pairs one bundle per side", () => {
    const context = {
      ...PRFC_CONTEXT,
      skills: [skill, { name: "second", bundle_sha256: "6".repeat(64) }],
    };
    expect(failure(prfcProof(), context)).toMatchObject({
      step: 7,
      reason: "exactly_one_skill_required",
    });
  });

  it("no Skill in the push fails", () => {
    expect(failure(prfcProof(), { ...PRFC_CONTEXT, skills: [] })).toMatchObject({
      step: 7,
      reason: "exactly_one_skill_required",
    });
  });

  it("a new Skill passes when base_hashes says absent and the baseline bundle is null", () => {
    const proof = resealed((p) => {
      p.baseline.bundle_sha256 = null;
      p.baseline.evaluation_id = computeEvaluationId({ ...p.baseline, bundle_sha256: null });
    });
    const context = { ...PRFC_CONTEXT, base_hashes: { "review-helper": "absent" } };
    expect(verifyVerificationProof(proof, context)).toEqual({ ok: true });
  });

  it("a new Skill is refused when the baseline claims an existing bundle", () => {
    const context = { ...PRFC_CONTEXT, base_hashes: { "review-helper": "absent" } };
    expect(failure(prfcProof(), context)).toMatchObject({
      step: 7,
      reason: "baseline_bundle_mismatch",
      details: { name: "review-helper" },
    });
  });
});

describe("step 8: the evaluation_ids", () => {
  it("a baseline whose claims do not reproduce its evaluation_id fails", () => {
    const verdict = failure(
      resealed((p) => {
        p.baseline.metrics.score = 70;
        p.delta.score = p.candidate.metrics.score - p.baseline.metrics.score;
      }),
    );
    expect(verdict).toMatchObject({
      step: 8,
      reason: "evaluation_id_mismatch",
      details: { side: "baseline" },
    });
  });

  it("a candidate whose claims do not reproduce its evaluation_id fails", () => {
    const verdict = failure(resealed((p) => (p.candidate.agent_state_version = "as-forged")));
    expect(verdict).toMatchObject({
      step: 8,
      reason: "evaluation_id_mismatch",
      details: { side: "candidate" },
    });
  });

  it("a metric member this version does not know still counts toward the fingerprint", () => {
    expect(failure(resealed((p) => (p.candidate.metrics.p95_ms = 10)))).toMatchObject({
      step: 8,
      reason: "evaluation_id_mismatch",
      details: { side: "candidate" },
    });
  });

  it("a forged evaluation_id fails", () => {
    expect(failure(resealed((p) => (p.baseline.evaluation_id = "7".repeat(64))))).toMatchObject({
      step: 8,
      reason: "evaluation_id_mismatch",
      details: { side: "baseline" },
    });
  });
});

describe("ordering and disclosure", () => {
  it("a proof that breaks steps 3 and 6 is reported at step 3", () => {
    const proof = resealed((p) => (p.benchmark_status = "draft"));
    const context = { ...PRFC_CONTEXT, target: { ...PRFC_CONTEXT.target, source_id: "elsewhere" } };
    expect(failure(proof, context).step).toBe(3);
  });

  it("a proof that breaks steps 4 and 8 is reported at step 4", () => {
    const proof = resealed((p) => {
      p.delta.score = 0;
      p.baseline.metrics.score = 1;
    });
    expect(failure(proof).step).toBe(4);
  });

  it("a regression failure reports a count and never the case ids or scores", () => {
    const verdict = failure(
      resealed(
        (p) =>
          (p.regressions = [{ case_id: "SECRET-CASE", baseline_score: 91.5, candidate_score: 12 }]),
      ),
    );
    expect(JSON.stringify(verdict)).not.toMatch(/SECRET-CASE|91\.5/);
  });
});
