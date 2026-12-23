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
 * like the row itself. None may outlive what it was made from, so three things are checked before
 * one is used:
 *
 * - The file. The marks are kept with its stamp (`fileStamp`), and an unchanged stamp is an
 *   unchanged file. Under another stamp the file was appended to, or cut, replaced, restored or
 *   edited: every mark holds a checksum of the bytes since the mark before, so these are read
 *   again (not parsed), and the marks from the first difference on are dropped. A read checks the
 *   bytes it passes the same way: a file replaced under it is read again (`MarksOutdated`).
 * - The Session's files before this one, whose numbers these go on from (`start`). Other numbers
 *   there void all marks here.
 * - The Trace files of the subagents counted since the mark before (`children`), by their stamps.
 */
import { createHash, randomUUID } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { crc32 } from "node:zlib";
import { CACHE_VERSION } from "./message-window.js";
import type { ScanState, ToolRun } from "./message-window.js";
import { cacheable } from "@prismshadow/penguin-library-session/mtime-gate";

/** How far marks lie apart: a segment costs a few milliseconds to parse. */
export const SEGMENT_BYTES = 256 * 1024;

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
  /** CRC-32 of the bytes from the mark before (or the file's start) to here. */
  sum: number;
  /** The files of each subagent (and of those below it) counted since the mark before. */
  children: Array<[sessionId: string, files: string]>;
}

/** The bytes before a mark are not the ones it was made behind. */
export class MarksOutdated extends Error {}

/** What a cached record about a file was made from. */
export interface MadeFrom {
  /** What the files before this one leave to its first record. */
  start: ScanState;
  /** The file itself (`fileStamp`). */
  stamp: string;
}

const digest = (text: string): string => createHash("sha1").update(text).digest("base64url");

/**
 * Tells one state of a file from any other without reading it: its identity, size and times. A
 * write from anywhere changes them, one that puts the old modification time back included. Times
 * are coarse, so a file written just now gets a stamp that is never seen again (mtime-gate.ts).
 */
export function fileStamp(path: string): string {
  const stat = statSync(path, { bigint: true, throwIfNoEntry: false });
  if (stat === undefined) return "";
  const { ino, size, mtimeNs, ctimeNs } = stat;
  const written = Number(stat.mtimeMs > stat.ctimeMs ? stat.mtimeMs : stat.ctimeMs);
  return cacheable(written) === written ? `${ino}.${size}.${mtimeNs}.${ctimeNs}` : randomUUID();
}

interface CachedRecord {
  v: number;
  /** Digest of `MadeFrom.start`. */
  start: string;
  stamp: string;
}

const headerOf = ({ start, stamp }: MadeFrom): CachedRecord => ({
  v: CACHE_VERSION,
  start: digest(JSON.stringify(start)),
  stamp,
});

/** A cached record made behind these files; null when it is absent, unreadable or made from others. */
function recordOf<T extends CachedRecord>(raw: string | null, from: MadeFrom): T | null {
  if (raw === null) return null;
  try {
    const record = JSON.parse(raw) as T;
    const { v, start } = headerOf(from);
    return record.v === v && record.start === start ? record : null;
  } catch {
    return null;
  }
}

/**
 * A mark as it is kept. In a Task of thousands of steps every mark carries the runs of all its
 * tools so far; those the mark before begins with, too, are only counted (`runs`).
 */
type KeptMark = TraceMark & { runs: number };

const withRuns = <T extends TraceMark>(mark: T, toolIntervals: ToolRun[]): T => ({
  ...mark,
  state: { ...mark.state, task: { ...mark.state.task, toolIntervals } },
});

/** The marks of a file as they are kept. */
export function serializeMarks(from: MadeFrom, marks: readonly TraceMark[]): string {
  let before: ToolRun[] = [];
  const kept = marks.map((mark): KeptMark => {
    const all = mark.state.task.toolIntervals;
    const differs = all.findIndex(([start, end], i) => {
      const run = before[i];
      return run === undefined || run[0] !== start || run[1] !== end;
    });
    const runs = differs < 0 ? all.length : differs;
    before = all;
    return withRuns({ ...mark, runs }, all.slice(runs));
  });
  return JSON.stringify({ ...headerOf(from), marks: kept });
}

/** The marks kept for a file, in file order, and whether it still is the file they were made in. */
export function deserializeMarks(
  raw: string | null,
  from: MadeFrom,
): { marks: TraceMark[]; sameFile: boolean } {
  const record = recordOf<CachedRecord & { marks: KeptMark[] }>(raw, from);
  let all: ToolRun[] = [];
  const marks = (record?.marks ?? []).map(({ runs, ...mark }): TraceMark => {
    all = [...all.slice(0, runs), ...mark.state.task.toolIntervals];
    return withRuns(mark, all);
  });
  return { marks, sameFile: record?.stamp === from.stamp };
}

/** What a file leaves to the next one, as it is kept for a file that a later one follows (trace_files.page_stats). */
export function serializePrefix(from: MadeFrom, state: ScanState): string {
  return JSON.stringify({ ...headerOf(from), state });
}

/** Null unless the record was made from exactly this file behind these. */
export function deserializePrefix(raw: string | null, from: MadeFrom): ScanState | null {
  const record = recordOf<CachedRecord & { state: ScanState }>(raw, from);
  return record?.stamp === from.stamp ? record.state : null;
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

/** Mark by mark, whether the bytes it closes are the ones it was made behind. */
export function* marksHold(path: string, marks: readonly TraceMark[]): Generator<boolean> {
  const fd = openSync(path, "r");
  try {
    let from = 0;
    for (const { at, sum } of marks) {
      yield crc32(bytesOf(fd, from, at)) === sum;
      from = at;
    }
  } finally {
    closeSync(fd);
  }
}

/** The bytes from `from` to a mark, which must be the ones it was made behind. */
function bytesTo(fd: number, from: number, mark: TraceMark): Buffer {
  const bytes = bytesOf(fd, from, mark.at);
  if (crc32(bytes) !== mark.sum) throw new MarksOutdated();
  return bytes;
}

/** The text between two marks, or from the file's start (no `from`) to a mark. */
export function readBetween(path: string, from: TraceMark | undefined, to: TraceMark): string {
  const fd = openSync(path, "r");
  try {
    return bytesTo(fd, from?.at ?? 0, to).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/**
 * The text from the last of `marks` (or the file's start) to the file's end, cut into segments of
 * whole lines. Each start but the first is a place for a mark, with the checksum of the segment
 * before it. The last segment takes what is left, a line without its newline included.
 */
export function* readOnward(
  path: string,
  marks: readonly TraceMark[],
  segmentBytes: number,
): Generator<{ at: number; bytes: number; sum: number; text: string }> {
  const fd = openSync(path, "r");
  try {
    const last = marks.at(-1);
    if (last !== undefined) bytesTo(fd, marks.at(-2)?.at ?? 0, last);
    let at = last?.at ?? 0;
    let sum = 0;
    for (let ended = false; !ended;) {
      const { size } = fstatSync(fd);
      let buf: Buffer;
      let end: number;
      let span = segmentBytes;
      do {
        buf = bytesOf(fd, at, Math.min(size, at + span));
        ended = at + buf.length >= size;
        end = ended ? buf.length : buf.lastIndexOf(NEWLINE) + 1;
        span *= 2;
      } while (end === 0 && !ended);
      yield { at, bytes: end, sum, text: buf.toString("utf8", 0, end) };
      sum = ended ? 0 : crc32(buf.subarray(0, end));
      at += end;
    }
  } finally {
    closeSync(fd);
  }
}
