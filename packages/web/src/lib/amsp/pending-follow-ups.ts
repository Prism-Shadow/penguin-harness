/**
 * The follow-ups the page shows as queued: messages that wait for the run to end, the ones that
 * interrupted it first. Each row gives way to its message in the transcript.
 *
 * The source is the server's queue on every `task_state`. What this adds is the hand-over, as
 * pending-steering.ts does for steering: the run that takes the head of the queue says so before
 * it has recorded the message, up to seconds before when a tool server connects first. Taking the
 * shorter queue at once would leave the page without the message until then. So the head stays,
 * marked `starting` (nothing can be done with it any more), and leaves with the run's first record
 * of the conversation, or with the run. An older server sends that record first, with the Session
 * still at rest: the head leaves with it all the same.
 */
import type { PendingFollowUpInfo, SessionStatus } from "@prismshadow/penguin-server/api";

/** A queued follow-up; `starting` once a run has taken it and has not recorded it yet. */
export interface WaitingFollowUp extends PendingFollowUpInfo {
  starting?: true;
}

export interface PendingFollowUps {
  /** What the queue's rows show now, the next to start first. */
  readonly shown: readonly WaitingFollowUp[];
  /** A `task_state`'s queue and state. True when what is shown changed. */
  mirror: (next: readonly PendingFollowUpInfo[], state: SessionStatus) => boolean;
  /** The run recorded something of the conversation, its input first. True when a row gave way. */
  record: () => boolean;
}

function sameRows(a: readonly WaitingFollowUp[], b: readonly WaitingFollowUp[]): boolean {
  return (
    a.length === b.length &&
    a.every((p, i) => {
      const q = b[i]!;
      return (
        p.id === q.id &&
        p.text === q.text &&
        p.images === q.images &&
        p.files === q.files &&
        p.interrupt === q.interrupt &&
        p.starting === q.starting
      );
    })
  );
}

export function createPendingFollowUps(): PendingFollowUps {
  let queue: readonly PendingFollowUpInfo[] = [];
  let state: SessionStatus | null = null;
  let starting: PendingFollowUpInfo | null = null;
  let shown: readonly WaitingFollowUp[] = [];
  const show = (): boolean => {
    const next = starting === null ? queue : [{ ...starting, starting: true as const }, ...queue];
    if (sameRows(shown, next)) return false;
    shown = next;
    return true;
  };
  return {
    get shown() {
      return shown;
    },
    mirror(next, now) {
      const head = queue[0];
      // Only a run that starts takes the head. Gone at any other moment, it was taken back.
      if (now !== "running") starting = null;
      else if (state === "idle" && head !== undefined && !next.some((p) => p.id === head.id))
        starting = head;
      queue = next;
      state = now;
      return show();
    },
    record() {
      if (state === "idle") queue = queue.slice(1);
      starting = null;
      return show();
    },
  };
}
