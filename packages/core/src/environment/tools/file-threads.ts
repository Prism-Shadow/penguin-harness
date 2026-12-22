/**
 * The file tools' share of Node's file threads.
 *
 * Node does all file work of the process on four threads. A thread that waits for a disk which
 * does not answer (a network mount that is gone, a pipe nobody opens) cannot be taken back, not
 * by a stop and not by a timeout: four such waits, and no Session of the server reads or writes
 * a file again. The file tools go where a model points them, so they get half of the threads,
 * and the server keeps the rest.
 *
 * An operation that finds both taken waits. When neither has been given back for `STUCK_MS`,
 * the disk behind them is taken for dead: the waiting operations fail, and so does every new
 * one, at once, until a thread comes back.
 */

/** Threads the tools may hold; the libuv pool has four by default. */
const SHARE = 2;
/** Far more than a slow disk needs for one file, and still an answer within the call's time limit. */
const STUCK_MS = 30_000;

let taken = 0;
let stuck = false;
let deadline: ReturnType<typeof setTimeout> | null = null;
const waiting: Array<{ start: () => void; fail: (err: Error) => void }> = [];

/** Runs one file operation of a tool. It may use one thread at a time and must not call this again. */
export async function onFileThread<T>(operation: () => Promise<T>): Promise<T> {
  if (taken < SHARE) taken += 1;
  else if (stuck) throw notAnswering();
  else {
    await new Promise<void>((start, fail) => {
      waiting.push({ start, fail });
      deadline ??= setTimeout(giveUp, STUCK_MS);
    });
  }
  try {
    return await operation();
  } finally {
    stuck = false;
    if (deadline) clearTimeout(deadline);
    const next = waiting.shift();
    if (next)
      next.start(); // The thread goes on to the next in line
    else taken -= 1;
    deadline = waiting.length > 0 ? setTimeout(giveUp, STUCK_MS) : null;
  }
}

function giveUp(): void {
  deadline = null;
  stuck = true;
  for (const { fail } of waiting.splice(0)) fail(notAnswering());
}

function notAnswering(): Error {
  return new Error(
    `file tools are blocked: ${SHARE} earlier file operations have been waiting for a disk that does not answer (a lost network mount, or a named pipe). Try again once it is back; shell commands still work.`,
  );
}
