/**
 * The RSI store mechanism: what a node may require of the RSI API's persisted state, declared
 * apart from what implements it (rsi-repo.ts).
 *
 * This server's own state, kept in web.db's `rsi_*` tables and, for the records of a pushed
 * Session, in content-addressed blob files (blob-store.ts). It is apart from the native
 * `sessions` / `trace_*` tables on purpose: those index local Trace files and can be rebuilt
 * from them, while everything here is the only copy of what an outside harness pushed.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type {
  AccessLevel,
  ChildRef,
  ConnectionMode,
  HarnessCapabilities,
  HarnessType,
  NormalizationKind,
  SessionIntegrity,
  SessionStatus,
  SkillEvidenceEntry,
  SkillsPushResponse,
  SnapshotHeader,
  SyncStateValue,
  VisibilityGap,
  VisibilityMap,
} from "@prismshadow/rsi-protocol";

// ---------------------------------------------------------------------------
// Sources and tokens
// ---------------------------------------------------------------------------

/** One connected harness. `sourceId` is the adapter's own stable id, never minted here. */
export interface RsiSourceRow {
  sourceId: string;
  projectId: string;
  /** The Agent the source is bound to; null until it is. */
  agentId: string | null;
  harnessType: HarnessType;
  harnessVersion: string | null;
  accessLevel: AccessLevel;
  connectionModes: ConnectionMode[];
  capabilities: HarnessCapabilities;
  defaultVisibility: VisibilityMap;
  /** The adapter's address; set only for a source this platform can call back (bidirectional). */
  endpointUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export type RsiTokenRole = "ingest" | "control";

/** One token as stored, minus its hash: what the list shows and what authentication resolves to. */
export interface RsiTokenRow {
  tokenId: string;
  sourceId: string;
  projectId: string;
  role: RsiTokenRole;
  scopes: string[];
  /** The token's leading characters, enough to tell tokens apart. */
  prefix: string;
  name: string;
  /** user_id of whoever issued it. */
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  /** Null = never used. */
  lastUsedAt: string | null;
}

// ---------------------------------------------------------------------------
// Sessions and revisions
// ---------------------------------------------------------------------------

/** How fresh the stored copy is, as the platform sees it (PRFC-0028 SyncStateValue). */
export type RsiSyncState = SyncStateValue;

/** Connection metadata refreshed by an adapter's push, without touching project, agent, or endpointUrl. */
export interface UpdateSourceConnectionInput {
  harnessVersion: string | null;
  accessLevel: AccessLevel;
  connectionModes: ConnectionMode[];
  capabilities: HarnessCapabilities;
  defaultVisibility: VisibilityMap;
  updatedAt: string;
}

/** The latest stored state of one pushed Session, keyed by `(sourceId, sessionId)`. */
export interface RsiSessionRow {
  sourceId: string;
  sessionId: string;
  projectId: string;
  harnessType: HarnessType;
  harnessVersion: string | null;
  normalization: NormalizationKind | null;
  workspace: string | null;
  parentSessionId: string | null;
  forkedFromId: string | null;
  childSessions: ChildRef[] | null;
  startedAt: string;
  startedAtSource: string;
  endedAt: string | null;
  status: SessionStatus;
  /** The newest revision stored. Only ever grows. */
  storedRevision: number;
  syncState: RsiSyncState;
  contentSha256: string;
  metadataSha256: string;
  visibility: VisibilityMap;
  /** Null = the snapshot declared none, which is not the same as an empty list. */
  gaps: VisibilityGap[] | null;
  activeSkills: string[] | null;
  skillEvidence: SkillEvidenceEntry[] | null;
  integrity: SessionIntegrity | null;
  rawPath: string[] | null;
  recordCount: number;
  /** When this platform last stored it; the source's own time is in the revision's header. */
  updatedAt: string;
}

/** One revision a Session was stored at. Its records are in the blob `blobSha256` names. */
export interface RsiRevisionRow {
  sourceId: string;
  sessionId: string;
  revision: number;
  contentSha256: string;
  metadataSha256: string;
  /** The full normalized header, as pushed. */
  header: SnapshotHeader;
  /** Equals `contentSha256`: revisions with equal content share one blob. */
  blobSha256: string;
  recordCount: number;
  createdAt: string;
}

/**
 * One merged push, after the pure arbiter accepted it. `header` carries the revision, both
 * digests and every session field; the records were already written to the blob store under
 * `header.content_sha256`.
 */
export interface CommitRevisionInput {
  projectId: string;
  header: SnapshotHeader;
  recordCount: number;
  /** Platform time of the store; becomes the revision's `createdAt` and the Session's `updatedAt`. */
  at: string;
  /** Defaults to `synced`. */
  syncState?: RsiSyncState;
}

/** Thrown by `commitRevision` when the revision is not above the stored one: a writer lost the race. */
export class RsiRevisionNotMonotonicError extends Error {
  constructor(
    readonly sourceId: string,
    readonly sessionId: string,
    readonly revision: number,
    readonly storedRevision: number,
  ) {
    super(
      `revision ${revision} of ${sourceId}/${sessionId} is not above the stored revision ${storedRevision}`,
    );
    this.name = "RsiRevisionNotMonotonicError";
  }
}

export type PurgeRevisionResult =
  | {
      ok: true;
      blobSha256: string;
      /** Another revision still names the blob: the caller must not delete the file. */
      blobStillReferenced: boolean;
    }
  | { ok: false; reason: "not_found" | "pinned" | "is_latest" };

export interface RemovedSkillBackup {
  projectId: string;
  agentId: string;
  backupId: string;
}

export type DeleteSourceResult =
  | { ok: true; unreferencedBlobs: string[]; removedBackups: RemovedSkillBackup[] }
  | { ok: false; reason: "pinned" };

export interface PurgeExpiredResult {
  purgedCount: number;
  /** Blobs no remaining revision names: the caller deletes these files. */
  unreferencedBlobs: string[];
}

// ---------------------------------------------------------------------------
// Pins
// ---------------------------------------------------------------------------

/** A Benchmark's hold on one revision. A pinned revision is never purged. */
export interface RsiRevisionPinRow {
  pinId: string;
  sourceId: string;
  sessionId: string;
  revision: number;
  contentSha256: string;
  benchmarkId: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Skill write-back ledger
// ---------------------------------------------------------------------------

/** What `skills.push` answered a `request_id` with, so a retry gets the same answer. */
export interface RsiSkillPushReceiptRow {
  sourceId: string;
  agentId: string;
  requestId: string;
  epoch: number;
  /** A retry under the same `request_id` with another payload digest is a conflict. */
  payloadSha256: string;
  response: SkillsPushResponse;
  createdAt: string;
}

/** What one Skill was before a push wrote it, and what the push left. */
export interface RsiSkillBackupEntry {
  name: string;
  /** False for a Skill the push added: its rollback deletes the directory. */
  existedBefore: boolean;
  /** Bundle digest before the push, or `"absent"`. */
  previousHash: string;
  appliedHash: string;
  /** The directory the previous version was moved to, relative to the Agent's backup root. */
  backupDirRel: string;
}

export interface RsiSkillBackupRow {
  backupId: string;
  sourceId: string;
  projectId: string;
  agentId: string;
  manifest: RsiSkillBackupEntry[];
  createdAt: string;
  /** Null until a rollback restored it. */
  restoredAt: string | null;
}

/** The fields of a token row the store writes alongside the hash. */
export type RsiTokenInsert = RsiTokenRow & { tokenHash: string };

export interface ListSessionsOptions {
  sourceId?: string;
  /** Defaults to 50. */
  limit?: number;
  offset?: number;
}

/** RsiStore: the mechanism RsiRepo implements. */
@Interface()
export abstract class RsiStore {
  // Sources
  /**
   * Inserts the source, or updates the one with that id when it belongs to the same Project.
   * The project and creation time of an existing source never move (a token is bound to its
   * project), and a null `agentId` keeps the stored binding. Returns the row as stored.
   */
  abstract upsertSource(row: RsiSourceRow): RsiSourceRow;
  /**
   * Updates only the connection metadata of an existing source (`UPDATE ... WHERE source_id = ?`).
   * Never resurrects a deleted source and never overwrites `projectId`, `agentId`, or `endpointUrl`.
   */
  abstract updateSourceConnection(sourceId: string, patch: UpdateSourceConnectionInput): boolean;
  abstract getSource(sourceId: string): RsiSourceRow | null;
  abstract listSourcesByProject(projectId: string): RsiSourceRow[];
  /**
   * Deletes the source with its tokens, Sessions and revisions. Refused while any of its
   * revisions is pinned; deleting an absent source succeeds with nothing to clean up.
   */
  abstract deleteSource(sourceId: string): DeleteSourceResult;

  // Tokens
  abstract insertToken(row: RsiTokenInsert): void;
  /** The token whose secret hashes to `tokenHash`, revoked or expired ones included. */
  abstract findTokenByHash(tokenHash: string): RsiTokenRow | null;
  /** The source's tokens, oldest first. */
  abstract listTokensBySource(sourceId: string): RsiTokenRow[];
  /** True when this call revoked it; false when it was already revoked or does not exist. */
  abstract revokeToken(tokenId: string, at: string): boolean;
  abstract touchToken(tokenId: string, at: string): void;

  // Sessions and revisions
  abstract getSession(sourceId: string, sessionId: string): RsiSessionRow | null;
  /** The Project's stored Sessions, most recently stored first. `total` ignores the page. */
  abstract listSessionsByProject(
    projectId: string,
    opts?: ListSessionsOptions,
  ): { items: RsiSessionRow[]; total: number };
  abstract getRevision(
    sourceId: string,
    sessionId: string,
    revision: number,
  ): RsiRevisionRow | null;
  /** Every stored revision of the Session, oldest first. */
  abstract listRevisions(sourceId: string, sessionId: string): RsiRevisionRow[];
  /** True while any stored revision still names this blob. */
  abstract isBlobReferenced(blobSha256: string): boolean;
  /**
   * Upserts the Session row and inserts the revision in one transaction. The revision must be
   * above the stored one, checked inside the transaction so concurrent writers cannot move it
   * backwards; otherwise throws RsiRevisionNotMonotonicError and writes nothing.
   */
  abstract commitRevision(input: CommitRevisionInput): RsiSessionRow;
  /** Refuses a pinned revision and the Session's latest. */
  abstract purgeRevision(
    sourceId: string,
    sessionId: string,
    revision: number,
  ): PurgeRevisionResult;
  /**
   * Deletes every revision stored before `olderThanIso` (same ISO format as the stored times)
   * except each Session's latest and any pinned one.
   */
  abstract purgeExpiredRevisions(olderThanIso: string): PurgeExpiredResult;

  // Pins
  /**
   * Pins the revision for the Benchmark. False when the revision does not exist or its content
   * digest is not `pin.contentSha256`: a pin freezes exactly the bytes the Benchmark saw.
   */
  abstract pinRevision(pin: RsiRevisionPinRow): boolean;
  /** True when the pin existed. */
  abstract unpinRevision(pinId: string): boolean;
  /** Deletes the pin only when it belongs to `projectId` (O(1) primary-key lookup). */
  abstract unpinRevisionForProject(projectId: string, pinId: string): boolean;
  abstract listPinsByRevision(
    sourceId: string,
    sessionId: string,
    revision: number,
  ): RsiRevisionPinRow[];
  abstract listPinsByBenchmark(benchmarkId: string): RsiRevisionPinRow[];

  // Skill write-back
  /** 0 for an Agent that never rolled back. */
  abstract getSkillEpoch(sourceId: string, agentId: string): number;
  /** Adds one and returns the new epoch: every `request_id` of the earlier epoch is retired. */
  abstract bumpSkillEpoch(sourceId: string, agentId: string, at: string): number;
  abstract getSkillPushReceipt(
    sourceId: string,
    agentId: string,
    requestId: string,
    epoch: number,
  ): RsiSkillPushReceiptRow | null;
  /** The first receipt for a `(request_id, epoch)` stands; a second save is ignored. */
  abstract saveSkillPushReceipt(row: RsiSkillPushReceiptRow): void;
  abstract insertSkillBackup(row: RsiSkillBackupRow): void;
  abstract getSkillBackup(backupId: string): RsiSkillBackupRow | null;
  abstract markSkillBackupRestored(backupId: string, at: string): void;
  /** Commits the backup manifest and push receipt together in one transaction. */
  abstract recordSkillPush(backup: RsiSkillBackupRow, receipt: RsiSkillPushReceiptRow): void;
  /** Marks the backup restored and bumps the skill epoch in one transaction, returning the new epoch. */
  abstract recordSkillRollback(
    backupId: string,
    sourceId: string,
    agentId: string,
    at: string,
  ): number;

  /**
   * Drops everything of the Project (it was deleted), pins included. Returns the blobs no
   * remaining revision names, for the caller to delete.
   */
  abstract deleteByProject(projectId: string): string[];
}
