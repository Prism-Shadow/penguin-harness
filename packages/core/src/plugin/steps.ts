/**
 * File work cut into steps: a generator that yields between two file calls, run in one go by a
 * caller that needs the result now, or a few milliseconds at a time by one that answers a request.
 *
 * The file calls are the synchronous ones. A small file read at once takes some 30 µs; the same
 * read handed to libuv's file threads is several trips to another thread and back, each of which
 * waits until the system runs that thread: 68 files took 2 ms against 610 ms on a busy machine.
 */

/** Runs steps to their end without a pause. */
export function atOnce<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}

/** How long steps run before the event loop turns; with the step under way then, a slice is some 3 ms. */
const SLICE_MS = 2;

/** Runs steps to their end a few milliseconds at a time, so what else is asked meanwhile is answered between. */
export async function inSlices<T>(steps: Generator<void, T>): Promise<T> {
  for (;;) {
    await new Promise((resolve) => setImmediate(resolve));
    const until = performance.now() + SLICE_MS;
    do {
      const step = steps.next();
      if (step.done === true) return step.value;
    } while (performance.now() < until);
  }
}

interface Turn<T> {
  running: Promise<T>;
  /** The run that begins when `running` ends, and that everyone who asked meanwhile shares. */
  next: Promise<T> | null;
}

/**
 * Lets equal asks made at the same time share a run, without giving anyone an answer older than
 * their ask: who asks while a run is under way waits for it and shares the next one with everyone
 * else who does. However many ask at once, two runs answer them. A run that fails, or throws before
 * it returns a promise, fails for those who share it and for nobody after them.
 */
export class SharedRuns<T> {
  private readonly turns = new Map<string, Turn<T>>();

  /** The answer of `run` for `key`: of a run begun now, or of the next one. */
  ask(key: string, run: () => Promise<T>): Promise<T> {
    const turn = this.turns.get(key);
    if (turn === undefined) return this.start(key, run);
    const next = (): Promise<T> => this.start(key, run);
    turn.next ??= turn.running.then(next, next);
    return turn.next;
  }

  private start(key: string, run: () => Promise<T>): Promise<T> {
    // Begun at once, like a plain call; what it throws is its answer, never `start`'s own failure:
    // that would leave the turn before this one in place, with its failed `next` for good.
    const running = new Promise<T>((resolve) => resolve(run()));
    const turn: Turn<T> = { running, next: null };
    this.turns.set(key, turn);
    const over = (): void => {
      if (turn.next === null) this.turns.delete(key);
    };
    turn.running.then(over, over);
    return turn.running;
  }
}
