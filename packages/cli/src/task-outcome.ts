/**
 * How a watched Task ended, read from the main Session's records as they stream — the rules
 * AMSP's `RunCollector` reads a finished run by, minus what a watcher that may have joined
 * mid-run cannot know:
 *
 * 1. a `task_begin` this watcher saw that no `task_end` closed: the run did not reach its end,
 *    a failure of the server's (`internal`);
 * 2. an `abort`: aborted, with its cause (the turn cap's is `max_turns`);
 * 3. the last `request_end` or `compaction_end` that is not `completed` and plans no retry (no
 *    `retry_in_ms`), unless a later Request went on: `aborted` stays aborted, anything else is
 *    a failure with that record's error;
 * 4. otherwise completed.
 *
 * A `fatal` or exhausted Request ends a run without an `abort` event, so a watcher that only
 * looked for `abort` reported such a run as completed. Inside a compaction's span its own
 * Requests decide nothing — its `compaction_end` speaks for it — and its summary text is not
 * the run's reply. Child Sessions' records (with `origin`) never decide anything.
 */
import type {
  AbortPayload,
  AmspRecord,
  CompactionEndPayload,
  RequestEndPayload,
} from "@prismshadow/penguin-core";

/** Why a Task did not complete, as its record says. */
export interface TaskError {
  code: string;
  message: string;
}

export type TaskEnd =
  | { status: "completed" }
  | { status: "aborted"; error: TaskError }
  | { status: "failed"; error: TaskError };

const isMain = (rec: AmspRecord): boolean => (rec.origin?.length ?? 0) === 0;

function errorOf(
  p: { error_code?: string; error_message?: string },
  fallback: TaskError,
): TaskError {
  if (p.error_code === undefined && p.error_message === undefined) return fallback;
  return { code: p.error_code ?? fallback.code, message: p.error_message ?? "" };
}

/** The last Task in a Session's whole history. */
export interface LastRun {
  end: TaskEnd;
  /** Nothing closes it: it is still under way, or what ran it is gone, and then `end` holds. */
  open: boolean;
}

/**
 * How the last Task in a Session's whole history ended, or null when that is not told: before the
 * first Task, and in a history written before Tasks were recorded. What comes after the Task's own
 * end, such as a compaction somebody started by hand, decides nothing.
 */
export function lastRunEnd(records: readonly AmspRecord[]): LastRun | null {
  const is = (rec: AmspRecord, type: string): boolean =>
    isMain(rec) && rec.type === "event_msg" && (rec.payload as { type?: string }).type === type;
  const begin = records.findLastIndex((rec) => is(rec, "task_begin"));
  if (begin === -1) return null;
  const outcome = new TaskOutcome();
  // A restart closes the Task it cut off with an `abort` alone.
  let stopped = false;
  for (const rec of records.slice(begin)) {
    outcome.add(rec);
    if (is(rec, "abort")) stopped = true;
    if (is(rec, "task_end")) return { end: outcome.end(), open: false };
  }
  return { end: outcome.end({ abortCloses: true }), open: !stopped };
}

export class TaskOutcome {
  /** The main Session's Task as this watcher saw it: no `task_begin` seen, one open, or closed. */
  private task: "unseen" | "open" | "closed" = "unseen";
  private abort: TaskError | null = null;
  private terminal: { status: "aborted" | "failed"; error: TaskError } | null = null;
  private inCompaction = false;

  /** Whether the main Session is inside a compaction's span: its text is the summary, not a reply. */
  get compacting(): boolean {
    return this.inCompaction;
  }

  add(rec: AmspRecord): void {
    if (!isMain(rec) || rec.type !== "event_msg") return;
    const type = (rec.payload as { type?: string }).type;
    switch (type) {
      case "task_begin":
        // A later Task of the same watch (a background report's, a stop hook's continuation)
        // is decided by its own records: the outcome is the last Task's, as RunCollector's.
        this.task = "open";
        this.abort = null;
        this.terminal = null;
        return;
      case "task_end":
        this.task = "closed";
        return;
      case "abort": {
        const p = rec.payload as AbortPayload;
        this.abort = {
          code: p.error_code ?? "user_abort",
          message: p.error_message ?? p.reason ?? "",
        };
        return;
      }
      case "request_begin":
        // The run went on: a failure before it was not its end.
        if (!this.inCompaction) this.terminal = null;
        return;
      case "request_end": {
        if (this.inCompaction) return;
        this.settle(rec.payload as RequestEndPayload, "request_failed");
        return;
      }
      case "compaction_begin":
        this.inCompaction = true;
        return;
      case "compaction_end":
        this.inCompaction = false;
        this.settle(rec.payload as CompactionEndPayload, "compaction_failed");
        return;
    }
  }

  private settle(p: RequestEndPayload | CompactionEndPayload, code: string): void {
    if (p.status === "completed" || p.retry_in_ms !== undefined) return;
    const status = p.status === "aborted" ? "aborted" : "failed";
    this.terminal = { status, error: errorOf(p, { code, message: "" }) };
  }

  /** The Task's end, once its run is over (the Session went idle). */
  end({ abortCloses = false } = {}): TaskEnd {
    if (this.task === "open" && !(abortCloses && this.abort !== null)) {
      return {
        status: "failed",
        error: { code: "internal", message: "The run did not reach its end." },
      };
    }
    if (this.abort !== null) return { status: "aborted", error: this.abort };
    if (this.terminal !== null) return this.terminal;
    return { status: "completed" };
  }
}
