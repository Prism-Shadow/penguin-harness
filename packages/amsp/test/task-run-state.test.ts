/**
 * Whether a Session runs, read from its own records (taskRunState):
 *
 * - Given a Task whose task_begin has nothing closing it, then the Session is running.
 * - Given a Task closed by task_end, or by an abort a shutdown or crash recovery wrote, then it
 *   is not, and the close's time is reported.
 * - Given a newer task_begin behind a closed Task, then the newer one decides.
 * - Given a parent's stream with a child's records spliced in, then only the parent's own count.
 * - Given records from before the Task pair existed, then nothing is running.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  assistantText,
  taskBegin,
  taskEnd,
  taskRunState,
  userText,
  withOrigin,
} from "../src/records/index.js";
import type { AmspRecord } from "../src/records/index.js";

/** A record stamped at a given time, so the reported times can be checked. */
function at<M extends AmspRecord>(record: M, timestamp: string): M {
  return { ...record, timestamp };
}

describe("taskRunState", () => {
  it("reads a Session whose last Task has not closed as running, since that Task began", () => {
    const state = taskRunState([
      at(taskBegin(), "2026-12-18T10:00:00.000Z"),
      userText("survey the logs"),
    ]);
    expect(state).toEqual({ running: true, taskBeganAt: "2026-12-18T10:00:00.000Z" });
  });

  it("reads a Task closed by task_end as finished, with when it closed", () => {
    const state = taskRunState([
      at(taskBegin(), "2026-12-18T10:00:00.000Z"),
      userText("survey the logs"),
      assistantText("done"),
      at(taskEnd(), "2026-12-18T10:05:00.000Z"),
    ]);
    expect(state).toEqual({
      running: false,
      taskBeganAt: "2026-12-18T10:00:00.000Z",
      lastTaskEnd: "2026-12-18T10:05:00.000Z",
    });
  });

  it("reads a Task an abort closed as finished, even with no task_end behind it", () => {
    const state = taskRunState([
      at(taskBegin(), "2026-12-18T10:00:00.000Z"),
      userText("survey the logs"),
      at(abortEvent("server_shutdown"), "2026-12-18T11:00:00.000Z"),
    ]);
    expect(state.running).toBe(false);
    expect(state.lastTaskEnd).toBe("2026-12-18T11:00:00.000Z");
  });

  it("lets a newer Task decide over a closed one", () => {
    const state = taskRunState([
      taskBegin(),
      taskEnd(),
      at(taskBegin(), "2026-12-18T12:00:00.000Z"),
      userText("again"),
    ]);
    expect(state).toEqual({ running: true, taskBeganAt: "2026-12-18T12:00:00.000Z" });
  });

  it("counts only the Session's own records, never a child's spliced into its stream", () => {
    const child = "session-child";
    const parentDone = [taskBegin(), userText("delegate"), taskEnd()];
    expect(taskRunState([...parentDone, withOrigin(taskBegin(), child)]).running).toBe(false);
    const parentOpen = [taskBegin(), userText("delegate")];
    expect(taskRunState([...parentOpen, withOrigin(taskEnd(), child)]).running).toBe(true);
  });

  it("reads records with no Task pair as not running", () => {
    expect(taskRunState([userText("hi"), assistantText("hello")])).toEqual({ running: false });
    expect(taskRunState([])).toEqual({ running: false });
  });
});
