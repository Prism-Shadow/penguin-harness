/**
 * The wait between two Tasks of a one-shot run (Session.runUntilQuiescent): the Task has ended,
 * but background work that will report back is still outstanding, so the caller's final answer
 * is not in yet. The wait ends in one of four ways:
 * - input for the next Task: queued completion notices, plus any steering a caller sent while
 *   no Task was running to take it (Session.steer hands it here);
 * - `woken`: a stop hook wants to be asked again now (Session.hookWakeDue);
 * - quiescence: nothing queued, nothing outstanding — the run is over;
 * - the caller's abort signal.
 *
 * It holds no notice of its own: the Session's queue stays the one place notices live, and the
 * Session pokes the wait whenever that queue or the background registries change. A poke only
 * makes the wait look again, so a spurious one costs a re-check and nothing else.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";

/** What the Session lends the wait: its notice queue and the outstanding-work check. */
export interface QuiescenceSource {
  /** Takes the queued completion notices as Task input (Session.takeBackgroundNotices). */
  takeNotices(): AmspRecord[];
  /** Whether a stop hook is to be asked again now. */
  woken?(): boolean;
  /** Whether a notice is queued or reporting work is still running (Session.hasOutstandingBackgroundWork). */
  outstanding(): boolean;
}

export type QuiescenceOutcome = { input: AmspRecord[] } | "woken" | "quiet" | "aborted";

export class QuiescenceWait {
  private steering: AmspRecord[][] = [];
  private wake: (() => void) | null = null;

  constructor(private readonly source: QuiescenceSource) {}

  /** Makes a pending wait look again (a notice was queued, or background state changed). */
  poke(): void {
    const wake = this.wake;
    this.wake = null;
    wake?.();
  }

  /** Accepts steering sent while no Task runs: it becomes input of the next Task, behind the notices. */
  offer(input: AmspRecord[]): void {
    this.steering.push(input);
    this.poke();
  }

  /** Withdraws steering offered earlier and not yet taken (matched by identity, like Session.unsteer). */
  withdraw(input: AmspRecord[]): boolean {
    const i = this.steering.indexOf(input);
    if (i < 0) return false;
    this.steering.splice(i, 1);
    return true;
  }

  /**
   * Waits for the next Task's input, quiescence, or the abort. The re-check after a poke runs
   * on a later microtask, so the change that poked it has finished: a child round settling
   * pings the background state before its report is queued, in the same synchronous step.
   */
  async next(signal?: AbortSignal): Promise<QuiescenceOutcome> {
    for (;;) {
      if (signal?.aborted) return "aborted";
      const notices = this.source.takeNotices();
      const steering = this.steering.splice(0).flat();
      if (notices.length > 0 || steering.length > 0) return { input: [...notices, ...steering] };
      if (this.source.woken?.()) return "woken";
      if (!this.source.outstanding()) return "quiet";
      await new Promise<void>((resolve) => {
        const done = () => {
          signal?.removeEventListener("abort", done);
          this.wake = null;
          resolve();
        };
        this.wake = done;
        signal?.addEventListener("abort", done, { once: true });
      });
    }
  }
}
