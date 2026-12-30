/**
 * Test helpers for the trace package's unit tests: a temp directory root, an index-backed
 * TraceService wired over an in-memory DB — the same wiring the server's app assembles,
 * minus the HTTP app — and a direct Trace JSONL writer.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { TRACE_SCHEMA } from "../src/schema.js";
import type { SessionOrigins } from "@prismshadow/penguin-library-session";
import type { PricingLookup } from "../src/cost.js";
import type { RecordedSource } from "../src/listing.js";
import { TraceIndexRepo } from "../src/repos/trace-index.js";
import { TraceIndexService } from "../src/trace-index.js";
import { TraceService } from "../src/trace-service.js";
import type { TraceSessionIndex } from "../src/trace-service.js";

/** The roots {@link makeTempRoot} handed out that nothing has removed yet. */
const tempRoots = new Set<string>();

/** A fresh directory under the OS temp directory. Remove it with {@link removeTempRoot} when the test is done. */
export async function makeTempRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-server-test-"));
  tempRoots.add(root);
  return root;
}

/**
 * Removes a root. maxRetries: Windows can report ENOTEMPTY/EBUSY while handles from the test's
 * own just-closed files (SQLite, trace writers) are still being released — Node's rm retries
 * these codes with a delay.
 */
export async function removeTempRoot(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  tempRoots.delete(root);
}

/** Removes every root still handed out; one that cannot be removed is left for the report. */
export async function removeTempRoots(): Promise<void> {
  await Promise.all([...tempRoots].map((root) => removeTempRoot(root).catch(() => {})));
}

/**
 * The suite's stand-in for the server's SessionSources registry: a Map-backed SessionOrigins
 * the test records a Session's source in (from its session_meta) before a listing read. The
 * trace-file index's head reads and the service both read through the one instance a harness
 * holds, exactly as they share the server's registry in the app.
 */
export class SessionSources implements SessionOrigins {
  private readonly map = new Map<string, RecordedSource>();

  /** Records a Session's source as read from session_meta (`null`: a head that records none). */
  set(sessionId: string, source: RecordedSource): void {
    this.map.set(sessionId, source);
  }

  /** What the Session's meta records; `undefined` when this registry has not seen it. */
  get(sessionId: string): RecordedSource | undefined {
    return this.map.get(sessionId);
  }

  /** Drops a deleted Session's entry (a stale entry is never matched again). */
  delete(sessionId: string): void {
    this.map.delete(sessionId);
  }
}

/**
 * Index-backed TraceService for pure service tests: an in-memory DB with the real schema and
 * a real reconciler over the temp root, both reading the one sources registry. `sessions` and
 * `lookupPricing` are optional the way the server's assembly is: a narrow test stubs only what
 * it reads — the sessions table's listing rows and the Project's pricing lookup — and without
 * pricing the analysis carries no cost at all.
 */
export function makeTraceHarness(
  root: string,
  opts: {
    sessions?: TraceSessionIndex;
    sources?: SessionSources;
    lookupPricing?: PricingLookup;
    /** A database that already is: an earlier harness's, as after a restart, or one a hot update has migrated. */
    db?: ReturnType<typeof openDatabase>;
  } = {},
): {
  db: ReturnType<typeof openDatabase>;
  traceIndex: TraceIndexService;
  service: TraceService;
  sources: SessionSources;
  /** Paths of every Trace shard the service read from disk (windowed-read IO assertions); reset freely between calls. */
  shardReads: string[];
  /** Has the database refuse every write, as it does on a full disk; false allows them again. */
  refuseIndexWrites: (refuse: boolean) => void;
  close: () => void;
} {
  const db = opts.db ?? openDatabase(":memory:", [TRACE_SCHEMA]);
  const sources = opts.sources ?? new SessionSources();
  const repo = wire(TraceIndexRepo, { db });
  const traceIndex = wire(TraceIndexService, { paths: { root }, repo, sources });
  const shardReads: string[] = [];
  const service = wire(TraceService, {
    paths: { root },
    index: traceIndex,
    store: repo,
    ...(opts.sessions !== undefined ? { sessions: opts.sessions } : {}),
    ...(opts.lookupPricing !== undefined ? { lookupPricing: opts.lookupPricing } : {}),
    sources,
    observeShardRead: (p: string) => shardReads.push(p),
  });
  const refuseIndexWrites = (refuse: boolean): void =>
    db.exec(`PRAGMA query_only = ${refuse ? "ON" : "OFF"}`);
  return {
    db,
    traceIndex,
    service,
    sources,
    shardReads,
    refuseIndexWrites,
    close: () => db.close(),
  };
}

/** Writes a Trace JSONL file directly (for building historical / discovery scenarios). */
export async function writeTraceFile(
  root: string,
  projectId: string,
  agentId: string,
  dateDir: string,
  sessionId: string,
  index: number,
  messages: AmspRecord[],
): Promise<string> {
  const dir = path.join(root, "projects", projectId, "agents", agentId, "traces", dateDir);
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${sessionId}_${String(index).padStart(3, "0")}.jsonl`);
  await fs.writeFile(file, messages.map((m) => JSON.stringify(m)).join("\n") + "\n", "utf8");
  return file;
}
