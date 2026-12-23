/**
 * The file tools' share of Node's file threads.
 *
 * Node does all file work of the process on four threads. A thread that waits for a disk which
 * does not answer (a network mount that is gone, a pipe nobody opens) cannot be taken back, not
 * by a stop and not by a timeout: four such waits, and nothing in the server reads or writes a
 * file again. The file tools go where a model points them, so one thread is never theirs.
 *
 * An operation that finds the share taken waits for its turn. When no thread comes back for
 * `PATIENCE_MS`, the disks behind them are taken for dead, and until one does come back,
 * operations run elsewhere (see host-fs.ts).
 */

/** Threads the tools may hold; the libuv pool has four by default. */
const SHARE = 3;
/** Rarely reached by a disk that works. Reaching it costs a process start, not the operation. */
const PATIENCE_MS = 2_000;

let taken = 0;
/** False once the whole share was held for `PATIENCE_MS`, until a thread comes back. */
let answering = true;
let patience: ReturnType<typeof setTimeout> | undefined;
/** Those in line for a thread, in order. True gives them one, false sends them elsewhere. */
const waiting = new Set<(thread: boolean) => void>();

/**
 * Runs `operation` on a file thread, or `elsewhere` while none can be had. Neither begins once
 * `signal` has fired. An operation may use one thread at a time and must not call this again.
 */
export async function onFileThread<T>(
  operation: () => Promise<T>,
  elsewhere: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  if (!(await takeThread(signal))) return elsewhere();
  try {
    return await operation();
  } finally {
    giveBack();
  }
}

function takeThread(signal?: AbortSignal): boolean | Promise<boolean> {
  if (taken < SHARE) {
    taken += 1;
    return true;
  }
  if (!answering) return false;
  patience ??= setTimeout(giveUp, PATIENCE_MS);
  return new Promise((resolve, reject) => {
    const turn = (thread: boolean): void => {
      signal?.removeEventListener("abort", leave);
      resolve(thread);
    };
    const leave = (): void => {
      waiting.delete(turn);
      reject(signal!.reason);
    };
    signal?.addEventListener("abort", leave, { once: true });
    waiting.add(turn);
  });
}

function giveBack(): void {
  answering = true;
  clearTimeout(patience);
  patience = undefined;
  const [next] = waiting;
  if (next === undefined) {
    taken -= 1;
    return;
  }
  waiting.delete(next); // The thread goes on to the next in line
  next(true);
  if (waiting.size > 0) patience = setTimeout(giveUp, PATIENCE_MS);
}

function giveUp(): void {
  patience = undefined;
  answering = false;
  for (const turn of waiting) turn(false);
  waiting.clear();
}
