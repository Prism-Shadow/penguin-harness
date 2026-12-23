/**
 * What was read of a package's directory, kept for as long as its files are the ones it was read
 * from. Every ask compares their stamp (./dir-stamp.ts), so an install, an update, an uninstall
 * and an edit by hand all show on the next ask; what is saved is the reading, not the check.
 *
 * Used for the plugin library's packages (./library-reader.ts), for what each Agent has installed
 * (../state/installed-reads.ts) and for the MCP servers its settings name (../state/agent-state.ts).
 */
import { stampSteps } from "./dir-stamp.js";

export interface KeptRead<T> {
  /** The stamp of the files `value` was read from. */
  stamp: string;
  /** The top-level directories that stamp entered. */
  entered: ReadonlySet<string>;
  value: T;
}

/**
 * The reading of `dir` under `key`: the kept one while its stamp matches, else what `read` gives.
 * `enteredDirs` names the top-level directories the read takes files from (`stampSteps`);
 * undefined when that cannot be told, and the reading is then not kept. Nor is one that threw, one
 * of a directory written to in the last moments (dir-stamp.ts `settled`), or one that went on
 * without a file that is there ({@link noteUnread}). `read` reads with synchronous calls.
 *
 * Whoever asks gets the kept object itself: it is to be copied, never changed.
 */
export function* keptReadSteps<T>(
  kept: Map<string, KeptRead<T>>,
  key: string,
  dir: string,
  enteredDirs: () => ReadonlySet<string> | undefined,
  read: () => T,
): Generator<void, T> {
  const last = kept.get(key);
  if (last !== undefined) {
    const now = yield* stampSteps(dir, last.entered);
    if (now !== null && now.stamp === last.stamp) return last.value;
  }
  const entered = enteredDirs();
  // Before the read, so a file changed between the two leaves a stamp the next check refuses.
  const stamp = yield* stampSteps(dir, entered);
  unread = false;
  const value = read();
  // A directory written to a moment ago may be written again within the same clock tick.
  if (stamp === null || !stamp.settled || entered === undefined || unread) kept.delete(key);
  else kept.set(key, { stamp: stamp.stamp, entered, value });
  return value;
}

/** Whether the reading under way went on without a file; one at a time, since none ever waits. */
let unread = false;

/**
 * For a reader that goes on when something will not read: called with what was thrown. When a file
 * call failed and not because nothing is there (no file handle was free, say), the reading under
 * way is given once and not kept. No stamp shows when the file reads again, so the next ask has to
 * try. Anything else thrown is about what the files say, and changes nothing here.
 */
export function noteUnread(err: unknown): void {
  const { code, syscall } = (err ?? {}) as NodeJS.ErrnoException;
  if (syscall !== undefined && code !== "ENOENT" && code !== "ENOTDIR") unread = true;
}

/** The top-level directories a read takes files from, when it takes none from any. */
export const TOP_ONLY = (): ReadonlySet<string> => NONE;
const NONE: ReadonlySet<string> = new Set();

/** How many Agents' readings of one kind stay kept: a server can hold thousands of Agents. */
const KEPT_AGENTS = 64;

/** Puts `value` last in `kept` and drops the entries used longest ago past {@link KEPT_AGENTS}. */
export function keepLastUsed<V>(kept: Map<string, V>, key: string, value: V): void {
  kept.delete(key);
  kept.set(key, value);
  for (const oldest of kept.keys()) {
    if (kept.size <= KEPT_AGENTS) return;
    kept.delete(oldest);
  }
}
