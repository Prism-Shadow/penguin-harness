import { describe, expect, it } from "vitest";
import {
  abortEvent,
  addTokenCounts,
  approvalDecision,
  assistantText,
  compactionEnd,
  emptyTokenCounts,
  isCompleteModelMessage,
  partialText,
  partialToolCallOutput,
  toolCallOutput,
  userText,
} from "../src/records/index.js";
import type { ToolCallOutputPayload } from "../src/records/index.js";

describe("builders", () => {
  it("stamps an ISO 8601 timestamp and correct shells", () => {
    const m = userText("hi");
    expect(m.type).toBe("model_msg");
    expect(m.payload.type).toBe("text");
    expect(m.payload.role).toBe("user");
    expect(new Date(m.timestamp).toISOString()).toBe(m.timestamp);
  });

  it("builds event messages", () => {
    const a = approvalDecision("allow", "call_1");
    expect(a.type).toBe("event_msg");
    expect(a.payload).toMatchObject({
      type: "approval_decision",
      decision: "allow",
      tool_call_id: "call_1",
    });
    expect(abortEvent().payload).toMatchObject({
      type: "abort",
      error_code: "user_abort",
    });
    expect(abortEvent("backoff_interrupted").payload).toMatchObject({
      type: "abort",
      error_code: "backoff_interrupted",
    });
  });

  it("toolCallOutput carries optional images and round-trips through JSON", () => {
    const dataUrl = "data:image/png;base64,AAAA";
    const msg = toolCallOutput({
      output: "image/png, 4 B",
      toolCallId: "call_img",
      status: "completed",
      images: [dataUrl],
    });
    expect(msg.payload).toMatchObject({
      type: "tool_call_output",
      role: "user",
      output: "image/png, 4 B",
      images: [dataUrl],
      tool_call_id: "call_img",
      status: "completed",
    });
    // A JSON serialization round-trip preserves images (same shape as Trace persistence / replay).
    const revived = JSON.parse(JSON.stringify(msg)) as { payload: ToolCallOutputPayload };
    expect(revived.payload.images).toEqual([dataUrl]);
    // The images field is not produced when omitted or given an empty array (absence means no
    // images; serialization does not carry an empty field).
    expect(
      "images" in toolCallOutput({ output: "x", toolCallId: "c", status: "completed" }).payload,
    ).toBe(false);
    expect(
      "images" in
        toolCallOutput({ output: "x", toolCallId: "c", status: "completed", images: [] }).payload,
    ).toBe(false);
  });

  it("toolCallOutput carries optional command metadata, preserves zero values, and omits empty metadata", () => {
    const msg = toolCallOutput({
      output: "[no output]",
      toolCallId: "call_cmd",
      status: "completed",
      command: {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 0,
      },
    });
    expect(msg.payload.command).toEqual({
      exit_code: 0,
      signal: null,
      background: false,
      raw_output_bytes: 0,
    });
    const revived = JSON.parse(JSON.stringify(msg)) as { payload: ToolCallOutputPayload };
    expect(revived.payload.command).toEqual({
      exit_code: 0,
      signal: null,
      background: false,
      raw_output_bytes: 0,
    });

    const bg = toolCallOutput({
      output: "[command running in background]",
      toolCallId: "call_bg",
      status: "completed",
      command: { background: true, process_id: "proc-abc", raw_output_bytes: 42 },
    });
    expect(bg.payload.command).toEqual({
      background: true,
      process_id: "proc-abc",
      raw_output_bytes: 42,
    });

    expect(
      "command" in toolCallOutput({ output: "ok", toolCallId: "c1", status: "completed" }).payload,
    ).toBe(false);
    expect(
      "command" in
        toolCallOutput({
          output: "ok",
          toolCallId: "c2",
          status: "completed",
          command: { process_id: "", raw_output_bytes: -1 },
        }).payload,
    ).toBe(false);
  });

  it("partialToolCallOutput delta carries optional images (whole image in one delta)", () => {
    const dataUrl = "data:image/png;base64,AAAA";
    const msg = partialToolCallOutput({
      eventType: "delta",
      toolCallId: "call_img",
      images: [dataUrl],
    });
    expect(msg.payload).toMatchObject({
      type: "partial_tool_call_output",
      event_type: "delta",
      output: "",
      images: [dataUrl],
      tool_call_id: "call_img",
    });
    // The images field is not produced when omitted or given an empty array (same as the complete message).
    expect("images" in partialToolCallOutput({ eventType: "delta", toolCallId: "c" }).payload).toBe(
      false,
    );
    expect(
      "images" in
        partialToolCallOutput({ eventType: "delta", toolCallId: "c", images: [] }).payload,
    ).toBe(false);
  });

  it("a compaction end that completed without a summary carries the hand-off, the Trace path only when there is one", () => {
    const degraded = { reason: "context", mode: "summarize", status: "completed" } as const;
    const text = "[context_summary]\nthe note\n[/context_summary]";
    expect(
      compactionEnd({
        ...degraded,
        errorCode: "rejected",
        handoff: { text, tracePath: "/traces/s_001.jsonl" },
      }).payload,
    ).toMatchObject({
      error_code: "rejected",
      handoff: { text, trace_path: "/traces/s_001.jsonl" },
    });
    // A Session that writes no Trace has no file to name; a full summary has no hand-off.
    expect(compactionEnd({ ...degraded, handoff: { text } }).payload.handoff).toEqual({ text });
    expect("handoff" in compactionEnd(degraded).payload).toBe(false);
  });

  it("adds token counts", () => {
    const a = { cache_read: 1, cache_write: 2, output: 3, total: 6 };
    const b = { cache_read: 10, cache_write: 20, output: 30, total: 60 };
    expect(addTokenCounts(a, b)).toEqual({
      cache_read: 11,
      cache_write: 22,
      output: 33,
      total: 66,
    });
    expect(emptyTokenCounts()).toEqual({
      cache_read: 0,
      cache_write: 0,
      output: 0,
      total: 0,
    });
  });
});

describe("isCompleteModelMessage", () => {
  it("distinguishes complete from partial model messages", () => {
    expect(isCompleteModelMessage(assistantText("done"))).toBe(true);
    expect(isCompleteModelMessage(partialText("delta", "x"))).toBe(false);
    expect(isCompleteModelMessage(approvalDecision("deny", "c"))).toBe(false);
  });
});
