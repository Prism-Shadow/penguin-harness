/**
 * The hub's copy of its machines' Trace lines (spec 05, "Remote Session history: the machine
 * cuts, this server caches"): what a machine has sent is kept, so a conversation opened again
 * asks the machine only for what is new, and a Trace file the machine has rotated is never asked
 * for twice.
 *
 * LAYOUT. `<root>/<machine>/<session>/<NNN>.jsonl` is a byte-exact copy of that machine's Trace
 * file: each line is written at its own offset, and the bytes between the runs held (holes) are
 * never read. `<machine>` and `<session>` are hashes of the ids, so no id — mixed case on a
 * case-blind disk, a Windows device name — can collide or misname a directory; the ids
 * themselves ride in the files. Beside each copy, `<NNN>.jsonl.json` says which runs are real —
 * each from a line start to just after a `\n`, with the ordinal of its first record and its
 * record count — and the identity and size of the machine's file they were copied from. A
 * Session's directory also keeps `group.json`, the descendant Sessions its windows read, so a
 * Session and its subagents are offered to the machine and evicted together. `<root>/VERSION`
 * names the format; any other version wipes the directory, which is only ever a cache.
 *
 * COMMIT RULE. Bytes are written only into holes, never over committed bytes, and only whole
 * lines; the data is synced to disk before the sidecar is replaced (tmp + rename), so a crash
 * leaves at most bytes no run vouches for, which no read returns. A data file that is gone when a
 * commit comes takes every run it held with it. A line that arrives in parts is held in memory
 * until its last part (socket/line-frames.ts) and offered to the machine as a partial when the
 * stream is reopened; a restart loses it, and that one line is sent again.
 *
 * READS NEVER GUESS. Bytes are answered only when every one of them is committed — a run whose
 * line starts read as NUL is a hole, whatever its sidecar says — and records only by the count
 * the caller expects; anything else is null, and the caller asks the machine.
 *
 * BOUNDS. A Session's copy is kept for `retainMs` (a week) from its last read — a window, a
 * body, the Trace panel or an image, whether the machine was asked or the copy answered alone —
 * and is then deleted, never one an open job holds; a machine directory that leaves empty goes
 * too. The read time is kept in memory and written into the Session's sidecars (`lastReadAt`) at
 * most once an hour, which a day-granular rule can afford, so a restart counts from the read and
 * never from the restart. The check runs when the cache opens and then whenever the sync asks
 * (history-sync.ts: as a generation starts, after a stream ends, about once a day). Each copy
 * also counts its highest offset held, not the bytes in it: a copy of a file's tail is not sparse
 * on every disk (NTFS fills the extent). Past `capBytes`, when a stream ends, the least recently
 * read Sessions go first — never one an open job holds — until the cache is back under 80 % of
 * the cap. Expiry, eviction and a machine's removal take each file's own turn, so a commit in
 * flight finishes or is refused, never written into a directory being removed.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import type {
  HistoryFileFact,
  HistoryFileKey,
  HistoryHave,
  HistoryLinesFrame,
  HistoryPartFrame,
} from "./contract.js";
import {
  HAVE_MAX_CHARS,
  anchorOf,
  hiAnchorRange,
  loAnchorRange,
  parseHistoryFileKey,
  sameHistoryFile,
} from "@prismshadow/penguin-library-trace/history-wire";
import type { HistoryWindow } from "@prismshadow/penguin-library-trace/history-stream";
import type { OfflineReader } from "./offline-history.js";
import { LineCommitter, frameBytes } from "@prismshadow/penguin-library-http/socket-line-frames";

/** The on-disk format; a directory written by another one is wiped when the cache opens. */
export const TRACE_CACHE_FORMAT = 2;
/** How many bytes of copies the cache keeps across machines (plan D1). */
export const TRACE_CACHE_CAP_BYTES = 1024 ** 3;
/** How long a Session's copy is kept since it was last read (spec 05). */
export const TRACE_CACHE_RETAIN_MS = 7 * 24 * 60 * 60 * 1000;
/** A Session's read time reaches its sidecars at most this often: the retention counts days. */
const READ_WRITE_EVERY_MS = 60 * 60 * 1000;
/** Eviction stops once the cache is back under this share of its cap. */
const EVICT_TO = 0.8;
/** How long a removal keeps trying past a file another handle still holds (Windows). */
const RM_DEADLINE_MS = 5_000;
/** A display window may exceed a normal page budget by one indivisible Task. */
const OFFLINE_WINDOW_MAX_BYTES = 8 * 1024 * 1024;
const OFFLINE_WINDOW_NAME = /^window-[0-9a-f]{32}\.json$/;
const NEWLINE = 0x0a;
/** How much of a run one read of the record index takes at a time. */
const SCAN_CHUNK = 1024 * 1024;
/** What a `have` may take of the machine's ceiling, leaving room for the rest of the query. */
export const HAVE_BUDGET_CHARS = HAVE_MAX_CHARS - 2048;
const NOTHING_HELD: ReadonlySet<string> = new Set();

/** The directory name of an id: a hash, so no id can collide with another or misname a path. */
export const dirNameOf = (id: string): string =>
  createHash("sha256").update(id, "utf8").digest("hex").slice(0, 32);

/** A run of committed bytes: `[start, end)`, from record `ordinal`, holding `records`. */
interface Run {
  start: number;
  end: number;
  ordinal: number;
  records: number;
}

/** What `<NNN>.jsonl.json` holds. */
interface Sidecar {
  version: number;
  machineId: string;
  k: HistoryFileKey;
  /** The machine file's identity as it reported it (`HistoryFileFact.ino`/`dev`, decimal). */
  ino: string | null;
  dev?: string;
  birthtimeMs: number;
  /** The machine's file size as last told; a copy with one run [0, size) is whole. */
  size: number;
  /** The machine's record count for the file as last told (absent in a sidecar written before). */
  records?: number;
  final: boolean;
  runs: Run[];
  lastReadAt: number;
}

interface FileState {
  machineId: string;
  sessionId: string;
  index: number;
  sidecar: Sidecar;
  dataPath: string;
  sidecarPath: string;
  committer: LineCommitter;
  /** Every record's line in the copy, sorted by offset; built on first read, extended by commits. */
  lines: { starts: number[]; ends: number[] } | null;
  /** Removed (evicted, dropped): a write still queued for it does nothing. */
  dead: boolean;
}

/** Whether `bytes` holds one Trace record by the tolerant reader's rule (trace-line-index.ts). */
function isRecordLine(bytes: Buffer): boolean {
  const text = bytes.toString("utf8").trim();
  if (text === "") return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** The lines of `bytes` (which end with `\n`) as offsets within it, and whether each is a record. */
function splitLines(bytes: Buffer): Array<{ start: number; end: number; record: boolean }> {
  const out: Array<{ start: number; end: number; record: boolean }> = [];
  let start = 0;
  while (start < bytes.length) {
    const nl = bytes.indexOf(NEWLINE, start);
    const end = nl < 0 ? bytes.length : nl + 1;
    out.push({ start, end, record: isRecordLine(bytes.subarray(start, end)) });
    start = end;
  }
  return out;
}

/** The parts of `[from, to)` no run covers, in order. */
function holesIn(runs: readonly Run[], from: number, to: number): Array<[number, number]> {
  const holes: Array<[number, number]> = [];
  let at = from;
  for (const run of runs) {
    if (run.end <= at) continue;
    if (run.start >= to) break;
    if (run.start > at) holes.push([at, run.start]);
    at = Math.max(at, run.end);
    if (at >= to) break;
  }
  if (at < to) holes.push([at, to]);
  return holes;
}

/** What a copy counts toward the cap: its highest offset held (see the module header). */
const extentOf = (runs: readonly Run[]): number =>
  runs.reduce((max, run) => Math.max(max, run.end), 0);

/** The first index of `sorted` whose value is at least `value`. */
function lowerBound(sorted: readonly number[], value: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException)?.code;
const isMissing = (err: unknown): boolean => codeOf(err) === "ENOENT";

/**
 * Removes a path, trying again while another handle still holds a file in it (Windows answers
 * EBUSY or EPERM until it is let go), up to a deadline.
 */
async function rmEventually(target: string): Promise<void> {
  const deadline = Date.now() + RM_DEADLINE_MS;
  for (;;) {
    try {
      await fs.rm(target, { recursive: true, force: true });
      return;
    } catch (err) {
      const code = codeOf(err);
      const busy = code === "EBUSY" || code === "EPERM" || code === "ENOTEMPTY";
      if (!busy || Date.now() > deadline) throw err;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

export interface TraceCacheOptions {
  /** Bytes of copies kept across machines. */
  capBytes?: number;
  /** How long a Session's copy is kept since its last read (TRACE_CACHE_RETAIN_MS). */
  retainMs?: number;
  clock?: Clock;
  /** Test observability: every byte range read from a copy, as [start, end). */
  observeRead?: (start: number, end: number) => void;
  /** The most characters a group's `have` may take (HAVE_BUDGET_CHARS; a test sets a small one). */
  haveBudgetChars?: number;
}

/** One record read back from the copy: the record, and where its line lies. */
export interface CachedRecord {
  record: AmspRecord;
  offset: number;
  end: number;
}

/** What a `have` names: the whole group (a window, the fill) or one file (a body, the Trace panel). */
export interface HaveRequest {
  /** Only this file's entry. */
  only?: HistoryFileKey;
  /** The most characters the encoded entries may take. */
  budget?: number;
}

export class TraceCache {
  readonly #root: string;
  readonly #capBytes: number;
  readonly #retainMs: number;
  readonly #clock: Clock;
  readonly #observeRead: ((start: number, end: number) => void) | undefined;
  readonly #haveBudget: number;
  /** Loaded files, by `<machineId>\0<k>`. */
  readonly #files = new Map<string, FileState>();
  /**
   * What each Session directory counts toward the cap, when it was read, and the latest read
   * time its sidecars hold, by `<machineId>\0<sessionId>`.
   */
  readonly #dirs = new Map<
    string,
    { machineId: string; sessionId: string; bytes: number; lastReadAt: number; writtenAt: number }
  >();
  /** One write at a time per file. */
  readonly #chains = new Map<string, Promise<unknown>>();
  #opened: Promise<void> | null = null;

  constructor(root: string, options: TraceCacheOptions = {}) {
    this.#root = root;
    this.#capBytes = options.capBytes ?? TRACE_CACHE_CAP_BYTES;
    this.#retainMs = options.retainMs ?? TRACE_CACHE_RETAIN_MS;
    this.#clock = options.clock ?? systemClock;
    this.#observeRead = options.observeRead;
    this.#haveBudget = options.haveBudgetChars ?? HAVE_BUDGET_CHARS;
  }

  /**
   * The directory, checked and counted on first use (a server that reads no remote history
   * writes nothing). An open that failed is tried again on the next use, never remembered.
   */
  get #ready(): Promise<void> {
    this.#opened ??= this.#open().catch((err: unknown) => {
      this.#opened = null;
      throw err;
    });
    return this.#opened;
  }

  #sessionDir(machineId: string, sessionId: string): string {
    return path.join(this.#root, dirNameOf(machineId), dirNameOf(sessionId));
  }

  async #open(): Promise<void> {
    const versionPath = path.join(this.#root, "VERSION");
    let version: string | null = null;
    try {
      version = (await fs.readFile(versionPath, "utf8")).trim();
    } catch (err) {
      if (!isMissing(err)) throw err;
    }
    if (version !== String(TRACE_CACHE_FORMAT)) {
      await rmEventually(this.#root);
      await fs.mkdir(this.#root, { recursive: true });
      await fs.writeFile(versionPath, `${TRACE_CACHE_FORMAT}\n`);
      return;
    }
    for (const machineDir of await this.#list(this.#root)) {
      if (machineDir === "VERSION") continue;
      for (const sessionDir of await this.#list(path.join(this.#root, machineDir))) {
        const dir = path.join(this.#root, machineDir, sessionDir);
        const names = await this.#list(dir);
        for (const name of names) {
          if (!name.endsWith(".jsonl.json")) continue;
          const sidecar = await this.#readSidecar(path.join(dir, name));
          const file = sidecar === null ? null : parseHistoryFileKey(sidecar.k);
          if (sidecar === null || file === null) continue;
          // Read when its sidecars last said so, never "now": a restart is no read.
          const readAt = sidecar.lastReadAt;
          const usage = this.#usage(sidecar.machineId, file.sessionId, readAt);
          usage.bytes += extentOf(sidecar.runs);
          usage.lastReadAt = Math.max(usage.lastReadAt, readAt);
          usage.writtenAt = Math.max(usage.writtenAt, readAt);
        }
        if (names.some((name) => OFFLINE_WINDOW_NAME.test(name))) {
          // The group identifies this directory even when the opened transcript was empty.
          const group = await fs
            .readFile(path.join(dir, "group.json"), "utf8")
            .then(JSON.parse)
            .catch(() => null);
          if (
            typeof group?.machineId !== "string" ||
            typeof group?.sessionId !== "string" ||
            dirNameOf(group.machineId) !== machineDir ||
            dirNameOf(group.sessionId) !== sessionDir
          )
            continue;
          for (const name of names.filter((file) => OFFLINE_WINDOW_NAME.test(file))) {
            const stat = await fs.stat(path.join(dir, name)).catch(() => null);
            if (stat !== null) {
              const usage = this.#usage(group.machineId, group.sessionId, stat.mtimeMs);
              usage.bytes += stat.size;
              usage.lastReadAt = Math.max(usage.lastReadAt, stat.mtimeMs);
            }
          }
        }
      }
    }
    // What a past run left unread for the retention goes before any use: nothing has run on
    // the cache yet, so no job holds anything. A copy that cannot be removed now is tried again
    // by the next pass, and the cache opens all the same.
    await this.#expire(() => NOTHING_HELD).catch(() => undefined);
  }

  async #list(dir: string): Promise<string[]> {
    try {
      return await fs.readdir(dir);
    } catch (err) {
      // Nothing there, or a file where a directory was looked for (`VERSION` beside the machines).
      const code = codeOf(err);
      if (code === "ENOENT" || code === "ENOTDIR") return [];
      throw err;
    }
  }

  async #readSidecar(file: string): Promise<Sidecar | null> {
    try {
      const value = JSON.parse(await fs.readFile(file, "utf8")) as Sidecar;
      return value.version === TRACE_CACHE_FORMAT &&
        Array.isArray(value.runs) &&
        typeof value.machineId === "string"
        ? value
        : null;
    } catch {
      return null;
    }
  }

  /** A Session directory's count, made on first mention as read at `readAt` (now, unless its sidecars say when). */
  #usage(
    machineId: string,
    sessionId: string,
    readAt = this.#clock.now().getTime(),
  ): { bytes: number; lastReadAt: number; writtenAt: number } {
    const key = `${machineId}\0${sessionId}`;
    let usage = this.#dirs.get(key);
    if (usage === undefined) {
      usage = { machineId, sessionId, bytes: 0, lastReadAt: readAt, writtenAt: readAt };
      this.#dirs.set(key, usage);
    }
    return usage;
  }

  /** One cached file's state, loaded from its sidecar on first use; null when there is none (or `k` names none). */
  async #state(machineId: string, k: HistoryFileKey, create: boolean): Promise<FileState | null> {
    await this.#ready;
    const id = `${machineId}\0${k}`;
    const loaded = this.#files.get(id);
    if (loaded !== undefined) return loaded;
    const parsed = parseHistoryFileKey(k);
    if (parsed === null || machineId === "") return null;
    const dataPath = path.join(
      this.#sessionDir(machineId, parsed.sessionId),
      `${String(parsed.fileIndex).padStart(3, "0")}.jsonl`,
    );
    const sidecarPath = `${dataPath}.json`;
    let sidecar = await this.#readSidecar(sidecarPath);
    if (sidecar !== null && (sidecar.k !== k || sidecar.machineId !== machineId)) sidecar = null;
    if (sidecar === null) {
      if (!create) return null;
      sidecar = {
        version: TRACE_CACHE_FORMAT,
        machineId,
        k,
        ino: null,
        birthtimeMs: 0,
        size: 0,
        final: false,
        runs: [],
        lastReadAt: this.#clock.now().getTime(),
      };
    }
    // Another caller may have loaded it while this one read the sidecar: one state per file.
    const raced = this.#files.get(id);
    if (raced !== undefined) return raced;
    const state: FileState = {
      machineId,
      sessionId: parsed.sessionId,
      index: parsed.fileIndex,
      sidecar,
      dataPath,
      sidecarPath,
      committer: new LineCommitter(),
      lines: null,
      dead: false,
    };
    this.#files.set(id, state);
    return state;
  }

  /** Runs `work` after every earlier one on the same file. */
  #serial<T>(state: FileState, work: () => Promise<T>): Promise<T> {
    return this.#onChain(`${state.machineId}\0${state.sidecar.k}`, work);
  }

  #onChain<T>(id: string, work: () => Promise<T>): Promise<T> {
    const run = (this.#chains.get(id) ?? Promise.resolve()).catch(() => undefined).then(work);
    this.#chains.set(id, run);
    void run.then(
      () => this.#settled(id, run),
      () => this.#settled(id, run),
    );
    return run;
  }

  #settled(id: string, run: Promise<unknown>): void {
    if (this.#chains.get(id) === run) this.#chains.delete(id);
  }

  async #writeSidecar(state: FileState): Promise<void> {
    if (state.dead) return;
    await fs.mkdir(path.dirname(state.sidecarPath), { recursive: true });
    const tmp = `${state.sidecarPath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state.sidecar));
    await fs.rename(tmp, state.sidecarPath);
  }

  /** Replaces a file's runs, keeping the directory's count of its extent in step. */
  #setRuns(state: FileState, runs: Run[]): void {
    const usage = this.#usage(state.machineId, state.sessionId);
    usage.bytes += extentOf(runs) - extentOf(state.sidecar.runs);
    state.sidecar.runs = runs;
  }

  /** Forgets every byte of a file — its data, its runs, a held partial; its identity stays. */
  async #clear(state: FileState): Promise<void> {
    this.#setRuns(state, []);
    state.committer = new LineCommitter();
    state.lines = null;
    await rmEventually(state.dataPath);
  }

  /**
   * Brings one Session group's copies in line with what the machine says its files are now
   * (the `window` event's `files`): a file the machine reset, or whose identity changed, starts
   * over; a cached file of the group the machine no longer lists is dropped; the group's
   * Sessions are remembered for the next `have`.
   */
  async reconcile(
    machineId: string,
    sessionId: string,
    facts: readonly HistoryFileFact[],
    /**
     * Whether `facts` lists the Session's whole tree (a window or a fill stream's). A body
     * stream lists only its own file: its facts check that file, and the files it does not name
     * are not gone — nothing is dropped, and the group stays as the last whole list made it.
     */
    { whole = true }: { whole?: boolean } = {},
  ): Promise<void> {
    await this.#ready;
    const changed = new Set<string>();
    const listed = new Set(facts.map((fact) => fact.k));
    for (const state of whole ? await this.#groupFiles(machineId, sessionId) : []) {
      if (listed.has(state.sidecar.k)) continue;
      changed.add(state.sessionId);
      await this.#serial(state, async () => {
        await this.#clear(state);
        state.dead = true;
        await rmEventually(state.sidecarPath);
        this.#files.delete(`${machineId}\0${state.sidecar.k}`);
      });
    }
    const sessions = new Set<string>();
    for (const fact of facts) {
      const state = await this.#state(machineId, fact.k, true);
      if (state === null) continue;
      sessions.add(state.sessionId);
      await this.#serial(state, async () => {
        if (state.dead) return;
        const sidecar = state.sidecar;
        // One rule at both ends (history-wire.ts): the inode, and the birth time only where both
        // know one; the device is kept, never compared. The anchors check the content.
        const moved =
          sidecar.ino === null ||
          !sameHistoryFile(
            { ino: sidecar.ino, birthtimeMs: sidecar.birthtimeMs },
            { ino: String(fact.ino), birthtimeMs: fact.birthtimeMs },
          );
        if (fact.reset === true || moved || fact.size < sidecar.size) {
          if (sidecar.ino !== null) changed.add(state.sessionId);
          await this.#clear(state);
        }
        sidecar.ino = String(fact.ino);
        if (fact.dev !== undefined) sidecar.dev = fact.dev;
        else delete sidecar.dev;
        sidecar.birthtimeMs = fact.birthtimeMs;
        sidecar.size = fact.size;
        sidecar.records = fact.records;
        sidecar.final = fact.final;
        // A stream names the file: the Session is being read, and this write keeps the time.
        sidecar.lastReadAt = this.#clock.now().getTime();
        await this.#writeSidecar(state);
        const usage = this.#usage(machineId, state.sessionId);
        usage.writtenAt = Math.max(usage.writtenAt, sidecar.lastReadAt);
      });
    }
    if (changed.size > 0) await this.#discardAffected(machineId, changed);
    if (!whole) return;
    sessions.delete(sessionId);
    const groupPath = path.join(this.#sessionDir(machineId, sessionId), "group.json");
    await fs.mkdir(path.dirname(groupPath), { recursive: true });
    await fs.writeFile(
      `${groupPath}.tmp`,
      JSON.stringify({ machineId, sessionId, sessions: [...sessions] }),
    );
    await fs.rename(`${groupPath}.tmp`, groupPath);
  }

  /** A Session and the descendants its last window read. */
  async groupSessions(machineId: string, sessionId: string): Promise<string[]> {
    await this.#ready;
    let listed: unknown = null;
    try {
      const group = JSON.parse(
        await fs.readFile(path.join(this.#sessionDir(machineId, sessionId), "group.json"), "utf8"),
      ) as { machineId?: unknown; sessionId?: unknown; sessions?: unknown };
      if (group.machineId === machineId && group.sessionId === sessionId) listed = group.sessions;
    } catch {
      // No window read yet: the group is the Session alone.
    }
    const descendants = Array.isArray(listed)
      ? listed.filter((id): id is string => typeof id === "string" && id !== "")
      : [];
    return [sessionId, ...descendants.filter((id) => id !== sessionId)];
  }

  async #groupFiles(machineId: string, sessionId: string): Promise<FileState[]> {
    const out: FileState[] = [];
    for (const member of await this.groupSessions(machineId, sessionId)) {
      out.push(...(await this.#sessionFiles(machineId, member)));
    }
    return out;
  }

  /** One Session's own files the copy holds, each loaded from its sidecar on first use. */
  async #sessionFiles(machineId: string, sessionId: string): Promise<FileState[]> {
    const out: FileState[] = [];
    const dir = this.#sessionDir(machineId, sessionId);
    for (const name of (await this.#list(dir)).sort()) {
      if (!name.endsWith(".jsonl.json")) continue;
      const sidecar = await this.#readSidecar(path.join(dir, name));
      if (sidecar === null || sidecar.machineId !== machineId) continue;
      const state = await this.#state(machineId, sidecar.k, false);
      if (state !== null && !state.dead) out.push(state);
    }
    return out;
  }

  /**
   * What the hub holds, as the machine's `have` takes it: per file its runs, with the anchors the
   * machine checks them by, and a line held in part. A body or the Trace panel's one file names
   * only that file (`only`); a window or a fill names the group under `budget` — the Session's own
   * files newest first, then the descendants' largest first — and a file left out is simply sent
   * again (what is committed is skipped), never reset.
   */
  async have(
    machineId: string,
    sessionId: string,
    request: HaveRequest = {},
  ): Promise<HistoryHave[]> {
    let states: FileState[];
    if (request.only !== undefined) {
      const state = await this.#state(machineId, request.only, false);
      states = state === null || state.dead ? [] : [state];
    } else {
      states = (await this.#groupFiles(machineId, sessionId)).sort((a, b) => {
        const own = Number(b.sessionId === sessionId) - Number(a.sessionId === sessionId);
        if (own !== 0) return own;
        if (a.sessionId === sessionId) return b.index - a.index;
        return extentOf(b.sidecar.runs) - extentOf(a.sidecar.runs);
      });
    }
    const budget = request.budget ?? this.#haveBudget;
    const out: HistoryHave[] = [];
    // The encoded size of the JSON array so far: `[`, `]`, the entries and their commas, base64url.
    let jsonBytes = 2;
    for (const state of states) {
      const entry = await this.#serial(state, () => this.#haveOf(state));
      if (entry === null) continue;
      const more = Buffer.byteLength(JSON.stringify(entry), "utf8") + (out.length > 0 ? 1 : 0);
      if (Math.ceil(((jsonBytes + more) * 4) / 3) > budget) continue;
      jsonBytes += more;
      out.push(entry);
    }
    return out;
  }

  /**
   * One file's entry: every run, each with the anchors of its own edges, and the line held in
   * part — offered even before any whole line of the file is held, so a cut inside a file's
   * first line resumes from where it stopped.
   */
  async #haveOf(state: FileState): Promise<HistoryHave | null> {
    if (state.dead || state.sidecar.ino === null) return null;
    const ranges: NonNullable<HistoryHave["ranges"]> = [];
    for (const run of state.sidecar.runs) {
      const lo = await this.#read(state, ...loAnchorRange(run.start, run.end));
      const hi = await this.#read(state, ...hiAnchorRange(run.start, run.end));
      if (lo === null || hi === null) continue;
      ranges.push({
        lo: run.start,
        loOrd: run.ordinal,
        hi: run.end,
        loAnchor: anchorOf(lo),
        hiAnchor: anchorOf(hi),
      });
    }
    const partial = state.committer.partial();
    if (ranges.length === 0 && partial === null) return null;
    return {
      k: state.sidecar.k,
      ino: state.sidecar.ino,
      ...(state.sidecar.dev !== undefined ? { dev: state.sidecar.dev } : {}),
      birthtimeMs: state.sidecar.birthtimeMs,
      ranges,
      ...(partial !== null
        ? {
            partial: {
              off: partial.off,
              len: partial.bytes.length,
              anchor: anchorOf(partial.bytes),
            },
          }
        : {}),
    };
  }

  async #read(state: FileState, from: number, to: number): Promise<Buffer | null> {
    if (to <= from) return Buffer.alloc(0);
    let handle: FileHandle;
    try {
      handle = await fs.open(state.dataPath, "r");
    } catch (err) {
      if (isMissing(err)) return null;
      throw err;
    }
    try {
      const buf = Buffer.alloc(to - from);
      const { bytesRead } = await handle.read(buf, 0, buf.length, from);
      this.#observeRead?.(from, to);
      return bytesRead === buf.length ? buf : null;
    } finally {
      await handle.close();
    }
  }

  /**
   * Takes one `lines` or `part` frame of a file the window listed: the whole lines it completes
   * are committed where they fall in holes. Answers how many bytes were newly committed.
   */
  async commit(machineId: string, frame: HistoryLinesFrame | HistoryPartFrame): Promise<number> {
    const state = await this.#state(machineId, frame.k, false);
    if (state === null) return 0;
    return this.#serial(state, async () => {
      if (state.dead) return 0;
      // Nothing past the size the machine last gave the file: such bytes would count toward the
      // cap (and allocate on disk) for lines no Trace has.
      if (frame.off + frameBytes(frame).length > state.sidecar.size) return 0;
      const lines = state.committer.push(frame);
      if (lines === null) return 0;
      return this.#commitBytes(state, lines.off, frame.ord, lines.bytes);
    });
  }

  async #commitBytes(state: FileState, off: number, ord: number, bytes: Buffer): Promise<number> {
    if (bytes.length === 0 || bytes[bytes.length - 1] !== NEWLINE) return 0;
    let handle: FileHandle;
    try {
      handle = await fs.open(state.dataPath, "r+");
    } catch (err) {
      if (!isMissing(err)) throw err;
      // The copy's data is gone (evicted, removed by hand): nothing the runs said is there.
      if (state.sidecar.runs.length > 0) {
        this.#setRuns(state, []);
        state.lines = null;
      }
      await fs.mkdir(path.dirname(state.dataPath), { recursive: true });
      handle = await fs.open(state.dataPath, "w+");
    }
    const holes = holesIn(state.sidecar.runs, off, off + bytes.length);
    const lines = splitLines(bytes);
    const added: Run[] = [];
    const addedLines: Array<{ start: number; end: number }> = [];
    let committed = 0;
    try {
      for (const [from, to] of holes) {
        let ordinal = ord;
        let records = 0;
        for (const line of lines) {
          if (!line.record) continue;
          const at = off + line.start;
          if (at < from) ordinal += 1;
          else if (at < to) {
            records += 1;
            addedLines.push({ start: at, end: off + line.end });
          }
        }
        await handle.write(bytes, from - off, to - from, from);
        added.push({ start: from, end: to, ordinal, records });
        committed += to - from;
      }
      // On disk before any sidecar says so.
      if (committed > 0) await handle.datasync();
    } finally {
      await handle.close();
    }
    if (committed === 0) return 0;
    let consistent = true;
    for (const run of added) consistent = this.#insert(state, run) && consistent;
    if (consistent && state.lines !== null) {
      for (const line of addedLines) {
        const at = lowerBound(state.lines.starts, line.start);
        state.lines.starts.splice(at, 0, line.start);
        state.lines.ends.splice(at, 0, line.end);
      }
    } else if (!consistent) {
      state.lines = null;
    }
    await this.#writeSidecar(state);
    return committed;
  }

  /**
   * Adds a run, merging it with the runs it touches. Runs that touch must agree on their
   * ordinals; runs that do not mean the file changed under the copy, and only the new run —
   * what the machine just sent — is kept (answered false).
   */
  #insert(state: FileState, run: Run): boolean {
    const runs = state.sidecar.runs;
    const left = runs.find((x) => x.end === run.start);
    const right = runs.find((x) => x.start === run.end);
    if (
      (left !== undefined && left.ordinal + left.records !== run.ordinal) ||
      (right !== undefined && run.ordinal + run.records !== right.ordinal)
    ) {
      this.#setRuns(state, [run]);
      return false;
    }
    let merged = run;
    if (left !== undefined) {
      merged = {
        start: left.start,
        end: merged.end,
        ordinal: left.ordinal,
        records: left.records + merged.records,
      };
    }
    if (right !== undefined) {
      merged = { ...merged, end: right.end, records: merged.records + right.records };
    }
    this.#setRuns(
      state,
      [...runs.filter((x) => x !== left && x !== right), merged].sort((a, b) => a.start - b.start),
    );
    return true;
  }

  /** Bytes `[start, end)` of a file's copy, or null unless every one of them is committed. */
  async bytes(
    machineId: string,
    k: HistoryFileKey,
    start: number,
    end: number,
  ): Promise<Buffer | null> {
    const state = await this.#state(machineId, k, false);
    if (state === null || state.dead) return null;
    if (end <= start) return Buffer.alloc(0);
    const covered = state.sidecar.runs.some((run) => run.start <= start && end <= run.end);
    if (!covered) return null;
    // The runs vouch for these bytes: a run is written down only once its bytes are on disk.
    return this.#read(state, start, end);
  }

  /** Records `[from, to)` of a file by ordinal, or null unless all of them are held. */
  async records(
    machineId: string,
    k: HistoryFileKey,
    from: number,
    to: number,
  ): Promise<CachedRecord[] | null> {
    const state = await this.#state(machineId, k, false);
    if (state === null || state.dead) return null;
    if (to <= from) return [];
    const run = state.sidecar.runs.find((x) => x.ordinal <= from && to <= x.ordinal + x.records);
    if (run === undefined) return null;
    const lines = await this.#lines(state);
    if (lines === null) return null;
    const first = lowerBound(lines.starts, run.start) + (from - run.ordinal);
    const last = first + (to - from) - 1;
    const base = lines.starts[first];
    const top = lines.ends[last];
    if (base === undefined || top === undefined || top > run.end) return null;
    const bytes = await this.#read(state, base, top);
    if (bytes === null) return null;
    const out: CachedRecord[] = [];
    try {
      for (let i = first; i <= last; i++) {
        const offset = lines.starts[i]!;
        const end = lines.ends[i]!;
        const record = JSON.parse(bytes.toString("utf8", offset - base, end - base).trim());
        out.push({ record: record as AmspRecord, offset, end });
      }
    } catch {
      return null;
    }
    return out;
  }

  /**
   * Every record's line in the copy, scanned once and then kept in step by each commit; null
   * when a run does not hold the records its sidecar says.
   */
  async #lines(state: FileState): Promise<{ starts: number[]; ends: number[] } | null> {
    if (state.lines !== null) return state.lines;
    const starts: number[] = [];
    const ends: number[] = [];
    for (const run of state.sidecar.runs) {
      const lines = await this.#scan(state, run.start, run.end);
      if (lines === null || lines.starts.length !== run.records) return null;
      starts.push(...lines.starts);
      ends.push(...lines.ends);
    }
    state.lines = { starts, ends };
    return state.lines;
  }

  /** The record lines of `[start, end)` of the copy (`start` a line start); null when unreadable. */
  async #scan(
    state: FileState,
    start: number,
    end: number,
  ): Promise<{ starts: number[]; ends: number[] } | null> {
    const starts: number[] = [];
    const ends: number[] = [];
    let carry: Buffer = Buffer.alloc(0);
    let lineStart = start;
    for (let at = start; at < end; at += SCAN_CHUNK) {
      const chunk = await this.#read(state, at, Math.min(end, at + SCAN_CHUNK));
      if (chunk === null) return null;
      const buf = carry.length > 0 ? Buffer.concat([carry, chunk]) : chunk;
      let from = 0;
      for (let nl = buf.indexOf(NEWLINE, from); nl >= 0; nl = buf.indexOf(NEWLINE, from)) {
        if (isRecordLine(buf.subarray(from, nl + 1))) {
          starts.push(lineStart + from);
          ends.push(lineStart + nl + 1);
        }
        from = nl + 1;
      }
      lineStart += from;
      carry = buf.subarray(from);
    }
    return { starts, ends };
  }

  /**
   * The record count of a rotated file whose copy holds every byte the machine said it has, or
   * null otherwise — a live file's copy is behind the machine by whatever it wrote since.
   */
  async finalRecords(machineId: string, k: HistoryFileKey): Promise<number | null> {
    const state = await this.#state(machineId, k, false);
    if (state === null || state.dead || !state.sidecar.final) return null;
    const [only, ...more] = state.sidecar.runs;
    const whole =
      only !== undefined &&
      more.length === 0 &&
      only.start === 0 &&
      only.end === state.sidecar.size;
    return whole ? only.records : null;
  }

  /**
   * How much of a file the Trace panel's events can be read from here: `held` records from
   * ordinal 0 on, out of `total` — the machine's count as last told (a live file's included:
   * the panel asks for what is synced), or the copy's own for a rotated file held whole. Null
   * when the copy holds nothing from the file's start.
   */
  async eventCount(
    machineId: string,
    k: HistoryFileKey,
  ): Promise<{ held: number; total: number } | null> {
    const state = await this.#state(machineId, k, false);
    if (state === null || state.dead) return null;
    const first = state.sidecar.runs.find((run) => run.start === 0);
    if (first === undefined) return null;
    const final = await this.finalRecords(machineId, k);
    return {
      held: first.records,
      total: final ?? Math.max(first.records, state.sidecar.records ?? 0),
    };
  }

  /**
   * Every record of a file whose copy holds all the bytes the machine last said it has (one run
   * from 0 to its size), live or rotated; null otherwise. What the hub's Trace analysis reads.
   */
  async wholeRecords(machineId: string, k: HistoryFileKey): Promise<AmspRecord[] | null> {
    const state = await this.#state(machineId, k, false);
    if (state === null || state.dead) return null;
    const [only, ...more] = state.sidecar.runs;
    if (only === undefined || more.length > 0 || only.start !== 0) return null;
    if (only.end !== state.sidecar.size) return null;
    return (
      (await this.records(machineId, k, 0, only.records))?.map((entry) => entry.record) ?? null
    );
  }

  /** The key of a Session's own file `index`, when the copy has been told of it. */
  async ownFileKey(
    machineId: string,
    sessionId: string,
    index: number,
  ): Promise<HistoryFileKey | null> {
    await this.#ready;
    for (const state of this.#files.values()) {
      if (state.machineId === machineId && state.sessionId === sessionId && state.index === index) {
        return state.dead ? null : state.sidecar.k;
      }
    }
    const name = `${String(index).padStart(3, "0")}.jsonl.json`;
    const sidecar = await this.#readSidecar(
      path.join(this.#sessionDir(machineId, sessionId), name),
    );
    return sidecar !== null && sidecar.machineId === machineId ? sidecar.k : null;
  }

  /** Forgets every byte held of one Session group: what it holds could not be read back. */
  async forget(machineId: string, sessionId: string): Promise<void> {
    for (const state of await this.#groupFiles(machineId, sessionId)) {
      await this.#serial(state, async () => {
        if (state.dead) return;
        await this.#clear(state);
        await this.#writeSidecar(state);
      });
    }
  }

  /**
   * Lets go of `ranges` of the files' copies, each whole lines (its edges are line edges), and
   * keeps the rest of every run: the next `have` leaves them out, so the machine sends them
   * again. What a window that did not read back as the machine laid it out lets go of
   * (history-sync.ts) — its own ranges, never the rest of the group.
   */
  async release(
    machineId: string,
    ranges: readonly { k: HistoryFileKey; start: number; end: number }[],
  ): Promise<void> {
    await this.#ready;
    const byFile = new Map<HistoryFileKey, Array<{ start: number; end: number }>>();
    for (const { k, start, end } of ranges) {
      if (end > start) byFile.set(k, [...(byFile.get(k) ?? []), { start, end }]);
    }
    for (const [k, cuts] of byFile) {
      const state = await this.#state(machineId, k, false);
      if (state === null) continue;
      await this.#serial(state, async () => {
        if (state.dead) return;
        // The pieces kept are counted on their own, never through the range let go: that range
        // is what did not read back. A piece after it takes its ordinal from the run's own count.
        const count = async (a: number, b: number): Promise<number | null> =>
          (await this.#scan(state, a, b))?.starts.length ?? null;
        let runs = state.sidecar.runs;
        for (const cut of cuts) {
          const next: Run[] = [];
          for (const run of runs) {
            if (cut.end <= run.start || run.end <= cut.start) {
              next.push(run);
              continue;
            }
            const before = run.start < cut.start ? await count(run.start, cut.start) : null;
            if (before !== null) next.push({ ...run, end: cut.start, records: before });
            const after = cut.end < run.end ? await count(cut.end, run.end) : null;
            if (after !== null) {
              next.push({
                start: cut.end,
                end: run.end,
                ordinal: run.ordinal + run.records - after,
                records: after,
              });
            }
          }
          runs = next;
        }
        this.#setRuns(state, runs);
        state.lines = null;
        await this.#writeSidecar(state);
      });
    }
  }

  /**
   * Marks Sessions as read now: eviction takes the least recently read first, and each copy is
   * kept for `retainMs` from it. The time is marked at once; it reaches a Session's sidecars at
   * most once an hour, so a restart keeps it, and that write is what the promise answers for.
   */
  touch(machineId: string, sessionIds: readonly string[]): Promise<void> {
    const now = this.#clock.now().getTime();
    const due: string[] = [];
    for (const sessionId of sessionIds) {
      const usage = this.#usage(machineId, sessionId);
      usage.lastReadAt = now;
      if (now - usage.writtenAt < READ_WRITE_EVERY_MS) continue;
      usage.writtenAt = now;
      due.push(sessionId);
    }
    return due.length === 0 ? Promise.resolve() : this.#writeReadTime(machineId, due, now);
  }

  /** Writes `at` as the read time of every sidecar of the Sessions (a later one stays). */
  async #writeReadTime(
    machineId: string,
    sessionIds: readonly string[],
    at: number,
  ): Promise<void> {
    await this.#ready;
    for (const sessionId of sessionIds) {
      for (const state of await this.#sessionFiles(machineId, sessionId)) {
        await this.#serial(state, async () => {
          state.sidecar.lastReadAt = Math.max(state.sidecar.lastReadAt, at);
          await this.#writeSidecar(state);
        });
      }
    }
  }

  /** Bytes the copies count toward the cap (each file's highest offset held). */
  get usedBytes(): number {
    let total = 0;
    for (const usage of this.#dirs.values()) total += usage.bytes;
    return total;
  }

  /**
   * When the cache is over its cap, evicts the least recently read Sessions until it is back
   * under 80 % of it; `held` (`<machineId>\0<sessionId>`) are the ones open jobs use.
   */
  async evict(held: ReadonlySet<string>): Promise<void> {
    await this.#ready;
    let total = this.usedBytes;
    if (total <= this.#capBytes) return;
    const order = [...this.#dirs.entries()]
      .filter(([key]) => !held.has(key))
      .sort((a, b) => a[1].lastReadAt - b[1].lastReadAt);
    for (const [, usage] of order) {
      if (total <= this.#capBytes * EVICT_TO) break;
      const bytes = usage.bytes;
      await this.#remove(
        (state) => state.machineId === usage.machineId && state.sessionId === usage.sessionId,
        this.#sessionDir(usage.machineId, usage.sessionId),
        (key) => key === `${usage.machineId}\0${usage.sessionId}`,
      );
      total -= bytes;
    }
  }

  /**
   * Deletes the copy of every Session not read for `retainMs`, never one `held` names
   * (`<machineId>\0<sessionId>`, the ones open jobs use — asked again before each copy goes, as
   * a job may open while the pass runs), and the machine directories that leaves empty. A server
   * that never cached anything has no directory, and this makes none.
   */
  async expire(held: () => ReadonlySet<string>): Promise<void> {
    if (this.#opened === null && !(await this.#exists())) return;
    await this.#ready;
    await this.#expire(held);
  }

  async #expire(held: () => ReadonlySet<string>): Promise<void> {
    const emptied = new Set<string>();
    for (const key of [...this.#dirs.keys()]) {
      // Judged as it is now: gone meanwhile (another pass, an eviction), read since, or held.
      const usage = this.#dirs.get(key);
      if (usage === undefined || this.#clock.now().getTime() - usage.lastReadAt < this.#retainMs)
        continue;
      if (held().has(key)) continue;
      await this.#remove(
        (state) => state.machineId === usage.machineId && state.sessionId === usage.sessionId,
        this.#sessionDir(usage.machineId, usage.sessionId),
        (counted) => counted === key,
      );
      emptied.add(usage.machineId);
    }
    for (const machineId of emptied) {
      try {
        await fs.rmdir(path.join(this.#root, dirNameOf(machineId)));
      } catch {
        // Not empty (another of its Sessions, one being made), or gone already: left as it is.
      }
    }
  }

  /**
   * Removes a directory once every loaded file in it has had its turn: each is marked dead on
   * its own chain (a commit in flight finishes first, a later one does nothing), then the
   * directory goes, and only then do the states and the accounting.
   */
  async #remove(
    owns: (state: FileState) => boolean,
    dir: string,
    counts: (usageKey: string) => boolean,
  ): Promise<void> {
    const states = [...this.#files.values()].filter(owns);
    for (const state of states) {
      await this.#serial(state, async () => {
        state.dead = true;
      });
    }
    await rmEventually(dir);
    for (const state of states) {
      const id = `${state.machineId}\0${state.sidecar.k}`;
      if (this.#files.get(id) === state) this.#files.delete(id);
    }
    for (const key of [...this.#dirs.keys()]) if (counts(key)) this.#dirs.delete(key);
  }

  /** Whether the directory exists at all (nothing to drop from one never written). */
  async #exists(): Promise<boolean> {
    try {
      await fs.access(this.#root);
      return true;
    } catch {
      return false;
    }
  }

  /** Each reader's displayed window shares its Session's size limit, retention and directory removal. */
  saveWindow(
    machineId: string,
    sessionId: string,
    owner: OfflineReader,
    window: HistoryWindow,
  ): Promise<void> {
    const dir = this.#sessionDir(machineId, sessionId);
    const file = path.join(dir, `window-${dirNameOf(owner.userId)}.json`);
    return this.#onChain(dir, async () => {
      await this.#ready;
      const usage = this.#dirs.get(`${machineId}\0${sessionId}`);
      if (usage === undefined) return;
      const prior = (await fs.stat(file).catch(() => null))?.size ?? 0;
      const data =
        window.page.bytes <= OFFLINE_WINDOW_MAX_BYTES
          ? JSON.stringify({
              machineId,
              sessionId,
              userId: owner.userId,
              projectId: owner.projectId ?? null,
              window,
            })
          : "";
      const bytes = Buffer.byteLength(data);
      if (bytes === 0 || bytes > Math.min(OFFLINE_WINDOW_MAX_BYTES, this.#capBytes)) {
        await fs.rm(file, { force: true });
        usage.bytes -= prior;
        return;
      }
      // The sync created this directory. Never recreate one that deletion or eviction took.
      const tmp = file + ".tmp";
      await fs.writeFile(tmp, data);
      const written = this.#clock.now();
      await fs.utimes(tmp, written, written);
      await fs.rename(tmp, file);
      usage.bytes += bytes - prior;
    });
  }

  readWindow(
    machineId: string,
    sessionId: string,
    owner: OfflineReader,
    accessible: (projectId: string) => boolean = () => true,
  ): Promise<HistoryWindow | null> {
    const dir = this.#sessionDir(machineId, sessionId);
    return this.#onChain(dir, async () => {
      if (this.#opened === null && !(await this.#exists())) return null;
      await this.#ready;
      const usage = this.#dirs.get(`${machineId}\0${sessionId}`);
      if (usage === undefined || this.#clock.now().getTime() - usage.lastReadAt >= this.#retainMs)
        return null;
      const file = path.join(dir, `window-${dirNameOf(owner.userId)}.json`);
      const stat = await fs.stat(file).catch(() => null);
      if (!stat || stat.size > OFFLINE_WINDOW_MAX_BYTES) return null;
      try {
        const saved = JSON.parse(await fs.readFile(file, "utf8"));
        if (
          saved.machineId !== machineId ||
          saved.sessionId !== sessionId ||
          saved.userId !== owner.userId ||
          typeof saved.projectId !== "string" ||
          !accessible(saved.projectId) ||
          (owner.projectId !== undefined && saved.projectId !== owner.projectId)
        )
          return null;
        const window = saved.window as HistoryWindow;
        if (
          typeof window.windowId !== "string" ||
          typeof window.text !== "string" ||
          window.page.windowId !== window.windowId ||
          window.page.bytes !== Buffer.byteLength(window.text) ||
          window.page.live !== undefined
        )
          return null;
        await this.touch(machineId, await this.groupSessions(machineId, sessionId)).catch(
          () => undefined,
        );
        return window;
      } catch {
        return null;
      }
    });
  }

  /** A refusal or a reset revokes every reader's display copy, independently of the raw Trace. */
  discardWindows(machineId: string, sessionId: string): Promise<void> {
    const dir = this.#sessionDir(machineId, sessionId);
    return this.#onChain(dir, async () => {
      if (this.#opened === null && !(await this.#exists())) return;
      await this.#ready;
      const usage = this.#dirs.get(`${machineId}\0${sessionId}`);
      for (const name of await this.#list(dir)) {
        if (!OFFLINE_WINDOW_NAME.test(name)) continue;
        const file = path.join(dir, name);
        const size = (await fs.stat(file)).size;
        await fs.rm(file, { force: true });
        if (usage) usage.bytes -= size;
      }
    });
  }

  /** A parent window may contain a descendant's records, including through a shared fork. */
  async #discardAffected(machineId: string, changed: Set<string>): Promise<void> {
    const affected = new Set(changed);
    for (const group of await this.#groups(machineId)) {
      if (group.sessions.some((member) => changed.has(member))) affected.add(group.sessionId);
    }
    await Promise.all([...affected].map((sid) => this.discardWindows(machineId, sid)));
  }

  /** Drops everything held of one machine: it left this hub's list, or its data was removed. */
  async dropMachine(machineId: string): Promise<void> {
    if (machineId === "" || !(this.#opened !== null || (await this.#exists()))) return;
    await this.#ready;
    await this.#remove(
      (state) => state.machineId === machineId,
      path.join(this.#root, dirNameOf(machineId)),
      (key) => key.startsWith(`${machineId}\0`),
    );
  }

  /**
   * Drops a Session's copy and those of its descendants (the group its last whole list named)
   * that no other Session's group still names: the machine no longer has it, so nothing of it is
   * kept or served from here, while a fork that shares its subagents keeps their copies.
   */
  async dropSession(machineId: string, sessionId: string): Promise<void> {
    await this.discardWindows(machineId, sessionId);
    if (!(this.#opened !== null || (await this.#exists()))) return;
    await this.#ready;
    // The Session's own copy goes; a descendant's goes with it unless a Session that stays still
    // names it (a fork shares its source's subagents), and what a kept one names stays too.
    const members = await this.groupSessions(machineId, sessionId);
    const dropped = new Set(members);
    const groups = await this.#groups(machineId);
    for (const group of groups) {
      if (group.sessions.includes(sessionId)) await this.discardWindows(machineId, group.sessionId);
    }
    // Until nothing changes: every Session that stays keeps whatever its own group names.
    for (let changed = true; changed;) {
      changed = false;
      for (const group of groups) {
        if (dropped.has(group.sessionId)) continue;
        for (const named of group.sessions) {
          if (named !== sessionId && dropped.delete(named)) changed = true;
        }
      }
    }
    for (const member of dropped) {
      await this.#remove(
        (state) => state.machineId === machineId && state.sessionId === member,
        this.#sessionDir(machineId, member),
        (key) => key === `${machineId}\0${member}`,
      );
    }
  }

  /** Every Session group of a machine's copy, as its `group.json` files name them. */
  async #groups(machineId: string): Promise<Array<{ sessionId: string; sessions: string[] }>> {
    const out: Array<{ sessionId: string; sessions: string[] }> = [];
    const dir = path.join(this.#root, dirNameOf(machineId));
    for (const name of await this.#list(dir)) {
      try {
        const group = JSON.parse(await fs.readFile(path.join(dir, name, "group.json"), "utf8")) as {
          machineId?: unknown;
          sessionId?: unknown;
          sessions?: unknown;
        };
        if (group.machineId !== machineId || typeof group.sessionId !== "string") continue;
        const sessions = Array.isArray(group.sessions)
          ? group.sessions.filter((id): id is string => typeof id === "string" && id !== "")
          : [];
        out.push({ sessionId: group.sessionId, sessions });
      } catch {
        // No group here (a Session never read whole, or a directory being removed).
      }
    }
    return out;
  }

  /** Drops every machine's directory but those of `known` (run as the hub starts). */
  async dropUnknown(known: ReadonlySet<string>): Promise<void> {
    if (this.#opened === null && !(await this.#exists())) return;
    await this.#ready;
    const keep = new Set([...known].map(dirNameOf));
    for (const name of await this.#list(this.#root)) {
      if (name === "VERSION" || keep.has(name)) continue;
      await this.#remove(
        (state) => dirNameOf(state.machineId) === name,
        path.join(this.#root, name),
        (key) => dirNameOf(key.slice(0, key.indexOf("\0"))) === name,
      );
    }
  }
}

/** The one cache over each directory in this process (traceCacheAt). */
const cachesByRoot = new Map<string, TraceCache>();

/**
 * The cache over `root`, the same one every time: each platform generation asks for it, and a
 * hot push's new generation must not keep a second view of the files beside the old one's — an
 * old commit still in flight would write its sidecar over the new one's.
 */
export function traceCacheAt(root: string): TraceCache {
  const key = path.resolve(root);
  let cache = cachesByRoot.get(key);
  if (cache === undefined) {
    cache = new TraceCache(key);
    cachesByRoot.set(key, cache);
  }
  return cache;
}
