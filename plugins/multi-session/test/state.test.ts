/**
 * Where a worker stands: every state from its records, the order they count in, and how a run
 * ended by its own Trace.
 */
import { describe, expect, it } from "vitest";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { endingOf, standing } from "../src/server/state.js";
import type { WorkerFacts } from "../src/server/state.js";

const at = (minute: number) => `2026-12-27T10:${String(minute).padStart(2, "0")}:00.000Z`;
/** A message at 1, the run it started from 1 to 9, ended by itself. */
const over: WorkerFacts = {
  running: false,
  approvals: 0,
  turnAt: at(1),
  beganAt: at(1),
  endedAt: at(9),
  ending: { kind: "completed" },
};
const report = { kind: "done", text: "Cart fixed", at: at(8) } as const;

describe("where a worker stands", () => {
  it("is what it reported once its run is over, and not before", () => {
    expect(standing({ ...over, report })).toEqual({ state: "done", line: "Cart fixed", at: at(8) });
    expect(standing({ ...over, report, running: true })).toMatchObject({ state: "working" });
  });

  it("is not what it reported before the last message", () => {
    expect(standing({ ...over, report: { ...report, at: at(0) } }).state).toBe("unreported");
  });

  it("is not guessed when the run ended without a report", () => {
    expect(standing(over)).toEqual({ state: "unreported", at: at(9) });
    expect(standing({ running: false, approvals: 0 })).toEqual({ state: "new" });
  });

  it("is stopped after a person stopped it, whatever it had reported", () => {
    expect(standing({ ...over, report, ending: { kind: "stopped" } }).state).toBe("stopped");
  });

  it("waits for an approval even while it runs", () => {
    expect(standing({ ...over, running: true, approvals: 1 }).state).toBe("approval");
  });

  it("is checked until it runs again, and keeps its result", () => {
    expect(standing({ ...over, report, checkedAt: at(10) })).toMatchObject({
      state: "checked",
      line: "Cart fixed",
    });
    expect(
      standing({
        ...over,
        turnAt: at(11),
        beganAt: at(11),
        endedAt: at(12),
        checkedAt: at(10),
      }).state,
    ).toBe("unreported");
  });
});

const record = (payload: object, origin?: string[]) =>
  ({ type: "event_msg", payload, ...(origin ? { origin } : {}) }) as unknown as AmspRecord;
const began = record({ type: "task_begin" });
const ended = record({ type: "task_end" });

describe("how a run ended", () => {
  it("tells a restart, a stop, the turn cap and a failed request apart", () => {
    const abort = (error_code: string, error_message?: string) =>
      endingOf([began, record({ type: "abort", error_code, error_message }), ended]);
    expect(abort("server_shutdown")).toEqual({ kind: "cut_off" });
    expect(abort("user_abort")).toEqual({ kind: "stopped" });
    expect(abort("max_turns", "Reached 100 turns")).toEqual({
      kind: "failed",
      message: "Reached 100 turns",
    });
    expect(
      endingOf([
        began,
        record({ type: "request_end", status: "fatal", error_message: "No balance" }),
        ended,
      ]),
    ).toEqual({ kind: "failed", message: "No balance" });
  });

  it("goes by the last request, and by the worker's own records", () => {
    expect(
      endingOf([
        began,
        record({ type: "request_end", status: "retryable" }),
        record({ type: "request_end", status: "completed" }),
        record({ type: "request_end", status: "fatal" }, ["a-subagent"]),
        ended,
      ]),
    ).toEqual({ kind: "completed" });
  });

  it("does not read an earlier run's end", () => {
    expect(
      endingOf([
        record({ type: "abort", error_code: "user_abort" }),
        ended,
        began,
        record({ type: "request_end", status: "completed" }),
        ended,
      ]),
    ).toEqual({ kind: "completed" });
  });
});
