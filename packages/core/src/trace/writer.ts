/**
 * Trace writer — append-only JSON Lines.
 *
 * Docs: packages/docs/content/sessions-and-traces.{zh,en}.md (site path
 * /docs/sessions-and-traces) documents the file layout and recording rules.
 *
 * Design points:
 *   - Every observable action is appended to Trace; historical events are never modified in place
 *     (append-only).
 *   - One Trace file corresponds to one complete model context; when the context is compacted
 *     and a new segment is produced, `rotate()` starts a new, separately numbered file.
 *   - Only "recordable" messages are written: `session_meta`, complete `model_msg`, and all
 *     `event_msg`; streaming `partial_*` messages are skipped (the producer appends the
 *     corresponding complete message once the segment ends); nested child-session messages are
 *     never written (their spawn location is recorded via the `subagent` pointer event written by
 *     context_engine).
 *   - Path convention: `<tracesDir>/<yyyy-mm-dd>/<sessionId>_<index>.jsonl` (`001`..`999`, `1000`, …).
 */
import { mkdir, open, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { isCompleteModelMessage, isEventMessage, isSessionMeta } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { formatLocalDate } from "../internal/dates.js";
import { formatTraceFileName } from "./file-name.js";
import { unsavedReasonOf, type UnsavedTrace } from "./unsaved.js";

/** How long a writer that holds unwritten records waits before it tries again on its own. */
const RETRY_MS = 3000;

/** A record on its way to a file: the shard it belongs to, and how much of its line is there. */
interface HeldRecord {
  index: number;
  line: Buffer;
  written: number;
}

export interface WriterOptions {
  /** Trace root directory, typically `<agent>/traces`. */
  tracesDir: string;
  /** Current Session id, written into the file name. */
  sessionId: string;
  /** The time used to derive the date subdirectory; defaults to `new Date()`. */
  date?: Date;
  /**
   * Directly specifies the date subdirectory name (used when Session resumption continues
   * writing to the original file: the Trace file follows the context, not the date); takes
   * priority over `date`.
   */
  dateDir?: string;
  /** Starting Trace index (used when Session resumption continues the original index); defaults to 1. */
  startIndex?: number;
}

/**
 * Determines whether an AmspRecord should be written to Trace (skips streaming partial_* and nested child-session messages).
 *
 * Child-session messages are never written to this Trace: the child Session has its own complete
 * Trace, and recording it again would distort this Trace's statistics. The spawn location is
 * recorded via the `subagent` pointer event (recording only the child Session id) that
 * context_engine writes at the spawn site; when the session is reopened, the server uses this to
 * re-attach the child session to its corresponding run_subagent tool card.
 * Docs: /docs/sessions-and-traces § "Trace design".
 */
function isRecordable(msg: AmspRecord): boolean {
  if (msg.origin && msg.origin.length > 0) return false;
  return isCompleteModelMessage(msg) || isEventMessage(msg) || isSessionMeta(msg);
}

/**
 * append-only JSONL Trace writer.
 *
 * Every append opens the file with O_APPEND, issues **one** `write(2)` for the whole record,
 * and closes the handle — no cached handle, no seeking, so existing content can never be
 * overwritten. `fs.appendFile` is deliberately NOT used: it splits payloads larger than
 * 512 KiB into multiple underlying writes (Node's internal `kWriteFileMaxChunkSize`), so a
 * process death between chunks leaves exactly the first 524288 bytes of a big record (a huge
 * tool_call's arguments, a base64 image Data URL) on disk — and every record appended after
 * it glues onto that torn line, turning one crash into an unparseable line that swallows
 * later records too. A single-write append can only be cut short by the OS itself (power
 * loss), which the tail-heal below and the readers' torn-tail tolerance (parseTraceLines) are
 * built for.
 *
 * Tail healing: before the first append this instance makes to a **pre-existing** shard file
 * (Session resumption continues the original file), the last byte is probed — a file not
 * ending in `\n` carries a crash-torn tail, and the next record is prefixed with `\n` so it
 * starts on a fresh line instead of merging into the torn one (the torn line itself is
 * skipped by the tolerant readers; the records after it stay readable). A spurious heal costs
 * one blank line, which every reader ignores.
 *
 * Concurrency: one live Session has exactly one Writer instance, but that instance receives
 * appends from **multiple async producers in the same process** — the engine's LLM stream
 * driver and each parallel tool execution write independently (#215). All mutating operations
 * (`write`, `rotate`) are therefore serialized through one per-instance promise chain: each
 * record lands as one uninterrupted append, and a rotation cannot land in the middle of an
 * append. Cross-instance/file concurrency does not occur by design **within a single
 * server/CLI process**: a Session allows one active run at a time, child sessions write their
 * own files, and server-side Trace import only ever creates brand-new files (`wx`). Two
 * processes pointed at the same agent data directory are outside this contract (and outside
 * supported usage), though the single-write append keeps even that case tear-free on local
 * filesystems that make O_APPEND writes atomic.
 *
 * Error semantics: a record the disk does not take (no space, no permission, …) is not lost and
 * not an error to its caller. The writer holds it, and everything after it, in memory, and tries
 * again in order: with the next write, and every few seconds on its own. A record that was cut
 * short continues where it stopped, so its line ends up whole. `unsaved()` says that records are
 * waiting, and why, and `onUnsavedChange` when that begins, changes and ends; they are gone only
 * with the process. A record that cannot be serialized rejects its caller and is not held. A
 * **hung** append blocks this instance's chain until it settles — deliberate head-of-line
 * blocking, because ordering cannot be preserved around an append whose outcome is still unknown.
 */
export class Writer {
  private readonly tracesDir: string;
  private readonly sessionId: string;
  private readonly dateDir: string;
  /** Current Trace index, starting at 1; incremented by `rotate()`. */
  private index = 1;
  /** Index whose file is prepared (date directory created, pre-existing tail probed); avoids redoing either per append. */
  private preparedIndex = -1;
  /** True while the prepared shard ends mid-record, by the tail probe; the next record then starts on a fresh line. */
  private tornTail = false;
  /** Records not wholly in their file yet, in order. Empty except while the disk refuses them. */
  private readonly held: HeldRecord[] = [];
  /** What `unsaved()` answers, but for the count; null while nothing waits after a failure. */
  private failing: Omit<UnsavedTrace, "records"> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private unsavedListener: (() => void) | null = null;
  private closed = false;
  /** Serialization chain: mutating operations run strictly in submission order (see class docs). */
  private chain: Promise<void> = Promise.resolve();

  constructor(opts: WriterOptions) {
    this.tracesDir = opts.tracesDir;
    this.sessionId = opts.sessionId;
    this.dateDir = opts.dateDir ?? formatLocalDate(opts.date ?? new Date());
    this.index = opts.startIndex ?? 1;
  }

  /** Absolute path of the current Trace file. */
  currentPath(): string {
    return this.pathOf(this.index);
  }

  private pathOf(index: number): string {
    return join(this.tracesDir, this.dateDir, formatTraceFileName(this.sessionId, index));
  }

  /**
   * Enqueues one mutating operation on the serialization chain. The returned promise settles
   * with that operation's own outcome (so a failure surfaces to its caller), while the chain
   * swallows the failure and proceeds with whatever was enqueued next.
   */
  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const result = this.chain.then(op);
    this.chain = result.then(
      () => undefined,
      () => undefined, // a failed operation must not wedge the chain
    );
    return result;
  }

  /**
   * Appends one message. Only written if it's a recordable message; streaming `partial_*` is
   * skipped. The first write to the current file `mkdir -p`s the date directory and probes a
   * pre-existing file for a crash-torn tail (see `probeTornTail`).
   *
   * The append is serialized on the instance chain, so the record lands as one uninterrupted
   * JSONL line even when other writes (or a rotation) are submitted concurrently; the target
   * shard is resolved when the operation runs, so a write submitted after `rotate()` goes to
   * the new file. The returned promise resolves once this record is in the file, or held in
   * memory because the disk refused it (see the class docs, "Error semantics").
   */
  async write(msg: AmspRecord): Promise<void> {
    if (!isRecordable(msg)) return;
    return this.enqueue(async () => {
      const line = Buffer.from(`${JSON.stringify(msg)}\n`, "utf8");
      this.held.push({ index: this.index, line, written: 0 });
      await this.writeHeld();
    });
  }

  /** What waits in memory because the disk refused it; null when every record is in its file. */
  unsaved(): UnsavedTrace | null {
    return this.failing === null ? null : { ...this.failing, records: this.held.length };
  }

  /** The records of the current file that are not wholly in it: who reads the file adds them. */
  waiting(): AmspRecord[] {
    return this.held
      .filter((record) => record.index === this.index)
      .map((record) => JSON.parse(record.line.toString("utf8")) as AmspRecord);
  }

  /** Attaches the single listener for the moments `unsaved()` begins, changes its reason and ends. */
  onUnsavedChange(listener: () => void): void {
    this.unsavedListener = listener;
  }

  /** Tries the waiting records now; true when none is left. */
  async saveUnsaved(): Promise<boolean> {
    await this.enqueue(() => this.writeHeld());
    return this.held.length === 0;
  }

  /**
   * Ends the retries, after a last one: the Session is being let go, and a retry later on could
   * bring back the file of a Session deleted meanwhile. True when nothing was left waiting.
   */
  async close(): Promise<boolean> {
    this.closed = true;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const saved = await this.saveUnsaved();
    if (!saved) {
      process.stderr.write(
        `[trace] ${this.sessionId}: ended with ${this.held.length} records not written\n`,
      );
    }
    return saved;
  }

  /** Writes what is held, in order, until it is empty or the disk refuses one. Never throws. */
  private async writeHeld(): Promise<void> {
    const recovered = this.held.length;
    try {
      while (this.held.length > 0) {
        await this.appendHeld(this.held[0]!);
        this.held.shift();
      }
    } catch (err) {
      this.refused(err);
      return;
    }
    if (this.failing === null) return;
    this.failing = null;
    process.stderr.write(
      `[trace] ${this.sessionId}: saved again, ${recovered} records caught up\n`,
    );
    this.unsavedListener?.();
  }

  /** The disk took no more: says so once per reason, and arranges the next attempt. */
  private refused(err: unknown): void {
    const reason = unsavedReasonOf(err);
    if (!this.closed && this.retryTimer === null) {
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.saveUnsaved();
      }, RETRY_MS);
      // Waiting for a disk must not keep a process alive that has nothing else to do.
      this.retryTimer.unref?.();
    }
    if (this.failing?.reason === reason) return;
    this.failing = { reason, since: this.failing?.since ?? new Date().toISOString() };
    process.stderr.write(
      `[trace] ${this.sessionId}: write failed, records are held and tried again: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    this.unsavedListener?.();
  }

  /** Brings one held record into its shard, whose directory and tail are prepared first. */
  private async appendHeld(record: HeldRecord): Promise<void> {
    const path = this.pathOf(record.index);
    if (this.preparedIndex !== record.index) {
      await mkdir(dirname(path), { recursive: true });
      this.tornTail = await this.probeTornTail(path);
      this.preparedIndex = record.index;
    }
    if (this.tornTail && record.written === 0) {
      record.line = Buffer.concat([Buffer.from("\n"), record.line]);
      this.tornTail = false; // from here on the fresh line is part of the record
    }
    await this.appendRecord(path, record);
  }

  /**
   * Whether a pre-existing shard file ends mid-record (resumption continues the original
   * file): a non-empty file whose last byte is not `\n` carries a crash-torn tail, and the
   * next append must not merge into that line. A missing or empty file is simply fresh; any
   * other probe error counts like an append failure (and is probed again with the next attempt,
   * since the index stays unprepared).
   */
  private async probeTornTail(path: string): Promise<boolean> {
    let fh;
    try {
      fh = await open(path, "r");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw err;
    }
    try {
      const { size } = await fh.stat();
      if (size === 0) return false;
      const { bytesRead, buffer } = await fh.read(Buffer.alloc(1), 0, 1, size - 1);
      return bytesRead !== 1 || buffer[0] !== 0x0a;
    } finally {
      await fh.close();
    }
  }

  /**
   * Appends one record through a single `write(2)` on an O_APPEND handle (see the class docs
   * for why `appendFile`'s 512 KiB chunking is unacceptable here). The short-write loop is a
   * safety net only — one iteration is the norm; a disk that fills up mid-record leaves the
   * record with the bytes it has written, and the next attempt goes on from there.
   */
  private async appendRecord(path: string, record: HeldRecord): Promise<void> {
    const { line } = record;
    const fh = await open(path, "a");
    try {
      while (record.written < line.length) {
        const { bytesWritten } = await fh.write(line, record.written, line.length - record.written);
        if (bytesWritten <= 0) {
          // A zero-progress write (out-of-space filesystems can report this instead of
          // throwing): bail out rather than loop forever.
          throw Object.assign(
            new Error(`Trace append made no progress at byte ${record.written} of ${line.length}`),
            { code: "ENOSPC" },
          );
        }
        record.written += bytesWritten;
      }
    } finally {
      await fh.close();
    }
  }

  /** Writes multiple messages in sequence. */
  async writeAll(msgs: AmspRecord[]): Promise<void> {
    for (const msg of msgs) {
      await this.write(msg);
    }
  }

  /**
   * Starts a new Trace file: increments the index, so the next `write` goes to the new file.
   * Used to split into a separate file when the context is compacted and a new context segment is produced.
   * Serialized on the instance chain: appends submitted before the rotation land in the old
   * file, appends submitted after it land in the new one — a rotation can never split a record.
   * Docs: /docs/sessions-and-traces § "Trace design".
   */
  async rotate(): Promise<void> {
    return this.enqueue(async () => {
      // No torn-tail bookkeeping here: the first write to the new index re-probes and
      // reassigns the flag, so the previous shard's state cannot leak into the next file.
      this.index += 1;
    });
  }
}

/** Parses a Trace file line by line (ignoring blank lines), for testing and later reads. */
export async function readTrace(path: string): Promise<AmspRecord[]> {
  const content = await readFile(path, "utf8");
  return content
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as AmspRecord);
}
