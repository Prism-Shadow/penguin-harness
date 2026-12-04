/**
 * Single-writer per-session capture into SQLite. Enforces the 2 GB / 14-day source quota,
 * computes domain-separated SHA-256 digests after visibility filtering, chooses `delta` vs
 * `snapshot` strictly from verified prefix equality against an ACKed baseline, and enforces the
 * 50,000-record / 64 MiB session limits and 16 MiB push envelope cap.
 */
import {
  computeSessionContentSha256,
  computeSessionMetadataSha256,
  DOMAIN_NAMES,
  filterSnapshotByVisibility,
  RsiError,
  type AmspRecord,
  type ChildRef,
  type HarnessType,
  type NormalizationKind,
  type SessionIntegrity,
  type SessionSnapshot,
  type SessionStatus,
  type SkillEvidenceEntry,
  type SnapshotHeader,
  type VisibilityGap,
  type VisibilityMap,
} from "@prismshadow/rsi-protocol";
import {
  mergeLossInterval,
  type LossInterval,
  type QueueRevisionRow,
  type QueueSessionRow,
  type QueueStore,
} from "./store.js";

export const DEFAULT_QUOTA_MAX_BYTES = 2_000_000_000;
export const DEFAULT_QUOTA_MAX_AGE_MS = 14 * 86_400_000;
export const MAX_SESSION_RECORDS = 50_000;
export const MAX_SESSION_BYTES = 64 * 1024 * 1024;
export const MAX_PUSH_BYTES = 16 * 1024 * 1024;

export interface CaptureQuotaConfig {
  maxBytes?: number;
  maxAgeMs?: number;
  maxSessionRecords?: number;
  maxSessionBytes?: number;
  maxPushBytes?: number;
}

export interface CaptureSessionInput {
  sourceId: string;
  sessionId: string;
  harnessType: HarnessType;
  harnessVersion?: string;
  normalization?: NormalizationKind;
  workspace?: string;
  parentSessionId?: string | null;
  forkedFromId?: string | null;
  childSessions?: ChildRef[];
  startedAt: string;
  startedAtSource: string;
  updatedAt: string;
  endedAt?: string;
  status: SessionStatus;
  visibility: VisibilityMap;
  gaps?: VisibilityGap[];
  activeSkills?: string[];
  skillEvidence?: SkillEvidenceEntry[];
  integrity?: SessionIntegrity;
  rawPath?: string[];
  homeRef: string;
  rolloutPath: string;
  fileIdentity: string | null;
  byteOffset: number;
  records: readonly AmspRecord[];
  runId?: string | null;
  captureState?: string;
}

export type CaptureResult =
  | {
      status: "captured";
      revision: number;
      mode: "snapshot" | "delta";
      pausedReason: string | null;
      payloadBytes: number;
      recoveredLossInterval: LossInterval | null;
      chunkCount?: number;
    }
  | { status: "unchanged"; revision: number }
  | { status: "quota_halted"; reason: "bytes_exceeded" | "age_exceeded" };

const sessionLockTails = new Map<string, Promise<void>>();

async function withSessionLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const prev = sessionLockTails.get(key) ?? Promise.resolve();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => held);
  sessionLockTails.set(key, tail);
  await prev;
  try {
    return await work();
  } finally {
    release();
    if (sessionLockTails.get(key) === tail) sessionLockTails.delete(key);
  }
}

export class CaptureQueue {
  private readonly maxBytes: number;
  private readonly maxAgeMs: number;
  private readonly maxSessionRecords: number;
  private readonly maxSessionBytes: number;
  private readonly maxPushBytes: number;
  private readonly now: () => Date;

  constructor(
    private readonly queue: QueueStore,
    opts: CaptureQuotaConfig & { now?: () => Date } = {},
  ) {
    this.maxBytes = opts.maxBytes ?? DEFAULT_QUOTA_MAX_BYTES;
    this.maxAgeMs = opts.maxAgeMs ?? DEFAULT_QUOTA_MAX_AGE_MS;
    this.maxSessionRecords = opts.maxSessionRecords ?? MAX_SESSION_RECORDS;
    this.maxSessionBytes = opts.maxSessionBytes ?? MAX_SESSION_BYTES;
    this.maxPushBytes = opts.maxPushBytes ?? MAX_PUSH_BYTES;
    this.now = opts.now ?? (() => new Date());
  }

  captureSession(input: CaptureSessionInput): Promise<CaptureResult> {
    return withSessionLock(`${input.sourceId}\0${input.sessionId}`, async () =>
      this.captureLocked(input),
    );
  }

  private captureLocked(input: CaptureSessionInput): CaptureResult {
    return this.queue.runInTransaction(() => this.captureInTransaction(input));
  }

  private captureInTransaction(input: CaptureSessionInput): CaptureResult {
    const now = this.now();
    const nowIso = now.toISOString();
    const existing = this.queue.getSession(input.sourceId, input.sessionId);
    const existingLatest =
      existing === null ? null : this.queue.getLatestRevision(input.sourceId, input.sessionId);
    const sourceState = this.queue.getSourceState(input.sourceId);

    // Resolve candidate loss interval without mutating queue_source_state until commit succeeds.
    const activeLossInterval = resolveSessionLossInterval(existing, sourceState, input, nowIso);
    const effectiveVisibility = normalizeVisibilityMap(input.visibility);
    const effectiveGaps: VisibilityGap[] = [...(input.gaps ?? [])];
    if (activeLossInterval !== null) {
      for (const domain of DOMAIN_NAMES) {
        if (
          effectiveVisibility[domain] === "available" ||
          effectiveVisibility[domain] === "partial"
        ) {
          effectiveVisibility[domain] = "partial";
          effectiveGaps.push({
            domain,
            reason: "not_captured",
            detail: {
              lost_from: activeLossInterval.lost_from,
              lost_to: activeLossInterval.lost_to,
            },
          });
        }
      }
    }

    const nextBaseRevision = (existing?.lastRevision ?? 0) + 1;
    const rawSnapshot = buildRawSnapshot(input, {
      revision: nextBaseRevision,
      visibility: effectiveVisibility,
      gaps: effectiveGaps,
      records: input.records,
    });

    const filtered = filterSnapshotByVisibility(rawSnapshot);
    const effectiveRecords = filtered.records;
    if (effectiveRecords.length > this.maxSessionRecords) {
      throw new RsiError(
        "payload_too_large",
        `Session ${input.sessionId} exceeds ${this.maxSessionRecords} records.`,
        { phase: "push_traces" },
      );
    }

    const recordItems = effectiveRecords.map((rec) => {
      const recordJson = JSON.stringify(rec);
      return { recordJson, byteLength: Buffer.byteLength(recordJson, "utf8") };
    });
    const recordsJsonBytes =
      recordItems.reduce((sum, item) => sum + item.byteLength, 0) +
      Math.max(0, recordItems.length - 1) +
      2;
    if (recordsJsonBytes > this.maxSessionBytes) {
      throw new RsiError(
        "payload_too_large",
        `Session ${input.sessionId} exceeds ${this.maxSessionBytes} record bytes.`,
        { phase: "push_traces" },
      );
    }

    const contentSha256 = computeSessionContentSha256(effectiveRecords);
    const metadataSha256 = computeSessionMetadataSha256(filtered);
    const header = buildSnapshotHeader(filtered, contentSha256, metadataSha256);

    const usage = this.queue.queueUsage(input.sourceId);
    const oldestAgeMs =
      usage.oldestUnackedAt === null ? 0 : now.getTime() - Date.parse(usage.oldestUnackedAt);

    if (
      existingLatest !== null &&
      isUnchangedRevision(existingLatest, contentSha256, metadataSha256, header)
    ) {
      if (
        existing !== null &&
        (existing.byteOffset !== input.byteOffset || existing.fileIdentity !== input.fileIdentity)
      ) {
        this.queue.updateSessionCursor(
          input.sourceId,
          input.sessionId,
          input.byteOffset,
          input.fileIdentity,
        );
      }
      return { status: "unchanged", revision: existingLatest.revision };
    }

    if (usage.oldestUnackedAt !== null && oldestAgeMs >= this.maxAgeMs) {
      this.queue.recordQuotaHalt(input.sourceId, nowIso);
      return { status: "quota_halted", reason: "age_exceeded" };
    }

    const ackedBaseline =
      existing !== null && existing.lastAckedRevision > 0
        ? this.queue.getRevision(input.sourceId, input.sessionId, existing.lastAckedRevision)
        : null;

    // Delta strictly requires existingLatest === ackedBaseline (unpaused, same generation & visibility, verified prefix).
    let canDelta = false;
    if (
      ackedBaseline !== null &&
      existing !== null &&
      existingLatest !== null &&
      existingLatest.revision === ackedBaseline.revision &&
      existingLatest.pausedReason === null &&
      existingLatest.generation === ackedBaseline.generation &&
      JSON.stringify(ackedBaseline.visibility) === JSON.stringify(header.visibility) &&
      recordItems.length >= ackedBaseline.endSeqExclusive
    ) {
      const prevRaw = this.queue.getRawRecords(
        input.sourceId,
        input.sessionId,
        ackedBaseline.generation,
        0,
        ackedBaseline.endSeqExclusive,
      );
      canDelta =
        prevRaw.length === ackedBaseline.endSeqExclusive &&
        prevRaw.every((row, idx) => row.recordJson === recordItems[idx]!.recordJson);
    }

    const targetGeneration = canDelta
      ? existing!.currentGeneration
      : (existing?.currentGeneration ?? 0) + 1;
    const baseStartSeq = canDelta ? ackedBaseline!.endSeqExclusive : 0;

    interface PlannedChunk {
      revision: number;
      mode: "snapshot" | "delta";
      baseRevision: number | null;
      startSeq: number;
      endSeqExclusive: number;
      header: SnapshotHeader;
      contentSha256: string;
      metadataSha256: string;
      payloadBytes: number;
      pausedReason: string | null;
    }

    const singleMode: "snapshot" | "delta" = canDelta ? "delta" : "snapshot";
    const singleBaseRevision = canDelta ? ackedBaseline!.revision : null;
    const singlePayloadBytes = measureEnvelopeBytes(
      input.sourceId,
      singleMode,
      singleBaseRevision,
      header,
      effectiveRecords,
      baseStartSeq,
    );

    const chunks: PlannedChunk[] = [];
    if (singlePayloadBytes <= this.maxPushBytes) {
      chunks.push({
        revision: header.revision,
        mode: singleMode,
        baseRevision: singleBaseRevision,
        startSeq: baseStartSeq,
        endSeqExclusive: effectiveRecords.length,
        header,
        contentSha256,
        metadataSha256,
        payloadBytes: singlePayloadBytes,
        pausedReason: null,
      });
    } else {
      // Split appendable stream into valid <= maxPushBytes prefix revisions when every chunk fits cleanly.
      let cursor = baseStartSeq;
      let chunkRev = header.revision;
      let prevEndSeq = baseStartSeq;
      let splittable = effectiveRecords.length > baseStartSeq;
      while (splittable && cursor < effectiveRecords.length) {
        const isFirstChunk = chunks.length === 0;
        const chunkMode: "snapshot" | "delta" = isFirstChunk ? singleMode : "delta";
        const chunkBaseRev = isFirstChunk
          ? canDelta
            ? ackedBaseline!.revision
            : null
          : chunkRev - 1;
        const fitEnd = findMaxFitPrefixEnd({
          sourceId: input.sourceId,
          mode: chunkMode,
          baseRevision: chunkBaseRev,
          revision: chunkRev,
          baseHeader: header,
          records: effectiveRecords,
          startSeq: cursor,
          maxPushBytes: this.maxPushBytes,
        });
        if (fitEnd <= cursor || fitEnd <= prevEndSeq) {
          splittable = false;
          break;
        }
        const prefixSlice = effectiveRecords.slice(0, fitEnd);
        const prefixSnapshot = buildRawSnapshot(input, {
          revision: chunkRev,
          visibility: header.visibility,
          gaps: header.gaps ?? [],
          records: prefixSlice,
        });
        const prefixFiltered = filterSnapshotByVisibility(prefixSnapshot);
        const chunkContentSha = computeSessionContentSha256(prefixFiltered.records);
        const chunkMetaSha = computeSessionMetadataSha256(prefixFiltered);
        const chunkHeader = buildSnapshotHeader(prefixFiltered, chunkContentSha, chunkMetaSha);
        const chunkBytes = measureEnvelopeBytes(
          input.sourceId,
          chunkMode,
          chunkBaseRev,
          chunkHeader,
          prefixFiltered.records,
          cursor,
        );
        if (chunkBytes > this.maxPushBytes) {
          splittable = false;
          break;
        }
        chunks.push({
          revision: chunkRev,
          mode: chunkMode,
          baseRevision: chunkBaseRev,
          startSeq: cursor,
          endSeqExclusive: fitEnd,
          header: chunkHeader,
          contentSha256: chunkContentSha,
          metadataSha256: chunkMetaSha,
          payloadBytes: chunkBytes,
          pausedReason: null,
        });
        prevEndSeq = fitEnd;
        cursor = fitEnd;
        chunkRev += 1;
      }

      if (!splittable) {
        chunks.length = 0;
        // Single oversized payload cannot be split legally: retain locally and pause push.
        const fallbackMode: "snapshot" | "delta" = canDelta ? "delta" : "snapshot";
        const fallbackBase = canDelta ? ackedBaseline!.revision : null;
        chunks.push({
          revision: header.revision,
          mode: fallbackMode,
          baseRevision: fallbackBase,
          startSeq: baseStartSeq,
          endSeqExclusive: effectiveRecords.length,
          header,
          contentSha256,
          metadataSha256,
          payloadBytes: singlePayloadBytes,
          pausedReason: "payload_too_large",
        });
      }
    }

    const addedItems = recordItems.slice(baseStartSeq);
    const addedRecordBytes = addedItems.reduce((sum, item) => sum + item.byteLength, 0);
    const addedHeaderBytes = chunks.reduce(
      (sum, c) => sum + Buffer.byteLength(JSON.stringify(c.header), "utf8"),
      0,
    );
    if (usage.totalBytes + addedRecordBytes + addedHeaderBytes > this.maxBytes) {
      this.queue.recordQuotaHalt(input.sourceId, nowIso);
      return { status: "quota_halted", reason: "bytes_exceeded" };
    }

    // Quota passed: close any open source halt interval atomically with commitCapture.
    this.queue.clearQuotaHalt(input.sourceId, nowIso);

    for (let idx = 0; idx < chunks.length; idx++) {
      const chunk = chunks[idx]!;
      const chunkItems = recordItems.slice(chunk.startSeq, chunk.endSeqExclusive);
      this.queue.commitCapture({
        session: {
          sourceId: input.sourceId,
          sessionId: input.sessionId,
          homeRef: input.homeRef,
          rolloutPath: input.rolloutPath,
          fileIdentity: input.fileIdentity,
          byteOffset: input.byteOffset,
          currentGeneration: targetGeneration,
          lastRevision: chunk.revision,
          lastAckedRevision: existing?.lastAckedRevision ?? 0,
          header: chunk.header,
          workspace: input.workspace ?? null,
          startedAt: input.startedAt,
          updatedAt: input.updatedAt,
          captureState: input.captureState ?? "active",
          lossInterval: activeLossInterval,
          runId: input.runId ?? existing?.runId ?? null,
        },
        records: {
          generation: targetGeneration,
          startSeq: chunk.startSeq,
          items: chunkItems,
        },
        revision: {
          sourceId: input.sourceId,
          sessionId: input.sessionId,
          revision: chunk.revision,
          generation: targetGeneration,
          endSeqExclusive: chunk.endSeqExclusive,
          header: chunk.header,
          contentSha256: chunk.contentSha256,
          metadataSha256: chunk.metadataSha256,
          visibility: header.visibility,
          mode: chunk.mode,
          baseRevision: chunk.baseRevision,
          payloadBytes: chunk.payloadBytes,
          nextAttemptAt: nowIso,
          pausedReason: chunk.pausedReason,
          createdAt: nowIso,
        },
      });
    }

    const lastChunk = chunks.at(-1)!;
    return {
      status: "captured",
      revision: lastChunk.revision,
      mode: lastChunk.mode,
      pausedReason: lastChunk.pausedReason,
      payloadBytes: lastChunk.payloadBytes,
      recoveredLossInterval: activeLossInterval,
      ...(chunks.length > 1 ? { chunkCount: chunks.length } : {}),
    };
  }
}

function normalizeVisibilityMap(input: VisibilityMap): VisibilityMap {
  const out = {} as VisibilityMap;
  for (const domain of DOMAIN_NAMES) {
    out[domain] = input[domain] ?? "unknown";
  }
  return out;
}

function resolveSessionLossInterval(
  existing: QueueSessionRow | null,
  sourceState: ReturnType<QueueStore["getSourceState"]>,
  input: CaptureSessionInput,
  nowIso: string,
): LossInterval | null {
  let acc = existing?.lossInterval ?? null;
  const startedMs = Date.parse(input.startedAt);
  const candidates: LossInterval[] = [...(sourceState?.lossIntervals ?? [])];
  if (sourceState?.quotaHaltedAt !== null && sourceState?.quotaHaltedAt !== undefined) {
    candidates.push({ lost_from: sourceState.quotaHaltedAt, lost_to: nowIso });
  }
  for (const iv of candidates) {
    if (startedMs < Date.parse(iv.lost_to)) {
      acc = mergeLossInterval(acc, iv);
    }
  }
  return acc;
}

function buildRawSnapshot(
  input: CaptureSessionInput,
  overrides: {
    revision: number;
    visibility: VisibilityMap;
    gaps: readonly VisibilityGap[];
    records: readonly AmspRecord[];
  },
): SessionSnapshot {
  return {
    session_id: input.sessionId,
    source_id: input.sourceId,
    harness_type: input.harnessType,
    ...(input.harnessVersion !== undefined ? { harness_version: input.harnessVersion } : {}),
    ...(input.normalization !== undefined ? { normalization: input.normalization } : {}),
    ...(input.workspace !== undefined ? { workspace: input.workspace } : {}),
    ...(input.parentSessionId !== undefined ? { parent_session_id: input.parentSessionId } : {}),
    ...(input.forkedFromId !== undefined ? { forked_from_id: input.forkedFromId } : {}),
    ...(input.childSessions !== undefined ? { child_sessions: input.childSessions } : {}),
    started_at: input.startedAt,
    started_at_source: input.startedAtSource,
    updated_at: input.updatedAt,
    ...(input.endedAt !== undefined ? { ended_at: input.endedAt } : {}),
    status: input.status,
    revision: overrides.revision,
    content_sha256: "",
    metadata_sha256: "",
    visibility: overrides.visibility,
    ...(overrides.gaps.length > 0 ? { gaps: [...overrides.gaps] } : {}),
    ...(input.activeSkills !== undefined ? { active_skills: input.activeSkills } : {}),
    ...(input.skillEvidence !== undefined ? { skill_evidence: input.skillEvidence } : {}),
    ...(input.integrity !== undefined ? { integrity: input.integrity } : {}),
    ...(input.rawPath !== undefined ? { raw_path: input.rawPath } : {}),
    records: [...overrides.records],
  };
}

function buildSnapshotHeader(
  filtered: SessionSnapshot,
  contentSha256: string,
  metadataSha256: string,
): SnapshotHeader {
  const { records: _records, ...rest } = filtered;
  return {
    ...rest,
    content_sha256: contentSha256,
    metadata_sha256: metadataSha256,
  };
}

function measureEnvelopeBytes(
  sourceId: string,
  mode: "snapshot" | "delta",
  baseRevision: number | null,
  header: SnapshotHeader,
  records: readonly AmspRecord[],
  startSeq: number,
): number {
  const payload =
    mode === "delta"
      ? {
          mode: "delta",
          source_id: sourceId,
          base_revision: baseRevision,
          header,
          append_records: records.slice(startSeq),
        }
      : {
          mode: "snapshot",
          source_id: sourceId,
          snapshot: { ...header, records },
        };
  return Buffer.byteLength(JSON.stringify(payload), "utf8");
}

function findMaxFitPrefixEnd(args: {
  sourceId: string;
  mode: "snapshot" | "delta";
  baseRevision: number | null;
  revision: number;
  baseHeader: SnapshotHeader;
  records: readonly AmspRecord[];
  startSeq: number;
  maxPushBytes: number;
}): number {
  const headerStub: SnapshotHeader = { ...args.baseHeader, revision: args.revision };
  let lo = args.startSeq + 1;
  let hi = args.records.length;
  let best = args.startSeq;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const bytes =
      args.mode === "delta"
        ? Buffer.byteLength(
            JSON.stringify({
              mode: "delta",
              source_id: args.sourceId,
              base_revision: args.baseRevision,
              header: headerStub,
              append_records: args.records.slice(args.startSeq, mid),
            }),
            "utf8",
          )
        : Buffer.byteLength(
            JSON.stringify({
              mode: "snapshot",
              source_id: args.sourceId,
              snapshot: { ...headerStub, records: args.records.slice(0, mid) },
            }),
            "utf8",
          );
    if (bytes <= args.maxPushBytes) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

function isUnchangedRevision(
  prev: QueueRevisionRow,
  contentSha256: string,
  metadataSha256: string,
  nextHeader: SnapshotHeader,
): boolean {
  if (prev.contentSha256 !== contentSha256 || prev.metadataSha256 !== metadataSha256) return false;
  if (JSON.stringify(prev.visibility) !== JSON.stringify(nextHeader.visibility)) return false;
  if (
    JSON.stringify(prev.header.active_skills ?? null) !==
    JSON.stringify(nextHeader.active_skills ?? null)
  ) {
    return false;
  }
  if (
    JSON.stringify(prev.header.skill_evidence ?? null) !==
    JSON.stringify(nextHeader.skill_evidence ?? null)
  ) {
    return false;
  }
  if (
    JSON.stringify(prev.header.integrity ?? null) !== JSON.stringify(nextHeader.integrity ?? null)
  ) {
    return false;
  }
  return true;
}
