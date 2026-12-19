import { describe, expect, it } from "vitest";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  partialToolCallOutput,
  requestBegin,
  requestEnd,
  sessionMeta,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import type { AmspRecord, TokenCounts, ToolCallOutputPayload } from "@prismshadow/amsp/records";
import { transcribeToolCallOutput } from "@prismshadow/amsp/markers";
import { projectHookOutput } from "../src/internal/hook-projection.js";
import { parseTraceLines, resumeTrace } from "../src/trace/resume.js";
import { buildCompactionHandoff } from "../src/engine/compaction-carry.js";
import { REJECTED_IMAGE_NOTE } from "../src/engine/rejected-images.js";
import { groupHistoryToUniMessages } from "../src/llm/index.js";

const usage = (total: number): TokenCounts => ({
  cache_read: 0,
  cache_write: 0,
  output: 1,
  total,
});

function meta(): AmspRecord {
  return sessionMeta({
    session_id: "session-2026-12-18-10-00-00-deadbeef",
    provider: "anthropic",
    model_id: "claude-sonnet-4-6",
    model_context_window: 200000,
    system_prompt: "SP",
    agent_state: "/agent/state",
    workspace: "/ws",
    source: "user",
  });
}

describe("projectHookOutput", () => {
  it("returns a shallow projected copy for valid complete tool_call_output and preserves raw record, status, images, origin, and fidelity", () => {
    const raw: AmspRecord<ToolCallOutputPayload> = {
      ...toolCallOutput({
        output: "SECRET=raw-token",
        toolCallId: "tc1",
        status: "fatal",
        images: ["data:image/png;base64,AAAA"],
      }),
      origin: ["child-1"],
      hook_projection: { output: "[redacted]", source: "sha256:abc123" },
    };
    const withFidelity = {
      ...raw,
      payload: { ...raw.payload, fidelity: { sig: "v1" } },
    } as AmspRecord<ToolCallOutputPayload>;

    const projected = projectHookOutput(withFidelity);

    expect(projected).not.toBe(withFidelity);
    expect(projected.payload).not.toBe(withFidelity.payload);
    expect(projected.payload.output).toBe("[redacted]");
    expect(projected.payload.status).toBe("fatal");
    expect(projected.payload.tool_call_id).toBe("tc1");
    expect(projected.payload.images).toEqual(["data:image/png;base64,AAAA"]);
    expect((projected.payload as { fidelity?: unknown }).fidelity).toEqual({ sig: "v1" });
    expect(projected.origin).toEqual(["child-1"]);
    expect(projected.hook_projection).toEqual({ output: "[redacted]", source: "sha256:abc123" });
    // Original raw record is never mutated.
    expect(withFidelity.payload.output).toBe("SECRET=raw-token");
  });

  it("supports empty-string projected replacement text", () => {
    const raw: AmspRecord<ToolCallOutputPayload> = {
      ...toolCallOutput({ output: "noisy output", toolCallId: "tc1", status: "completed" }),
      hook_projection: { output: "", source: "sha256:empty" },
    };
    const projected = projectHookOutput(raw);
    expect(projected.payload.output).toBe("");
    expect(raw.payload.output).toBe("noisy output");
  });

  it("returns the original record unchanged for non-tool outputs, partials, absent, identical, or malformed projections", () => {
    const base = toolCallOutput({ output: "raw", toolCallId: "tc1", status: "completed" });
    const partial: AmspRecord = {
      ...partialToolCallOutput({ eventType: "delta", output: "chunk", toolCallId: "tc1" }),
      hook_projection: { output: "ignored", source: "sha256:p" },
    };
    const textRec: AmspRecord = {
      ...userText("hello"),
      hook_projection: { output: "ignored", source: "sha256:t" },
    };
    const eventRec: AmspRecord = {
      ...requestBegin(),
      hook_projection: { output: "ignored", source: "sha256:e" },
    };
    const same: AmspRecord<ToolCallOutputPayload> = {
      ...base,
      hook_projection: { output: "raw", source: "sha256:same" },
    };
    const badOutput = {
      ...base,
      hook_projection: { output: 42, source: "sha256:bad" },
    } as unknown as AmspRecord<ToolCallOutputPayload>;
    const badSource = {
      ...base,
      hook_projection: { output: "proj" },
    } as unknown as AmspRecord<ToolCallOutputPayload>;
    const nullProj = {
      ...base,
      hook_projection: null,
    } as unknown as AmspRecord<ToolCallOutputPayload>;

    expect(projectHookOutput(base)).toBe(base);
    expect(projectHookOutput(partial)).toBe(partial);
    expect(projectHookOutput(textRec)).toBe(textRec);
    expect(projectHookOutput(eventRec)).toBe(eventRec);
    expect(projectHookOutput(same)).toBe(same);
    expect(projectHookOutput(badOutput)).toBe(badOutput);
    expect(projectHookOutput(badSource)).toBe(badSource);
    expect(projectHookOutput(nullProj)).toBe(nullProj);
  });
});

describe("trace replay with recorded hook projections", () => {
  it("feeds projected outputs to model history and carryOver while keeping renderMessages and raw trace readers intact", () => {
    const firstOut: AmspRecord<ToolCallOutputPayload> = {
      ...toolCallOutput({ output: "RAW-1", toolCallId: "tc1", status: "completed" }),
      hook_projection: { output: "PROJ-1", source: "sha256:h1" },
    };
    const secondOut: AmspRecord<ToolCallOutputPayload> = {
      ...toolCallOutput({ output: "RAW-2", toolCallId: "tc2", status: "fatal" }),
      hook_projection: { output: "PROJ-2", source: "sha256:h2" },
    };
    const traceRecords: AmspRecord[] = [
      meta(),
      userText("run tools"),
      requestBegin(),
      thinkingMessage("plan", { signature: "sig-think" }),
      toolCall({ name: "exec_command", arguments: '{"cmd":"a"}', toolCallId: "tc1" }),
      requestEnd("completed"),
      tokenUsage(usage(10), usage(10)),
      firstOut,
      requestBegin(),
      toolCall({ name: "exec_command", arguments: '{"cmd":"b"}', toolCallId: "tc2" }),
      requestEnd("completed"),
      tokenUsage(usage(20), usage(20)),
      secondOut,
    ];

    // Round-trip through JSONL like disk Trace persistence.
    const rawJsonl = `${traceRecords.map((r) => JSON.stringify(r)).join("\n")}\n`;
    const parsed = parseTraceLines(rawJsonl);
    expect((parsed[7]!.payload as ToolCallOutputPayload).output).toBe("RAW-1");
    expect(parsed[7]!.hook_projection).toEqual({ output: "PROJ-1", source: "sha256:h1" });

    const resumed = resumeTrace(parsed);

    // Model-facing history consumes recorded projection and preserves thinking fidelity.
    const histOut = resumed.history.find(
      (m) => m.payload.type === "tool_call_output",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(histOut.payload.output).toBe("PROJ-1");
    expect(histOut.payload.status).toBe("completed");
    const histThink = resumed.history.find((m) => m.payload.type === "thinking");
    expect((histThink?.payload as { fidelity?: unknown }).fidelity).toEqual({
      signature: "sig-think",
    });

    // Converted UniMessages for setHistory carry the projected text.
    const uni = groupHistoryToUniMessages(resumed.history);
    const toolResult = uni
      .flatMap((m) => m.content_items)
      .find((c) => c.type === "tool_result.done");
    expect(toolResult).toEqual({ type: "tool_result.done", text: "PROJ-1", tool_call_id: "tc1" });

    // Model-facing carryOver consumes recorded projection while preserving status.
    expect(resumed.carryOver).toHaveLength(1);
    const carried = resumed.carryOver[0]!.payload as ToolCallOutputPayload;
    expect(carried.output).toBe("PROJ-2");
    expect(carried.status).toBe("fatal");

    // Raw render view and parsed trace records keep original raw outputs immutable.
    const renderedOutputs = resumed.renderMessages
      .filter((m) => (m.payload as { type?: string }).type === "tool_call_output")
      .map((m) => ({
        output: (m.payload as ToolCallOutputPayload).output,
        projection: m.hook_projection,
      }));
    expect(renderedOutputs).toEqual([
      { output: "RAW-1", projection: { output: "PROJ-1", source: "sha256:h1" } },
      { output: "RAW-2", projection: { output: "PROJ-2", source: "sha256:h2" } },
    ]);
    expect((parsed[7]!.payload as ToolCallOutputPayload).output).toBe("RAW-1");
    expect((parsed[12]!.payload as ToolCallOutputPayload).output).toBe("RAW-2");
  });

  it("applies image_rejected replacement on top of the projected tool output", () => {
    const out: AmspRecord<ToolCallOutputPayload> = {
      ...toolCallOutput({
        output: "RAW-IMG",
        toolCallId: "tc1",
        images: ["data:image/png;base64,iVBORw0KGgo="],
        status: "completed",
      }),
      hook_projection: { output: "PROJ-IMG", source: "sha256:img" },
    };
    const resumed = resumeTrace([
      meta(),
      userText("inspect"),
      requestBegin(),
      toolCall({ name: "read_file", arguments: "{}", toolCallId: "tc1" }),
      requestEnd("completed"),
      out,
      requestBegin(),
      requestEnd("retryable", { errorCode: "image_rejected", errorMessage: "bad image" }),
      requestBegin(),
      assistantText("could not view image"),
      requestEnd("completed"),
    ]);

    const histOut = resumed.history.find(
      (m) => m.payload.type === "tool_call_output",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(histOut.payload.output).toBe(`PROJ-IMG\n${REJECTED_IMAGE_NOTE}`);
    expect(histOut.payload.images).toBeUndefined();
    // Raw record in renderMessages keeps raw output and original image.
    const renderOut = resumed.renderMessages.find(
      (m) => (m.payload as { type?: string }).type === "tool_call_output",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(renderOut.payload.output).toBe("RAW-IMG");
    expect(renderOut.payload.images).toEqual(["data:image/png;base64,iVBORw0KGgo="]);
  });

  it("quotes projected tool outputs in compaction handoff notes without mutating raw trace", () => {
    const out: AmspRecord<ToolCallOutputPayload> = {
      ...toolCallOutput({ output: "RAW-SECRET", toolCallId: "tc1", status: "completed" }),
      hook_projection: { output: "SAFE-SUMMARY", source: "sha256:handoff" },
    };
    const file: AmspRecord[] = [
      meta(),
      userText("check logs"),
      requestBegin(),
      toolCall({ name: "exec_command", arguments: '{"cmd":"cat log"}', toolCallId: "tc1" }),
      requestEnd("completed"),
      tokenUsage(usage(100), usage(100)),
      out,
      compactionBegin({ reason: "context", mode: "summarize", context: 100, turns: 1 }),
      userText("COMPACT NOW"),
      requestBegin(),
      requestEnd("fatal", { errorCode: "rejected", errorMessage: "too long" }),
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        errorCode: "rejected",
        errorMessage: "too long",
      }),
    ];

    const note = buildCompactionHandoff(file, { template: "{{LAST_TURN}}" });
    expect(note).toContain(transcribeToolCallOutput("tc1", "completed", "SAFE-SUMMARY"));
    expect(note).not.toContain("RAW-SECRET");
    expect(out.payload.output).toBe("RAW-SECRET");
  });
});
