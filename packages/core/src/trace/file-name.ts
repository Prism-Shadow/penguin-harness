/**
 * The Trace shard filename: `<sessionId>_<index>.jsonl`, the index zero-padded to three digits
 * and simply wider past 999 (`001` … `999`, `1000`, …). The Writer names its shards with it and
 * every reader parses them back with it, so writing and reading agree across the 999 → 1000
 * boundary.
 */

const TRACE_FILE_RE = /^(.+)_(\d{3,})\.jsonl$/;

export interface ParsedTraceFileName {
  sessionId: string;
  index: number;
}

/** The filename of a Session's shard `index`. */
export function formatTraceFileName(sessionId: string, index: number): string {
  return `${sessionId}_${String(index).padStart(3, "0")}.jsonl`;
}

/**
 * The name of the copy that takes a shard's place when a record goes into its middle (Writer).
 * One per Session and no shard to any reader: a copy that a crash left is found by it.
 */
export function traceCopyFileName(sessionId: string): string {
  return `.${sessionId}.jsonl.tmp`;
}

/**
 * The Session and shard index a filename names; null for any other name, and for a spelling
 * the Writer never produces (`_0001.jsonl`). A Session id may itself contain `_` and digits:
 * the index is the last `_<digits>` before `.jsonl`.
 */
export function parseTraceFileName(fileName: string): ParsedTraceFileName | null {
  const match = TRACE_FILE_RE.exec(fileName);
  if (!match) return null;
  const sessionId = match[1]!;
  const index = Number(match[2]);
  return formatTraceFileName(sessionId, index) === fileName ? { sessionId, index } : null;
}
