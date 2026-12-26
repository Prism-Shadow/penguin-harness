/**
 * RFC 8785 JCS and the domain-separated SHA-256 formulas of PRFC-0028, plus the two new
 * domains the Simple APIs add (rsi-state-v1, rsi-experience-v1). Hashing is async because
 * it goes through globalThis.crypto.subtle, which Node 24 and browsers both provide.
 */
import type { Benchmark, ExperienceEntry, Metrics, VerificationProof } from "./types.js";

/**
 * The canonical JSON of a value: object keys sorted by UTF-16 code unit, numbers in
 * ECMAScript's shortest round-trip form, no whitespace. JSON.stringify already serializes
 * numbers and strings the way JCS requires; the recursion adds the key order and rejects
 * what JCS forbids (non-finite numbers, undefined, functions).
 */
export function canonicalize(value: unknown): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new TypeError("JCS numbers must be finite");
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) {
        return `[${Array.from(value, (item) => canonicalize(item)).join(",")}]`;
      }
      const record = value as Record<string, unknown>;
      const parts = Object.keys(record)
        .sort()
        .map((key) => {
          const item = record[key];
          if (item === undefined) throw new TypeError(`JCS cannot serialize undefined at ${key}`);
          return `${JSON.stringify(key)}:${canonicalize(item)}`;
        });
      return `{${parts.join(",")}}`;
    }
    default:
      throw new TypeError(`JCS cannot serialize ${typeof value}`);
  }
}

const encoder = new TextEncoder();

/** Lowercase hex SHA-256 of a string (UTF-8) or raw bytes. */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** hex(SHA-256(domain || "\0" || payload)) — every digest in this package is one of these. */
export async function domainHash(domain: string, payload: string): Promise<string> {
  return sha256Hex(`${domain}\u0000${payload}`);
}

/**
 * The benchmark's content hash: id and cases only, so publishing never changes it.
 * A distinct domain from PRFC-0028's rsi-benchmark-v1, which hashes a benchmark file
 * tree (benchmark_config.toml + CASE-* files); this payload is the JCS of {id, cases},
 * and one domain must never name two incompatible payloads.
 */
export async function benchmarkContentSha256(benchmark: Benchmark): Promise<string> {
  return domainHash(
    "rsi-benchmark-cases-v1",
    canonicalize({ id: benchmark.id, cases: benchmark.cases }),
  );
}

/** The hash of one candidate's file set, under the Simple APIs' own domain. */
export async function stateSha256(files: Record<string, string>): Promise<string> {
  return domainHash("rsi-state-v1", canonicalize(files));
}

/** The content identity of a lesson; the bank deduplicates on it. Only the three content
 * fields are hashed, so re-appending a full entry (which carries an id) names the same lesson. */
export async function experienceId(
  content: Pick<ExperienceEntry, "text" | "agent_state_version" | "benchmark_id">,
): Promise<string> {
  return domainHash(
    "rsi-experience-v1",
    canonicalize({
      text: content.text,
      agent_state_version: content.agent_state_version,
      benchmark_id: content.benchmark_id,
    }),
  );
}

/**
 * The evaluation ID of PRFC-0028:
 * hex(SHA-256("rsi-eval-v1\0" || benchmark_sha || "\0" || (bundle_sha or "absent") || "\0"
 *   || agent_state_version || "\0" || ASCII(runs_per_case) || "\0" || JCS(metrics)))
 */
export async function evaluationId(input: {
  benchmark_content_sha256: string;
  bundle_sha256: string;
  agent_state_version: string;
  runs_per_case: number;
  metrics: Metrics;
}): Promise<string> {
  // Integer-valued run counts normalize to their integer spelling (2.0 -> "2"), matching
  // the Python SDK; a non-integer keeps its own spelling. Validation of bool/non-integer/
  // non-finite runs happens at the evaluate entry and the gate, never here.
  const runsPerCase = Number.isInteger(input.runs_per_case)
    ? Math.trunc(input.runs_per_case)
    : input.runs_per_case;
  return domainHash(
    "rsi-eval-v1",
    [
      input.benchmark_content_sha256,
      input.bundle_sha256,
      input.agent_state_version,
      String(runsPerCase),
      canonicalize(input.metrics),
    ].join("\u0000"),
  );
}

/** The proof integrity hash: JCS of the proof without its own proof_sha256 field. */
export async function proofSha256(proof: Omit<VerificationProof, "proof_sha256">): Promise<string> {
  return domainHash("rsi-proof-v1", canonicalize(proof));
}

/** Recomputes a proof's integrity hash and compares — PRFC-0028's gate step 2. */
export async function verifyProofIntegrity(proof: VerificationProof): Promise<boolean> {
  if (
    typeof proof !== "object" ||
    proof === null ||
    Array.isArray(proof) ||
    typeof proof.proof_sha256 !== "string"
  ) {
    return false;
  }
  const { proof_sha256, ...rest } = proof;
  try {
    return (await proofSha256(rest)) === proof_sha256;
  } catch {
    return false;
  }
}
