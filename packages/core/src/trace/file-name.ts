/**
 * Trace shard filename grammar: `<sessionId>_<index>.jsonl`, where `index` is a positive safe
 * integer formatted to at least three digits (`001`..`999`, `1000`, `1001`, …).
 *
 * Kept in one module so the Writer and every reader (resumption, the SQLite Trace index, and
 * Agent archive unpack/import) agree on the exact set of filenames across the 999 -> 1000
 * boundary and reject non-canonical spellings (`_000.jsonl`, `_0001.jsonl`, or integers past
 * `Number.MAX_SAFE_INTEGER`).
 */

const TRACE_SHARD_FILE_RE = /^([^/\\\0]+)_(\d{3,})\.jsonl$/;

export interface ParsedTraceFileName {
  sessionId: string;
  index: number;
}

/** Formats a positive safe integer shard index (`1` -> `"001"`, `1000` -> `"1000"`). */
function formatTraceShardIndex(index: number): string {
  return String(index).padStart(3, "0");
}

/** Formats a Trace shard's filename (`<sessionId>_<index>.jsonl`). */
export function formatTraceFileName(sessionId: string, index: number): string {
  return `${sessionId}_${formatTraceShardIndex(index)}.jsonl`;
}

/**
 * Parses a canonical Trace shard filename, or returns `null` when the filename does not match
 * `<sessionId>_<index>.jsonl` with a positive safe integer `index` in canonical zero-padded form.
 */
export function parseTraceFileName(fileName: string): ParsedTraceFileName | null {
  const match = TRACE_SHARD_FILE_RE.exec(fileName);
  if (!match) return null;
  const sessionId = match[1]!;
  const digits = match[2]!;
  const index = Number(digits);
  if (!Number.isSafeInteger(index) || index < 1) return null;
  if (formatTraceShardIndex(index) !== digits) return null;
  return { sessionId, index };
}
