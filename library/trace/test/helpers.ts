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
import { TraceIndexRepo } from "../src/repos/trace-index.js";
import { TraceIndexService } from "../src/trace-index.js";
import { TraceService } from "../src/trace-service.js";

/** A fresh directory under the OS temp directory; the test removes it when it is done. */
export async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-server-test-"));
}

/**
 * Index-backed TraceService for pure service tests: an in-memory DB with the real schema
 * and a real reconciler over the temp root.
 */
export function makeTraceHarness(root: string): {
  service: TraceService;
  /** Paths of every Trace shard the service read from disk (windowed-read IO assertions); reset freely between calls. */
  shardReads: string[];
  close: () => void;
} {
  const db = openDatabase(":memory:");
  const repo = wire(TraceIndexRepo, { db });
  const traceIndex = wire(TraceIndexService, { paths: { root }, repo });
  const shardReads: string[] = [];
  const service = wire(TraceService, {
    paths: { root },
    index: traceIndex,
    store: repo,
    observeShardRead: (p: string) => shardReads.push(p),
  });
  return { service, shardReads, close: () => db.close() };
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
