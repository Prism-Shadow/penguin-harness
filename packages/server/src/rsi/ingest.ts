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
  arbitrateRevisionPush,
  DOMAIN_NAMES,
  RsiError,
  type ConnectionSummary,
  type SnapshotHeader,
  type StoredRevision,
  type TracesPushPayload,
  type TracesPushResponse,
  type VisibilityMap,
} from "@prismshadow/rsi-protocol";
import {
  RsiBlobError,
  RsiBlobStore,
  RsiRevisionNotMonotonicError,
} from "@prismshadow/penguin-library-rsi";
import type { RsiSourceRow, RsiStore } from "@prismshadow/penguin-library-rsi";
import type { Clock, Paths } from "../hmr/capabilities.js";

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
const HARNESS_TYPES = ["codex", "claude_code", "opencode", "penguin", "custom"] as const;
const SESSION_STATUSES = ["running", "idle", "completed", "interrupted", "unknown"] as const;
const DOMAIN_STATES = ["available", "partial", "unavailable", "unknown"] as const;
const CONNECTION_MODES = ["push", "pull"] as const;
const ACCESS_LEVELS = ["white_box", "gray_box", "black_box"] as const;

const invalid = (message: string, details?: Record<string, unknown>): RsiError =>
  new RsiError("invalid_request", message, {
    phase: PHASE,
    ...(details !== undefined ? { details } : {}),
  });

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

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

function visibilityOf(v: unknown, where: string): VisibilityMap {
  if (!isObject(v)) throw invalid(`${where} must be an object.`);
  const map = {} as VisibilityMap;
  for (const domain of DOMAIN_NAMES) map[domain] = oneOf(v, domain, DOMAIN_STATES, where);
  return map;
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
 * A header as the store keeps it: the fields every column needs checked, the rest as pushed.
 * `sync` is the receiver's to fill and `records` is not a header field, so neither is kept.
 */
function headerOf(v: unknown, where: string): SnapshotHeader {
  if (!isObject(v)) throw invalid(`${where} must be an object.`);
  str(v, "session_id", where);
  str(v, "source_id", where);
  oneOf(v, "harness_type", HARNESS_TYPES, where);
  str(v, "started_at", where);
  str(v, "started_at_source", where);
  str(v, "updated_at", where);
  oneOf(v, "status", SESSION_STATUSES, where);
  digest(v, "content_sha256", where);
  digest(v, "metadata_sha256", where);
  if (typeof v.revision !== "number" || !Number.isInteger(v.revision) || v.revision < 1) {
    throw invalid(`${where}.revision must be an integer of at least 1.`);
  }
  const visibility = visibilityOf(v.visibility, `${where}.visibility`);
  const { sync: _sync, records: _records, ...rest } = v;
  return { ...rest, visibility } as unknown as SnapshotHeader;
}

function connectionOf(v: unknown): ConnectionSummary {
  if (!isObject(v)) throw invalid("connection must be an object.");
  oneOf(v, "access_level", ACCESS_LEVELS, "connection");
  if (!isObject(v.capabilities)) throw invalid("connection.capabilities must be an object.");
  const modes = v.connection_modes;
  if (
    !Array.isArray(modes) ||
    modes.length === 0 ||
    !modes.every((m) => CONNECTION_MODES.includes(m as (typeof CONNECTION_MODES)[number]))
  ) {
    throw invalid("connection.connection_modes must list push and/or pull.");
  }
  if (v.harness_version !== undefined) str(v, "harness_version", "connection", 128);
  visibilityOf(v.default_visibility, "connection.default_visibility");
  return v as unknown as ConnectionSummary;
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
    for (const digest of digests) await this.blobs.deleteBlob(digest);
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
      try {
        records = (await this.blobs.readRecords(row.contentSha256)) ?? [];
      } catch (err) {
        if (!(err instanceof RsiBlobError)) throw err;
      }
      if (records.length !== row.recordCount) {
        throw new RsiError(
          "source_unavailable",
          "The stored records of this Session cannot be read; push a full snapshot.",
          { phase: PHASE },
        );
      }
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
          checkSessionBytes(decision.records);
          await this.blobs.writeRecords(decision.header.content_sha256, decision.records);
          try {
            this.store.commitRevision({
              projectId: source.projectId,
              header: decision.header,
              recordCount: decision.records.length,
              at: this.clock.now().toISOString(),
            });
          } catch (err) {
            if (!(err instanceof RsiRevisionNotMonotonicError)) throw err;
            if (attempt === 0) continue;
            throw new RsiError(
              "revision_conflict",
              "A concurrent push stored this revision first.",
              {
                phase: PHASE,
                details: { stored_revision: err.storedRevision },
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
      this.store.upsertSource({
        ...source,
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
