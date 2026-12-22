/**
 * Marks in a Trace file: places a history read can start from without the file's beginning.
 *
 * What a window shows depends on what lies before it only through the numbers it is seeded with
 * (turns, tokens, elapsed time), the context's model and the ordinal its records are counted
 * from. A mark holds exactly these for one place in the file. A read of the newest rounds parses
 * the file from its last mark on and walks back mark by mark until it has what it needs, so its
 * cost follows what it shows and not how long the conversation is.
 *
 * Marks lie `SEGMENT_BYTES` apart, always behind a line's end. A read that goes past the last one
 * leaves new ones; they are kept with the file's index row (trace_files.marks), a derived cache
 * like the row itself. A Trace file only grows, so a mark stays true for good, with three checks:
 *
 * - `guard` is a digest of the bytes in front of the mark. A file replaced or shortened from
 *   outside fails it (`MarksOutdated`), and its marks are made again.
 * - `children` names the Trace files of the subagents counted since the mark before, with their
 *   sizes: a subagent that wrote more since then voids the marks behind its pointer.
 * - The numbers go on from those of the Session's files before this one. The marks are kept with
 *   a digest of these, and count for nothing once they differ.
 */
import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { CACHE_VERSION } from "./message-window.js";
import type { ScanState } from "./message-window.js";

/** How far marks lie apart: a segment costs a few milliseconds to parse. */
export const SEGMENT_BYTES = 256 * 1024;

const GUARD_BYTES = 256;
const NEWLINE = 0x0a;

/** What the records before a place in a Trace file leave to a read that starts there. */
export interface TraceCarry {
  /** The ordinal of the next record. */
  ordinal: number;
  state: ScanState;
  /** What the file's `session_meta` says, once one was read. */
  head: { sessionId: string; provider: string; modelId: string; agentState: string } | null;
  /** The model the last completed switch in this file went to. */
  model: { provider: string; model_id: string } | null;
}

export interface TraceMark extends TraceCarry {
  /** Byte offset in the file, just behind a newline. */
  at: number;
  guard: string;
  /** The files of each subagent (and of those below it) counted since the mark before. */
  children: Array<[sessionId: string, files: string]>;
}

/** The bytes in front of a mark are not the ones it was made behind. */
export class MarksOutdated extends Error {}

const digest = (bytes: string | Buffer): string =>
  createHash("sha1").update(bytes).digest("base64url");

/** Marks as they are kept, with what the file's first record goes on from. */
export function serializeMarks(start: ScanState, marks: readonly TraceMark[]): string {
  return JSON.stringify({ v: CACHE_VERSION, start: digest(JSON.stringify(start)), marks });
}

/**
 * The marks kept for a file that goes on from `start`, in file order; none when the record is
 * absent, unreadable, of another version, or made behind another start.
 */
export function deserializeMarks(raw: string | null, start: ScanState): TraceMark[] {
  if (raw === null) return [];
  try {
    const record = JSON.parse(raw) as { v?: unknown; start?: unknown; marks?: unknown };
    if (record.v !== CACHE_VERSION || !Array.isArray(record.marks)) return [];
    if (record.start !== digest(JSON.stringify(start))) return [];
    return record.marks as TraceMark[];
  } catch {
    return [];
  }
}

/** Bytes [from, to) of an open file; fewer where the file ends earlier. */
function bytesOf(fd: number, from: number, to: number): Buffer {
  const buf = Buffer.allocUnsafe(Math.max(0, to - from));
  let filled = 0;
  while (filled < buf.length) {
    const n = readSync(fd, buf, filled, buf.length - filled, from + filled);
    if (n === 0) break;
    filled += n;
  }
  return buf.subarray(0, filled);
}

function guardAt(fd: number, at: number): string {
  return digest(bytesOf(fd, Math.max(0, at - GUARD_BYTES), at));
}

function check(fd: number, mark: Pick<TraceMark, "at" | "guard"> | undefined): void {
  if (mark !== undefined && guardAt(fd, mark.at) !== mark.guard) throw new MarksOutdated();
}

/** The text between two marks, or from the file's start (no `from`) to a mark. */
export function readBetween(path: string, from: TraceMark | undefined, to: TraceMark): string {
  const fd = openSync(path, "r");
  try {
    check(fd, from);
    check(fd, to);
    return bytesOf(fd, from?.at ?? 0, to.at).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/**
 * The text from a mark (or the file's start) to the file's end, cut into segments of whole lines.
 * Each start but the first is a place for a mark. The last segment takes what is left, a line
 * without its newline included.
 */
export function* readOnward(
  path: string,
  from: TraceMark | undefined,
  segmentBytes: number,
): Generator<{ at: number; bytes: number; guard: string; text: string }> {
  const fd = openSync(path, "r");
  try {
    check(fd, from);
    let at = from?.at ?? 0;
    for (let last = false; !last;) {
      const { size } = fstatSync(fd);
      let buf: Buffer;
      let end: number;
      let span = segmentBytes;
      do {
        buf = bytesOf(fd, at, Math.min(size, at + span));
        last = at + buf.length >= size;
        end = last ? buf.length : buf.lastIndexOf(NEWLINE) + 1;
        span *= 2;
      } while (end === 0 && !last);
      yield { at, bytes: end, guard: guardAt(fd, at), text: buf.toString("utf8", 0, end) };
      at += end;
    }
  } finally {
    closeSync(fd);
  }
}
