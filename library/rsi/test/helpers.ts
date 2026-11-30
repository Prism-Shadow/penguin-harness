import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import type { AmspRecord } from "@prismshadow/amsp/records";
import {
  computeSessionContentSha256,
  computeSessionMetadataSha256,
  type SnapshotHeader,
} from "@prismshadow/rsi-protocol";
import type { DatabaseSync } from "node:sqlite";
import { RsiRepo } from "../src/rsi-repo.js";
import type { RsiSourceRow, RsiTokenInsert } from "../src/rsi.js";

export const ALL_AVAILABLE = {
  messages: "available",
  tool_calls: "available",
  skill_usage: "available",
  subagents: "available",
  raw_log: "available",
} as const;

/** A repo over a fresh in-memory database, migrated as the server's own would be. */
export function openRepo(): { db: DatabaseSync; repo: RsiRepo } {
  const db = openDatabase(":memory:");
  return { db, repo: wire(RsiRepo, { db }) };
}

/** Records whose content digest depends on `text`, so each text is its own blob. */
export function recordsOf(text: string): AmspRecord[] {
  return [
    { timestamp: "2026-11-30T00:00:00.000Z", type: "model_msg", payload: { type: "text", text } },
  ] as unknown as AmspRecord[];
}

export function source(sourceId = "src1", projectId = "p1"): RsiSourceRow {
  return {
    sourceId,
    projectId,
    agentId: null,
    harnessType: "codex",
    harnessVersion: "0.172.0",
    accessLevel: "gray_box",
    connectionModes: ["push"],
    capabilities: {
      traces: { list: false, pull: false, push: true, source_replay: false },
      skills: {
        pull: false,
        push: false,
        rollback: false,
        needs_manual_approval: false,
        scopes: [],
        writable: false,
      },
      hooks: { install: false, events: [] },
      eval: { run: false },
    },
    defaultVisibility: { ...ALL_AVAILABLE },
    endpointUrl: null,
    createdAt: "2026-11-30T00:00:00.000Z",
    updatedAt: "2026-11-30T00:00:00.000Z",
  };
}

export function token(tokenId: string, tokenHash: string, sourceId = "src1"): RsiTokenInsert {
  return {
    tokenId,
    tokenHash,
    sourceId,
    projectId: "p1",
    role: "ingest",
    scopes: ["traces:push"],
    prefix: "penguin_rsi_ab",
    name: "ci",
    createdBy: "alice",
    createdAt: "2026-11-30T00:00:00.000Z",
    expiresAt: null,
    revokedAt: null,
    lastUsedAt: null,
  };
}

/** A header for `revision` whose content is `recordsOf(text)`, digests included. */
export function header(
  revision: number,
  text = `content-${revision}`,
  over: Partial<SnapshotHeader> = {},
): SnapshotHeader {
  const base: SnapshotHeader = {
    session_id: "s1",
    source_id: "src1",
    harness_type: "codex",
    started_at: "2026-11-30T00:00:00.000Z",
    started_at_source: "source",
    updated_at: "2026-11-30T00:00:00.000Z",
    status: "idle",
    revision,
    content_sha256: computeSessionContentSha256(recordsOf(text)),
    metadata_sha256: "",
    visibility: { ...ALL_AVAILABLE },
    ...over,
  };
  return { ...base, metadata_sha256: computeSessionMetadataSha256(base) };
}

/** An ISO time `n` minutes into 2026-11-30, in the format the store compares. */
export function at(n: number): string {
  return new Date(Date.UTC(2026, 10, 30, 0, n)).toISOString();
}
