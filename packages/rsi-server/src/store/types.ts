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
  SnapshotHeader,
  SyncStateValue,
  VisibilityGap,
  VisibilityMap,
} from "@prismshadow/rsi-protocol";

export interface RsiSourceRow {
  sourceId: string;
  projectId: string;
  agentId: string | null;
  harnessType: HarnessType;
  harnessVersion: string | null;
  accessLevel: AccessLevel;
  connectionModes: ConnectionMode[];
  capabilities: HarnessCapabilities;
  defaultVisibility: VisibilityMap;
  endpointUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export type RsiTokenRole = "ingest" | "control";

export interface RsiTokenRow {
  tokenId: string;
  sourceId: string;
  projectId: string;
  role: RsiTokenRole;
  scopes: string[];
  prefix: string;
  name: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export type RsiTokenInsert = RsiTokenRow & { tokenHash: string };

/** Connection fields a push may refresh. Project, agent, and endpoint stay put. */
export interface UpdateSourceConnectionInput {
  harnessVersion: string | null;
  accessLevel: AccessLevel;
  connectionModes: ConnectionMode[];
  capabilities: HarnessCapabilities;
  defaultVisibility: VisibilityMap;
  updatedAt: string;
}

export type RsiSyncState = SyncStateValue;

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
  storedRevision: number;
  syncState: RsiSyncState;
  contentSha256: string;
  metadataSha256: string;
  visibility: VisibilityMap;
  gaps: VisibilityGap[] | null;
  activeSkills: string[] | null;
  skillEvidence: SkillEvidenceEntry[] | null;
  integrity: SessionIntegrity | null;
  rawPath: string[] | null;
  recordCount: number;
  updatedAt: string;
}

export interface RsiRevisionRow {
  sourceId: string;
  sessionId: string;
  revision: number;
  contentSha256: string;
  metadataSha256: string;
  header: SnapshotHeader;
  blobSha256: string;
  recordCount: number;
  createdAt: string;
}

export interface CommitRevisionInput {
  projectId: string;
  header: SnapshotHeader;
  recordCount: number;
  at: string;
  syncState?: RsiSyncState;
}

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
  | { ok: true; blobSha256: string; blobStillReferenced: boolean }
  | { ok: false; reason: "not_found" | "pinned" | "is_latest" };

export type DeleteSourceResult =
  { ok: true; unreferencedBlobs: string[] } | { ok: false; reason: "pinned" };

export interface PurgeExpiredResult {
  purgedCount: number;
  unreferencedBlobs: string[];
}

export interface RsiRevisionPinRow {
  pinId: string;
  sourceId: string;
  sessionId: string;
  revision: number;
  contentSha256: string;
  benchmarkId: string;
  createdAt: string;
}

export interface ListSessionsOptions {
  projectId?: string;
  sourceId?: string;
  limit?: number;
  offset?: number;
}
