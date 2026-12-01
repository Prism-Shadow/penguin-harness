/**
 * The receiver's one merge transaction: `traces.push` and the in-process import of a
 * `traces.pull` both end in `ingestPush`, so a Session pulled by the platform is stored by the
 * exact code, arbiter and blob store that an adapter's push is.
 *
 * Order is what makes the ack honest: the records go to the blob store first (content-addressed,
 * so a blob nobody names is harmless), then the revision commits in one SQLite transaction, and
 * only a committed revision is acknowledged. A resend after a lost ack lands on `duplicate`.
 */
import { Component, Interface, Use } from "@prismshadow/penguin-core/kernel";
import type { AmspRecord } from "@prismshadow/amsp/records";
import {
  ACCESS_LEVELS,
  arbitrateRevisionPush,
  HARNESS_TYPES,
  RsiError,
  SESSION_STATUSES,
  type ConnectionSummary,
  type SnapshotHeader,
  type StoredRevision,
  type TracesPushPayload,
  type TracesPushResponse,
} from "@prismshadow/rsi-protocol";
import {
  RsiBlobError,
  RsiBlobStore,
  RsiRevisionNotMonotonicError,
} from "@prismshadow/penguin-library-rsi";
import type { RsiSourceRow, RsiStore } from "@prismshadow/penguin-library-rsi";
import type { Clock, Paths } from "../hmr/capabilities.js";
import {
  capabilitiesWiden,
  isObject,
  parseCapabilities,
  parseConnectionModes,
  parseVisibility,
  visibilityWidens,
  type Obj,
} from "./validate.js";

/** PRFC-0028's per-Session ceilings. */
export const MAX_SESSION_RECORDS = 50_000;
export const MAX_SESSION_BYTES = 64 * 1024 * 1024;

/** What a push answers: the protocol's response, plus the Session and digests it landed on. */
export interface RsiPushAck extends TracesPushResponse {
  session_id: string;
  content_sha256?: string;
  metadata_sha256?: string;
}

/** RsiIngest: what RsiIngestService implements, for the routes and the blobs' other callers. */
@Interface()
export abstract class RsiIngest {
  /** Merges one push (an adapter's, or the platform's own pull) into `source`'s Sessions. */
  abstract ingestPush(source: RsiSourceRow, rawBody: unknown): Promise<RsiPushAck>;
  /** The records stored under a content digest; null when no blob has it. */
  abstract readSessionRecords(contentSha256: string): Promise<AmspRecord[] | null>;
  /** Deletes the blobs the store reported as no longer named by any revision. */
  abstract deleteUnreferencedBlobs(digests: readonly string[]): Promise<void>;
}

const PHASE = "push_traces" as const;
const SHA256_HEX = /^[a-f0-9]{64}$/;
const NORMALIZATION_KINDS = ["native", "normalized", "unknown"] as const;

const invalid = (message: string, details?: Record<string, unknown>): RsiError =>
  new RsiError("invalid_request", message, {
    phase: PHASE,
    ...(details !== undefined ? { details } : {}),
  });

function str(obj: Obj, key: string, where: string, maxLen = 512): string {
  const v = obj[key];
  if (typeof v !== "string" || v === "" || v.length > maxLen) {
    throw invalid(`${where}.${key} must be a non-empty string of at most ${maxLen} characters.`);
  }
  return v;
}

function oneOf<T extends string>(obj: Obj, key: string, values: readonly T[], where: string): T {
  const v = obj[key];
  if (typeof v !== "string" || !values.includes(v as T)) {
    throw invalid(`${where}.${key} must be one of ${values.join(", ")}.`);
  }
  return v as T;
}

function digest(obj: Obj, key: string, where: string): string {
  const v = str(obj, key, where, 64);
  if (!SHA256_HEX.test(v)) throw invalid(`${where}.${key} must be 64 lowercase hex characters.`);
  return v;
}

function optionalStr(obj: Obj, key: string, where: string, maxLen = 512): void {
  if (obj[key] !== undefined) str(obj, key, where, maxLen);
}

function optionalNullableStr(obj: Obj, key: string, where: string, maxLen = 512): void {
  if (obj[key] !== undefined && obj[key] !== null) str(obj, key, where, maxLen);
}

function optionalObjectArray(obj: Obj, key: string, where: string): void {
  const v = obj[key];
  if (v === undefined) return;
  if (!Array.isArray(v) || !v.every(isObject)) {
    throw invalid(`${where}.${key} must be an array of objects.`);
  }
}

function optionalStringArray(obj: Obj, key: string, where: string, maxLen = 512): void {
  const v = obj[key];
  if (v === undefined) return;
  if (
    !Array.isArray(v) ||
    !v.every((item) => typeof item === "string" && item !== "" && item.length <= maxLen)
  ) {
    throw invalid(`${where}.${key} must be an array of non-empty strings.`);
  }
}

function recordsOf(v: unknown, where: string): AmspRecord[] {
  if (!Array.isArray(v)) throw invalid(`${where} must be an array.`);
  if (v.length > MAX_SESSION_RECORDS) {
    throw new RsiError(
      "payload_too_large",
      `A Session holds at most ${MAX_SESSION_RECORDS} records.`,
      { phase: PHASE, details: { limit: MAX_SESSION_RECORDS } },
    );
  }
  return v as AmspRecord[];
}

/**
 * A header as the store keeps it: every column and structured field checked before SQLite sees it.
 * `sync` is the receiver's to fill and `records` is not a header field, so neither is kept.
 */
function headerOf(v: unknown, where: string): SnapshotHeader {
  if (!isObject(v)) throw invalid(`${where} must be an object.`);
  str(v, "session_id", where);
  str(v, "source_id", where);
  oneOf(v, "harness_type", HARNESS_TYPES, where);
  optionalStr(v, "harness_version", where, 128);
  if (v.normalization !== undefined) oneOf(v, "normalization", NORMALIZATION_KINDS, where);
  optionalStr(v, "workspace", where, 4096);
  optionalNullableStr(v, "parent_session_id", where);
  optionalNullableStr(v, "forked_from_id", where);
  optionalObjectArray(v, "child_sessions", where);
  str(v, "started_at", where);
  str(v, "started_at_source", where);
  str(v, "updated_at", where);
  optionalStr(v, "ended_at", where, 128);
  oneOf(v, "status", SESSION_STATUSES, where);
  digest(v, "content_sha256", where);
  digest(v, "metadata_sha256", where);
  if (typeof v.revision !== "number" || !Number.isInteger(v.revision) || v.revision < 1) {
    throw invalid(`${where}.revision must be an integer of at least 1.`);
  }
  optionalObjectArray(v, "contexts", where);
  optionalObjectArray(v, "tasks", where);
  if (v.summary !== undefined && !isObject(v.summary)) {
    throw invalid(`${where}.summary must be an object.`);
  }
  optionalStringArray(v, "active_skills", where, 128);
  optionalObjectArray(v, "skill_evidence", where);
  optionalObjectArray(v, "gaps", where);
  if (v.integrity !== undefined) {
    if (
      !isObject(v.integrity) ||
      typeof v.integrity.dropped_lines !== "number" ||
      !Number.isInteger(v.integrity.dropped_lines) ||
      v.integrity.dropped_lines < 0 ||
      typeof v.integrity.torn_tail !== "boolean"
    ) {
      throw invalid(
        `${where}.integrity must carry non-negative dropped_lines and boolean torn_tail.`,
      );
    }
  }
  if (v.raw_path !== undefined) {
    const ok =
      (typeof v.raw_path === "string" && v.raw_path !== "" && v.raw_path.length <= 4096) ||
      (Array.isArray(v.raw_path) &&
        v.raw_path.every((p) => typeof p === "string" && p !== "" && p.length <= 4096));
    if (!ok) throw invalid(`${where}.raw_path must be a non-empty string or array of strings.`);
  }
  const visibility = parseVisibility(v.visibility, `${where}.visibility`, invalid);
  const { sync: _sync, records: _records, ...rest } = v;
  return { ...rest, visibility } as unknown as SnapshotHeader;
}

function connectionOf(v: unknown): ConnectionSummary {
  if (!isObject(v)) throw invalid("connection must be an object.");
  const harnessType =
    v.harness_type === undefined
      ? undefined
      : oneOf(v, "harness_type", HARNESS_TYPES, "connection");
  const accessLevel = oneOf(v, "access_level", ACCESS_LEVELS, "connection");
  const capabilities = parseCapabilities(v.capabilities, "connection.capabilities", invalid);
  const connectionModes = parseConnectionModes(
    v.connection_modes,
    "connection.connection_modes",
    invalid,
  );
  const harnessVersion =
    v.harness_version === undefined ? undefined : str(v, "harness_version", "connection", 128);
  const defaultVisibility = parseVisibility(
    v.default_visibility,
    "connection.default_visibility",
    invalid,
  );
  return {
    ...(harnessType !== undefined ? { harness_type: harnessType } : {}),
    ...(harnessVersion !== undefined ? { harness_version: harnessVersion } : {}),
    access_level: accessLevel,
    connection_modes: connectionModes,
    capabilities,
    default_visibility: defaultVisibility,
  } as ConnectionSummary;
}

/** The wire body as a `TracesPushPayload`, or the `invalid_request` / `protocol_version_unsupported` it earns. */
export function parsePushPayload(raw: unknown): TracesPushPayload {
  if (!isObject(raw)) throw invalid("The request body must be a JSON object.");
  if (raw.protocol_version !== undefined && raw.protocol_version !== "v1") {
    throw new RsiError(
      "protocol_version_unsupported",
      `Protocol version ${JSON.stringify(raw.protocol_version)} is not supported.`,
      { phase: PHASE, details: { supported: ["v1"] } },
    );
  }
  const mode = oneOf(raw, "mode", ["snapshot", "delta"] as const, "body");
  const sourceId = str(raw, "source_id", "body");
  if (raw.strict !== undefined && typeof raw.strict !== "boolean") {
    throw invalid("body.strict must be a boolean.");
  }
  const common = {
    source_id: sourceId,
    ...(raw.strict !== undefined ? { strict: raw.strict as boolean } : {}),
    ...(raw.connection !== undefined ? { connection: connectionOf(raw.connection) } : {}),
  };
  if (mode === "snapshot") {
    if (!isObject(raw.snapshot)) throw invalid("body.snapshot must be an object.");
    const header = headerOf(raw.snapshot, "snapshot");
    const records = recordsOf(raw.snapshot.records, "snapshot.records");
    return { mode, ...common, snapshot: { ...header, records } };
  }
  const header = headerOf(raw.header, "header");
  const base = raw.base_revision;
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0) {
    throw invalid("body.base_revision must be a non-negative integer.");
  }
  return {
    mode,
    ...common,
    base_revision: base,
    header,
    append_records: recordsOf(raw.append_records, "body.append_records"),
  };
}

function checkSessionBytes(records: readonly AmspRecord[]): void {
  if (Buffer.byteLength(JSON.stringify(records), "utf8") > MAX_SESSION_BYTES) {
    throw new RsiError(
      "payload_too_large",
      `A Session holds at most ${MAX_SESSION_BYTES / (1024 * 1024)} MB of records.`,
      { phase: PHASE, details: { limit_bytes: MAX_SESSION_BYTES } },
    );
  }
}

@Component()
export class RsiIngestService implements RsiIngest {
  @Use() private readonly store!: RsiStore;
  @Use() private readonly paths!: Paths;
  @Use() private readonly clock!: Clock;

  private blobStore: RsiBlobStore | null = null;
  /** The tail of each Session's queue: pushes to one Session run one after another. */
  private readonly queues = new Map<string, Promise<unknown>>();

  private get blobs(): RsiBlobStore {
    return (this.blobStore ??= new RsiBlobStore(this.paths.root));
  }

  async ingestPush(source: RsiSourceRow, rawBody: unknown): Promise<RsiPushAck> {
    const payload = parsePushPayload(rawBody);
    if (payload.source_id !== source.sourceId) {
      throw new RsiError("permission_denied", "The push names a source this token is not for.", {
        phase: PHASE,
      });
    }
    if (payload.connection !== undefined) {
      const c = payload.connection;
      if (
        (c as { harness_type?: string }).harness_type !== undefined &&
        c.harness_type !== source.harnessType
      ) {
        throw new RsiError(
          "permission_denied",
          "A push connection summary cannot change harness_type.",
          { phase: PHASE },
        );
      }
      if (capabilitiesWiden(source.capabilities, c.capabilities)) {
        throw new RsiError(
          "permission_denied",
          "A push connection summary cannot enable additional source capabilities.",
          { phase: PHASE },
        );
      }
      if (c.connection_modes.includes("pull") && !source.connectionModes.includes("pull")) {
        throw new RsiError(
          "permission_denied",
          "A push connection summary cannot enable pull mode.",
          {
            phase: PHASE,
          },
        );
      }
      if (
        source.harnessType === "penguin" &&
        visibilityWidens(source.defaultVisibility, c.default_visibility)
      ) {
        throw new RsiError(
          "permission_denied",
          "A push connection summary cannot widen a native Penguin source's visibility.",
          { phase: PHASE },
        );
      }
    }
    // The arbiter refuses a header naming another source than the payload does, so this is the
    // only identity check the push needs.
    const header = payload.mode === "snapshot" ? payload.snapshot : payload.header;
    const incoming =
      payload.mode === "snapshot" ? payload.snapshot.records : payload.append_records;
    checkSessionBytes(incoming);
    return this.serialized(`${source.sourceId}\n${header.session_id}`, () =>
      this.merge(source, payload),
    );
  }

  readSessionRecords(contentSha256: string): Promise<AmspRecord[] | null> {
    return this.blobs.readRecords(contentSha256);
  }

  async deleteUnreferencedBlobs(digests: readonly string[]): Promise<void> {
    for (const digest of digests) {
      // The purge decided outside this lock; a push may have named the blob since. Take the
      // digest's lock and look again before unlinking, and hold it across the rm so a push
      // either commits before this check or writes the file again after it.
      await this.blobs.withDigestLock(digest, async () => {
        if (this.store.isBlobReferenced(digest)) return;
        await this.blobs.deleteBlob(digest);
      });
    }
  }

  private serialized<T>(key: string, work: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(key) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined);
    this.queues.set(key, tail);
    void tail.then(() => {
      if (this.queues.get(key) === tail) this.queues.delete(key);
    });
    return run;
  }

  /** What is stored for the Session; its records are read only when a delta has to extend them. */
  private async stored(
    sourceId: string,
    sessionId: string,
    withRecords: boolean,
  ): Promise<StoredRevision | null> {
    const row = this.store.getSession(sourceId, sessionId);
    if (row === null) return null;
    let records: AmspRecord[] = [];
    if (withRecords) {
      let loaded: AmspRecord[] | null = null;
      try {
        loaded = await this.blobs.readRecords(row.contentSha256);
      } catch (err) {
        if (!(err instanceof RsiBlobError)) throw err;
      }
      if (loaded === null || loaded.length !== row.recordCount) {
        throw new RsiError(
          "source_unavailable",
          "The stored records of this Session cannot be read; push a full snapshot.",
          { phase: PHASE },
        );
      }
      records = loaded;
    }
    return {
      revision: row.storedRevision,
      content_sha256: row.contentSha256,
      metadata_sha256: row.metadataSha256,
      visibility: row.visibility,
      records,
    };
  }

  private async merge(source: RsiSourceRow, payload: TracesPushPayload): Promise<RsiPushAck> {
    const header = payload.mode === "snapshot" ? payload.snapshot : payload.header;
    const sessionId = header.session_id;
    // One retry: a second connection to web.db (the CLI) may have committed in between.
    for (let attempt = 0; ; attempt++) {
      const existing = await this.stored(source.sourceId, sessionId, payload.mode === "delta");
      const decision = arbitrateRevisionPush(existing, payload);
      switch (decision.kind) {
        case "accepted_duplicate":
          return this.ack("duplicate", source, sessionId, decision.stored_revision, payload);
        case "stale_ignored":
          return this.ack("stale_ignored", source, sessionId, decision.stored_revision, payload);
        case "stale_rejected":
          throw new RsiError("snapshot_stale", "A newer revision is already stored.", {
            phase: PHASE,
            details: { stored_revision: decision.stored_revision },
          });
        case "conflict":
          throw new RsiError("revision_conflict", "This revision exists with different content.", {
            phase: PHASE,
            details: { stored_revision: decision.stored_revision, reason: decision.reason },
          });
        case "gap":
          throw new RsiError(
            "revision_gap",
            "The delta is built on a revision the receiver does not hold.",
            {
              phase: PHASE,
              details: {
                stored_revision: decision.stored_revision,
                base_revision: decision.base_revision,
              },
            },
          );
        case "invalid":
          throw invalid("The push contradicts itself or the rules.", { reason: decision.reason });
        case "accepted_new": {
          if (decision.records.length > MAX_SESSION_RECORDS) {
            throw new RsiError(
              "payload_too_large",
              `A Session holds at most ${MAX_SESSION_RECORDS} records.`,
              { phase: PHASE, details: { limit: MAX_SESSION_RECORDS } },
            );
          }
          if (payload.mode === "delta") checkSessionBytes(decision.records);
          // The commit and a deletion of the same digest take the digest's lock: the deletion
          // re-checks references inside it, and the commit holds it across the revision write.
          const conflict = await this.blobs.withDigestLock(
            decision.header.content_sha256,
            async () => {
              await this.blobs.writeRecords(decision.header.content_sha256, decision.records, {
                verified: true,
              });
              try {
                this.store.commitRevision({
                  projectId: source.projectId,
                  header: decision.header,
                  recordCount: decision.records.length,
                  at: this.clock.now().toISOString(),
                });
                return null;
              } catch (err) {
                if (!(err instanceof RsiRevisionNotMonotonicError)) throw err;
                return err;
              }
            },
          );
          if (conflict !== null) {
            if (attempt === 0) continue;
            throw new RsiError(
              "revision_conflict",
              "A concurrent push stored this revision first.",
              {
                phase: PHASE,
                details: { stored_revision: conflict.storedRevision },
              },
            );
          }
          return this.ack("stored", source, sessionId, decision.revision, payload, {
            content_sha256: decision.header.content_sha256,
            metadata_sha256: decision.header.metadata_sha256,
          });
        }
      }
    }
  }

  /** The acknowledgement, after applying the connection summary a push may carry. */
  private ack(
    accepted: TracesPushResponse["accepted"],
    source: RsiSourceRow,
    sessionId: string,
    storedRevision: number,
    payload: TracesPushPayload,
    digests: { content_sha256: string; metadata_sha256: string } | null = null,
  ): RsiPushAck {
    const now = this.clock.now().toISOString();
    if (payload.connection !== undefined) {
      const c = payload.connection;
      this.store.updateSourceConnection(source.sourceId, {
        harnessVersion: c.harness_version ?? null,
        accessLevel: c.access_level,
        connectionModes: c.connection_modes,
        capabilities: c.capabilities,
        defaultVisibility: c.default_visibility,
        updatedAt: now,
      });
    }
    return {
      accepted,
      session_id: sessionId,
      stored_revision: storedRevision,
      sync: { state: "synced", stored_revision: storedRevision, last_synced_at: now },
      ...(digests ?? {}),
    };
  }
}
