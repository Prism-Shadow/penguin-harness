/**
 * The receiver's three-way `revision` arbitration (PRFC-0028), shared by `traces.push` and the
 * in-process import of a `traces.pull`. It decides; it does not store. The caller applies the
 * decision inside its transaction and acks only after that commits, which is what makes a resend
 * after a lost ack land on `accepted_duplicate` instead of a second write.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";
import { computeSessionContentSha256, computeSessionMetadataSha256 } from "./hash.js";
import { canonicalize } from "./jcs.js";
import { DOMAIN_NAMES } from "./visibility.js";
import type { DomainState, SnapshotHeader, TracesPushPayload, VisibilityMap } from "./types.js";

/** What the receiver holds for one `(source_id, session_id)`: its latest revision, digests and records. */
export interface StoredRevision {
  revision: number;
  content_sha256: string;
  metadata_sha256: string;
  visibility: VisibilityMap;
  records: readonly AmspRecord[];
}

export type RevisionDecision =
  /** Store this: the new header with its complete records (a delta's already appended). */
  | { kind: "accepted_new"; revision: number; header: SnapshotHeader; records: AmspRecord[] }
  /** Same revision, same digests: the earlier ack was lost. Store nothing, ack `duplicate`. */
  | { kind: "accepted_duplicate"; stored_revision: number }
  /** Older than stored, non-strict: store nothing, ack `stale_ignored` with `stored_revision`. */
  | { kind: "stale_ignored"; stored_revision: number }
  /** Older than stored, `strict: true`: refuse with `409 snapshot_stale`. */
  | { kind: "stale_rejected"; code: "snapshot_stale"; stored_revision: number }
  /** `409 revision_conflict`: the same revision with other content, or a delta that does not rebuild its digests. */
  | {
      kind: "conflict";
      code: "revision_conflict";
      stored_revision: number;
      reason: "content_sha256_mismatch" | "metadata_sha256_mismatch";
    }
  /** `409 revision_gap`: a delta built on a revision the receiver does not hold. Send a snapshot. */
  | { kind: "gap"; code: "revision_gap"; stored_revision: number; base_revision: number }
  /** `400 invalid_request`: the push contradicts itself or the rules; `reason` says how. */
  | { kind: "invalid"; code: "invalid_request"; reason: string };

const invalid = (reason: string): RevisionDecision => ({
  kind: "invalid",
  code: "invalid_request",
  reason,
});

/** Fail-closed read of a visibility map: a domain it does not name is `unknown`. */
function visibilityKey(map: VisibilityMap): string {
  return canonicalize(
    DOMAIN_NAMES.map(
      (domain): DomainState => (map as Partial<VisibilityMap>)?.[domain] ?? "unknown",
    ),
  );
}

/**
 * Decide what a push does to the stored state. `existing` is `null` when nothing is stored (which
 * reads as revision 0). Digests are recomputed from the records the push brings, never trusted.
 */
export function arbitrateRevisionPush(
  existing: StoredRevision | null,
  incoming: TracesPushPayload,
): RevisionDecision {
  const header = incoming.mode === "snapshot" ? incoming.snapshot : incoming.header;
  if (!Number.isInteger(header.revision) || header.revision < 1)
    return invalid("revision_not_positive_integer");
  if (incoming.source_id !== header.source_id) return invalid("source_id_mismatch");
  const stored = existing?.revision ?? 0;

  if (header.revision < stored) {
    return incoming.strict === true
      ? { kind: "stale_rejected", code: "snapshot_stale", stored_revision: stored }
      : { kind: "stale_ignored", stored_revision: stored };
  }

  if (existing !== null && header.revision === stored) {
    if (header.content_sha256 !== existing.content_sha256)
      return conflict(stored, "content_sha256_mismatch");
    if (header.metadata_sha256 !== existing.metadata_sha256)
      return conflict(stored, "metadata_sha256_mismatch");
    return { kind: "accepted_duplicate", stored_revision: stored };
  }

  if (incoming.mode === "snapshot") {
    const { records, ...snapshotHeader } = incoming.snapshot;
    return verified(stored, snapshotHeader, records, "invalid");
  }

  if (!Number.isInteger(incoming.base_revision) || incoming.base_revision < 0) {
    return invalid("base_revision_not_non_negative_integer");
  }
  if (existing === null || incoming.base_revision !== stored) {
    return {
      kind: "gap",
      code: "revision_gap",
      stored_revision: stored,
      base_revision: incoming.base_revision,
    };
  }
  if (visibilityKey(incoming.header.visibility) !== visibilityKey(existing.visibility)) {
    return invalid("visibility_change_requires_snapshot");
  }
  return verified(
    stored,
    incoming.header,
    [...existing.records, ...incoming.append_records],
    "conflict",
  );
}

const conflict = (
  stored: number,
  reason: "content_sha256_mismatch" | "metadata_sha256_mismatch",
): RevisionDecision => ({
  kind: "conflict",
  code: "revision_conflict",
  stored_revision: stored,
  reason,
});

/**
 * Rebuild both digests from what would be stored and compare them with what the header claims.
 * A snapshot that does not match itself is a malformed request (`invalid`); a delta that does not
 * reproduce its digests on top of the stored records means the two sides diverged (`conflict`).
 */
function verified(
  stored: number,
  header: SnapshotHeader,
  records: AmspRecord[],
  onMismatch: "invalid" | "conflict",
): RevisionDecision {
  let content: string;
  let metadata: string;
  try {
    content = computeSessionContentSha256(records);
    metadata = computeSessionMetadataSha256(header);
  } catch {
    return invalid("not_canonicalizable");
  }
  const mismatch =
    header.content_sha256 !== content
      ? "content_sha256_mismatch"
      : header.metadata_sha256 !== metadata
        ? "metadata_sha256_mismatch"
        : null;
  if (mismatch !== null)
    return onMismatch === "invalid" ? invalid(mismatch) : conflict(stored, mismatch);
  return { kind: "accepted_new", revision: header.revision, header, records };
}
