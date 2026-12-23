/**
 * Trace-file index: keeps the trace_files / trace_sessions derived cache in step with
 * the on-disk Trace tree so hot request paths never walk directories or head-read
 * files. The DISK remains the single source of truth — every row is rebuildable, and
 * the cache is never authority for absence (consumers force-reconcile and retry on a
 * miss before erroring).
 *
 * Keeping in step happens on three paths:
 *   - Write-time registration: server paths that create/delete shards with known
 *     identities register synchronously (trace import via registerImportedFile;
 *     Session delete via removeSession). Server task runs write through core's Trace
 *     Writer without telling the server which shard rotated — those land via the
 *     reconciler like external writes (the run bumps the date-dir mtime).
 *   - mtime-gated reconciliation (reconcileAgent): the hot path stats the Agent's
 *     traces root plus every known date dir (N stat calls, no readdir; a new
 *     date dir bumps the root's mtime, a new file in any existing date dir bumps
 *     that dir's mtime — including compaction's rotate() which writes to the
 *     session's original date dir, not necessarily the newest). Only on a change
 *     does it readdir — and only the date dirs whose mtime moved — registering
 *     new shards and classifying each new Session ONCE (bounded head-read of the
 *     earliest shard for origin/workspace/title). Restart forgets the in-memory
 *     gate, so the first request per Agent after an upgrade or restart runs one
 *     full diff (this is also how the index first populates: no migration step
 *     needed).
 *   - Forced reconciliation (`force`): ignores the gate and diffs every date dir.
 *     Two blind spots survive, both inherent to gating on DIRECTORY mtimes: an
 *     in-place append moves no directory mtime at all (only creating or removing an
 *     entry does), which is the normal resume path — core pins dateDir/startIndex, so
 *     a resumed Session grows an EXISTING shard and its size_bytes goes stale; and a
 *     backdated write, where an external process changes a file and then resets its
 *     directory's mtime to the cached value. locateAll() forces only on a whole-session
 *     miss (zero indexed rows), so neither is covered for a session that already has
 *     indexed rows: it stays stale until an unrelated force, an explicit forced
 *     reconciliation, or a restart. A stale index therefore degrades to one extra scan,
 *     never to a false 404.
 *
 * Single-flight per Agent: concurrent requests share one in-flight reconcile instead
 * of stampeding the directory.
 *
 * A pass asks the disk synchronously and gives the event loop away every few milliseconds
 * (`Pace`). A `stat` answers in microseconds; awaited one by one, each of an Agent's thousands
 * of files costs a trip to the thread pool and a place behind everything else that waits, and
 * the first listing after a restart took seconds. For the same reason a pass writes only the
 * rows that differ from the disk.
 */
import fs from "node:fs";
import path from "node:path";
import {
  agentsDir,
  isSessionMeta,
  normalizeSessionSource,
  parseTraceFileName,
  relocatedWorkspace,
  tracesDir,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { TraceFileRow, TraceSessionRow } from "./repos/trace-index.js";
import { TraceIndexRepo } from "./repos/trace-index.js";
import { cacheable } from "@prismshadow/penguin-library-session/mtime-gate";
import { traceFilePath } from "@prismshadow/penguin-library-session/trace-file-path";
import { readTraceHead } from "./trace-head.js";
import { fallbackTitle } from "./titles.js";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { TracePaths } from "./ports.js";
import type { TraceIndex, TraceIndexStore } from "./trace.js";
import type { SessionOrigins } from "@prismshadow/penguin-library-session";

/** Absolute path of an indexed shard (reconstructed — rows never store paths; the data root may move). */
export { traceFilePath };

function listDirs(dir: string): string[] {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

function listFiles(dir: string): string[] {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries.filter((e) => e.isFile()).map((e) => e.name);
  } catch {
    return [];
  }
}

/** A path's mtime and size; null when it is not there. */
function statNow(p: string): { mtimeMs: number; size: number } | null {
  try {
    return fs.statSync(p, { throwIfNoEntry: false }) ?? null;
  } catch {
    return null;
  }
}

/**
 * Writes what a reader learned back to the index, and says whether that worked. The index can be
 * made again from the files, so a disk that takes no more must not keep anybody from reading a
 * conversation; whoever reads next tries again.
 */
export function tryIndexWrite(write: () => void): boolean {
  try {
    write();
    return true;
  } catch (err) {
    console.warn(
      `[trace] the index was not updated: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
}

/** How long a pass runs before the event loop turns. */
const SLICE_MS = 4;

/** Paces synchronous work: `rest()` waits for a turn of the event loop once a slice is used up. */
class Pace {
  private since = performance.now();

  async rest(): Promise<void> {
    if (performance.now() - this.since < SLICE_MS) return;
    await new Promise((resolve) => setImmediate(resolve));
    this.since = performance.now();
  }
}

/** Session facts extracted from a shard's records (registration-time classification). */
function factsFromRecords(
  root: string,
  projectId: string,
  agentId: string,
  sessionId: string,
  records: AmspRecord[],
): TraceSessionRow {
  const meta = records.find(isSessionMeta);
  let firstPrompt: string | null = null;
  for (const msg of records) {
    if (msg.type !== "model_msg") continue;
    const p = msg.payload as { type?: string; role?: string; text?: string };
    if (p.type === "text" && p.role === "user" && typeof p.text === "string") {
      firstPrompt = p.text;
      break;
    }
  }
  return {
    sessionId,
    projectId,
    agentId,
    // Narrowed (an old head's `benchmark` reads as `cli`), except that a head recording no source
    // keeps none: what it reads as depends on the Session's index row (readRecordedSource).
    // Without a meta the value means nothing, and every reader checks metaRead first.
    source:
      meta === undefined || meta.payload.source === undefined
        ? null
        : normalizeSessionSource(meta.payload.source),
    workspace:
      meta && typeof meta.payload.workspace === "string"
        ? relocatedWorkspace(root, meta.payload.workspace)
        : "",
    title: firstPrompt !== null ? fallbackTitle(firstPrompt) : null,
    provider: meta && typeof meta.payload.provider === "string" ? meta.payload.provider : null,
    modelId: meta && typeof meta.payload.model_id === "string" ? meta.payload.model_id : null,
    firstTs: records[0]?.timestamp ?? null,
    metaRead: meta !== undefined,
  };
}

/** In-memory reconcile gate of one Agent: last seen mtimes (traces root + per date dir). */
interface SeenDirs {
  root: number;
  dates: Map<string, number>;
}

@Component()
export class TraceIndexService implements TraceIndex {
  private readonly seen = new Map<string, SeenDirs>();
  private readonly inflight = new Map<string, Promise<void>>();
  /**
   * Test observability (asserting the hot path stays readdir/head-read free):
   * gateStats = gate stat calls, dirScans = date-dir readdir passes, headReads =
   * registration-time classification reads.
   */
  readonly counters = { gateStats: 0, dirScans: 0, headReads: 0 };

  @Use() private readonly paths!: TracePaths;
  private get root(): string {
    return this.paths.root;
  }
  @Use() readonly repo!: TraceIndexStore;
  /** Shared origin registry: registration-time classification publishes into it (single source of truth for `source`). */
  @Use() private readonly sources?: SessionOrigins;

  /**
   * Brings one Agent's index in step with disk. Hot path: one root stat, then the date
   * dirs, newest first, until one has changed; zero readdir either way. `force` ignores
   * the mtime gate and diffs every date dir (the consumers' miss-retry path).
   */
  reconcileAgent(
    projectId: string,
    agentId: string,
    opts: { force?: boolean } = {},
  ): Promise<void> {
    const key = `${projectId}\0${agentId}`;
    const existing = this.inflight.get(key);
    if (existing) {
      // A forced request must observe disk AFTER the point it was issued: chain a fresh
      // pass behind the in-flight one instead of piggybacking on possibly-gated work.
      return opts.force === true
        ? existing.then(() => this.reconcileAgent(projectId, agentId, opts))
        : existing;
    }
    const run = this.doReconcile(projectId, agentId, opts.force === true).finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, run);
    return run;
  }

  /** Reconciles every Agent of a Project (the subagent-pointer resolver's miss path). */
  async reconcileProject(projectId: string, opts: { force?: boolean } = {}): Promise<void> {
    for (const agentId of listDirs(agentsDir(this.root, projectId))) {
      // A dot-directory (`.deleting/`, where a deleted Agent's files wait) is never an Agent.
      if (agentId.startsWith(".")) continue;
      await this.reconcileAgent(projectId, agentId, opts);
    }
  }

  private async doReconcile(projectId: string, agentId: string, force: boolean): Promise<void> {
    const key = `${projectId}\0${agentId}`;
    const dir = tracesDir(this.root, projectId, agentId);
    const cached = this.seen.get(key);
    const pace = new Pace();
    this.counters.gateStats += 1;
    const rootMtime = statNow(dir)?.mtimeMs ?? null;
    if (rootMtime === null) {
      // No traces directory: whatever the index still holds for this Agent is stale.
      this.repo.deleteByAgent(projectId, agentId);
      this.seen.set(key, { root: -1, dates: new Map() });
      return;
    }
    if (!force && cached && cached.root === rootMtime) {
      // Root unchanged (no date dir created/removed). A new file inside an EXISTING date
      // dir moves that dir's mtime — but not necessarily the newest one: Trace Writer's
      // rotate() (compaction) creates a new shard in the session's ORIGINAL date dir,
      // which may be older than the newest dir. So every known date dir is gated, still
      // readdir-free. Newest first — a fresh shard almost always lands in today's dir, so
      // that one stat usually settles the gate. `cached.dates` is in readdir order, so sort:
      // date dirs are YYYY-MM-DD, lexicographic order is chronological.
      // Cached sentinels (-1: the dir was fresh when last seen) never match, forcing a
      // re-diff until the tree has been quiet (see mtime-gate's FRESH_MS).
      let changed = false;
      for (const date of [...cached.dates.keys()].sort().reverse()) {
        await pace.rest();
        this.counters.gateStats += 1;
        const mtime = statNow(path.join(dir, date))?.mtimeMs ?? null;
        if (mtime !== null && mtime === cached.dates.get(date)) continue;
        changed = true;
        break;
      }
      if (!changed) return;
    }

    // Change detected / first look / force: diff date dirs (readdir only the changed ones).
    this.counters.dirScans += 1;
    const next: SeenDirs = { root: cacheable(rootMtime), dates: new Map() };
    const knownByDate = new Map<string, TraceFileRow[]>();
    for (const row of this.repo.listFilesByAgent(projectId, agentId)) {
      const list = knownByDate.get(row.date) ?? [];
      list.push(row);
      knownByDate.set(row.date, list);
    }
    // The Sessions whose head was read already: one query, not one per file.
    const classified = new Set<string>();
    for (const row of this.repo.listSessionsByAgent(projectId, agentId)) {
      if (row.metaRead) classified.add(row.sessionId);
    }
    const newSessions = new Set<string>();
    // Rows this pass has written. A Session has one row per file number whatever the day, so a
    // copy in another day's directory takes it over, and what was `known` before is its no more.
    const written = new Set<string>();
    /** The index kept an older size of a known file: the next pass compares again. */
    let refused = false;
    for (const date of listDirs(dir)) {
      await pace.rest();
      const m = statNow(path.join(dir, date))?.mtimeMs ?? null;
      if (m === null) continue;
      next.dates.set(date, cacheable(m));
      // Unchanged dir already reflected in the gate cache: its rows are current. A fresh
      // mtime is never treated as unchanged (and was cached as a non-matching sentinel).
      if (!force && cached?.dates.get(date) === m) continue;
      const known = new Map(
        (knownByDate.get(date) ?? []).map((r) => [`${r.sessionId}\0${r.fileIndex}`, r]),
      );
      for (const file of listFiles(path.join(dir, date))) {
        await pace.rest();
        const parsed = parseTraceFileName(file);
        if (!parsed) continue;
        const { sessionId, index: fileIndex } = parsed;
        const fileKey = `${sessionId}\0${fileIndex}`;
        const size = statNow(path.join(dir, date, file))?.size;
        if (size === undefined) continue; // Vanished between readdir and stat: skip; a later pass settles it.
        const before = known.get(fileKey);
        if (written.has(fileKey) || before?.sizeBytes !== size) {
          const row = { projectId, agentId, sessionId, fileIndex, date, sizeBytes: size };
          // Readers find a known file without its new size. One the index lacks they would miss
          // without a word, so that refusal is an error.
          if (before === undefined) this.repo.upsertFile(row);
          else if (!tryIndexWrite(() => this.repo.upsertFile(row))) refused = true;
          written.add(fileKey);
        }
        known.delete(fileKey);
        if (!classified.has(sessionId) && this.repo.getSession(sessionId)?.metaRead !== true) {
          newSessions.add(sessionId);
        }
      }
      // Rows whose files vanished from this dir (external delete / rename).
      for (const row of known.values()) {
        this.repo.deleteFile(projectId, agentId, row.sessionId, row.fileIndex);
      }
    }
    // Whole date dirs deleted from disk.
    for (const [date, rows] of knownByDate) {
      if (next.dates.has(date)) continue;
      for (const row of rows)
        this.repo.deleteFile(projectId, agentId, row.sessionId, row.fileIndex);
    }
    // Registration-time classification: ONCE per newly seen Session (bounded head-read
    // of its earliest shard) — listings afterwards never touch file contents.
    for (const sessionId of newSessions) {
      await this.classifySession(projectId, agentId, sessionId);
    }
    if (refused) this.seen.delete(key);
    else this.seen.set(key, next);
  }

  /** Head-reads the Session's earliest indexed shard and stores its facts (origin/workspace/title/model ref). */
  private async classifySession(
    projectId: string,
    agentId: string,
    sessionId: string,
  ): Promise<void> {
    const files = this.repo.listFilesBySession(projectId, agentId, sessionId);
    const earliest = files[0];
    if (earliest === undefined) return;
    this.counters.headReads += 1;
    let records: AmspRecord[];
    try {
      records = await readTraceHead(traceFilePath(this.root, earliest));
    } catch {
      records = []; // Unreadable head: facts stay unknown (meta_read=0 → retried by a later reconcile pass).
    }
    const facts = factsFromRecords(this.root, projectId, agentId, sessionId, records);
    this.repo.upsertSession(facts);
    if (facts.metaRead) this.sources?.set(sessionId, facts.source);
  }

  /**
   * Write-time registration for the Trace import route: the caller has the file's
   * identity AND parsed records in hand, so the row and facts are stored synchronously
   * with zero additional IO.
   */
  registerImportedFile(args: {
    projectId: string;
    agentId: string;
    sessionId: string;
    fileIndex: number;
    date: string;
    sizeBytes: number;
    records: AmspRecord[];
  }): void {
    this.repo.upsertFile({
      projectId: args.projectId,
      agentId: args.agentId,
      sessionId: args.sessionId,
      fileIndex: args.fileIndex,
      date: args.date,
      sizeBytes: args.sizeBytes,
    });
    const facts = factsFromRecords(
      this.root,
      args.projectId,
      args.agentId,
      args.sessionId,
      args.records,
    );
    this.repo.upsertSession(facts);
    if (facts.metaRead) this.sources?.set(args.sessionId, facts.source);
    // The write moved the directory mtimes: drop the gate so the next reconcile re-syncs
    // (cheap — the import's own rows are already upserted; the pass just confirms).
    this.seen.delete(`${args.projectId}\0${args.agentId}`);
  }

  /** Write-time removal for Session deletion (files are being rm'ed by the caller). */
  removeSession(projectId: string, agentId: string, sessionId: string): void {
    this.repo.deleteBySession(sessionId);
    this.seen.delete(`${projectId}\0${agentId}`);
  }

  /** Agent deletion: its whole tree is going away with it. */
  removeAgent(projectId: string, agentId: string): void {
    this.repo.deleteByAgent(projectId, agentId);
    this.seen.delete(`${projectId}\0${agentId}`);
  }

  /** Keys currently cached in the reconcile gate (test observability alongside `counters`). */
  seenKeys(): string[] {
    return [...this.seen.keys()];
  }

  /** Project deletion. */
  removeProject(projectId: string): void {
    this.repo.deleteByProject(projectId);
    for (const key of this.seen.keys()) {
      if (key.startsWith(`${projectId}\0`)) this.seen.delete(key);
    }
  }
}
