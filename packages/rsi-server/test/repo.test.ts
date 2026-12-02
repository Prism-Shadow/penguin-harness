import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openRsiDatabase } from "../src/db.js";
import { RsiRepo } from "../src/store/repo.js";
import { RsiRevisionNotMonotonicError } from "../src/store/types.js";
import type { UpdateSourceConnectionInput } from "../src/store/types.js";
import { NOW, recordsOf, sealedHeader, source } from "./helpers.js";

const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");

const stacks: Array<{ close: () => Promise<void> }> = [];

async function openRepo(file?: string) {
  const db = openRsiDatabase(file ?? ":memory:");
  const repo = new RsiRepo(db);
  const close = async () => {
    db.close();
  };
  stacks.push({ close });
  return { db, repo };
}

afterEach(async () => {
  while (stacks.length > 0) await stacks.pop()!.close();
});

const patch = (over: Partial<UpdateSourceConnectionInput> = {}): UpdateSourceConnectionInput => ({
  harnessVersion: "1.2.3",
  accessLevel: "black_box",
  connectionModes: ["push"],
  capabilities: source().capabilities,
  defaultVisibility: source().defaultVisibility,
  updatedAt: "2026-11-30T01:00:00.000Z",
  ...over,
});

function commit(
  repo: RsiRepo,
  revision: number,
  text = `content-${revision}`,
  over: Parameters<typeof sealedHeader>[1] = {},
) {
  return repo.commitRevision({
    projectId: "p1",
    header: sealedHeader(text, { revision, ...over }),
    recordCount: 1,
    at: new Date(Date.UTC(2026, 10, 30, 0, revision)).toISOString(),
  });
}

describe("schema", () => {
  it("creates the L3 tables with audit log, enables pragmas, and upgrades legacy 5-table DBs cleanly", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "rsi-db-"));
    const dbPath = path.join(dir, "rsi.db");
    const db = openRsiDatabase(dbPath);
    try {
      const names = (
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
          )
          .all() as { name: string }[]
      ).map((row) => row.name);
      expect(new Set(names)).toEqual(
        new Set([
          "schema_migrations",
          "rsi_sources",
          "rsi_tokens",
          "rsi_sessions",
          "rsi_revisions",
          "rsi_revision_pins",
          "rsi_audit_log",
          "rsi_experiments",
          "rsi_experiment_runs",
        ]),
      );
      expect(db.prepare("PRAGMA foreign_keys").get()).toMatchObject({ foreign_keys: 1 });
      expect(db.prepare("PRAGMA busy_timeout").get()).toMatchObject({ timeout: 5000 });
      expect(db.prepare("PRAGMA journal_mode").get()).toMatchObject({ journal_mode: "wal" });
    } finally {
      db.close();
    }
    const again = openRsiDatabase(dbPath);
    try {
      expect(again.prepare("SELECT COUNT(*) AS n FROM schema_migrations").get()).toMatchObject({
        n: 3,
      });
    } finally {
      again.close();
    }

    // Legacy 5-table database upgrade path (2026-11-30 -> 2026-12-02)
    const legacyPath = path.join(dir, "legacy.db");
    const legacy = new sqlite.DatabaseSync(legacyPath);
    try {
      legacy.exec(`
        CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
        CREATE TABLE rsi_sources (
          source_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, agent_id TEXT,
          harness_type TEXT NOT NULL, harness_version TEXT, access_level TEXT NOT NULL,
          connection_modes_json TEXT NOT NULL, capabilities_json TEXT NOT NULL,
          default_visibility_json TEXT NOT NULL, endpoint_url TEXT,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE rsi_tokens (
          token_id TEXT PRIMARY KEY,
          source_id TEXT NOT NULL REFERENCES rsi_sources(source_id) ON DELETE CASCADE,
          project_id TEXT NOT NULL, role TEXT NOT NULL, scopes_json TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL, name TEXT NOT NULL,
          created_by TEXT NOT NULL, created_at TEXT NOT NULL,
          expires_at TEXT, revoked_at TEXT, last_used_at TEXT
        );
        CREATE TABLE rsi_sessions (
          source_id TEXT NOT NULL REFERENCES rsi_sources(source_id) ON DELETE CASCADE,
          session_id TEXT NOT NULL, project_id TEXT NOT NULL, harness_type TEXT NOT NULL,
          harness_version TEXT, normalization TEXT, workspace TEXT,
          parent_session_id TEXT, forked_from_id TEXT, child_sessions_json TEXT,
          started_at TEXT NOT NULL, started_at_source TEXT NOT NULL, ended_at TEXT,
          status TEXT NOT NULL, stored_revision INTEGER NOT NULL, sync_state TEXT NOT NULL,
          content_sha256 TEXT NOT NULL, metadata_sha256 TEXT NOT NULL,
          visibility_json TEXT NOT NULL, gaps_json TEXT, active_skills_json TEXT,
          skill_evidence_json TEXT, integrity_json TEXT, raw_path TEXT,
          record_count INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
          PRIMARY KEY (source_id, session_id)
        );
        CREATE TABLE rsi_revisions (
          source_id TEXT NOT NULL, session_id TEXT NOT NULL, revision INTEGER NOT NULL,
          content_sha256 TEXT NOT NULL, metadata_sha256 TEXT NOT NULL,
          header_json TEXT NOT NULL, blob_sha256 TEXT NOT NULL,
          record_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
          PRIMARY KEY (source_id, session_id, revision)
        );
        CREATE TABLE rsi_revision_pins (
          pin_id TEXT PRIMARY KEY, source_id TEXT NOT NULL, session_id TEXT NOT NULL,
          revision INTEGER NOT NULL, content_sha256 TEXT NOT NULL,
          benchmark_id TEXT NOT NULL, created_at TEXT NOT NULL
        );
        INSERT INTO schema_migrations (name, applied_at) VALUES ('2026-11-30-rsi-l3-tables', '2026-11-30T00:00:00.000Z');
        INSERT INTO rsi_sources VALUES (
          'src-old', 'p1', NULL, 'codex', NULL, 'gray_box', '["push"]', '{}', '{}',
          NULL, '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z'
        );
        INSERT INTO rsi_tokens VALUES (
          'tok-old', 'src-old', 'p1', 'ingest', '["traces:push"]', 'hash-old',
          'rsi_ing_old', 'old', 'admin', '2026-11-30T00:00:00.000Z', NULL, NULL, NULL
        );
      `);
    } finally {
      legacy.close();
    }

    const upgraded = openRsiDatabase(legacyPath);
    try {
      const repo = new RsiRepo(upgraded);
      expect(repo.getSource("src-old")?.controlTokenEnc).toBeNull();
      expect(repo.findTokenByHash("hash-old")).toMatchObject({
        tokenId: "tok-old",
        sourceId: "src-old",
        agentId: null,
      });
      repo.insertToken({
        tokenId: "tok-con",
        sourceId: null,
        projectId: "p1",
        agentId: "agent-a",
        role: "console",
        scopes: ["experiment:read"],
        tokenHash: "hash-con",
        prefix: "rsi_con_1234",
        name: "console",
        createdBy: "admin",
        createdAt: NOW.toISOString(),
        expiresAt: null,
        revokedAt: null,
        lastUsedAt: null,
      });
      expect(repo.listConsoleTokens("p1").map((t) => t.tokenId)).toEqual(["tok-con"]);
    } finally {
      upgraded.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("sources", () => {
  it("updates a same-project source, keeps createdAt, clears a null agent, and ignores another project", async () => {
    const { repo } = await openRepo();
    repo.upsertSource(source("src1", "p1", { agentId: "agent_a" }));
    const updated = repo.upsertSource(
      source("src1", "p1", {
        agentId: null,
        harnessVersion: "9",
        createdAt: "2099-01-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }),
    );
    expect(updated.createdAt).toBe(NOW.toISOString());
    expect(updated.harnessVersion).toBe("9");
    expect(updated.agentId).toBeNull();
    const collided = repo.upsertSource(source("src1", "p2", { harnessVersion: "nope" }));
    expect(collided.projectId).toBe("p1");
    expect(collided.harnessVersion).toBe("9");
    expect(repo.listSources("p1").map((s) => s.sourceId)).toEqual(["src1"]);
    expect(repo.listSources()).toHaveLength(1);
  });

  it("refreshes connection metadata without moving the endpoint or resurrecting a deleted source", async () => {
    const { repo } = await openRepo();
    repo.upsertSource(source("src1", "p1", { endpointUrl: "https://adapter.example/hook" }));
    expect(repo.updateSourceConnection("src1", patch())).toBe(true);
    expect(repo.getSource("src1")).toMatchObject({
      harnessVersion: "1.2.3",
      accessLevel: "black_box",
      endpointUrl: "https://adapter.example/hook",
      projectId: "p1",
    });
    expect(repo.deleteSource("src1")).toEqual({ ok: true, unreferencedBlobs: [] });
    expect(repo.updateSourceConnection("src1", patch())).toBe(false);
    expect(repo.getSource("missing")).toBeNull();
  });
});

describe("tokens", () => {
  it("finds a token by hash, revokes it once, and stamps last use", async () => {
    const { repo } = await openRepo();
    repo.upsertSource(source());
    repo.insertToken({
      tokenId: "tok1",
      tokenHash: "hash-1",
      sourceId: "src1",
      projectId: "p1",
      role: "ingest",
      scopes: ["traces:push"],
      prefix: "rsi_ing_abcd1234",
      name: "ci",
      createdBy: "admin",
      createdAt: NOW.toISOString(),
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null,
    });
    expect(repo.findTokenByHash("hash-1")?.tokenId).toBe("tok1");
    expect(repo.findTokenByHash("hash-1")?.lastUsedAt).toBeNull();
    repo.touchToken("tok1", "2026-11-30T02:00:00.000Z");
    expect(repo.findTokenByHash("hash-1")?.lastUsedAt).toBe("2026-11-30T02:00:00.000Z");
    expect(repo.revokeToken("tok1", "2026-11-30T03:00:00.000Z")).toBe(true);
    expect(repo.revokeToken("tok1", "2026-11-30T04:00:00.000Z")).toBe(false);
    expect(repo.findTokenByHash("hash-1")?.revokedAt).toBe("2026-11-30T03:00:00.000Z");
    expect(() =>
      repo.insertToken({
        tokenId: "tok2",
        tokenHash: "hash-1",
        sourceId: "src1",
        projectId: "p1",
        role: "ingest",
        scopes: ["traces:push"],
        prefix: "rsi_ing_zzzzzzzz",
        name: "dup",
        createdBy: "admin",
        createdAt: NOW.toISOString(),
        expiresAt: null,
        revokedAt: null,
        lastUsedAt: null,
      }),
    ).toThrow();
  });
});

describe("sessions and revisions", () => {
  it("stores a revision, replaces the session on the next one, and refuses a step backwards", async () => {
    const { repo } = await openRepo();
    repo.upsertSource(source());
    const first = commit(repo, 1);
    expect(first.storedRevision).toBe(1);
    expect(first.recordCount).toBe(1);
    expect(repo.listRevisions("src1", "s1")).toHaveLength(1);
    const second = commit(repo, 2, "other");
    expect(second.storedRevision).toBe(2);
    expect(second.contentSha256).not.toBe(first.contentSha256);
    expect(() => commit(repo, 2, "clash")).toThrow(RsiRevisionNotMonotonicError);
    expect(repo.getSession("src1", "s1")?.storedRevision).toBe(2);
    expect(repo.listRevisions("src1", "s1").map((r) => r.revision)).toEqual([1, 2]);
  });

  it("rolls the session update back when the revision insert fails", async () => {
    const { db, repo } = await openRepo();
    repo.upsertSource(source());
    const stored = commit(repo, 1);
    db.exec(`
      CREATE TEMP TRIGGER fail_revision_insert
      BEFORE INSERT ON rsi_revisions
      WHEN NEW.revision = 2
      BEGIN
        SELECT RAISE(ABORT, 'simulated_revision_failure');
      END;
    `);
    try {
      expect(() => commit(repo, 2, "would-have-updated")).toThrow(/simulated_revision_failure/);
      expect(repo.getSession("src1", "s1")).toEqual(stored);
      expect(repo.listRevisions("src1", "s1").map((r) => r.revision)).toEqual([1]);
    } finally {
      db.exec("DROP TRIGGER IF EXISTS fail_revision_insert");
    }
    expect(commit(repo, 2).storedRevision).toBe(2);
  });

  it("lists sessions newest first, paged, and filtered", async () => {
    const { repo } = await openRepo();
    repo.upsertSource(source("src1", "p1"));
    repo.upsertSource(source("src2", "p1"));
    repo.upsertSource(source("src3", "p2"));
    const push = (sourceId: string, sessionId: string, minute: number, projectId: string) =>
      repo.commitRevision({
        projectId,
        header: sealedHeader(`${sourceId}-${sessionId}`, {
          source_id: sourceId,
          session_id: sessionId,
        }),
        recordCount: 1,
        at: new Date(Date.UTC(2026, 10, 30, 0, minute)).toISOString(),
      });
    push("src1", "a", 1, "p1");
    push("src2", "b", 3, "p1");
    push("src1", "c", 2, "p1");
    push("src3", "z", 4, "p2");
    const all = repo.listSessions({ projectId: "p1" });
    expect(all.total).toBe(3);
    expect(all.items.map((s) => s.sessionId)).toEqual(["b", "c", "a"]);
    expect(
      repo.listSessions({ projectId: "p1", limit: 1, offset: 1 }).items.map((s) => s.sessionId),
    ).toEqual(["c"]);
    expect(repo.listSessions({ sourceId: "src1" }).items.map((s) => s.sessionId)).toEqual([
      "c",
      "a",
    ]);
    expect(repo.listSessions().total).toBe(4);
  });
});

describe("pins and purge", () => {
  it("refuses a pinned revision and the latest, and frees an old unpinned blob only when nothing else names it", async () => {
    const { repo } = await openRepo();
    repo.upsertSource(source());
    commit(repo, 1, "same");
    commit(repo, 2, "same");
    commit(repo, 3, "other");
    const rev1 = repo.getRevision("src1", "s1", 1)!;
    expect(
      repo.pinRevision({
        pinId: "pin1",
        sourceId: "src1",
        sessionId: "s1",
        revision: 1,
        contentSha256: "0".repeat(64),
        benchmarkId: "bench",
        createdAt: NOW.toISOString(),
      }),
    ).toBe(false);
    expect(
      repo.pinRevision({
        pinId: "pin1",
        sourceId: "src1",
        sessionId: "s1",
        revision: 1,
        contentSha256: rev1.contentSha256,
        benchmarkId: "bench",
        createdAt: NOW.toISOString(),
      }),
    ).toBe(true);
    expect(repo.purgeRevision("src1", "s1", 1)).toEqual({ ok: false, reason: "pinned" });
    expect(repo.unpinRevision("pin1")).toBe(true);
    expect(repo.unpinRevision("pin1")).toBe(false);
    expect(repo.purgeRevision("src1", "s1", 3)).toEqual({ ok: false, reason: "is_latest" });
    const purged = repo.purgeRevision("src1", "s1", 1);
    expect(purged).toMatchObject({ ok: true, blobStillReferenced: true });
    expect(repo.purgeRevision("src1", "s1", 2)).toMatchObject({
      ok: true,
      blobStillReferenced: false,
    });
    expect(repo.isBlobReferenced(rev1.blobSha256)).toBe(false);
    expect(repo.listPinsByBenchmark("bench")).toEqual([]);
  });

  it("an expiry purge keeps the latest and every pin, and deleteSource refuses while any pin remains", async () => {
    const { repo } = await openRepo();
    repo.upsertSource(source());
    for (const revision of [1, 2, 3]) commit(repo, revision, `r${revision}`);
    const rev1 = repo.getRevision("src1", "s1", 1)!;
    repo.pinRevision({
      pinId: "pin1",
      sourceId: "src1",
      sessionId: "s1",
      revision: 1,
      contentSha256: rev1.contentSha256,
      benchmarkId: "bench",
      createdAt: NOW.toISOString(),
    });
    const expired = repo.purgeExpiredRevisions("2026-11-30T00:02:30.000Z");
    expect(expired.purgedCount).toBe(1);
    expect(repo.listRevisions("src1", "s1").map((r) => r.revision)).toEqual([1, 3]);
    expect(repo.deleteSource("src1")).toEqual({ ok: false, reason: "pinned" });
    repo.unpinRevision("pin1");
    const removed = repo.deleteSource("src1");
    expect(removed.ok).toBe(true);
    if (removed.ok) expect(removed.unreferencedBlobs).toHaveLength(2);
    expect(repo.getSession("src1", "s1")).toBeNull();
    expect(repo.listTokensBySource("src1")).toEqual([]);
    expect(repo.deleteSource("missing")).toEqual({ ok: true, unreferencedBlobs: [] });
  });

  it("deleteByProject drops that project's rows including console tokens and leaves the other project", async () => {
    const { repo } = await openRepo();
    repo.upsertSource(source("src1", "p1"));
    repo.upsertSource(source("src2", "p2"));
    repo.insertToken({
      tokenId: "con-p1",
      sourceId: null,
      projectId: "p1",
      role: "console",
      scopes: ["experiment:read"],
      tokenHash: "hash-con-p1",
      prefix: "rsi_con_p1",
      name: "p1",
      createdBy: "admin",
      createdAt: NOW.toISOString(),
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null,
    });
    repo.insertToken({
      tokenId: "con-p2",
      sourceId: null,
      projectId: "p2",
      role: "console",
      scopes: ["experiment:read"],
      tokenHash: "hash-con-p2",
      prefix: "rsi_con_p2",
      name: "p2",
      createdBy: "admin",
      createdAt: NOW.toISOString(),
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null,
    });
    commit(repo, 1);
    repo.commitRevision({
      projectId: "p2",
      header: sealedHeader("other", { source_id: "src2", session_id: "s2" }),
      recordCount: 1,
      at: NOW.toISOString(),
    });
    const blobs = repo.deleteByProject("p1");
    expect(blobs).toHaveLength(1);
    expect(repo.listSources("p1")).toEqual([]);
    expect(repo.listConsoleTokens("p1")).toEqual([]);
    expect(repo.listConsoleTokens("p2").map((t) => t.tokenId)).toEqual(["con-p2"]);
    expect(repo.getSession("src2", "s2")?.projectId).toBe("p2");
  });

  it("records and filters audit log entries newest first", async () => {
    const { repo } = await openRepo();
    repo.insertAuditLog({
      auditId: "a1",
      projectId: "p1",
      sourceId: "src1",
      actor: "admin",
      tokenId: null,
      action: "source.upsert",
      proofSha256: null,
      backupId: null,
      result: "created",
      details: { foo: "bar" },
      createdAt: "2026-12-01T00:00:00.000Z",
    });
    repo.insertAuditLog({
      auditId: "a2",
      projectId: "p1",
      sourceId: "src2",
      actor: "token:t1",
      tokenId: "t1",
      action: "source.delete",
      proofSha256: null,
      backupId: null,
      result: "deleted",
      details: null,
      createdAt: "2026-12-02T00:00:00.000Z",
    });
    const page = repo.listAuditLogs({ projectId: "p1" });
    expect(page.total).toBe(2);
    expect(page.items.map((a) => a.auditId)).toEqual(["a2", "a1"]);
    expect(repo.listAuditLogs({ sourceId: "src1" }).items.map((a) => a.auditId)).toEqual(["a1"]);
  });
});
