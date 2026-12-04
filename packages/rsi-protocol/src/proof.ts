/**
 * The adapter's deterministic gate before a Skill write (PRFC-0028's 8 steps). It never reruns an
 * evaluation: it reads the proof, recomputes digests, and compares. The first failing step wins,
 * in the spec's order, so a caller's `422 verification_gate_failed` always names the same step
 * for the same input.
 */
import { DOMAIN_STATES, HARNESS_TYPES } from "./constants.js";
import { computeEvaluationId, computeProofSha256 } from "./hash.js";
import {
  PROOF_KEY_ID_PATTERN,
  PROOF_SIGNATURE_VALUE_PATTERN,
  verifyProofSignature,
  type ProofPublicKeyInput,
} from "./signature.js";
import { DOMAIN_NAMES } from "./visibility.js";
import type {
  ProofDataCoverage,
  ProofEvaluation,
  ProofMetrics,
  ProofSignature,
  ProofTarget,
  VerificationProof,
} from "./types.js";

/** What the receiving adapter knows by itself, independent of the proof it is judging. */
export interface ProofVerificationContext {
  /** The connection the push arrives on. */
  target: ProofTarget;
  /** The request's `skills[]` as names with their recomputed `computeSkillBundleSha256` digests. */
  skills: readonly { name: string; bundle_sha256: string }[];
  /** The request's `base_hashes`: the on-disk digest each Skill was last pulled at, or `"absent"`. */
  base_hashes: Readonly<Record<string, string>>;
  /** Trusted L3 Ed25519 public keys (`key_id -> public key`). Providing this verifies any attached signature and defaults `require_signature` to `true`. */
  trusted_keys?: Readonly<Record<string, ProofPublicKeyInput>>;
  /** Override whether an Ed25519 signature is mandatory (defaults to `trusted_keys !== undefined`). When `false`, unsigned proofs pass while signed proofs are still verified against `trusted_keys`. */
  require_signature?: boolean;
}

export type ProofVerificationStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type ProofVerdict =
  | { ok: true }
  | {
      ok: false;
      step: ProofVerificationStep;
      /** A stable machine code for the failure. */
      reason: string;
      /** Identifiers and digests only: nothing that would leak a Benchmark's scoring. */
      details: Record<string, string>;
    };

const fail = (
  step: ProofVerificationStep,
  reason: string,
  details: Record<string, string> = {},
): ProofVerdict => ({ ok: false, step, reason, details });

/** Run PRFC-0028's 8 steps over an untrusted proof. */
export function verifyVerificationProof(
  proof: unknown,
  context: ProofVerificationContext,
): ProofVerdict {
  // 1. Version and structure.
  if (!isPlainRecord(proof) || proof.proof_version !== "1") {
    return fail(1, "proof_version_unsupported");
  }
  const parsed = parseProof(proof);
  if (typeof parsed === "string") return fail(1, "proof_malformed", { path: parsed });

  // 2. The whole block is untampered: recompute over the raw object so unknown members count too.
  const { proof_sha256: claimed, signature: _rawSig, ...unsigned } = proof;
  let recomputed: string;
  try {
    recomputed = computeProofSha256(
      unsigned as Omit<VerificationProof, "proof_sha256" | "signature">,
    );
  } catch {
    return fail(1, "proof_malformed", { path: "$" });
  }
  if (recomputed !== claimed) {
    return fail(2, "proof_sha256_mismatch", { expected: recomputed, actual: parsed.proof_sha256 });
  }
  const requireSig = context.require_signature ?? context.trusted_keys !== undefined;
  if (requireSig && parsed.signature === undefined) {
    return fail(2, "proof_signature_missing");
  }
  if (parsed.signature !== undefined && (requireSig || context.trusted_keys !== undefined)) {
    const trustedKey =
      context.trusted_keys !== undefined &&
      Object.hasOwn(context.trusted_keys, parsed.signature.key_id)
        ? context.trusted_keys[parsed.signature.key_id]
        : undefined;
    if (trustedKey === undefined) {
      return fail(2, "proof_key_untrusted", { key_id: parsed.signature.key_id });
    }
    if (!verifyProofSignature(parsed.proof_sha256, parsed.signature, trustedKey)) {
      return fail(2, "proof_signature_invalid", { key_id: parsed.signature.key_id });
    }
  }

  // 3. The ruler is locked: published, and both sides measured the same Benchmark.
  if (parsed.benchmark_status !== "published") {
    return fail(3, "benchmark_not_published", { benchmark_status: parsed.benchmark_status });
  }
  for (const side of ["baseline", "candidate"] as const) {
    if (parsed[side].benchmark_content_sha256 !== parsed.benchmark_content_sha256) {
      return fail(3, "benchmark_content_mismatch", { side });
    }
  }

  // 4. The gate: the delta is candidate minus baseline, then the policy's improvement or a
  // complete human override.
  const expectedDelta = parsed.candidate.metrics.score - parsed.baseline.metrics.score;
  const deltaDrift = Math.abs(parsed.delta.score - expectedDelta);
  if (deltaDrift > 1e-6 * Math.max(1, Math.abs(parsed.delta.score), Math.abs(expectedDelta))) {
    return fail(4, "delta_score_mismatch", {
      expected: String(expectedDelta),
      actual: String(parsed.delta.score),
    });
  }
  const gate = checkGate(parsed);
  if (gate !== null) return fail(4, gate.reason, gate.details);

  // 5. Coverage and symmetry decide an automatic approval; a human override replaces that judgment.
  if (parsed.gate_decision === "approved") {
    const coverage = checkCoverageAndSymmetry(parsed);
    if (coverage !== null) return fail(5, coverage.reason, coverage.details);
  }

  // 6. The proof was issued for this connection.
  for (const field of ["agent_id", "source_id", "harness_type"] as const) {
    if (parsed.target[field] !== context.target[field]) {
      return fail(6, "target_mismatch", { field });
    }
  }

  // 7. The proof covers exactly the bundle being written and the baseline being replaced.
  const assets = checkAssets(parsed, context);
  if (assets !== null) return fail(7, assets.reason, assets.details);

  // 8. Each side's evaluation_id is the fingerprint of what it claims to have measured.
  for (const side of ["baseline", "candidate"] as const) {
    // The raw metrics, not the parsed copy: a member the parser does not know is still fingerprinted.
    const metrics = rec(proof[side], side).metrics as ProofMetrics;
    const expected = computeEvaluationId({ ...parsed[side], metrics });
    if (parsed[side].evaluation_id !== expected) {
      return fail(8, "evaluation_id_mismatch", {
        side,
        expected,
        actual: parsed[side].evaluation_id,
      });
    }
  }
  return { ok: true };
}

interface StepFailure {
  reason: string;
  details: Record<string, string>;
}

function checkGate(proof: VerificationProof): StepFailure | null {
  if (proof.gate_decision === "override_by_user") {
    const o = proof.override;
    const complete =
      o !== null &&
      o.approved_by.trim() !== "" &&
      o.approved_at.trim() !== "" &&
      o.reason.trim() !== "";
    if (!complete) return { reason: "override_incomplete", details: {} };
    const acked = new Set(o.acknowledged_regressions);
    const unacknowledged = proof.regressions.filter((r) => !acked.has(r.case_id)).length;
    if (unacknowledged > 0) {
      return {
        reason: "unacknowledged_regression",
        details: { unacknowledged: String(unacknowledged) },
      };
    }
    return null;
  }
  if (proof.regressions.length > 0) {
    return {
      reason: "regressions_present",
      details: { regressions: String(proof.regressions.length) },
    };
  }
  if (proof.gate_policy === "score_strict") {
    return proof.delta.score > 0 && proof.candidate.metrics.score > proof.baseline.metrics.score
      ? null
      : { reason: "score_not_improved", details: {} };
  }
  return proof.pareto_improved ? null : { reason: "pareto_not_improved", details: {} };
}

function checkCoverageAndSymmetry(proof: VerificationProof): StepFailure | null {
  for (const side of ["baseline", "candidate"] as const) {
    const { data_coverage: coverage, runs_per_case: runs } = proof[side];
    if (coverage.sessions < 1) {
      return { reason: "sessions_empty", details: { side } };
    }
    if (coverage.excluded_sessions !== 0) {
      return { reason: "sessions_excluded", details: { side } };
    }
    for (const domain of DOMAIN_NAMES) {
      const counts = coverage.domains[domain];
      const total = counts.available + counts.partial + counts.unavailable + counts.unknown;
      if (total !== coverage.sessions) {
        return { reason: "coverage_counts_inconsistent", details: { side, domain } };
      }
    }
    for (const domain of ["messages", "tool_calls"] as const) {
      if (coverage.domains[domain].available !== coverage.sessions) {
        return { reason: "domain_not_fully_available", details: { side, domain } };
      }
    }
    if (runs < 2) return { reason: "runs_per_case_below_two", details: { side } };
  }
  if (proof.baseline.data_coverage.sessions !== proof.candidate.data_coverage.sessions) {
    return { reason: "sessions_asymmetric", details: {} };
  }
  if (proof.baseline.runs_per_case !== proof.candidate.runs_per_case) {
    return { reason: "runs_per_case_asymmetric", details: {} };
  }
  return null;
}

function checkAssets(
  proof: VerificationProof,
  context: ProofVerificationContext,
): StepFailure | null {
  // v1 pushes one Skill per request, which is also what makes a single bundle_sha256 per side meaningful.
  if (context.skills.length !== 1) {
    return {
      reason: "exactly_one_skill_required",
      details: { skills: String(context.skills.length) },
    };
  }
  const skill = context.skills[0]!;
  const named = Object.keys(proof.candidate_hashes);
  if (named.length !== 1 || named[0] !== skill.name) {
    return { reason: "candidate_hashes_name_mismatch", details: { name: skill.name } };
  }
  if (proof.candidate_hashes[skill.name] !== skill.bundle_sha256) {
    return { reason: "candidate_hash_mismatch", details: { name: skill.name } };
  }
  const base = context.base_hashes[skill.name];
  if (base === undefined) {
    return { reason: "base_hash_missing", details: { name: skill.name } };
  }
  if (proof.candidate.bundle_sha256 !== skill.bundle_sha256) {
    return { reason: "candidate_bundle_mismatch", details: { name: skill.name } };
  }
  if ((proof.baseline.bundle_sha256 ?? "absent") !== base) {
    return { reason: "baseline_bundle_mismatch", details: { name: skill.name } };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Step 1's structure check: an untrusted value in, a typed proof (or the first bad path) out.
// ---------------------------------------------------------------------------

class ShapeError extends Error {}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function parseProof(raw: Record<string, unknown>): VerificationProof | string {
  try {
    return readProof(raw);
  } catch (error) {
    if (error instanceof ShapeError) return error.message;
    throw error;
  }
}

const bad = (path: string): never => {
  throw new ShapeError(path);
};
const rec = (v: unknown, path: string): Record<string, unknown> =>
  isPlainRecord(v) ? v : bad(path);
const text = (v: unknown, path: string): string => (typeof v === "string" ? v : bad(path));
const finite = (v: unknown, path: string): number =>
  typeof v === "number" && Number.isFinite(v) ? v : bad(path);
const count = (v: unknown, path: string): number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : bad(path);
const flag = (v: unknown, path: string): boolean => (typeof v === "boolean" ? v : bad(path));
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], path: string): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : bad(path);
const list = (v: unknown, path: string): unknown[] => (Array.isArray(v) ? v : bad(path));
const optionalNumber = (v: unknown, path: string): number | null | undefined =>
  v === undefined || v === null ? v : finite(v, path);

function readProof(raw: Record<string, unknown>): VerificationProof {
  const target = rec(raw.target, "target");
  const runtime = rec(raw.runtime, "runtime");
  const evaluator = rec(raw.evaluator, "evaluator");
  const delta = rec(raw.delta, "delta");
  const hashes = rec(raw.candidate_hashes, "candidate_hashes");
  return {
    proof_version: "1",
    target: {
      agent_id: text(target.agent_id, "target.agent_id"),
      source_id: text(target.source_id, "target.source_id"),
      harness_type: oneOf(
        target.harness_type,
        HARNESS_TYPES,
        "target.harness_type",
      ) as ProofTarget["harness_type"],
    },
    benchmark_id: text(raw.benchmark_id, "benchmark_id"),
    benchmark_content_sha256: text(raw.benchmark_content_sha256, "benchmark_content_sha256"),
    benchmark_status: text(raw.benchmark_status, "benchmark_status"),
    comparison_basis: oneOf(raw.comparison_basis, ["same_model_same_runs"], "comparison_basis"),
    runtime: {
      provider: text(runtime.provider, "runtime.provider"),
      model_id: text(runtime.model_id, "runtime.model_id"),
      thinking: text(runtime.thinking, "runtime.thinking"),
    },
    eval_environment: oneOf(
      raw.eval_environment,
      ["target_harness", "platform_mirror"],
      "eval_environment",
    ),
    evaluator: {
      kind: text(evaluator.kind, "evaluator.kind"),
      version: text(evaluator.version, "evaluator.version"),
      isolation: text(evaluator.isolation, "evaluator.isolation"),
    },
    baseline: readEvaluation(raw.baseline, "baseline"),
    candidate: readEvaluation(raw.candidate, "candidate"),
    delta: {
      score: finite(delta.score, "delta.score"),
      cost_usd: optionalNumber(delta.cost_usd, "delta.cost_usd"),
      duration_ms: optionalNumber(delta.duration_ms, "delta.duration_ms"),
    },
    gate_policy: oneOf(raw.gate_policy, ["score_strict", "pareto"], "gate_policy"),
    pareto_improved: flag(raw.pareto_improved, "pareto_improved"),
    regressions: list(raw.regressions, "regressions").map((entry, i) => {
      const r = rec(entry, `regressions[${i}]`);
      return {
        case_id: text(r.case_id, `regressions[${i}].case_id`),
        baseline_score: finite(r.baseline_score, `regressions[${i}].baseline_score`),
        candidate_score: finite(r.candidate_score, `regressions[${i}].candidate_score`),
      };
    }),
    gate_decision: oneOf(raw.gate_decision, ["approved", "override_by_user"], "gate_decision"),
    override: raw.override === null ? null : readOverride(raw.override),
    candidate_hashes: Object.fromEntries(
      Object.entries(hashes).map(([name, hash]) => [name, text(hash, `candidate_hashes.${name}`)]),
    ),
    proof_sha256: text(raw.proof_sha256, "proof_sha256"),
    ...(raw.signature !== undefined ? { signature: readSignature(raw.signature) } : {}),
  };
}

function readSignature(value: unknown): ProofSignature {
  const s = rec(value, "signature");
  const alg = oneOf(s.alg, ["ed25519"], "signature.alg");
  const key_id = text(s.key_id, "signature.key_id");
  if (!PROOF_KEY_ID_PATTERN.test(key_id)) bad("signature.key_id");
  const sigValue = text(s.value, "signature.value");
  if (!PROOF_SIGNATURE_VALUE_PATTERN.test(sigValue)) bad("signature.value");
  return { alg, key_id, value: sigValue };
}

function readOverride(value: unknown): NonNullable<VerificationProof["override"]> {
  const o = rec(value, "override");
  return {
    approved_by: text(o.approved_by, "override.approved_by"),
    approved_at: text(o.approved_at, "override.approved_at"),
    reason: text(o.reason, "override.reason"),
    acknowledged_regressions: list(
      o.acknowledged_regressions,
      "override.acknowledged_regressions",
    ).map((id, i) => text(id, `override.acknowledged_regressions[${i}]`)),
  };
}

function readEvaluation(value: unknown, path: string): ProofEvaluation {
  const e = rec(value, path);
  let bundle: string | null;
  if (e.bundle_sha256 === null || e.bundle_sha256 === undefined) {
    bundle = null;
  } else {
    bundle = text(e.bundle_sha256, `${path}.bundle_sha256`);
    if (bundle === "") bad(`${path}.bundle_sha256`);
  }
  return {
    evaluation_id: text(e.evaluation_id, `${path}.evaluation_id`),
    time: text(e.time, `${path}.time`),
    agent_state_version: text(e.agent_state_version, `${path}.agent_state_version`),
    benchmark_content_sha256: text(e.benchmark_content_sha256, `${path}.benchmark_content_sha256`),
    bundle_sha256: bundle,
    metrics: readMetrics(e.metrics, `${path}.metrics`),
    runs_per_case: count(e.runs_per_case, `${path}.runs_per_case`),
    data_coverage: readCoverage(e.data_coverage, `${path}.data_coverage`),
  };
}

function readMetrics(value: unknown, path: string): ProofMetrics {
  const m = rec(value, path);
  const tokens = rec(m.tokens, `${path}.tokens`);
  return {
    score: finite(m.score, `${path}.score`),
    cost_usd: optionalNumber(m.cost_usd, `${path}.cost_usd`),
    duration_ms: optionalNumber(m.duration_ms, `${path}.duration_ms`),
    tokens: {
      input: count(tokens.input, `${path}.tokens.input`),
      output: count(tokens.output, `${path}.tokens.output`),
    },
  };
}

function readCoverage(value: unknown, path: string): ProofDataCoverage {
  const c = rec(value, path);
  const domains = rec(c.domains, `${path}.domains`);
  const read = Object.fromEntries(
    DOMAIN_NAMES.map((domain) => {
      const states = rec(domains[domain], `${path}.domains.${domain}`);
      return [
        domain,
        Object.fromEntries(
          DOMAIN_STATES.map((state) => [
            state,
            count(states[state], `${path}.domains.${domain}.${state}`),
          ]),
        ),
      ];
    }),
  );
  return {
    sessions: count(c.sessions, `${path}.sessions`),
    excluded_sessions: count(c.excluded_sessions, `${path}.excluded_sessions`),
    domains: read as ProofDataCoverage["domains"],
  };
}
