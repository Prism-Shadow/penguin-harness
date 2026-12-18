/**
 * Who is waiting for a Session to become quiescent: idle, with no background results still owed
 * (core `Session.hasOutstandingBackgroundWork`). A one-shot caller — an Agent API run stream —
 * watches its Session here and re-reads `SessionManager.isQuiescent` on every ping.
 *
 * A ping says only "look again", for any change that can move the answer: a state flip, a
 * background-state change, a notice arriving. It is delivered on a later microtask, so the change
 * has finished by then — a child round settling pings the background state before its report is
 * queued, in the same synchronous step, and a re-read in between would see neither the work nor
 * its report.
 */
export class QuiescenceWatchers {
  private readonly bySession = new Map<string, Set<() => void>>();

  /** Subscribes `listener` to one Session's pings; returns the unsubscribe. */
  watch(sessionId: string, listener: () => void): () => void {
    let set = this.bySession.get(sessionId);
    if (!set) {
      set = new Set();
      this.bySession.set(sessionId, set);
    }
    set.add(listener);
    return () => {
      const current = this.bySession.get(sessionId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) this.bySession.delete(sessionId);
    };
  }

  /** Pings every watcher of the Session, on a later microtask; free when nobody watches. */
  ping(sessionId: string): void {
    const set = this.bySession.get(sessionId);
    if (!set) return;
    queueMicrotask(() => {
      for (const listener of [...set]) listener();
    });
  }
}
