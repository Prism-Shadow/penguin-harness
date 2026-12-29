/** Which subagents wait for the person (lib/waiting-subagents.ts). */
import { describe, expect, it } from "vitest";
import { approvalKey } from "@prismshadow/penguin-web/internal";
import {
  waitingCalls,
  waitingSubagents,
  waitingWithin,
} from "@prismshadow/penguin-library-session/web/lib/waiting-subagents";

describe("waitingSubagents", () => {
  it("lists the subagents that wait in the order they asked, never the main conversation", () => {
    const waiting = waitingSubagents([
      approvalKey([], "main-call"),
      approvalKey(["b", "deep"], "1"),
      approvalKey(["a"], "2"),
      approvalKey(["b", "deep"], "3"),
    ]);
    expect(waiting).toEqual([
      { sessionId: "deep", origin: ["b", "deep"], count: 2 },
      { sessionId: "a", origin: ["a"], count: 1 },
    ]);
    expect(waitingCalls(waiting)).toBe(3);
  });

  it("counts what waits in a subagent and below it", () => {
    const waiting = waitingSubagents([
      approvalKey(["a", "b"], "call_1"),
      approvalKey(["a"], "call_2"),
      approvalKey(["c"], "call_3"),
    ]);
    expect([[], ["a"], ["a", "b"], ["b"]].map((origin) => waitingWithin(waiting, origin))).toEqual([
      3, 2, 1, 0,
    ]);
  });
});
