/**
 * Canonical hashing (src/canonical.ts).
 *
 * - Given any JSON value, When canonicalized, Then keys sort by UTF-16 code unit, numbers
 *   take ECMAScript's shortest form, -0 reads as 0, and array order survives.
 * - Given a non-finite number, undefined or a function, When canonicalized, Then it throws.
 * - Given the SHA-256 test vector "abc", When hashed, Then the published digest comes back.
 * - Given two domains, When hashing the same payload, Then the digests differ.
 * - Given a sealed proof, When verified, Then integrity holds; When a field is tampered
 *   with, Then verification fails.
 */
import { describe, expect, it } from "vitest";
import {
  canonicalize,
  domainHash,
  evaluationId,
  proofSha256,
  sha256Hex,
  verifyProofIntegrity,
} from "../src/index.js";
import type { Metrics, VerificationProof } from "../src/index.js";

const metrics: Metrics = {
  score: 62.5,
  cost_usd: 0.012,
  duration_ms: 8300,
  tokens: { input: 18000, output: 4200 },
};

describe("canonicalize", () => {
  it("sorts object keys by UTF-16 code unit at every depth", () => {
    const emoji = String.fromCodePoint(0x1f600);
    const value = { [emoji]: 1, a: { z: 0, A: 0 }, A: 0, "\u00e9": 0, "\u007f": 0 };
    const canonical = canonicalize(value);
    expect(canonical.indexOf('"A"')).toBeLessThan(canonical.indexOf('"a"'));
    expect(canonical.indexOf('"\u007f"')).toBeLessThan(canonical.indexOf('"\u00e9"'));
    expect(canonical.indexOf('"\u00e9"')).toBeLessThan(canonical.indexOf(JSON.stringify(emoji)));
    expect(canonical).toContain('"a":{"A":0,"z":0}');
  });

  it("writes numbers in ECMAScript's shortest form and -0 as 0", () => {
    expect(canonicalize({ n: -0 })).toBe('{"n":0}');
    expect(canonicalize([1e21, 1e-7, 0.000001, 1.5, 100])).toBe("[1e+21,1e-7,0.000001,1.5,100]");
  });

  it("keeps array order and escapes control characters", () => {
    const nul = String.fromCharCode(0);
    expect(canonicalize(["b", "a"])).toBe('["b","a"]');
    expect(canonicalize(nul)).toBe('"\\u0000"');
  });

  it("refuses what JCS forbids", () => {
    expect(() => canonicalize(Number.NaN)).toThrow();
    expect(() => canonicalize(Infinity)).toThrow();
    expect(() => canonicalize({ k: undefined })).toThrow();
    expect(() => canonicalize(() => 1)).toThrow();
  });
});

describe("sha256Hex and domainHash", () => {
  it("reproduces the published SHA-256 vector for abc", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("separates domains: the same payload hashes differently under each", async () => {
    const a = await domainHash("rsi-eval-v1", "payload");
    const b = await domainHash("rsi-proof-v1", "payload");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("evaluationId", () => {
  it("is stable under key order and changes with any formula input", async () => {
    const input = {
      benchmark_content_sha256: "b".repeat(64),
      bundle_sha256: "absent",
      agent_state_version: "v2",
      runs_per_case: 2,
      metrics,
    };
    const id = await evaluationId(input);
    const reordered = await evaluationId({
      runs_per_case: 2,
      metrics: {
        tokens: { output: 4200, input: 18000 },
        duration_ms: 8300,
        cost_usd: 0.012,
        score: 62.5,
      },
      agent_state_version: "v2",
      bundle_sha256: "absent",
      benchmark_content_sha256: "b".repeat(64),
    });
    expect(reordered).toBe(id);
    expect(await evaluationId({ ...input, runs_per_case: 3 })).not.toBe(id);
    expect(await evaluationId({ ...input, agent_state_version: "v3" })).not.toBe(id);
    expect(await evaluationId({ ...input, bundle_sha256: "c".repeat(64) })).not.toBe(id);
  });
});

describe("proof integrity", () => {
  const unsigned: Omit<VerificationProof, "proof_sha256"> = {
    proof_version: "1",
    benchmark_id: "synthetic-report",
    benchmark_content_sha256: "b".repeat(64),
    benchmark_status: "published",
    comparison_basis: "same_model_same_runs",
    runtime: { provider: "custom", model_id: "claude-4-8" },
    baseline: {
      evaluation_id: "1".repeat(64),
      agent_state_version: "v1",
      benchmark_content_sha256: "b".repeat(64),
      bundle_sha256: "absent",
      metrics,
      runs_per_case: 2,
    },
    candidate: {
      evaluation_id: "2".repeat(64),
      agent_state_version: "v2",
      benchmark_content_sha256: "b".repeat(64),
      bundle_sha256: "absent",
      metrics: { ...metrics, score: 81 },
      runs_per_case: 2,
    },
    delta: { score: 18.5, cost_usd: 0, duration_ms: 0 },
    gate_policy: "score_strict",
    pareto_improved: true,
    regressions: [],
    gate_decision: "approved",
    override: null,
  };

  it("seals a proof that verifies, and fails once any field is tampered with", async () => {
    const proof: VerificationProof = { ...unsigned, proof_sha256: await proofSha256(unsigned) };
    expect(await verifyProofIntegrity(proof)).toBe(true);
    const tampered = { ...proof, delta: { ...proof.delta, score: 99 } };
    expect(await verifyProofIntegrity(tampered)).toBe(false);
  });
});
