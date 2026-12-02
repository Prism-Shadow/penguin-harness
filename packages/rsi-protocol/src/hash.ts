/**
 * The six domain-separated SHA-256 digests of PRFC-0028. Each hashes an ASCII domain tag and a
 * `\0` first, so a digest of one kind can never collide with one of another kind, then a
 * canonical body: JCS for JSON, length-framed raw bytes for files.
 */
import { createHash } from "node:crypto";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { canonicalize } from "./jcs.js";
import type {
  ChildRef,
  ProofMetrics,
  SkillBundleRawFile,
  SnapshotHeader,
  VerificationProof,
  VisibilityGap,
} from "./types.js";

const utf8 = (text: string): Buffer => Buffer.from(text, "utf8");

function sha256Hex(...parts: (string | Uint8Array)[]): string {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(typeof part === "string" ? utf8(part) : part);
  return hash.digest("hex");
}

/** Code-unit order: what `<` does on JS strings, and what RFC 8785 sorts keys by. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** `hex(SHA-256("rsi-session-v1\0" || JCS(effective_records)))`, over the records as stored (after visibility filtering). */
export function computeSessionContentSha256(effectiveRecords: readonly AmspRecord[]): string {
  return sha256Hex("rsi-session-v1\0", canonicalize(effectiveRecords));
}

/**
 * `hex(SHA-256("rsi-metadata-v1\0" || JCS(metadata_subset)))`. The subset is a fixed list, so a
 * retry that changes only `revision`, the digests, `updated_at`, `sync`, `summary`, `integrity`
 * or the skill fields keeps the same digest. Lists are sorted so that the order a source happened
 * to emit them in does not matter.
 */
export function computeSessionMetadataSha256(snapshot: SnapshotHeader): string {
  const subset = {
    session_id: snapshot.session_id,
    source_id: snapshot.source_id,
    harness_type: snapshot.harness_type,
    harness_version: snapshot.harness_version,
    normalization: snapshot.normalization,
    workspace: snapshot.workspace,
    parent_session_id: snapshot.parent_session_id,
    forked_from_id: snapshot.forked_from_id,
    child_sessions: snapshot.child_sessions && sortChildSessions(snapshot.child_sessions),
    started_at: snapshot.started_at,
    started_at_source: snapshot.started_at_source,
    ended_at: snapshot.ended_at,
    status: snapshot.status,
    visibility: snapshot.visibility,
    gaps: snapshot.gaps && sortGaps(snapshot.gaps),
    raw_path: snapshot.raw_path,
  };
  return sha256Hex("rsi-metadata-v1\0", canonicalize(subset));
}

function sortChildSessions(children: readonly ChildRef[]): ChildRef[] {
  return [...children].sort(
    (a, b) =>
      compareText(a.session_id, b.session_id) || compareText(canonicalize(a), canonicalize(b)),
  );
}

/** By `domain`, then `reason`; the rest of the entry only breaks exact ties so the order is total. */
export function sortGaps(gaps: readonly VisibilityGap[]): VisibilityGap[] {
  return [...gaps].sort(
    (a, b) =>
      compareText(a.domain, b.domain) ||
      compareText(a.reason, b.reason) ||
      compareText(canonicalize(a), canonicalize(b)),
  );
}

/** Orders files by the raw UTF-8 bytes of their path (not UTF-16 order, which differs above U+FFFF). */
function sortByUtf8Path<T extends { rel_path: string }>(files: readonly T[]): T[] {
  const keyed = files.map((file) => ({ file, key: utf8(file.rel_path) }));
  keyed.sort((a, b) => Buffer.compare(a.key, b.key));
  for (let i = 1; i < keyed.length; i++) {
    if (Buffer.compare(keyed[i - 1]!.key, keyed[i]!.key) === 0) {
      throw new Error(`duplicate rel_path: ${keyed[i]!.file.rel_path}`);
    }
  }
  return keyed.map((entry) => entry.file);
}

function framedFiles(files: readonly SkillBundleRawFile[]): (string | Uint8Array)[] {
  const parts: (string | Uint8Array)[] = [];
  for (const file of sortByUtf8Path(files)) {
    parts.push(file.rel_path, "\0", String(file.bytes.byteLength), "\0", file.bytes, "\0");
  }
  return parts;
}

/** `hex(SHA-256("rsi-skill-v1\0" || per file, by UTF-8 path: path \0 byte_len \0 bytes \0))`. */
export function computeSkillBundleSha256(files: readonly SkillBundleRawFile[]): string {
  return sha256Hex("rsi-skill-v1\0", ...framedFiles(files));
}

/** True for the regular files a Benchmark digest covers: the config and `CASE-*` contents, no dotfiles. */
function isBenchmarkContent(relPath: string): boolean {
  const segments = relPath.split("/");
  if (segments.some((segment) => segment.startsWith("."))) return false;
  if (segments.length === 1) return segments[0] === "benchmark_config.toml";
  return segments[0]!.startsWith("CASE-");
}

/**
 * `hex(SHA-256("rsi-benchmark-v1\0" || the same per-file framing as a Skill))`, over
 * `benchmark_config.toml` and every regular file under a `CASE-*` directory. `scoreboard.yaml`,
 * `.jobs/**` and any path with a dot-prefixed segment are left out, so results written beside the
 * Benchmark never change its identity. `files` lists regular files only; paths are POSIX, relative.
 */
export function computeBenchmarkContentSha256(
  files: readonly { rel_path: string; bytes: Uint8Array }[],
): string {
  return sha256Hex(
    "rsi-benchmark-v1\0",
    ...framedFiles(files.filter((file) => isBenchmarkContent(file.rel_path))),
  );
}

export interface EvaluationIdInput {
  benchmark_content_sha256: string;
  /** Absent for a Skill the evaluated agent state does not have; hashed as the word `absent`. */
  bundle_sha256: string | null | undefined;
  agent_state_version: string;
  runs_per_case: number;
  metrics: ProofMetrics;
}

/** `hex(SHA-256("rsi-eval-v1\0" || benchmark \0 (bundle or "absent") \0 agent_state_version \0 runs_per_case \0 JCS(metrics)))`. */
export function computeEvaluationId(input: EvaluationIdInput): string {
  return sha256Hex(
    "rsi-eval-v1\0",
    input.benchmark_content_sha256,
    "\0",
    input.bundle_sha256 || "absent",
    "\0",
    input.agent_state_version,
    "\0",
    String(input.runs_per_case),
    "\0",
    canonicalize(input.metrics),
  );
}

/** `hex(SHA-256("rsi-proof-v1\0" || JCS(proof without proof_sha256 and signature)))`. */
export function computeProofSha256(
  proof: Omit<VerificationProof, "proof_sha256" | "signature">,
): string {
  const { proof_sha256: _hash, signature: _sig, ...body } = proof as Record<string, unknown>;
  return sha256Hex("rsi-proof-v1\0", canonicalize(body));
}
