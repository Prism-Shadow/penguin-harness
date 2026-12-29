/**
 * The steering messages the page shows as queued: sent into the running Task, not yet delivered
 * to the model. They are listed in the queued tray above the composer, and each row gives way to
 * its `[user_steering]` record — the person's bubble in the transcript — once that arrives.
 *
 * The source is the server's undelivered-steering mirror on every `task_state`. What this adds
 * is the hand-over: a delivery reaches the page as two events — the mirror losing its head, then
 * the record — and the record is what draws the delivered bubble. Taking the shorter mirror at
 * once would leave the page without the message for as long as the two events land in
 * different paints: the row would vanish before the bubble came. So a mirror that lost exactly
 * its head while the run goes on is held until the next record, and applied with it: the row
 * leaves and its delivered bubble appears in one update. A record that is the delivery
 * says so to the caller, which draws the copy without its entrance.
 *
 * A server that sent the record first is met the same way: a delivery with nothing held takes
 * the head off the shown list itself, and the mirror that follows matches it. A head that left
 * for another reason (a recall in another tab) leaves at the next record, or the next
 * `task_state`; one this page took back itself leaves at once (`forget`), and so does one that
 * interrupts the run, whose row is then the follow-ups' (pending-follow-ups.ts).
 */
import type { PendingFollowUpInfo, PendingSteeringInfo } from "@prismshadow/penguin-server/api";

export interface PendingSteering {
  /** What the queued tray shows now, oldest first. */
  readonly shown: readonly PendingSteeringInfo[];
  /**
   * A `task_state`'s mirror (`running`: the run is still going) and the follow-ups it came with.
   * True when what is shown changed.
   */
  mirror: (
    next: readonly PendingSteeringInfo[],
    running: boolean,
    followUps?: readonly PendingFollowUpInfo[],
  ) => boolean;
  /**
   * A main-session record went by; `delivered` when it is a `[user_steering]` text. True when a
   * queued row gave way to that delivery.
   */
  record: (delivered: boolean) => boolean;
  /** This page took the message back (recalled or interrupted): it leaves now. True when it was shown. */
  forget: (id: string) => boolean;
}

/** Whether `next` is `shown` without its first entry, and nothing else. */
function lostHead(shown: readonly PendingSteeringInfo[], next: readonly PendingSteeringInfo[]) {
  return shown.length === next.length + 1 && next.every((p, i) => p.id === shown[i + 1]!.id);
}

function sameList(a: readonly PendingSteeringInfo[], b: readonly PendingSteeringInfo[]): boolean {
  return (
    a.length === b.length &&
    a.every((p, i) => {
      const q = b[i]!;
      return (
        p.id === q.id &&
        p.text === q.text &&
        p.images === q.images &&
        p.audio === q.audio &&
        p.files === q.files
      );
    })
  );
}

export function createPendingSteering(): PendingSteering {
  let shown: readonly PendingSteeringInfo[] = [];
  /** A mirror waiting for the record of the head it lost (see the module header). */
  let held: readonly PendingSteeringInfo[] | null = null;
  return {
    get shown() {
      return shown;
    },
    mirror(next, running, followUps = []) {
      const waitsOn = followUps.some((p) => p.id === shown[0]?.id);
      if (running && held === null && lostHead(shown, next) && !waitsOn) {
        held = next;
        return false;
      }
      held = null;
      if (sameList(shown, next)) return false;
      shown = next;
      return true;
    },
    record(delivered) {
      if (held !== null) {
        shown = held;
        held = null;
        return delivered;
      }
      if (delivered && shown.length > 0) {
        shown = shown.slice(1);
        return true;
      }
      return false;
    },
    forget(id) {
      if (held !== null) held = held.filter((p) => p.id !== id);
      const kept = shown.filter((p) => p.id !== id);
      if (kept.length === shown.length) return false;
      shown = kept;
      return true;
    },
  };
}
