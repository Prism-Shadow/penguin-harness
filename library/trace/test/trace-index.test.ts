/**
 * Trace-file index tests: mtime-gated reconciliation (an unchanged tree costs zero
 * directory scans), registration-time classification, gate blind spots recovered by
 * the consumers' force-retry, write-time registration (import) and delete coherence.
 * A cache row registered before the source was required (NULL, or the retired `benchmark`)
 * reads as a head that records no source (which the session list reads with the row's client)
 * / as `cli`, without being rewritten.
 * Four-digit shard filenames (`_1000.jsonl` and above) are indexed in numeric order while
 * non-canonical `_0001.jsonl` files are ignored.
 * An index made by a build that kept marks has a column more; it is opened, read and written.
 * While the database takes no writes, as on a full disk, every Session is still found and read,
 * with files that grew, new files and new Sessions, and without files that are gone, also after a
 * restart. Once writes work again, a read brings the index up to date.
 *
 * The first pass after a restart compares every file with the disk:
 * - It writes only the rows that differ, reads no head again, and lets the event loop turn on
 *   the way.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import {
  Writer,
  formatTraceFileName,
  sessionMeta,
  traceCopyFileName,
  userText,
} from "@prismshadow/penguin-core";
import { applySchemas } from "@prismshadow/penguin-library-db";
import type { SessionMetaPayload, SessionSource } from "@prismshadow/penguin-core";
import { TRACE_SCHEMA } from "../src/schema.js";
import { TraceIndexService } from "../src/trace-index.js";
import { makeTempRoot, makeTraceHarness, writeTraceFile } from "./helpers.js";

const P = "project-i";
const A = "agent-i";
const S1 = "session-2026-07-05-10-00-00-aabb0001";
const S2 = "session-2026-07-06-09-00-00-aabb0002";
const OLD = "session-2026-07-01-08-00-00-aabb0003";

/**
 * Ages the given paths' mtimes past the reconciler's FRESH_MS window: freshly written
 * dirs are deliberately never cached as clean (same-tick change hazard), so steady-state
 * assertions first make the tree look quiet, exactly like a tree written minutes ago.
 */
async function backdate(...paths: string[]): Promise<void> {
  // A FIXED past instant, so repeated backdates are idempotent. Every date dir is now
  // gated, so the blind-spot test relies on that idempotence rather than on an unwatched
  // dir: it resets a CHANGED dir to exactly the mtime the gate already cached, which is
  // the surviving "backdated write" scenario.
  const old = new Date("2026-01-01T00:00:00.000Z");
  for (const p of paths) {
    await fs.utimes(p, old, old);
  }
}

function tracesRoot(root: string): string {
  return path.join(root, "projects", P, "agents", A, "traces");
}

function meta(sessionId: string, over: Partial<SessionMetaPayload> = {}): SessionMetaPayload {
  return {
    session_id: sessionId,
    model_id: "m1",
    provider: "custom",
    model_context_window: 1000,
    system_prompt: "sp",
    agent_state: "/tmp/a",
    workspace: "/ws/one",
    source: "user",
    ...over,
  };
}

describe("trace-index", () => {
  let root: string;
  let h: ReturnType<typeof makeTraceHarness>;

  beforeEach(async () => {
    root = await makeTempRoot();
    h = makeTraceHarness(root);
  });
  afterEach(async () => {
    h.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  it("registers external files on reconcile and classifies each Session once; an unchanged tree costs zero directory scans", async () => {
    await writeTraceFile(root, P, A, "2026-07-05", S1, 1, [
      sessionMeta(meta(S1, { source: "subagent" })),
      userText("你好，请检查代码"),
    ]);
    await backdate(tracesRoot(root), path.join(tracesRoot(root), "2026-07-05"));
    await h.traceIndex.reconcileAgent(P, A);
    const rows = h.traceIndex.repo.listFilesByAgent(P, A);
    expect(
      rows.map((r) => ({ sessionId: r.sessionId, fileIndex: r.fileIndex, date: r.date })),
    ).toEqual([{ sessionId: S1, fileIndex: 1, date: "2026-07-05" }]);
    expect(rows[0]!.sizeBytes).toBeGreaterThan(0);
    // Registration-time facts: origin / workspace / first-prompt title, one head-read.
    const facts = h.traceIndex.repo.getSession(S1);
    expect(facts?.source).toBe("subagent");
    expect(facts?.workspace).toBe("/ws/one");
    expect(facts?.title).toBe("你好，请检查代码");
    expect(facts?.metaRead).toBe(true);
    expect(h.sources.get(S1)).toBe("subagent");
    expect(h.traceIndex.counters.headReads).toBe(1);

    // Steady state: reconciling an unchanged tree is pure gate stats — no readdir, no reads.
    // gateStats is pinned too: the gate costs one root stat plus one per date dir, and
    // only one date dir exists here. Without this the hot path could grow silently.
    const scans = h.traceIndex.counters.dirScans;
    const gate = h.traceIndex.counters.gateStats;
    await h.traceIndex.reconcileAgent(P, A);
    await h.traceIndex.reconcileAgent(P, A);
    expect(h.traceIndex.counters.dirScans).toBe(scans);
    expect(h.traceIndex.counters.headReads).toBe(1);
    expect(h.traceIndex.counters.gateStats).toBe(gate + 2 * (1 + 1));

    // A new shard in the same (newest) date dir moves that dir's mtime: the gate notices.
    await writeTraceFile(root, P, A, "2026-07-05", S2, 1, [
      sessionMeta(meta(S2)),
      userText("second session"),
    ]);
    await h.traceIndex.reconcileAgent(P, A);
    expect(h.traceIndex.repo.listFilesByAgent(P, A)).toHaveLength(2);
    expect(h.traceIndex.counters.dirScans).toBe(scans + 1);
    expect(h.traceIndex.repo.getSession(S2)?.metaRead).toBe(true);
  });

  it("a new shard (compaction rotate) in a NON-newest date dir is caught by the gate", async () => {
    // Simulates compaction: session starts in 2026-07-05, then rotate() creates _002
    // in the SAME date dir — but a newer date dir (2026-07-06) already exists.
    await writeTraceFile(root, P, A, "2026-07-05", S1, 1, [userText("first turn")]);
    await writeTraceFile(root, P, A, "2026-07-06", S2, 1, [userText("other session next day")]);
    await backdate(
      tracesRoot(root),
      path.join(tracesRoot(root), "2026-07-05"),
      path.join(tracesRoot(root), "2026-07-06"),
    );
    await h.traceIndex.reconcileAgent(P, A);
    expect(h.traceIndex.repo.listFilesBySession(P, A, S1)).toHaveLength(1);

    // Compaction rotate: new shard in the OLD date dir (2026-07-05), not the newest (2026-07-06).
    await writeTraceFile(root, P, A, "2026-07-05", S1, 2, [userText("post-compaction turn")]);
    await h.traceIndex.reconcileAgent(P, A);
    // The gate must catch the change in the non-newest dir and register the new shard.
    expect(h.traceIndex.repo.listFilesBySession(P, A, S1)).toHaveLength(2);

    // The newest dir is gated FIRST and short-circuits: with the tree quiet again, a
    // change confined to the newest dir must settle the gate in one date-dir stat, so
    // the older dirs stay off the hot path however many of them accumulate.
    await backdate(
      tracesRoot(root),
      path.join(tracesRoot(root), "2026-07-05"),
      path.join(tracesRoot(root), "2026-07-06"),
    );
    await h.traceIndex.reconcileAgent(P, A);
    const gate = h.traceIndex.counters.gateStats;
    await writeTraceFile(root, P, A, "2026-07-06", S2, 2, [userText("newest dir moves")]);
    await h.traceIndex.reconcileAgent(P, A);
    expect(h.traceIndex.repo.listFilesBySession(P, A, S2)).toHaveLength(2);
    expect(h.traceIndex.counters.gateStats).toBe(gate + 2); // root + newest only
  });

  it("a write into an OLD date dir with backdated mtime slips past the gate; the consumers' force-retry (locateAll) recovers it", async () => {
    // Two date dirs indexed; the gate now watches the root + ALL date dirs.
    // A normal write moves the old dir's mtime and is caught (covered by the test above).
    // The remaining blind spot is a backdated write: the external writer changes the
    // old dir but then resets its mtime to the cached value, making the change invisible.
    await writeTraceFile(root, P, A, "2026-07-01", OLD, 1, [userText("old day")]);
    await writeTraceFile(root, P, A, "2026-07-05", S1, 1, [userText("new day")]);
    await backdate(
      tracesRoot(root),
      path.join(tracesRoot(root), "2026-07-01"),
      path.join(tracesRoot(root), "2026-07-05"),
    );
    await h.traceIndex.reconcileAgent(P, A);
    expect(h.traceIndex.repo.listFilesByAgent(P, A)).toHaveLength(2);

    // External writer appends a SECOND shard into the old dir: neither gated mtime
    // (root / newest dir) moves. Backdating the old dir again keeps its change invisible
    // even to a freshness-triggered re-diff — the pure gate blind spot.
    await writeTraceFile(root, P, A, "2026-07-01", OLD, 2, [userText("late arrival")]);
    await backdate(tracesRoot(root), path.join(tracesRoot(root), "2026-07-01"));
    await h.traceIndex.reconcileAgent(P, A);
    expect(h.traceIndex.repo.listFilesBySession(P, A, OLD)).toHaveLength(1); // gate blind spot

    // A consumer that misses must force-reconcile and retry rather than 404: the
    // service's listTraceFiles goes through locateAll, which does exactly that when the
    // requested index is absent... locateAll's whole-session miss is the trigger, so
    // exercise it via a session the index does not know at all.
    const LATE = "session-2026-07-01-09-00-00-aabb0009";
    await writeTraceFile(root, P, A, "2026-07-01", LATE, 1, [userText("unseen session")]);
    await backdate(tracesRoot(root), path.join(tracesRoot(root), "2026-07-01"));
    const files = await h.service.listTraceFiles(P, A, LATE);
    expect(files.map((f) => f.index)).toEqual([1]);
    // The forced pass also swept in the other blind-spot shard.
    expect(h.traceIndex.repo.listFilesBySession(P, A, OLD)).toHaveLength(2);
  });

  it("the first pass after a restart writes only what changed and gives way to other work", async () => {
    const ids = Array.from({ length: 40 }, (_, i) => `session-2026-07-05-10-00-00-aabb${1000 + i}`);
    const files = await Promise.all(
      ids.map((id) => writeTraceFile(root, P, A, "2026-07-05", id, 1, [sessionMeta(meta(id))])),
    );
    await h.traceIndex.reconcileAgent(P, A);
    await fs.appendFile(files[7]!, `${JSON.stringify(userText("more"))}\n`);

    const { repo } = h.traceIndex;
    const restarted = wire(TraceIndexService, { paths: { root }, repo, sources: h.sources });
    const upsert = vi.spyOn(repo, "upsertFile");
    // A millisecond per look at the clock: a slice is over after a few files.
    let ms = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (ms += 1));
    let turns = 0;
    let done = false;
    const count = (): void => {
      if (done) return;
      turns += 1;
      setImmediate(count);
    };
    setImmediate(count);
    await restarted.reconcileAgent(P, A);
    done = true;
    clock.mockRestore();
    expect(upsert.mock.calls.map(([row]) => row.sessionId)).toEqual([ids[7]]);
    expect(restarted.counters.headReads).toBe(0);
    expect(turns).toBeGreaterThan(3);
  });

  it("the same file in two days' directories: every start settles on the later day", async () => {
    const real = [sessionMeta(meta(S1)), userText("the conversation"), userText("goes on")];
    for (const [earlier, later] of [
      [[userText("a copy")], real],
      [real, [userText("a copy")]],
    ] as const) {
      await writeTraceFile(root, P, A, "2026-07-04", S1, 1, [...earlier]);
      const file = await writeTraceFile(root, P, A, "2026-07-05", S1, 1, [...later]);
      const { size } = await fs.stat(file);
      const { repo } = h.traceIndex;
      for (let start = 0; start < 4; start++) {
        const index = wire(TraceIndexService, { paths: { root }, repo, sources: h.sources });
        await index.reconcileAgent(P, A);
        const rows = repo.listFilesBySession(P, A, S1);
        expect(rows.map((r) => [r.date, r.sizeBytes])).toEqual([["2026-07-05", size]]);
      }
    }
  });

  it("import registers synchronously (rows + facts, no re-read); Session delete removes files and rows", async () => {
    const IMP = "session-2026-07-03-12-00-00-aabb0004";
    const lines = [
      sessionMeta(meta(IMP, { source: "schedule", workspace: "/ws/imp" })),
      userText("imported prompt"),
    ]
      .map((m) => JSON.stringify({ ...m, timestamp: "2026-07-03T12:00:00.000Z" }))
      .join("\n");
    const headReads = h.traceIndex.counters.headReads;
    const res = await h.service.importTraceFile(P, A, lines);
    expect(res).toEqual({ sessionId: IMP, index: 1, date: "2026-07-03" });
    // Registered without any head-read (the records were already in memory).
    expect(h.traceIndex.counters.headReads).toBe(headReads);
    expect(h.traceIndex.repo.listFilesBySession(P, A, IMP)).toHaveLength(1);
    const facts = h.traceIndex.repo.getSession(IMP);
    expect(facts?.source).toBe("schedule");
    expect(facts?.workspace).toBe("/ws/imp");
    expect(facts?.title).toBe("imported prompt");

    // Its text goes with it, also in a copy that never took the file's place.
    const folder = path.join(tracesRoot(root), "2026-07-03");
    await fs.writeFile(path.join(folder, traceCopyFileName(IMP)), "half of the file");
    // So does what the disk refused of it (a folder stands where the next file goes).
    const writer = new Writer({
      tracesDir: tracesRoot(root),
      sessionId: IMP,
      dateDir: "2026-07-03",
      startIndex: 2,
    });
    const inTheWay = path.join(folder, formatTraceFileName(IMP, 2));
    await fs.mkdir(inTheWay);
    await writer.write(userText("late"));
    expect(writer.unsaved()?.records).toBe(1);
    await fs.rmdir(inTheWay);
    await h.service.deleteSessionTraces(P, A, IMP);
    expect(await writer.saveUnsaved()).toBe(true);
    expect((await fs.readdir(folder)).filter((name) => name.includes(IMP))).toEqual([]);
    expect(h.traceIndex.repo.listFilesBySession(P, A, IMP)).toEqual([]);
    expect(h.traceIndex.repo.getSession(IMP)).toBeNull();
    // The files are gone from disk too, and a fresh reconcile does not resurrect rows.
    await h.traceIndex.reconcileAgent(P, A, { force: true });
    expect(h.traceIndex.repo.listFilesBySession(P, A, IMP)).toEqual([]);
  });

  it("reads a cache row registered before the source was required: NULL as no recorded source, benchmark as cli", async () => {
    // The derived cache is never migrated: rows an older release registered keep the string
    // (or the NULL) their head carried, and are read through the same narrowing. NULL stays
    // "records none": whether that is a person's conversation or a company Session is the
    // index row's to say (readRecordedSource).
    const row = {
      sessionId: S1,
      projectId: P,
      agentId: A,
      workspace: "/ws/one",
      title: null,
      provider: "custom",
      modelId: "m1",
      firstTs: null,
      metaRead: true,
    };
    h.traceIndex.repo.upsertSession({ ...row, source: null });
    expect(h.traceIndex.repo.getSession(S1)?.source).toBeNull();
    h.traceIndex.repo.upsertSession({ ...row, source: "benchmark" as unknown as SessionSource });
    expect(h.traceIndex.repo.getSession(S1)?.source).toBe("cli");
  });

  it("externally deleted files and date dirs fall out of the index on the next changed-dir pass", async () => {
    await writeTraceFile(root, P, A, "2026-07-05", S1, 1, [userText("a")]);
    await writeTraceFile(root, P, A, "2026-07-05", S1, 2, [userText("b")]);
    await h.traceIndex.reconcileAgent(P, A);
    expect(h.traceIndex.repo.listFilesBySession(P, A, S1)).toHaveLength(2);

    const dir = path.join(root, "projects", P, "agents", A, "traces", "2026-07-05");
    await fs.rm(path.join(dir, `${S1}_002.jsonl`));
    await h.traceIndex.reconcileAgent(P, A); // the dir's mtime moved: rescanned
    expect(h.traceIndex.repo.listFilesBySession(P, A, S1).map((r) => r.fileIndex)).toEqual([1]);

    await fs.rm(dir, { recursive: true });
    await h.traceIndex.reconcileAgent(P, A); // the root's mtime moved: date dir purged
    expect(h.traceIndex.repo.listFilesByAgent(P, A)).toEqual([]);
  });

  it("finds and reads every Session though the index takes no writes", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const DAY = "2026-07-05";
    const grown = await writeTraceFile(root, P, A, DAY, S1, 1, [sessionMeta(meta(S1))]);
    const removed = await writeTraceFile(root, P, A, DAY, OLD, 1, [sessionMeta(meta(OLD))]);
    await h.traceIndex.reconcileAgent(P, A);
    const repo = h.traceIndex.repo;
    const files = () => repo.listFilesByAgent(P, A).map((f) => [f.sessionId, f.fileIndex]);
    const texts = async (id: string, from = h) =>
      (await from.service.readMessages(P, A, id)).flatMap((m) =>
        "text" in m.payload ? [m.payload.text] : [],
      );

    h.refuseIndexWrites(true);
    await fs.appendFile(grown, `${JSON.stringify(userText("first"))}\n`);
    await writeTraceFile(root, P, A, DAY, S1, 2, [userText("second")]);
    await writeTraceFile(root, P, A, DAY, S2, 1, [sessionMeta(meta(S2)), userText("a new chat")]);
    await fs.rm(removed);
    expect(await texts(S1)).toEqual(["first", "second"]);
    expect(await texts(S2)).toEqual(["a new chat"]);
    const now = [
      [S2, 1],
      [S1, 1],
      [S1, 2],
    ];
    expect(files()).toEqual(now);
    const { size } = await fs.stat(grown);
    expect(repo.listFilesBySession(P, A, S1)[0]?.sizeBytes).toBe(size);
    expect(repo.listFilesBySession(P, A, OLD)).toEqual([]);
    expect(repo.findAgentBySession(P, S2)).toBe(A);
    expect(repo.getSession(S2)?.metaRead).toBe(true);
    expect(repo.listSessionsByAgent(P, A).map((s) => s.sessionId)).toContain(S2);
    expect(warned).toHaveBeenCalledTimes(1);

    // A restart forgets what was held; the files say it again.
    expect(await texts(S2, makeTraceHarness(root, { db: h.db }))).toEqual(["a new chat"]);

    h.refuseIndexWrites(false);
    expect(files()).toEqual(now);
    const stored = makeTraceHarness(root, { db: h.db }).traceIndex.repo;
    expect(stored.listFilesByAgent(P, A).map((f) => [f.sessionId, f.fileIndex])).toEqual(now);
    expect(stored.listFilesBySession(P, A, S1)[0]?.sizeBytes).toBe(size);
    expect(stored.getSession(S2)?.metaRead).toBe(true);
    warned.mockRestore();
  });

  it("opens an index that still has the column of marks, and reads and writes its rows", async () => {
    const file = await writeTraceFile(root, P, A, "2026-07-05", S1, 1, [
      sessionMeta(meta(S1)),
      userText("before"),
    ]);
    await h.traceIndex.reconcileAgent(P, A);
    h.db.exec("ALTER TABLE trace_files ADD COLUMN marks TEXT; UPDATE trace_files SET marks = '{}'");
    // As at a start: the schema is put to a database that already is.
    applySchemas(h.db, [TRACE_SCHEMA]);
    await fs.appendFile(file, `${JSON.stringify(userText("after"))}\n`);
    const again = makeTraceHarness(root, { db: h.db });
    const { messages } = await again.service.readHistoryWindow(P, A, S1, {
      kind: "tail",
      limit: 5,
    });
    expect(messages.map((m) => (m.payload as { text?: string }).text).filter(Boolean)).toEqual([
      "before",
      "after",
    ]);
    const { size } = await fs.stat(file);
    expect(again.traceIndex.repo.listFilesByAgent(P, A)).toMatchObject([
      { sessionId: S1, fileIndex: 1, sizeBytes: size },
    ]);
  });

  it("indexes 4-digit shards (_1000.jsonl) in numeric order and ignores non-canonical _0002.jsonl", async () => {
    await writeTraceFile(root, P, A, "2026-07-05", S1, 1, [
      sessionMeta(meta(S1)),
      userText("turn 1"),
    ]);
    await writeTraceFile(root, P, A, "2026-07-05", S1, 999, [userText("turn 999")]);
    await writeTraceFile(root, P, A, "2026-07-05", S1, 1000, [userText("turn 1000")]);
    const dir = path.join(tracesRoot(root), "2026-07-05");
    await fs.writeFile(path.join(dir, `${S1}_0002.jsonl`), `${JSON.stringify(userText("dup"))}\n`);

    await h.traceIndex.reconcileAgent(P, A, { force: true });
    expect(h.traceIndex.repo.listFilesBySession(P, A, S1).map((r) => r.fileIndex)).toEqual([
      1, 999, 1000,
    ]);
  });
});
