/**
 * A round's records as steps (library/trace/src/web/traces/trace-steps.ts): a call, the decision on it
 * and its output are one step in whatever order they come back, and no record is lost.
 */
import { describe, expect, it } from "vitest";
import type { AmspRecord } from "@prismshadow/amsp";
import {
  stepDurationMs,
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
});
