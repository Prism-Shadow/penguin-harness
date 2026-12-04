/**
 * Trace shard filename grammar: `<sessionId>_<index>.jsonl`, where `index` is a positive safe
 * integer formatted to at least three digits (`001`..`999`, `1000`, `1001`, …).
 *
 * Kept in one module so the Writer and every reader (resumption, the SQLite Trace index, and
 * Agent archive unpack/import) agree on the exact set of filenames across the 999 -> 1000
 * boundary and reject non-canonical spellings (`_000.jsonl`, `_0001.jsonl`, or integers past
 * `Number.MAX_SAFE_INTEGER`).
 */

const TRACE_SESSION_NAME_RE = /^[^/\\\0\r\n\u2028\u2029]+$/;
const TRACE_SHARD_FILE_RE = /^([^/\\\0\r\n\u2028\u2029]+)_(\d{3,})\.jsonl$/;
const POSITIVE_TRACE_INDEX_RE = /^[1-9]\d{0,15}$/;

export interface ParsedTraceFileName {
  sessionId: string;
  index: number;
}

/** Parses a canonical unpadded positive safe integer shard index (`"1"`..`"9007199254740991"`). */
export function parsePositiveTraceIndex(raw: string): number | null {
  if (!POSITIVE_TRACE_INDEX_RE.test(raw)) return null;
  const index = Number(raw);
  return Number.isSafeInteger(index) ? index : null;
}

/** Formats a positive safe integer shard index (`1` -> `"001"`, `1000` -> `"1000"`). */
function formatTraceShardIndex(index: number): string {
  return String(index).padStart(3, "0");
}

/** Formats a Trace shard's filename (`<sessionId>_<index>.jsonl`). */
export function formatTraceFileName(sessionId: string, index: number): string {
  if (!TRACE_SESSION_NAME_RE.test(sessionId)) {
    throw new RangeError(
      "Trace sessionId must be a non-empty basename without path or line separators.",
    );
  }
  if (!Number.isSafeInteger(index) || index < 1) {
    throw new RangeError(`Trace shard index must be a positive safe integer (got ${index}).`);
  }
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
