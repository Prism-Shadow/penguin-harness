/** Reconstructs the on-disk path of an indexed Trace shard from its folder context and row coordinates. */
import path from "node:path";
import { tracesDir } from "@prismshadow/penguin-core";
import type { TraceFileRow } from "@prismshadow/penguin-library-trace/repos/trace-index";

export function traceFilePath(root: string, projectId: string, row: TraceFileRow): string {
  const name = `${row.sessionId}_${String(row.fileIndex).padStart(3, "0")}.jsonl`;
  return path.join(tracesDir(root, projectId, row.agentId), row.date, name);
}
