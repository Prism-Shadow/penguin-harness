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
import {
  chmod,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
  type FileHandle,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import { isCompleteModelMessage, isEventMessage, isSessionMeta } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { formatLocalDate } from "../internal/dates.js";
import { formatTraceFileName, traceCopyFileName } from "./file-name.js";
import { RECORD_UNSAVED } from "../interfaces/record-unsaved.js";
import { unsavedReasonOf, type UnsavedTrace } from "./unsaved.js";

/** How often a writer whose files lack records tries to bring them in. */
const RETRY_MS = 3000;

/**
 * How long a file is left alone after its copy could not take its place: this many times as long as
 * the copy took, since one costs as much as the file is long, and never longer than the limit.
 */
const COPY_REST = 5;
const COPY_REST_LIMIT_MS = 15_000;

/** Room that bringing records in leaves on the disk, so that it does not cost the next records theirs. */
const SPARE_BYTES = 4 * 1024 * 1024;

/** Room that a write has to leave to hold place keepers too: on a disk fuller than that, their bytes are a later record's. */
const KEEPER_SPARE_BYTES = 64 * 1024;

const NEWLINE = 0x0a;

/** A record the disk refused: the file it is missing from, and its place there. */
interface MissingRecord {
  index: number;
  /** Byte offset the record belongs at, ahead of what was written later; null until the file could be looked at. */
  at: number | null;
  line: Buffer;
  /** The line that keeps its place while something is written behind it (`placeKeeper`). */
  keeper: Buffer;
  /** What the file has at `at` instead of the record: its keeper, or what an attempt left of either. */
  stand: Buffer | null;
  /** Whether `stand` counts as a record to a reader, so that the ones behind keep their ordinals once the record is in. */
  counted: boolean;
  /** The `session_meta` its file opens with: no other record goes into that file ahead of it. */
  opens: boolean;
}

/** How a file ends: its size, and whether the last line is torn (no newline), so that the next record starts a fresh one. */
interface Tail {
  size: number;
  torn: boolean;
}

/** What the Writers of one process share about the files they write. */
interface WriterTables {
  /** Each Session's last file operation, by folder and Session: bringing a record in replaces the file, which no other append may cross. */
  chains: Map<string, Promise<void>>;
  /** Writers whose files lack records, by folder and Session (see `settleTrace` and `forgetTraces`). */
  lacking: Map<string, Writer>;
}

/**
 * Where the process keeps them. A plugin that opens Agents carries a copy of core of its own, and
 * its Writers must be found by the host's `forgetTraces`. A change to the tables' shape that an
 * older copy cannot serve takes a new key.
 */
const TABLES_KEY = Symbol.for("@prismshadow/penguin-core#trace-writers.v1");

const { chains, lacking } = ((globalThis as { [TABLES_KEY]?: WriterTables })[TABLES_KEY] ??= {
  chains: new Map(),
  lacking: new Map(),
});

/**
 * Brings in what an earlier writer of this Session still holds in memory. False when the disk goes
 * on refusing it: the Trace lacks records then, and nobody may continue the Session from it.
 */
export async function settleTrace(tracesDir: string, sessionId: string): Promise<boolean> {
  return (await lacking.get(join(tracesDir, sessionId))?.saveUnsaved()) ?? true;
}

/**
 * Drops what writers still hold in memory of one Session, or of every Session of an Agent: its
 * files are being deleted, and a later attempt would bring one back.
 */
export async function forgetTraces(tracesDir: string, sessionId?: string): Promise<void> {
  const writers = [...lacking].filter(([key]) =>
    sessionId === undefined ? dirname(key) === join(tracesDir) : key === join(tracesDir, sessionId),
  );
  await Promise.all(writers.map(([, writer]) => writer.forget()));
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
 * skipped by the tolerant readers; the records after it stay readable). A record this instance
 * could only write in part is taken back out of the file, or healed the same way when even that
 * fails. A spurious heal costs one blank line, which every reader ignores.
 *
 * Concurrency: one live Session has exactly one Writer instance, but that instance receives
 * appends from **multiple async producers in the same process** — the engine's LLM stream
 * driver and each parallel tool execution write independently (#215). All mutating operations
 * (`write`, `rotate`) are therefore serialized through one promise chain per Session: each
 * record lands as one uninterrupted append, and a rotation cannot land in the middle of an
 * append. Cross-instance/file concurrency does not occur by design **within a single
 * server/CLI process**: a Session allows one active run at a time, child sessions write their
 * own files, and server-side Trace import only ever creates brand-new files (`wx`). Two
 * processes pointed at the same agent data directory are outside this contract (and outside
 * supported usage), though the single-write append keeps even that case tear-free on local
 * filesystems that make O_APPEND writes atomic.
 *
 * Error semantics: a record the disk does not take (no space, no permission, …) is not lost and
 * not an error to its caller. The writer holds it in memory with its place in the file, and goes
 * on: every later record is tried in its turn, so what fits is on disk at once. A line of its own
 * (`placeKeeper`, about a hundred bytes) keeps a missing record's place ahead of it, so that no
 * record's position in the file changes; only a nearly full disk goes without
 * (`KEEPER_SPARE_BYTES`), and there the later ones move up when the missing one comes in. Every
 * few seconds, and as it is closed, the writer brings the missing records in: at the end of the file when nothing was written after them, else
 * with a copy of the file that has them in their place and is renamed over it, so a reader sees
 * the file with the gap or without it, and never a record out of order. Both leave some room on
 * the disk (`SPARE_BYTES`), or wait.
 * One record goes first: the `session_meta` a file opens with. Without it nothing in the file can
 * be resumed, so it goes in itself, not its keeper, ahead of the next record, and as long as the
 * disk refuses it the records behind it are held too.
 * `unsaved()` says that records are missing, and why, and `onUnsavedChange` when that begins,
 * changes and ends; what is missing is gone with the process, or when the writer is closed. A
 * record that cannot be serialized rejects its caller and is not held. A **hung** append blocks
 * the Session's chain until it settles — deliberate head-of-line blocking, because ordering cannot
 * be preserved around an append whose outcome is still unknown.
 */
export class Writer {
  private readonly tracesDir: string;
  private readonly sessionId: string;
  private readonly dateDir: string;
  /** Current Trace index, starting at 1; incremented by `rotate()`. */
  private index = 1;
  /** Index whose file is prepared (date directory created, its end looked at); avoids redoing either per append. Unset by a refusal: the folder may be gone. */
  private preparedIndex = -1;
  /** The end of the prepared file. */
  private tail: Tail = { size: 0, torn: false };
  /** Records missing from their files, in order. Empty except while the disk refuses some. */
  private missing: MissingRecord[] = [];
  /** What `unsaved()` answers, but for the count; null while nothing waits after a failure. */
  private failing: Omit<UnsavedTrace, "records"> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private unsavedListener: ((filled: boolean) => void) | null = null;
  /** Why the last copy of a file could not take its place, until it is tried again. */
  private copyRefused: { until: number; err: unknown } | null = null;
  private closed = false;
  /** This Session in `chains` and `lacking`. */
  private readonly key: string;

  constructor(opts: WriterOptions) {
    this.tracesDir = opts.tracesDir;
    this.sessionId = opts.sessionId;
    this.dateDir = opts.dateDir ?? formatLocalDate(opts.date ?? new Date());
    this.index = opts.startIndex ?? 1;
    this.key = join(opts.tracesDir, opts.sessionId);
  }

  /** Absolute path of the current Trace file. */
  currentPath(): string {
    return this.pathOf(this.index);
  }

  private pathOf(index: number): string {
    return join(this.tracesDir, this.dateDir, formatTraceFileName(this.sessionId, index));
  }

  /**
   * Enqueues one mutating operation on the Session's chain: they run strictly in submission
   * order. The returned promise settles with that operation's own outcome (so a failure surfaces
   * to its caller), while the chain swallows the failure and proceeds with whatever was enqueued
   * next.
   */
  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const result = (chains.get(this.key) ?? Promise.resolve()).then(op);
    const done = result
      .then(
        () => undefined,
        () => undefined, // a failed operation must not wedge the chain
      )
      .then(() => {
        if (chains.get(this.key) === done) chains.delete(this.key);
      });
    chains.set(this.key, done);
    return result;
  }

  /**
   * Appends one message. Only written if it's a recordable message; streaming `partial_*` is
   * skipped. The first write to the current file `mkdir -p`s the date directory and probes a
   * pre-existing file for a crash-torn tail (see `probe`).
   *
   * The append is serialized on the Session's chain, so the record lands as one uninterrupted
   * JSONL line even when other writes (or a rotation) are submitted concurrently; the target
   * shard is resolved when the operation runs, so a write submitted after `rotate()` goes to
   * the new file. The returned promise resolves once this record is in the file, or held in
   * memory because the disk refused it (see the class docs, "Error semantics").
   */
  async write(msg: AmspRecord): Promise<void> {
    if (!isRecordable(msg)) return;
    return this.enqueue(async () => {
      const line = Buffer.from(`${JSON.stringify(msg)}\n`, "utf8");
      const record: MissingRecord = {
        index: this.index,
        at: null,
        line,
        keeper: placeKeeper(msg.timestamp),
        stand: null,
        counted: false,
        opens: isSessionMeta(msg),
      };
      try {
        await this.prepare();
        await this.writeOpening();
        await this.append(this.currentPath(), this.tail, record);
      } catch (err) {
        this.missing.push(record);
        this.preparedIndex = -1;
        this.refused(err);
      }
    });
  }

  /** Writes the `session_meta` the current file still lacks. Nothing in the file is behind it (see the class docs). */
  private async writeOpening(): Promise<void> {
    const opening = this.openingOf(this.index);
    if (opening === undefined) return;
    // An attempt can fail with all of it in the file already.
    const there = opening.counted && opening.at! + opening.stand!.length === this.tail.size;
    if (!there) {
      // A piece that an attempt left stays behind as a torn line, which every reader skips.
      opening.stand = null;
      opening.counted = false;
      await this.append(this.currentPath(), this.tail, opening);
    }
    this.missing = this.missing.filter((record) => record !== opening);
    for (const record of this.missing) {
      if (record.index === this.index) record.at = this.tail.size;
    }
    if (this.missing.length === 0) this.settled(true);
    else this.unsavedListener?.(true);
  }

  /** The `session_meta` that one of the files lacks. */
  private openingOf(index: number): MissingRecord | undefined {
    return this.missing.find((record) => record.index === index && record.opens);
  }

  /** The records the disk refused so far and why; null when every record is in its file. */
  unsaved(): UnsavedTrace | null {
    return this.failing === null ? null : { ...this.failing, records: this.missing.length };
  }

  /** The records the disk refused so far, oldest first. */
  held(): AmspRecord[] {
    return this.missing.map((record) => JSON.parse(record.line.toString("utf8")) as AmspRecord);
  }

  /** The current file's text with the records it lacks in their places. */
  async contents(): Promise<string> {
    return this.enqueue(async () => {
      const gaps = this.missing.filter((record) => record.index === this.index);
      const file = await readFile(this.currentPath()).catch((err: unknown) => {
        if (gaps.length === 0) throw err;
        return Buffer.alloc(0);
      });
      return withRecords(file, gaps, Infinity).file.toString("utf8");
    });
  }

  /**
   * Attaches the single listener for the moments `unsaved()` begins, changes its reason and ends,
   * and for those between when some of the missing records came in. `filled`: some did, so who
   * read a file before lacks them.
   */
  onUnsavedChange(listener: (filled: boolean) => void): void {
    this.unsavedListener = listener;
  }

  /** Tries to bring the missing records in now; true when none is missing any more. */
  async saveUnsaved(): Promise<boolean> {
    await this.enqueue(() => this.bringIn());
    return this.missing.length === 0;
  }

  /**
   * Ends the retries, after a last one: the Session is being let go, and a retry later on could
   * bring back the file of a Session deleted meanwhile. What is missing after it is lost, also
   * where the process lives on: a server update whose new version cannot take the running Sessions
   * over closes them all. True when nothing was left missing.
   */
  async close(): Promise<boolean> {
    this.closed = true;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const saved = await this.saveUnsaved();
    if (lacking.get(this.key) === this) lacking.delete(this.key);
    if (!saved) {
      process.stderr.write(
        `[trace] ${this.sessionId}: ended with ${this.missing.length} records not written\n`,
      );
    }
    return saved;
  }

  /** Drops the missing records (see `forgetTraces`). */
  async forget(): Promise<void> {
    await this.enqueue(async () => {
      this.missing = [];
      this.settled(false);
    });
  }

  /** No record is missing any more. */
  private settled(filled: boolean): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.failing = null;
    if (lacking.get(this.key) === this) lacking.delete(this.key);
    this.unsavedListener?.(filled);
  }

  /** Brings the missing records into their files, as far as the disk has room for them. Never throws. */
  private async bringIn(): Promise<void> {
    if (this.missing.length === 0) return;
    const before = this.missing.length;
    let refusal: unknown;
    for (const index of new Set(this.missing.map((record) => record.index))) {
      // One file that cannot be written says nothing about the next.
      refusal = (await this.bringInto(index).catch((err: unknown) => err)) ?? refusal;
    }
    const filled = this.missing.length < before;
    if (refusal !== undefined) return this.refused(refusal, filled);
    process.stderr.write(`[trace] ${this.sessionId}: saved again, ${before} records caught up\n`);
    this.settled(filled);
  }

  /** Brings one file's missing records in; answers why some are still missing, if any is. */
  private async bringInto(index: number): Promise<unknown> {
    const path = this.pathOf(index);
    const gaps = this.missing.filter((record) => record.index === index);
    const opening = this.openingOf(index);
    await mkdir(dirname(path), { recursive: true });
    // The last attempt of a Session that ends needs to leave nothing.
    let room = await this.room(dirname(path), this.closed ? 0 : SPARE_BYTES);
    const tail = await this.probe(path);
    const written = new Set<MissingRecord>();
    let refusal: unknown;
    try {
      // A file a compaction closed is only ever replaced: what is known about it counts on that.
      const grows = index === this.index || tail.size === 0;
      if (grows && (gaps[0]!.at ?? tail.size) >= tail.size) {
        this.preparedIndex = -1; // the next record looks at the file's new end
        for (const gap of gaps) {
          gap.at = tail.size;
          gap.stand = null;
          gap.counted = false;
          if (refusal !== undefined && refusal !== NO_ROOM) continue;
          if (refusal !== undefined && opening && !written.has(opening)) continue;
          if (gap.line.length > room) {
            refusal = NO_ROOM;
            continue;
          }
          try {
            const size = tail.size;
            await this.append(path, tail, gap);
            room -= tail.size - size;
            written.add(gap);
          } catch (err) {
            refusal = err;
          }
        }
        return refusal;
      }
      if (this.copyRefused && !this.closed && Date.now() < this.copyRefused.until)
        return this.copyRefused.err;
      // Without the opening none of the others goes in.
      if ((opening ? [opening] : gaps).every((gap) => gap.line.length > room - tail.size))
        return NO_ROOM;
      const old = await readFile(path);
      const next = withRecords(old, gaps, room - old.length);
      if (next.left.size === gaps.length) return NO_ROOM;
      const began = Date.now();
      try {
        await this.replace(path, next.file);
        this.copyRefused = null;
      } catch (err) {
        const rest = Math.min(COPY_REST * (Date.now() - began), COPY_REST_LIMIT_MS);
        this.copyRefused = { until: Date.now() + rest, err };
        return err;
      }
      if (index === this.index) this.preparedIndex = -1;
      for (const gap of gaps) {
        const at = next.left.get(gap);
        if (at === undefined) written.add(gap);
        else gap.at = at;
      }
      return next.left.size > 0 ? NO_ROOM : undefined;
    } finally {
      this.missing = this.missing.filter((record) => !written.has(record));
    }
  }

  /** Puts `content` in a file's place: a reader sees the one or the other. A file removed meanwhile stays removed. */
  private async replace(path: string, content: Buffer): Promise<void> {
    const copy = join(dirname(path), traceCopyFileName(this.sessionId));
    try {
      await writeFile(copy, content, { flush: true });
      await chmod(copy, (await stat(path)).mode & 0o777);
      await rename(copy, path);
    } catch (err) {
      await rm(copy, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  /** Bytes that may go on the disk while `spare` stay free; no limit where the file system names none. */
  private async room(dir: string, spare: number): Promise<number> {
    try {
      const { bavail, blocks, bsize } = await statfs(dir);
      if (blocks > 0) return bavail * bsize - spare;
    } catch {
      // Not every file system answers.
    }
    return Infinity;
  }

  /** The disk refused a record, or goes on refusing: says so once per reason, and arranges the next attempt. */
  private refused(err: unknown, filled = false): void {
    const reason = unsavedReasonOf(err);
    if (!this.closed) lacking.set(this.key, this);
    if (!this.closed && this.retryTimer === null) {
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.saveUnsaved();
      }, RETRY_MS);
      // Waiting for a disk must not keep a process alive that has nothing else to do.
      this.retryTimer.unref?.();
    }
    if (this.failing?.reason === reason) {
      if (filled) this.unsavedListener?.(true);
      return;
    }
    this.failing = { reason, since: this.failing?.since ?? new Date().toISOString() };
    process.stderr.write(
      `[trace] ${this.sessionId}: write failed, the record is held and tried again: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    this.unsavedListener?.(filled);
  }

  /** Makes the current file ready for the next record: its folder is there and its end is known. */
  private async prepare(): Promise<void> {
    if (this.preparedIndex === this.index) return;
    const path = this.currentPath();
    await mkdir(dirname(path), { recursive: true });
    this.tail = await this.probe(path);
    if (this.tail.size > 0) {
      // A crash can have left a copy that never took its file's place.
      await rm(join(dirname(path), traceCopyFileName(this.sessionId)), { force: true }).catch(
        () => undefined,
      );
    }
    // Whatever this file lacks belongs ahead of what is written from here on, also when the file
    // is another, shorter one by now.
    for (const record of this.missing) {
      if (record.index === this.index && (record.at ?? Infinity) > this.tail.size) {
        record.at = this.tail.size;
        record.stand = null;
        record.counted = false;
      }
    }
    this.preparedIndex = this.index;
  }

  /**
   * How a shard file ends. A pre-existing one (resumption continues the original file) whose last
   * byte is not `\n` carries a crash-torn tail, and the next append must not merge into that
   * line. A missing or empty file is simply fresh; any other error counts like an append failure
   * (and the file is looked at again with the next attempt, since the index stays unprepared).
   */
  private async probe(path: string): Promise<Tail> {
    let fh;
    try {
      fh = await open(path, "r");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return { size: 0, torn: false };
      throw err;
    }
    try {
      const { size } = await fh.stat();
      if (size === 0) return { size, torn: false };
      const { bytesRead, buffer } = await fh.read(Buffer.alloc(1), 0, 1, size - 1);
      return { size, torn: bytesRead !== 1 || buffer[0] !== NEWLINE };
    } finally {
      await fh.close();
    }
  }

  /**
   * Appends one record through a single `write(2)` on an O_APPEND handle (see the class docs
   * for why `appendFile`'s 512 KiB chunking is unacceptable here). The short-write loop is a
   * safety net only — one iteration is the norm. What a refusal left of the record in the file is
   * taken out again; when even that fails, the record remembers it, for `withRecords` to replace.
   *
   * Missing records that were last in the file until now go ahead of it as their keepers, in the
   * same write, where the disk has room to spare for them. A quota can refuse that all the same,
   * and then the record is tried without them (`keep` false).
   */
  private async append(
    path: string,
    tail: Tail,
    record: MissingRecord,
    keep = true,
  ): Promise<void> {
    record.at = tail.size;
    const own = this.missing.indexOf(record);
    let ahead = (own < 0 ? this.missing : this.missing.slice(0, own)).filter(
      (gap) =>
        keep &&
        gap.index === record.index &&
        !gap.counted &&
        gap.at! + (gap.stand?.length ?? 0) === tail.size,
    );
    if (ahead.length > 0) {
      const size = ahead.reduce((sum, gap) => sum + gap.keeper.length, record.line.length);
      if (size > (await this.room(dirname(path), KEEPER_SPARE_BYTES))) ahead = [];
    }
    const parts = [
      ...ahead.map((gap) => ({ gap, bytes: gap.keeper })),
      { gap: record, bytes: record.line },
    ];
    const start = tail.size + (tail.torn ? 1 : 0);
    const data = Buffer.concat([
      Buffer.from(tail.torn ? "\n" : ""),
      ...parts.map(({ bytes }) => bytes),
    ]);
    const fh = await open(path, "a");
    let written = 0;
    try {
      try {
        while (written < data.length) {
          const { bytesWritten } = await fh.write(data, written, data.length - written);
          if (bytesWritten <= 0) {
            // A zero-progress write (out-of-space filesystems can report this instead of
            // throwing): bail out rather than loop forever.
            throw Object.assign(
              new Error(`Trace append made no progress at byte ${written} of ${data.length}`),
              { code: "ENOSPC" },
            );
          }
          written += bytesWritten;
        }
      } catch (err) {
        if (written > 0 && (await takeBack(fh, tail.size, written))) written = 0;
        if (written > 0 || ahead.length === 0 || unsavedReasonOf(err) !== "disk_full") throw err;
        keep = false;
      }
    } finally {
      let at = start;
      for (const { gap, bytes } of parts) {
        const there = bytes.subarray(0, Math.max(0, tail.size + written - at));
        if (there.length > 0) {
          if (gap.stand !== null) {
            // What an earlier attempt left of it ends where this one began.
            gap.stand = Buffer.concat([gap.stand, Buffer.from("\n"), there]);
          } else {
            gap.at = at;
            gap.stand = there;
          }
          gap.counted = there.length >= bytes.length - 1; // whole, but for the newline
        }
        at += bytes.length;
      }
      await fh.close();
    }
    if (written === 0) return this.append(path, tail, record, false);
    tail.size += data.length;
    tail.torn = false;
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
   * Serialized on the Session's chain: appends submitted before the rotation land in the old
   * file, appends submitted after it land in the new one — a rotation can never split a record.
   * Docs: /docs/sessions-and-traces § "Trace design".
   */
  async rotate(): Promise<void> {
    return this.enqueue(async () => {
      // No bookkeeping of the file's end here: the first write to the new index looks at it anew,
      // so the previous shard's state cannot leak into the next file.
      this.index += 1;
    });
  }
}

/** What stops a record that would leave the disk without `SPARE_BYTES` (none was asked of the disk). */
const NO_ROOM = Object.assign(new Error("not enough space on the disk for the missing records"), {
  code: "ENOSPC",
});

/**
 * The line written in a missing record's place when another record goes behind it: a record of a
 * type that every reader passes over, so that the ordinals behind it are right already and the
 * record can take its line later.
 */
function placeKeeper(timestamp: string): Buffer {
  const keeper = { timestamp, type: "event_msg", payload: { type: RECORD_UNSAVED } };
  return Buffer.from(`${JSON.stringify(keeper)}\n`, "utf8");
}

/** Cuts the `written` bytes behind `size` off the file again; false when something else follows them, or the disk refuses. */
async function takeBack(fh: FileHandle, size: number, written: number): Promise<boolean> {
  try {
    if ((await fh.stat()).size !== size + written) return false;
    await fh.truncate(size);
    return true;
  } catch {
    return false;
  }
}

/**
 * `file` with the records that are missing from it in their places, as far as `room` bytes go.
 * `left` holds the others, each with its place in the result. A record goes in between two lines,
 * wherever its place points.
 */
function withRecords(
  file: Buffer,
  records: readonly MissingRecord[],
  room: number,
): { file: Buffer; left: Map<MissingRecord, number> } {
  const pieces: Buffer[] = [];
  const left = new Map<MissingRecord, number>();
  let from = 0;
  let size = 0;
  let torn = false;
  const add = (piece: Buffer): void => {
    if (piece.length === 0) return;
    pieces.push(piece);
    size += piece.length;
    torn = piece[piece.length - 1] !== NEWLINE;
  };
  for (const record of records) {
    const fits = record.line.length <= room;
    let at = Math.max(from, Math.min(record.at ?? file.length, file.length));
    let next = at;
    if (record.stand && file.subarray(at, at + record.stand.length).equals(record.stand)) {
      if (fits) next = at + record.stand.length;
    } else if (at > 0 && file[at - 1] !== NEWLINE) {
      const end = file.indexOf(NEWLINE, at);
      next = at = end < 0 ? file.length : end + 1;
    }
    add(file.subarray(from, at));
    from = next;
    if (!fits) {
      left.set(record, size);
      continue;
    }
    if (torn) add(Buffer.from("\n")); // only the file's last line can be
    add(record.line);
    room -= record.line.length;
  }
  add(file.subarray(from));
  return { file: Buffer.concat(pieces), left };
}

/** Parses a Trace file line by line (ignoring blank lines), for testing and later reads. */
export async function readTrace(path: string): Promise<AmspRecord[]> {
  const content = await readFile(path, "utf8");
  return content
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as AmspRecord);
}
