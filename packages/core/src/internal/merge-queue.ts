import type { AmspRecord } from "@prismshadow/amsp/records";

/**
 * Merge queue: lets multiple concurrent producers push AmspRecord entries; a single
 * consumer pulls and yields them in push order. Finishes once all producers are done and
 * the queue is drained. It is the engine's merge point for a request's concurrent streams
 * (the LLM consumer plus N tool executions — see /docs/message-flow § "The merge point:
 * MergeQueue"), and the same queue turns the records the Session's first-run bootstrap
 * publishes into live yields (see `pumpOpener`).
 */
export class MergeQueue {
  private items: AmspRecord[] = [];
  /** Index of the next item to take: taking advances it instead of shifting the array, so a long backlog costs nothing per item. */
  private head = 0;
  private producers = 0;
  private wake: (() => void) | null = null;

  /** Registers a producer. */
  addProducer(): void {
    this.producers += 1;
  }

  /** Deregisters a producer (its stream has finished). */
  removeProducer(): void {
    this.producers -= 1;
    this.signal();
  }

  /** Pushes a message and wakes the consumer. */
  push(msg: AmspRecord): void {
    this.items.push(msg);
    this.signal();
  }

  private signal(): void {
    if (this.wake) {
      const w = this.wake;
      this.wake = null;
      w();
    }
  }

  /** Takes the next message if one is already queued, without waiting; undefined when none is. */
  poll(): AmspRecord | undefined {
    if (this.head === this.items.length) return undefined;
    const msg = this.items[this.head]!;
    this.head += 1;
    // Drop what was taken: at once when the queue runs empty, else whenever the taken part
    // is both long and at least half of the array, which keeps the cost amortized constant.
    if (this.head === this.items.length) {
      this.items = [];
      this.head = 0;
    } else if (this.head >= 1024 && this.head * 2 >= this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
    return msg;
  }

  /** Takes the next message; waits if empty but producers remain; returns null if empty and no producers remain. */
  async next(): Promise<AmspRecord | null> {
    for (;;) {
      const msg = this.poll();
      if (msg !== undefined) return msg;
      if (this.producers === 0) return null;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
  }
}

/**
 * Runs a context opener — a procedure that publishes records through an `emit` callback while
 * it works — behind a MergeQueue the caller drains: each record becomes a queue item the
 * moment it is published, the queue closes when the opener settles, and the opener's outcome
 * is `result`. A rejection is deferred to that promise (never reported as unhandled while the
 * queue is still being drained), so the caller pumps the queue to its end, then awaits
 * `result`. The Session's first-run bootstrap is pumped this way.
 */
export function pumpOpener<T>(open: (emit: (msg: AmspRecord) => void) => T | Promise<T>): {
  queue: MergeQueue;
  result: Promise<T>;
} {
  const queue = new MergeQueue();
  queue.addProducer();
  const result = (async () => {
    try {
      return await open((msg) => queue.push(msg));
    } finally {
      queue.removeProducer();
    }
  })();
  void result.catch(() => {});
  return { queue, result };
}
