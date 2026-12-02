/**
 * Persistent outbound delivery worker for queued trace revisions. Sends revisions strictly in
 * ascending order per session, reconstructs deterministic payloads on retry, upgrades delta to
 * snapshot on `revision_gap`, quarantines `revision_conflict`, pauses on auth/unknown-leader
 * responses, and persists exponential backoff + jitter for transient failures.
 */
import {
  RsiError,
  type ConnectionSummary,
  type TracesPushPayload,
} from "@prismshadow/rsi-protocol";
import { pushPayloadToRsiServer } from "../push/client.js";
import { MAX_PUSH_BYTES } from "./capture.js";
import type { QueueRevisionRow, QueueStore } from "./store.js";

const DEFAULT_BASE_BACKOFF_MS = 1_000;
const DEFAULT_MAX_BACKOFF_MS = 300_000;

const deliveryLocks = new Map<string, Promise<void>>();

async function withSourceDeliveryLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const prev = deliveryLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => held);
  deliveryLocks.set(key, tail);
  await prev;
  try {
    return await work();
  } finally {
    release();
    if (deliveryLocks.get(key) === tail) deliveryLocks.delete(key);
  }
}

export interface DeliveryResult {
  acked: Array<{ sessionId: string; revision: number; accepted: string }>;
  retried: Array<{ sessionId: string; revision: number; nextAttemptAt: string; reason: string }>;
  paused: Array<{ sessionId: string; revision: number; reason: string }>;
  sourcePausedReason: string | null;
}

export function reconstructPushPayload(
  queue: QueueStore,
  rev: QueueRevisionRow,
  connection?: ConnectionSummary,
): TracesPushPayload {
  if (rev.mode === "delta" && rev.baseRevision !== null) {
    const baseRev = queue.getRevision(rev.sourceId, rev.sessionId, rev.baseRevision);
    if (baseRev !== null && baseRev.generation === rev.generation) {
      const appendRows = queue.getRecords(
        rev.sourceId,
        rev.sessionId,
        rev.generation,
        baseRev.endSeqExclusive,
        rev.endSeqExclusive,
      );
      const expectedAppend = Math.max(0, rev.endSeqExclusive - baseRev.endSeqExclusive);
      if (appendRows.length !== expectedAppend) {
        throw new RsiError(
          "source_unavailable",
          `Corrupt local queue_records for ${rev.sessionId} rev ${rev.revision}: expected ${expectedAppend} append rows, got ${appendRows.length}.`,
          { phase: "push_traces", retryable: false },
        );
      }
      return {
        mode: "delta",
        source_id: rev.sourceId,
        ...(connection !== undefined ? { connection } : {}),
        base_revision: rev.baseRevision,
        header: rev.header,
        append_records: appendRows.map((row) => row.record),
      };
    }
  }
  const allRows = queue.getRecords(
    rev.sourceId,
    rev.sessionId,
    rev.generation,
    0,
    rev.endSeqExclusive,
  );
  if (allRows.length !== rev.endSeqExclusive) {
    throw new RsiError(
      "source_unavailable",
      `Corrupt local queue_records for ${rev.sessionId} rev ${rev.revision}: expected ${rev.endSeqExclusive} rows, got ${allRows.length}.`,
      { phase: "push_traces", retryable: false },
    );
  }
  return {
    mode: "snapshot",
    source_id: rev.sourceId,
    ...(connection !== undefined ? { connection } : {}),
    snapshot: {
      ...rev.header,
      records: allRows.map((row) => row.record),
    },
  };
}

function nextBackoffIso(
  attemptsAfterFailure: number,
  now: Date,
  baseMs: number,
  maxMs: number,
  randomFn: () => number,
): string {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attemptsAfterFailure - 1));
  const jitter = Math.floor(exp * 0.25 * Math.max(0, Math.min(1, randomFn())));
  return new Date(now.getTime() + exp + jitter).toISOString();
}

export async function deliverPendingRevisions(args: {
  queue: QueueStore;
  sourceId: string;
  serverUrl: string;
  ingestToken: string;
  connection?: ConnectionSummary;
  limit?: number;
  now?: () => Date;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  random?: () => number;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<DeliveryResult> {
  return withSourceDeliveryLock(args.sourceId, () => deliverPendingLocked(args));
}

async function deliverPendingLocked(args: {
  queue: QueueStore;
  sourceId: string;
  serverUrl: string;
  ingestToken: string;
  connection?: ConnectionSummary;
  limit?: number;
  now?: () => Date;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  random?: () => number;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<DeliveryResult> {
  const nowFn = args.now ?? (() => new Date());
  const baseMs = args.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const maxMs = args.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
  const randomFn = args.random ?? Math.random;

  const result: DeliveryResult = {
    acked: [],
    retried: [],
    paused: [],
    sourcePausedReason: null,
  };

  const sourceState = args.queue.getSourceState(args.sourceId);
  if (sourceState?.pausedReason !== null && sourceState?.pausedReason !== undefined) {
    result.sourcePausedReason = sourceState.pausedReason;
    return result;
  }

  const deliverables = args.queue.listNextDeliverableRevisions(
    args.sourceId,
    nowFn().toISOString(),
    args.limit ?? 50,
  );

  for (const initialRev of deliverables) {
    let rev = initialRev;
    let upgradedGap = false;
    for (;;) {
      try {
        const payload = reconstructPushPayload(args.queue, rev, args.connection);
        const ack = await pushPayloadToRsiServer({
          serverUrl: args.serverUrl,
          ingestToken: args.ingestToken,
          payload,
          fetch: args.fetch,
        });
        const ackNowIso = nowFn().toISOString();
        if (ack.accepted === "stale_ignored") {
          const session = args.queue.getSession(rev.sourceId, rev.sessionId);
          if (session !== null && ack.stored_revision > session.lastRevision) {
            args.queue.setSourcePaused(args.sourceId, "unknown_remote_revision", ackNowIso);
            result.sourcePausedReason = "unknown_remote_revision";
            return result;
          }
        }
        args.queue.markRevisionAcked(rev.sourceId, rev.sessionId, rev.revision, ackNowIso);
        args.queue.reclaimAckedGenerations(rev.sourceId, rev.sessionId);
        result.acked.push({
          sessionId: rev.sessionId,
          revision: rev.revision,
          accepted: ack.accepted,
        });
        break;
      } catch (err) {
        const errNow = nowFn();
        const errNowIso = errNow.toISOString();
        if (err instanceof RsiError) {
          if (err.code === "unauthorized" || err.code === "permission_denied") {
            args.queue.setSourcePaused(args.sourceId, err.code, errNowIso);
            result.sourcePausedReason = err.code;
            return result;
          }
          if (err.code === "revision_gap" && rev.mode === "delta" && !upgradedGap) {
            const snapPayload = reconstructPushPayload(
              args.queue,
              {
                ...rev,
                mode: "snapshot",
                baseRevision: null,
              },
              args.connection,
            );
            const bytes = Buffer.byteLength(JSON.stringify(snapPayload), "utf8");
            args.queue.upgradeRevisionToSnapshot(rev.sourceId, rev.sessionId, rev.revision, bytes);
            if (bytes > MAX_PUSH_BYTES) {
              args.queue.pauseRevision(
                rev.sourceId,
                rev.sessionId,
                rev.revision,
                "payload_too_large",
              );
              result.paused.push({
                sessionId: rev.sessionId,
                revision: rev.revision,
                reason: "payload_too_large",
              });
              break;
            }
            rev = args.queue.getRevision(rev.sourceId, rev.sessionId, rev.revision)!;
            upgradedGap = true;
            continue;
          }
          if (err.code === "revision_conflict" || err.code === "payload_too_large") {
            args.queue.pauseRevision(rev.sourceId, rev.sessionId, rev.revision, err.code);
            result.paused.push({
              sessionId: rev.sessionId,
              revision: rev.revision,
              reason: err.code,
            });
            break;
          }
          if (err.code === "snapshot_stale") {
            const session = args.queue.getSession(rev.sourceId, rev.sessionId);
            const rawRemote = err.details?.stored_revision;
            const validRemote =
              typeof rawRemote === "number" && Number.isInteger(rawRemote) && rawRemote >= 0
                ? rawRemote
                : null;
            if (validRemote === null || (session !== null && validRemote > session.lastRevision)) {
              args.queue.setSourcePaused(args.sourceId, "unknown_remote_revision", errNowIso);
              result.sourcePausedReason = "unknown_remote_revision";
              return result;
            }
            args.queue.markRevisionAcked(rev.sourceId, rev.sessionId, rev.revision, errNowIso);
            args.queue.reclaimAckedGenerations(rev.sourceId, rev.sessionId);
            result.acked.push({
              sessionId: rev.sessionId,
              revision: rev.revision,
              accepted: "stale_ignored",
            });
            break;
          }
          if (!err.retryable) {
            args.queue.pauseRevision(rev.sourceId, rev.sessionId, rev.revision, err.code);
            result.paused.push({
              sessionId: rev.sessionId,
              revision: rev.revision,
              reason: err.code,
            });
            break;
          }
        }

        const attempts = rev.attempts + 1;
        const nextAttemptAt = nextBackoffIso(attempts, errNow, baseMs, maxMs, randomFn);
        args.queue.scheduleRevisionRetry(
          rev.sourceId,
          rev.sessionId,
          rev.revision,
          attempts,
          nextAttemptAt,
        );
        result.retried.push({
          sessionId: rev.sessionId,
          revision: rev.revision,
          nextAttemptAt,
          reason: err instanceof Error ? err.message : String(err),
        });
        break;
      }
    }
  }

  return result;
}
