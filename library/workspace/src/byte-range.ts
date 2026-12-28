/**
 * A download's `Range` header against the file's size, as RFC 9110 §14 asks of a server that
 * serves a single range: `bytes=a-b`, `bytes=a-` and the suffix `bytes=-n` are honoured; a range
 * that starts past the end is unsatisfiable (416); anything else — several ranges, another unit,
 * a malformed one — is ignored and the whole file is sent, which the RFC allows and every client
 * handles. What a retry needs is the open-ended `bytes=<received>-`; the rest costs nothing.
 */

/** What the response should be. `start` and `end` are inclusive byte offsets. */
export type RangeAnswer =
  { kind: "whole" } | { kind: "partial"; start: number; end: number } | { kind: "unsatisfiable" };

const SINGLE_RANGE = /^bytes=(\d*)-(\d*)$/i;

/** A non-negative integer from a digit run; null for an empty run or one past safe integers. */
function offset(digits: string): number | null {
  if (digits === "") return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : null;
}

export function resolveRange(header: string | undefined, size: number): RangeAnswer {
  if (header === undefined) return { kind: "whole" };
  const match = SINGLE_RANGE.exec(header.trim());
  if (match === null) return { kind: "whole" };
  const first = offset(match[1]!);
  const last = offset(match[2]!);
  // A digit run too long to be an offset is not a range this server can read.
  if ((first === null && match[1] !== "") || (last === null && match[2] !== "")) {
    return { kind: "whole" };
  }
  if (first === null) {
    // Suffix: the last `last` bytes. A zero-length suffix, or any range of an empty file,
    // selects nothing.
    if (last === null) return { kind: "whole" };
    if (last === 0 || size === 0) return { kind: "unsatisfiable" };
    return { kind: "partial", start: Math.max(0, size - last), end: size - 1 };
  }
  if (last !== null && last < first) return { kind: "whole" };
  if (first >= size) return { kind: "unsatisfiable" };
  return {
    kind: "partial",
    start: first,
    end: last === null ? size - 1 : Math.min(last, size - 1),
  };
}
