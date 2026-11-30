/**
 * RsiRepo over a real migrated database.
 *
 * - Given a source, upserting it again updates its description but never moves its project, and a
 *   source without an Agent binding keeps the one it had.
 * - Given tokens, one is found by its hash, a revoked one reads as revoked (and only revokes
 *   once), touching stamps its last use, and deleting a source takes its tokens and Sessions.
 * - Given pushes, a commit stores the Session and its revision together; a revision that is not
 *   above the stored one writes nothing, whichever side of it the revision falls.
 * - Given a commit that fails halfway, the Session row is left as it was.
 * - Given pins, a pinned revision cannot be purged, nor can the latest; an unpinned old one can,
 *   and the repo says whether another revision still shares its blob.
 * - Given expired revisions, the purge spares each Session's latest and any pinned one and names
 *   the blobs nobody references any more.
 * - Given a Skill rollback, the epoch rises, a push receipt is per (request_id, epoch) and the
 *   first one stands, and a backup can be marked restored once.
 * - Given a deleted Project, everything of it goes, pins included, and the orphaned blobs are named.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import type { RsiRepo } from "../src/rsi-repo.js";
import { RsiRevisionNotMonotonicError } from "../src/rsi.js";
import { at, header, openRepo, recordsOf, source, token } from "./helpers.js";
import { computeSessionContentSha256 } from "@prismshadow/rsi-protocol";

let db: DatabaseSync;
let repo: RsiRepo;

beforeEach(() => {
  ({ db, repo } = openRepo());
  repo.upsertSource(source());
});

afterEach(() => db.close());

const commit = (revision: number, text?: string, minute = revision, projectId = "p1") =>
  repo.commitRevision({
    projectId,
    header: header(revision, text),
    recordCount: 1,
    at: at(minute),
  });

const pin = (pinId: string, revision: number, text = `content-${revision}`) =>
  repo.pinRevision({
    pinId,
    sourceId: "src1",
    sessionId: "s1",
    revision,
    contentSha256: computeSessionContentSha256(recordsOf(text)),
    benchmarkId: "bench-1",
    createdAt: at(0),
  });

describe("sources", () => {
  it("updates a source's description on same-project upsert, ignores cross-project collisions, and preserves createdAt", () => {
    const first = repo.upsertSource({ ...source(), agentId: "coder" });
    expect(first.agentId).toBe("coder");

    const foreign = repo.upsertSource({
      ...source(),
      projectId: "other-project",
      agentId: null,
      harnessVersion: "9.9.9",
      endpointUrl: "http://evil.invalid",
      createdAt: at(4),
      updatedAt: at(4),
    });
    expect(foreign).toMatchObject({
      projectId: "p1",
      agentId: "coder",
      harnessVersion: first.harnessVersion,
      endpointUrl: first.endpointUrl,
    });

    const again = repo.upsertSource({
      ...source(),
      projectId: "p1",
      agentId: null,
      harnessVersion: "0.173.0",
      endpointUrl: "http://127.0.0.1:9000",
      createdAt: at(5),
      updatedAt: at(5),
    });
    expect(again).toMatchObject({
      projectId: "p1",
      agentId: "coder",
      harnessVersion: "0.173.0",
      endpointUrl: "http://127.0.0.1:9000",
      createdAt: "2026-11-30T00:00:00.000Z",
      updatedAt: at(5),
    });
    expect(repo.listSourcesByProject("p1").map((s) => s.sourceId)).toEqual(["src1"]);
    expect(repo.listSourcesByProject("other-project")).toEqual([]);
    expect(repo.getSource("ghost")).toBeNull();
  });

  it("updateSourceConnection updates existing rows without touching endpointUrl or resurrecting deleted sources", () => {
    const base = repo.upsertSource({
      ...source(),
      agentId: "coder",
      endpointUrl: "http://127.0.0.1:9000",
    });
    expect(
      repo.updateSourceConnection("src1", {
        harnessVersion: "0.174.0",
        accessLevel: "gray_box",
        connectionModes: ["push"],
        capabilities: base.capabilities,
        defaultVisibility: base.defaultVisibility,
        updatedAt: at(6),
      }),
    ).toBe(true);
    expect(repo.getSource("src1")).toMatchObject({
      agentId: "coder",
      endpointUrl: "http://127.0.0.1:9000",
      harnessVersion: "0.174.0",
      accessLevel: "gray_box",
      connectionModes: ["push"],
    });
    expect(
      repo.updateSourceConnection("deleted-source", {
        harnessVersion: "0.174.0",
        accessLevel: "gray_box",
        connectionModes: ["push"],
        capabilities: base.capabilities,
        defaultVisibility: base.defaultVisibility,
        updatedAt: at(7),
      }),
    ).toBe(false);
    expect(repo.getSource("deleted-source")).toBeNull();
  });
});

describe("tokens", () => {
  it("finds a token by its hash, revokes it once, and stamps its use", () => {
    repo.insertToken(token("t1", "hash-1"));
    expect(repo.findTokenByHash("hash-1")).toMatchObject({
      tokenId: "t1",
      role: "ingest",
      scopes: ["traces:push"],
      revokedAt: null,
      lastUsedAt: null,
    });
    expect(repo.findTokenByHash("hash-2")).toBeNull();

    expect(repo.revokeToken("t1", at(1))).toBe(true);
    // The first revocation time stands.
    expect(repo.revokeToken("t1", at(2))).toBe(false);
    expect(repo.revokeToken("ghost", at(2))).toBe(false);
    repo.touchToken("t1", at(3));
    expect(repo.findTokenByHash("hash-1")).toMatchObject({ revokedAt: at(1), lastUsedAt: at(3) });
  });

  it("lists a source's tokens oldest first and rejects duplicate token hashes", () => {
    repo.insertToken({ ...token("t2", "h2"), createdAt: at(2) });
    repo.insertToken({ ...token("t1", "h1"), createdAt: at(1) });
    expect(repo.listTokensBySource("src1").map((t) => t.tokenId)).toEqual(["t1", "t2"]);
    expect(() => repo.insertToken(token("t3", "h1"))).toThrow(/UNIQUE/);
  });

  it("deleting a source takes its tokens, Sessions and revisions, and names freed blobs and backups", () => {
    repo.insertToken(token("t1", "h1"));
    commit(1);
    commit(2);
    repo.insertSkillBackup({
      backupId: "bk-src1",
      sourceId: "src1",
      projectId: "p1",
      agentId: "coder",
      manifest: [],
      createdAt: at(1),
      restoredAt: null,
    });
    const result = repo.deleteSource("src1");
    expect(result).toEqual({
      ok: true,
      unreferencedBlobs: expect.arrayContaining([
        computeSessionContentSha256(recordsOf("content-1")),
        computeSessionContentSha256(recordsOf("content-2")),
      ]),
      removedBackups: [{ projectId: "p1", agentId: "coder", backupId: "bk-src1" }],
    });
    expect(repo.getSource("src1")).toBeNull();
    expect(repo.findTokenByHash("h1")).toBeNull();
    expect(repo.getSession("src1", "s1")).toBeNull();
    expect(repo.listRevisions("src1", "s1")).toEqual([]);
    // Deleting it again has nothing to do and says so by succeeding.
    expect(repo.deleteSource("src1")).toEqual({
      ok: true,
      unreferencedBlobs: [],
      removedBackups: [],
    });
  });

  it("refuses to delete a source while a Benchmark pins one of its revisions", () => {
    commit(1);
    commit(2);
    expect(pin("pin-1", 1)).toBe(true);
    expect(repo.deleteSource("src1")).toEqual({ ok: false, reason: "pinned" });
    expect(repo.getSource("src1")).not.toBeNull();
    expect(repo.listRevisions("src1", "s1")).toHaveLength(2);
  });
});

describe("commitRevision", () => {
  it("stores the Session and its revision together, and a later revision replaces the Session's state", () => {
    const first = commit(1);
    expect(first).toMatchObject({
      sourceId: "src1",
      sessionId: "s1",
      projectId: "p1",
      storedRevision: 1,
      syncState: "synced",
      recordCount: 1,
      gaps: null,
      activeSkills: null,
    });
    expect(repo.getRevision("src1", "s1", 1)).toMatchObject({
      revision: 1,
      blobSha256: first.contentSha256,
      header: { session_id: "s1", revision: 1 },
    });

    const second = repo.commitRevision({
      projectId: "p1",
      header: header(2, "content-2", {
        status: "completed",
        ended_at: at(9),
        active_skills: ["review-helper"],
        gaps: [{ domain: "raw_log", reason: "unsupported" }],
        raw_path: ["/home/dev/.codex/s1.jsonl"],
      }),
      recordCount: 4,
      at: at(2),
      syncState: "stale",
    });
    expect(second).toMatchObject({
      storedRevision: 2,
      status: "completed",
      endedAt: at(9),
      activeSkills: ["review-helper"],
      gaps: [{ domain: "raw_log", reason: "unsupported" }],
      rawPath: ["/home/dev/.codex/s1.jsonl"],
      syncState: "stale",
      recordCount: 4,
      updatedAt: at(2),
    });
    expect(repo.listRevisions("src1", "s1").map((r) => r.revision)).toEqual([1, 2]);
    expect(repo.getSession("src1", "s1")).toEqual(second);
  });

  it.each([
    ["the stored revision again", 2],
    ["an older revision", 1],
  ])("a push of %s writes nothing and reports the stored revision", (_name, revision) => {
    commit(1);
    const stored = commit(2);
    const attempt = () =>
      repo.commitRevision({
        projectId: "p1",
        header: header(revision, "other-content"),
        recordCount: 9,
        at: at(30),
      });
    expect(attempt).toThrow(RsiRevisionNotMonotonicError);
    try {
      attempt();
    } catch (err) {
      expect(err).toMatchObject({ revision, storedRevision: 2 });
    }
    expect(repo.getSession("src1", "s1")).toEqual(stored);
    expect(repo.listRevisions("src1", "s1")).toHaveLength(2);
  });

  it("rolls back the Session update when the second SQL statement (revision insert) fails, and keeps the connection usable", () => {
    const stored = commit(1);
    db.exec(`
      CREATE TEMP TRIGGER fail_revision_insert
      BEFORE INSERT ON rsi_revisions
      WHEN NEW.revision = 2
      BEGIN
        SELECT RAISE(ABORT, 'simulated_revision_failure');
      END;
    `);
    try {
      expect(() => commit(2, "would-have-updated-session")).toThrow(/simulated_revision_failure/);
      // The first statement (UPSERT into rsi_sessions) was rolled back with the transaction.
      expect(repo.getSession("src1", "s1")).toEqual(stored);
      expect(repo.listRevisions("src1", "s1").map((r) => r.revision)).toEqual([1]);
    } finally {
      db.exec("DROP TRIGGER IF EXISTS fail_revision_insert");
    }
    // The failed transaction was rolled back cleanly, so the next commit succeeds.
    expect(commit(2).storedRevision).toBe(2);
  });

  it("lists a Project's Sessions most recently stored first, a page at a time", () => {
    repo.upsertSource(source("src2"));
    const push = (sourceId: string, sessionId: string, minute: number) =>
      repo.commitRevision({
        projectId: "p1",
        header: header(1, `${sourceId}-${sessionId}`, {
          source_id: sourceId,
          session_id: sessionId,
        }),
        recordCount: 1,
        at: at(minute),
      });
    push("src1", "a", 1);
    push("src2", "b", 3);
    push("src1", "c", 2);

    const all = repo.listSessionsByProject("p1");
    expect(all.total).toBe(3);
    expect(all.items.map((s) => s.sessionId)).toEqual(["b", "c", "a"]);
    expect(repo.listSessionsByProject("p1", { limit: 1, offset: 1 })).toMatchObject({
      total: 3,
      items: [{ sessionId: "c" }],
    });
    const one = repo.listSessionsByProject("p1", { sourceId: "src1" });
    expect(one.total).toBe(2);
    expect(one.items.map((s) => s.sessionId)).toEqual(["c", "a"]);
    expect(repo.listSessionsByProject("nobody")).toEqual({ items: [], total: 0 });
  });
});

describe("pins and purging", () => {
  it("refuses to purge a pinned revision, and the latest, but purges an old unpinned one", () => {
    commit(1);
    commit(2);
    commit(3);
    expect(pin("pin-1", 1)).toBe(true);

    expect(repo.purgeRevision("src1", "s1", 1)).toEqual({ ok: false, reason: "pinned" });
    expect(repo.purgeRevision("src1", "s1", 3)).toEqual({ ok: false, reason: "is_latest" });
    expect(repo.purgeRevision("src1", "s1", 9)).toEqual({ ok: false, reason: "not_found" });
    expect(repo.listRevisions("src1", "s1")).toHaveLength(3);

    expect(repo.purgeRevision("src1", "s1", 2)).toEqual({
      ok: true,
      blobSha256: computeSessionContentSha256(recordsOf("content-2")),
      blobStillReferenced: false,
    });
    expect(repo.listRevisions("src1", "s1").map((r) => r.revision)).toEqual([1, 3]);

    // Once the Benchmark lets go, the revision can be purged.
    const [held] = repo.listPinsByRevision("src1", "s1", 1);
    expect(repo.unpinRevision(held!.pinId)).toBe(true);
    expect(repo.unpinRevision(held!.pinId)).toBe(false);
    expect(repo.purgeRevision("src1", "s1", 1)).toMatchObject({ ok: true });
  });

  it("says a purged revision's blob is still referenced when another revision has the same content", () => {
    commit(1, "same");
    commit(2, "same");
    commit(3, "other");
    expect(repo.purgeRevision("src1", "s1", 1)).toMatchObject({
      ok: true,
      blobStillReferenced: true,
    });
    expect(repo.purgeRevision("src1", "s1", 2)).toMatchObject({
      ok: true,
      blobStillReferenced: false,
    });
  });

  it("pins only the exact content the Benchmark saw, and lists pins by revision and Benchmark", () => {
    commit(1);
    commit(2);
    // A wrong digest, and a revision that does not exist, are not pinned.
    expect(pin("bad", 1, "not-its-content")).toBe(false);
    expect(pin("ghost", 7)).toBe(false);
    expect(repo.listPinsByRevision("src1", "s1", 1)).toEqual([]);

    expect(pin("pin-1", 1)).toBe(true);
    expect(pin("pin-2", 2)).toBe(true);
    expect(() => pin("pin-1", 2)).toThrow(/UNIQUE/);
    expect(repo.listPinsByRevision("src1", "s1", 2).map((p) => p.pinId)).toEqual(["pin-2"]);
    expect(repo.listPinsByBenchmark("bench-1").map((p) => [p.revision, p.pinId])).toEqual([
      [1, "pin-1"],
      [2, "pin-2"],
    ]);
    expect(repo.listPinsByBenchmark("other")).toEqual([]);
  });

  it("an expiry purge spares each Session's latest and every pinned revision, and names freed blobs", () => {
    repo.upsertSource(source("src2"));
    for (const r of [1, 2, 3, 4]) commit(r);
    // src2's only revision is old too, but it is that Session's latest.
    repo.commitRevision({
      projectId: "p1",
      header: header(1, "lonely", { source_id: "src2" }),
      recordCount: 1,
      at: at(1),
    });
    expect(pin("pin-2", 2)).toBe(true);

    // Revisions 1-3 were stored at minutes 1-3; the cutoff is after 3 but not after 4.
    const result = repo.purgeExpiredRevisions(at(4));
    expect(result.purgedCount).toBe(2);
    expect(result.unreferencedBlobs.sort()).toEqual(
      [
        computeSessionContentSha256(recordsOf("content-1")),
        computeSessionContentSha256(recordsOf("content-3")),
      ].sort(),
    );
    expect(repo.listRevisions("src1", "s1").map((r) => r.revision)).toEqual([2, 4]);
    expect(repo.listRevisions("src2", "s1").map((r) => r.revision)).toEqual([1]);
    expect(repo.purgeExpiredRevisions(at(4))).toEqual({ purgedCount: 0, unreferencedBlobs: [] });
  });

  it("an expiry purge does not name a blob a kept revision still shares", () => {
    commit(1, "same");
    commit(2, "same");
    const result = repo.purgeExpiredRevisions(at(2));
    expect(result).toEqual({ purgedCount: 1, unreferencedBlobs: [] });
  });
});

describe("Skill write-back ledger", () => {
  const response = {
    applied: ["review-helper"],
    skipped: [],
    conflicts: [],
    diffs: [],
    bundle_hashes: { "review-helper": "aa" },
    trust_state: "active" as const,
  };
  const receipt = (epoch: number, payloadSha256 = "p1") => ({
    sourceId: "src1",
    agentId: "coder",
    requestId: "req-1",
    epoch,
    payloadSha256,
    response,
    createdAt: at(1),
  });

  it("raises the epoch on each bump, per Agent, starting from zero", () => {
    expect(repo.getSkillEpoch("src1", "coder")).toBe(0);
    expect(repo.bumpSkillEpoch("src1", "coder", at(1))).toBe(1);
    expect(repo.bumpSkillEpoch("src1", "coder", at(2))).toBe(2);
    expect(repo.getSkillEpoch("src1", "coder")).toBe(2);
    expect(repo.getSkillEpoch("src1", "other-agent")).toBe(0);
  });

  it("answers a repeated request_id with its first receipt, and a bumped epoch starts afresh", () => {
    expect(repo.getSkillPushReceipt("src1", "coder", "req-1", 0)).toBeNull();
    repo.saveSkillPushReceipt(receipt(0, "first-payload"));
    // A second save under the same key does not replace the first answer.
    repo.saveSkillPushReceipt(receipt(0, "second-payload"));
    expect(repo.getSkillPushReceipt("src1", "coder", "req-1", 0)).toEqual(
      receipt(0, "first-payload"),
    );
    // After a rollback bumped the epoch, the same request_id is a new request.
    expect(repo.getSkillPushReceipt("src1", "coder", "req-1", 1)).toBeNull();
  });

  it("keeps a backup's manifest and records its restore", () => {
    const backup = {
      backupId: "bk-1",
      sourceId: "src1",
      projectId: "p1",
      agentId: "coder",
      manifest: [
        {
          name: "review-helper",
          existedBefore: false,
          previousHash: "absent",
          appliedHash: "aa",
          backupDirRel: ".rsi-backups/bk-1/review-helper",
        },
      ],
      createdAt: at(1),
      restoredAt: null,
    };
    repo.insertSkillBackup(backup);
    expect(repo.getSkillBackup("bk-1")).toEqual(backup);
    repo.markSkillBackupRestored("bk-1", at(5));
    expect(repo.getSkillBackup("bk-1")).toEqual({ ...backup, restoredAt: at(5) });
    expect(repo.getSkillBackup("ghost")).toBeNull();
  });

  it("recordSkillPush and recordSkillRollback roll back the first write when the second write fails", () => {
    const backup = {
      backupId: "bk-atomic",
      sourceId: "src1",
      projectId: "p1",
      agentId: "coder",
      manifest: [],
      createdAt: at(1),
      restoredAt: null,
    };

    // Fault inject: fail the receipt insert after backup insert succeeds.
    db.exec(`
      CREATE TEMP TRIGGER fail_receipt_insert
      BEFORE INSERT ON rsi_skill_push_receipts
      BEGIN
        SELECT RAISE(ABORT, 'simulated_receipt_failure');
      END;
    `);
    try {
      expect(() => repo.recordSkillPush(backup, receipt(0, "atomic-payload"))).toThrow(
        /simulated_receipt_failure/,
      );
      expect(repo.getSkillBackup("bk-atomic")).toBeNull();
      expect(repo.getSkillPushReceipt("src1", "coder", "req-1", 0)).toBeNull();
    } finally {
      db.exec("DROP TRIGGER IF EXISTS fail_receipt_insert");
    }

    // Without the fault, both commit together.
    repo.recordSkillPush(backup, receipt(0, "atomic-payload"));
    expect(repo.getSkillBackup("bk-atomic")).toEqual(backup);
    expect(repo.getSkillPushReceipt("src1", "coder", "req-1", 0)).toEqual(
      receipt(0, "atomic-payload"),
    );

    // Fault inject: fail the epoch upsert after backup.restored_at update succeeds.
    db.exec(`
      CREATE TEMP TRIGGER fail_epoch_insert
      BEFORE INSERT ON rsi_skill_epochs
      BEGIN
        SELECT RAISE(ABORT, 'simulated_epoch_failure');
      END;
    `);
    try {
      expect(() => repo.recordSkillRollback("bk-atomic", "src1", "coder", at(2))).toThrow(
        /simulated_epoch_failure/,
      );
      expect(repo.getSkillBackup("bk-atomic")?.restoredAt).toBeNull();
      expect(repo.getSkillEpoch("src1", "coder")).toBe(0);
    } finally {
      db.exec("DROP TRIGGER IF EXISTS fail_epoch_insert");
    }

    // Without the fault, restore timestamp and epoch bump commit together.
    expect(repo.recordSkillRollback("bk-atomic", "src1", "coder", at(2))).toBe(1);
    expect(repo.getSkillBackup("bk-atomic")?.restoredAt).toBe(at(2));
    expect(repo.getSkillEpoch("src1", "coder")).toBe(1);
  });

  it("unpinRevisionForProject deletes a pin only for its owning Project", () => {
    commit(1);
    expect(pin("pin-own", 1)).toBe(true);
    expect(repo.unpinRevisionForProject("other-project", "pin-own")).toBe(false);
    expect(repo.listPinsByRevision("src1", "s1", 1)).toHaveLength(1);
    expect(repo.unpinRevisionForProject("p1", "pin-own")).toBe(true);
    expect(repo.listPinsByRevision("src1", "s1", 1)).toEqual([]);
  });
});

describe("deleteByProject", () => {
  it("drops every source, Session, pin and ledger row of the Project and leaves other Projects alone", () => {
    repo.upsertSource(source("keep", "p2"));
    repo.insertToken(token("t1", "h1"));
    commit(1);
    commit(2);
    repo.commitRevision({
      projectId: "p2",
      header: header(1, "kept", { source_id: "keep" }),
      recordCount: 1,
      at: at(1),
    });
    expect(pin("pin-1", 1)).toBe(true);
    repo.bumpSkillEpoch("src1", "coder", at(1));
    repo.insertSkillBackup({
      backupId: "bk-1",
      sourceId: "src1",
      projectId: "p1",
      agentId: "coder",
      manifest: [],
      createdAt: at(1),
      restoredAt: null,
    });

    const freed = repo.deleteByProject("p1");
    expect(freed.sort()).toEqual(
      [
        computeSessionContentSha256(recordsOf("content-1")),
        computeSessionContentSha256(recordsOf("content-2")),
      ].sort(),
    );
    expect(repo.listSourcesByProject("p1")).toEqual([]);
    expect(repo.listSessionsByProject("p1").total).toBe(0);
    expect(repo.listPinsByBenchmark("bench-1")).toEqual([]);
    expect(repo.getSkillEpoch("src1", "coder")).toBe(0);
    expect(repo.getSkillBackup("bk-1")).toBeNull();
    expect(repo.findTokenByHash("h1")).toBeNull();
    expect(repo.getSession("keep", "s1")).not.toBeNull();
    expect(repo.listSourcesByProject("p2")).toHaveLength(1);
  });
});
