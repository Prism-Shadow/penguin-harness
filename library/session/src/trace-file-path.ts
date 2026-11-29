/**
 * Absolute path of an indexed Trace shard. The rows never store paths (the data root may
 * move), so the trace index and the session service reconstruct the shard's location from the
 * row's identity: the Trace tree's date directory, then the shard file's
 * `<sessionId>_<index>.jsonl` name from core's `formatTraceFileName`, the grammar the trace index
 * parses back with `parseTraceFileName`. Lives with the session domain (the session service's single-session GET
 * names a Session's latest shard); the trace package re-exports it unchanged.
 */
import path from "node:path";
import { formatTraceFileName, tracesDir } from "@prismshadow/penguin-core";
import type { TraceFileRow } from "@prismshadow/penguin-library-trace/repos/trace-index";

export function traceFilePath(root: string, row: TraceFileRow): string {
  const name = formatTraceFileName(row.sessionId, row.fileIndex);
  return path.join(tracesDir(root, row.projectId, row.agentId), row.date, name);
}
