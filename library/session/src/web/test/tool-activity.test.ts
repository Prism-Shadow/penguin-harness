/**
 * What a tool row says of a call between its last argument and its output.
 *
 * - Given a call waiting behind another one's question, then nothing of it runs yet: its clock
 *   stands at the time its arguments took, and it cannot be moved to the background.
 * - Given the decision, or this reader's own answer before its record is back, then it runs and
 *   its clock with it.
 * - Given the reader is asked about the call, then the row waits.
 */
import { describe, expect, it } from "vitest";
import { toolActivity } from "@prismshadow/penguin-library-session/web/chat/tool-activity";
import type { ToolCallItem } from "@prismshadow/penguin-web/internal";

/** A call whose arguments took 3 seconds and are complete. */
const called = (more: Partial<ToolCallItem> = {}): ToolCallItem => ({
  kind: "tool_call",
  id: 1,
  toolCallId: "call_1",
  name: "exec_command",
  argumentsText: "{}",
  callStreaming: false,
  callComplete: true,
  argStartedAtMs: 1_000,
  callStartedAtMs: 4_000,
  output: "",
  outputStreaming: false,
  outputComplete: false,
  ...more,
});

describe("a complete call without its output", () => {
  it("stands still while it waits behind the calls made before it", () => {
    expect(toolActivity(called(), false)).toMatchObject({
      executing: false,
      duration: { live: false, ms: 3_000 },
    });
  });

  it("runs from its decision on", () => {
    const allowed = called({ decision: "allow", approvalAtMs: 60_000 });
    expect(toolActivity(allowed, false)).toMatchObject({
      executing: true,
      state: "running",
      duration: { live: true, sinceMs: 60_000, offsetMs: 3_000 },
    });
  });

  it("runs as soon as this reader allowed it", () => {
    expect(toolActivity(called({ localApprovalAtMs: 60_000 }), false).executing).toBe(true);
  });

  it("waits while the reader is asked about it", () => {
    expect(toolActivity(called(), true)).toMatchObject({
      executing: false,
      state: "waiting",
      duration: { live: false, ms: 3_000 },
    });
  });
});
