/**
 * Reading the Task records (`task_begin` / `task_end`, see TaskBeginPayload) back out of a
 * message sequence.
 *
 * Task records are written by the Session straight to the current Trace file and never open a
 * new one. When a Task ends on a completed compaction, its `task_end` — and the next Task's
 * `task_begin` — therefore land in the old file, behind the `compaction_end` that closed it:
 * the summary exists only there until the next context's first message opens the new file.
 * Whether a file's context is closed is therefore read past them (see context-state.ts), so a
 * restart in that window still finds the summary.
 *
 * Browser-safe: the Web App reads the same records off the same envelopes.
 */
import { isEventMessage } from "./types.js";
import type { AmspRecord } from "./types.js";

/** Whether `msg` is a `task_begin` or a `task_end` (of any Session — origin is not checked). */
export function isTaskRecord(msg: AmspRecord): boolean {
  if (!isEventMessage(msg)) return false;
  const t = (msg.payload as { type?: string }).type;
  return t === "task_begin" || t === "task_end";
}

/** Whether `msg` is a `task_begin` (of any Session — origin is not checked). */
export function isTaskBegin(msg: AmspRecord): boolean {
  return isEventMessage(msg) && (msg.payload as { type?: string }).type === "task_begin";
}

/** A Session's run state as its own Trace reads (see taskRunState). */
export interface TaskRunState {
  /** The last `task_begin` has no closing record behind it: a Task is open, so the Session runs. */
  running: boolean;
  /** The `timestamp` of the last `task_begin`; absent when the records hold none. */
  taskBeganAt?: string;
  /** The `timestamp` of the record that closed the last Task (its `task_end`, else its `abort`); absent while it is open. */
  lastTaskEnd?: string;
}

/**
 * Whether a Session is running, read from its own records alone: running iff its last
 * `task_begin` has no `task_end` or `abort` behind it. Records of other Sessions (any `origin`)
 * are skipped, so a parent's stream with its children's records spliced in reads as the
 * parent's own. Records from before the Task pair existed hold no `task_begin` and read as not
 * running.
 *
 * The one derivation every reader shares: the Web App (a child's records on the parent's page),
 * the server's subagent listing and the CLI. A Task a process exit left open stays open in the
 * Trace until the server that loads the Session again closes it with an `abort` (see
 * TraceService.sealInterruptedTask); only the records decide, never a runtime's memory.
 */
export function taskRunState(records: readonly AmspRecord[]): TaskRunState {
  let running = false;
  let taskBeganAt: string | undefined;
  let lastTaskEnd: string | undefined;
  for (const record of records) {
    if (record.origin !== undefined && record.origin.length > 0) continue;
    if (!isEventMessage(record)) continue;
    const type = (record.payload as { type?: string }).type;
    if (type === "task_begin") {
      running = true;
      taskBeganAt = record.timestamp;
      lastTaskEnd = undefined;
    } else if ((type === "task_end" || type === "abort") && taskBeganAt !== undefined) {
      running = false;
      lastTaskEnd = record.timestamp;
    }
  }
  return {
    running,
    ...(taskBeganAt !== undefined ? { taskBeganAt } : {}),
    ...(lastTaskEnd !== undefined ? { lastTaskEnd } : {}),
  };
}
