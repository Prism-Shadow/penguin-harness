/**
 * When a tool call is over, for every reader that keeps the open ones.
 *
 * - Given a call that waits for a decision, then its output, the end of a Request that did not
 *   complete, the next Request and an abort each end it; the end of a completed Request does not.
 * - Given a call that was allowed, then a failed Request leaves it running, until its output.
 * - Given a child Session, then its records end its own calls and nobody else's.
 * - Given an open question, then a decision ends it too, whoever made it.
 * - Given an aborted output, then the call never ran unless somebody had decided it.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  approvalDecision,
  endsCall,
  endsQuestion,
  neverRan,
  partialToolCallOutput,
  requestBegin,
  requestEnd,
  toolCallOutput,
  withOrigin,
} from "../src/records/index.js";
import type { AmspRecord } from "../src/records/index.js";

const output = (toolCallId: string) =>
  toolCallOutput({ output: "x", toolCallId, status: "completed" });
const main = { toolCallId: "c1" };

describe("a call nobody has decided", () => {
  it.each([
    ["its output", output("c1")],
    ["its Request failing", requestEnd("retryable")],
    ["its Request being stopped", requestEnd("aborted")],
    ["the next Request", requestBegin()],
    ["an abort", abortEvent()],
  ])("is over with %s", (_what, record) => {
    expect(endsCall(record, main, false)).toBe(true);
    expect(endsQuestion(record, main)).toBe(true);
  });

  it.each([
    ["its Request completing", requestEnd("completed")],
    [
      "its Request ending in an old Trace, which does not say how",
      { payload: { type: "request_end" } } as AmspRecord,
    ],
    ["another call's output", output("c2")],
    [
      "a part of an output",
      partialToolCallOutput({ eventType: "delta", toolCallId: "c1", output: "x" }),
    ],
  ])("stays open through %s", (_what, record) => {
    expect(endsCall(record, main, false)).toBe(false);
    expect(endsQuestion(record, main)).toBe(false);
  });

  it("is still open once it is allowed, though its question is not", () => {
    expect(endsQuestion(approvalDecision("allow", "c1"), main)).toBe(true);
    expect(endsQuestion(approvalDecision("allow", "c2"), main)).toBe(false);
    expect(endsCall(approvalDecision("allow", "c1"), main, false)).toBe(false);
  });
});

describe("a call that was allowed", () => {
  it("outlives the failure of its Request, and ends with its output", () => {
    expect(endsCall(requestEnd("retryable"), main, true)).toBe(false);
    expect(endsCall(output("c1"), main, true)).toBe(true);
    expect(endsCall(requestBegin(), main, true)).toBe(true);
  });
});

describe("the calls of a parent and its children", () => {
  const child = { toolCallId: "c1", origin: ["child"] };

  it("end with the records of their own Session alone", () => {
    for (const record of [output("c1"), requestEnd("fatal"), requestBegin(), abortEvent()]) {
      const fromChild = withOrigin(record, "child");
      expect([endsCall(fromChild, child, false), endsCall(fromChild, main, false)]).toEqual([
        true,
        false,
      ]);
      expect(endsCall(record, child, false)).toBe(false);
      expect(endsCall(withOrigin(fromChild, "outer"), child, false)).toBe(false);
    }
  });
});

describe("an aborted output", () => {
  it("means that the call never ran only when nobody had decided it", () => {
    expect(neverRan("aborted", false)).toBe(true);
    expect(neverRan("aborted", true)).toBe(false);
    expect(neverRan("completed", false)).toBe(false);
  });
});
