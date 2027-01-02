/**
 * Test helpers for the trace package's unit tests: a temp directory root, an index-backed
 * TraceService wired over an in-memory DB — the same wiring the server's app assembles,
 * minus the HTTP app — and a direct Trace JSONL writer.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { TRACE_SCHEMA } from "../src/schema.js";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import type { PricingLookup } from "../src/cost.js";
import { TraceIndexRepo } from "../src/repos/trace-index.js";
import { TraceIndexService } from "../src/trace-index.js";
import { TraceService } from "../src/trace-service.js";
import type { TraceSessionIndex } from "../src/trace-service.js";

export { makeTempRoot, removeTempRoot, removeTempRoots } from "@prismshadow/penguin-testing/edges";
export { SessionSources };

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
  } = {},
): {
  db: ReturnType<typeof openDatabase>;
  traceIndex: TraceIndexService;
  service: TraceService;
  sources: SessionSources;
  /** Paths of every Trace shard the service read from disk (windowed-read IO assertions); reset freely between calls. */
  shardReads: string[];
  close: () => void;
} {
  const db = openDatabase(":memory:", [TRACE_SCHEMA]);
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
  return { db, traceIndex, service, sources, shardReads, close: () => db.close() };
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
