/**
 * The tool calls of one reply on their way to a decision: one at a time, in the order the model
 * made them, beside the stream that goes on delivering the reply.
 */
import type { MergeQueue } from "../internal/merge-queue.js";

export class CallQueue {
  private readonly closing = new AbortController();
  private readonly onStop = (): void => this.close();
  private tail: Promise<void> = Promise.resolve();

  /**
   * `out` is the request's merged stream: it stays open while a call waits here. `stop` is the
   * user's stop, which closes the queue.
   */
  constructor(
    private readonly out: MergeQueue,
    private readonly stop?: AbortSignal,
  ) {
    if (stop?.aborted) this.close();
    else stop?.addEventListener("abort", this.onStop, { once: true });
  }

  /** Fires when nobody waits for a decision any more (see `close`). */
  get closed(): AbortSignal {
    return this.closing.signal;
  }

  /** Queues one call. `decide` never rejects, and gives up by itself when `closed` fires. */
  add(decide: () => Promise<void>): void {
    this.out.addProducer();
    this.tail = this.tail
      .then(() => (this.closed.aborted ? undefined : decide()))
      .finally(() => this.out.removeProducer());
  }

  /** From here on nothing is decided: the user stopped, the request failed, or it is over. */
  close(): void {
    this.stop?.removeEventListener("abort", this.onStop);
    this.closing.abort();
  }
}
