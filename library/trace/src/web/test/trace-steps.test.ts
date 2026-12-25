/**
 * A round's records as steps (library/trace/src/web/traces/trace-steps.ts).
 *
 * - A call, the decision on it and its output are one step, where the call stands, also when
 *   other calls run beside it and the outputs come back in another order.
 * - An id used a second time starts a step of its own.
 * - A request's begin, usage and end are one step; the two ends of a compaction too.
 * - A record whose partner is not in the round is a step of its own; no record is lost.
 * - A call's time is its run, without the wait for the decision.
 * - A moment shared by a request's end and the call it asked for belongs to the call.
 */
import { describe, expect, it } from "vitest";
import type { AmspRecord } from "@prismshadow/amsp";
import {
  stepDurationMs,
  stepIndexAt,
  traceSteps,
  typeOf,
  type TraceStep,
} from "@prismshadow/penguin-library-trace/web/traces/trace-steps";

const at = (s: number): string => new Date(Date.UTC(2026, 9, 1, 0, 0, s)).toISOString();
const model = (s: number, type: string, more: object = {}): AmspRecord =>
  ({ timestamp: at(s), type: "model_msg", payload: { type, ...more } }) as unknown as AmspRecord;
const event = (s: number, type: string, more: object = {}): AmspRecord =>
  ({ timestamp: at(s), type: "event_msg", payload: { type, ...more } }) as unknown as AmspRecord;
const call = (s: number, id: string) => model(s, "tool_call", { tool_call_id: id });
const allow = (s: number, id: string) =>
  event(s, "approval_decision", { tool_call_id: id, decision: "allow" });
const output = (s: number, id: string) => model(s, "tool_call_output", { tool_call_id: id });

const shape = (steps: TraceStep[]): string[] =>
  steps.map((s) => `${s.kind}: ${s.records.map(typeOf).join(" ")}`);

describe("a round's records as steps", () => {
  it("joins each call with its decision and its output, whatever order they come back in", () => {
    const steps = traceSteps([
      call(1, "a"),
      call(2, "b"),
      allow(3, "a"),
      allow(4, "b"),
      output(5, "b"),
      output(9, "a"),
    ]);
    expect(shape(steps)).toEqual([
      "tool: tool_call approval_decision tool_call_output",
      "tool: tool_call approval_decision tool_call_output",
    ]);
    expect(steps.map(stepDurationMs)).toEqual([6000, 1000]);
  });

  it("starts a new step when an id is used again", () => {
    const steps = traceSteps([call(1, "a"), output(2, "a"), call(3, "a"), output(7, "a")]);
    expect(shape(steps)).toEqual([
      "tool: tool_call tool_call_output",
      "tool: tool_call tool_call_output",
    ]);
    expect(steps.map(stepDurationMs)).toEqual([1000, 4000]);
  });

  it("joins a request with its usage and its end, and a compaction with its end", () => {
    const steps = traceSteps([
      event(1, "request_begin"),
      model(2, "text", { role: "assistant" }),
      event(3, "token_usage"),
      event(4, "request_end"),
      event(5, "compaction_begin"),
      event(6, "request_begin"),
      event(7, "request_end"),
      event(9, "compaction_end"),
    ]);
    expect(shape(steps)).toEqual([
      "request: request_begin token_usage request_end",
      "record: text",
      "compaction: compaction_begin compaction_end",
      "request: request_begin request_end",
    ]);
    expect(steps.map(stepDurationMs)).toEqual([3000, undefined, 4000, 1000]);
  });

  it("keeps a record whose partner is not in the round, and loses none", () => {
    const rows = [
      output(1, "earlier"),
      event(2, "token_usage"),
      event(3, "mcp_connect_end"),
      event(4, "something_new"),
      call(5, "still-running"),
    ];
    const steps = traceSteps(rows);
    expect(steps.flatMap((s) => s.records)).toEqual(rows);
    expect(steps).toHaveLength(5);
    expect(steps.map(stepDurationMs)).toEqual(Array(5).fill(undefined));
  });

  it("gives a moment to the call, not to the request that ended with it", () => {
    const steps = traceSteps([
      event(1, "request_begin"),
      call(2, "a"),
      event(2, "request_end"),
      output(5, "a"),
    ]);
    expect(stepIndexAt(steps, at(2))).toBe(1);
    expect(stepIndexAt(steps, at(5))).toBe(1);
    expect(stepIndexAt(steps, at(1))).toBe(0);
    expect(stepIndexAt(steps, at(8))).toBe(-1);
  });
});
