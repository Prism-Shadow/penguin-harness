/**
 * Background child and nested grandchild stream lifecycle across parent `endTask` and
 * authoritative `task_state` child stops in `Transcript`.
 *
 * Scenarios:
 * - Given a running parent with open main streams and a running background child (plus nested
 *   grandchild) with active tool calls, pending approval, streaming output, and partial text/thinking,
 *   when the parent reaches `task_state: idle` with `child.running = true` and `endTask` runs,
 *   then main streams settle and abort unreturned main tools while child and grandchild streams
 *   stay open and converge subsequent decisions, output deltas, and final text cleanly.
 * - Given an idle parent with running child and grandchild streams (including open text, thinking,
 *   streaming tool calls, pending approvals, compaction, and MCP connect), when `onTaskState`
 *   reports authoritative stop (`running: false` or omitted `subagents`), then all stopped child
 *   and grandchild activity closes and clears pending approvals without retaining stale open state.
 * - Given a running parent with a tracked background child and an untracked synchronous child
 *   (plus grandchildren), when `onTaskState` stops the background child while parent stays running,
 *   only the stopped subtree closes; when parent later ends with no running subagents, regular
 *   `endTask` closes both the main scope and nested non-running subagent subtrees recursively.
 */
import {
  assistantText,
  compactionBegin,
  mcpConnectBegin,
  partialText,
  partialThinking,
  partialToolCall,
  partialToolCallOutput,
  requestEnd,
  toolCall,
  toolCallOutput,
  withOrigin,
} from "@prismshadow/penguin-core";
import { describe, expect, it } from "vitest";

import {
  Transcript,
  callKey,
  type AssistantTextEntry,
  type CompactionEntry,
  type McpConnectEntry,
  type ReconnectEntry,
  type ThinkingEntry,
} from "@prismshadow/penguin-cli-runtime/transcript";

const CHILD_ID = "session-child-1111";
const GRAND_ID = "session-grand-2222";
const OTHER_CHILD_ID = "session-other-3333";

describe("Transcript background child and nested stream lifecycle", () => {
  it("keeps running child and grandchild streams alive across parent endTask while settling main streams", () => {
    const tr = new Transcript();
    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [{ sessionId: CHILD_ID, subagentId: "bg-1", running: true }],
    });

    // Open main activity that must still settle on regular parent end.
    tr.handle(partialText("start", "Parent partial"));
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"sleep 5"}', toolCallId: "main_call" }),
    );
    tr.onApprovalRequest({
      type: "approval_request",
      toolCall: toolCall({
        name: "exec_command",
        arguments: '{"cmd":"sleep 5"}',
        toolCallId: "main_call",
      }),
    });

    // Running child has an approval-pending tool call, a streaming tool call, and open prose/thinking.
    const childApprovalCall = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"pytest"}', toolCallId: "child_appr" }),
      CHILD_ID,
    );
    tr.handle(childApprovalCall);
    tr.onApprovalRequest({
      type: "approval_request",
      toolCall: childApprovalCall,
      origin: [CHILD_ID],
    });
    tr.handle(
      withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"tail -f"}', toolCallId: "child_run" }),
        CHILD_ID,
      ),
    );
    tr.handle(
      withOrigin(
        partialToolCallOutput({ eventType: "start", output: "line1\n", toolCallId: "child_run" }),
        CHILD_ID,
      ),
    );
    tr.handle(withOrigin(partialThinking("start", "checking..."), CHILD_ID));
    tr.handle(withOrigin(partialText("start", "Working"), CHILD_ID));

    // Grandchild under the running child also has an open tool call, approval, and partial text.
    const grandCall = withOrigin(
      withOrigin(
        toolCall({ name: "read_file", arguments: '{"file_path":"a.ts"}', toolCallId: "grand_1" }),
        GRAND_ID,
      ),
      CHILD_ID,
    );
    tr.handle(grandCall);
    tr.onApprovalRequest({
      type: "approval_request",
      toolCall: grandCall,
      origin: [CHILD_ID, GRAND_ID],
    });
    tr.handle(withOrigin(withOrigin(partialText("start", "Nested"), GRAND_ID), CHILD_ID));

    // Parent reaches idle while child.running is still true, then watchTask settles via endTask().
    tr.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: CHILD_ID, subagentId: "bg-1", running: true }],
    });
    tr.endTask(150);

    // Main streams and main approval settled normally.
    const mainCall = tr.findToolCall("main_call")!;
    expect(mainCall.outputComplete).toBe(true);
    expect(mainCall.outputStatus).toBe("aborted");
    expect(mainCall.approvalPending).toBe(false);
    expect((tr.entries[0] as AssistantTextEntry).streaming).toBe(false);
    expect(tr.pendingApprovals.has(callKey("main_call"))).toBe(false);

    // Child and grandchild streams + approvals remain open and un-aborted.
    const childApprEntry = tr.findToolCall("child_appr", [CHILD_ID])!;
    expect(childApprEntry.outputComplete).toBe(false);
    expect(childApprEntry.outputStatus).toBeUndefined();
    expect(childApprEntry.approvalPending).toBe(true);
    expect(tr.pendingApprovals.has(callKey("child_appr", [CHILD_ID]))).toBe(true);

    const childRunEntry = tr.findToolCall("child_run", [CHILD_ID])!;
    expect(childRunEntry.outputComplete).toBe(false);
    expect(childRunEntry.outputStreaming).toBe(true);
    expect(childRunEntry.outputStatus).toBeUndefined();

    const childSub = tr.subagents.get(CHILD_ID)!;
    const childThinking = childSub.entries.find((e): e is ThinkingEntry => e.kind === "thinking")!;
    const childText = childSub.entries.find(
      (e): e is AssistantTextEntry => e.kind === "assistant_text",
    )!;
    expect(childThinking.streaming).toBe(true);
    expect(childText.streaming).toBe(true);

    const grandEntry = tr.findToolCall("grand_1", [CHILD_ID, GRAND_ID])!;
    expect(grandEntry.outputComplete).toBe(false);
    expect(grandEntry.outputStatus).toBeUndefined();
    expect(grandEntry.approvalPending).toBe(true);
    expect(tr.pendingApprovals.has(callKey("grand_1", [CHILD_ID, GRAND_ID]))).toBe(true);
    const grandSub = childSub.subagents.get(GRAND_ID)!;
    const grandText = grandSub.entries.find(
      (e): e is AssistantTextEntry => e.kind === "assistant_text",
    )!;
    expect(grandText.streaming).toBe(true);

    // Subsequent child decisions, streaming output deltas, and complete text converge cleanly.
    const childCountBefore = childSub.entries.length;
    tr.noteApprovalDecision(childApprovalCall, "allow");
    expect(childSub.entries.length).toBe(childCountBefore);
    expect(childApprEntry.decision).toBe("allow");
    expect(childApprEntry.approvalPending).toBe(false);

    tr.handle(
      withOrigin(
        partialToolCallOutput({ eventType: "delta", output: "line2\n", toolCallId: "child_run" }),
        CHILD_ID,
      ),
    );
    expect(childRunEntry.output).toBe("line1\nline2\n");
    tr.handle(
      withOrigin(
        toolCallOutput({ output: "line1\nline2\n", toolCallId: "child_run", status: "completed" }),
        CHILD_ID,
      ),
    );
    expect(childRunEntry.outputComplete).toBe(true);
    expect(childRunEntry.outputStatus).toBe("completed");

    tr.handle(withOrigin(assistantText("Working done."), CHILD_ID));
    expect(childSub.entries.filter((e) => e.kind === "assistant_text")).toHaveLength(1);
    expect(childText.text).toBe("Working done.");
    expect(childText.streaming).toBe(false);
  });

  it("closes child and grandchild in-progress activity on authoritative task_state stop while idle", () => {
    const tr = new Transcript();
    tr.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [
        { sessionId: CHILD_ID, subagentId: "bg-1", running: true },
        { sessionId: OTHER_CHILD_ID, subagentId: "bg-2", running: true },
      ],
    });

    const childCall = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"make"}', toolCallId: "c_tool" }),
      CHILD_ID,
    );
    tr.handleMany([
      childCall,
      withOrigin(
        partialToolCallOutput({ eventType: "start", output: "building...", toolCallId: "c_tool" }),
        CHILD_ID,
      ),
      withOrigin(
        partialToolCall({
          eventType: "start",
          name: "read_file",
          arguments: '{"file_path":',
          toolCallId: "c_partial",
        }),
        CHILD_ID,
      ),
      withOrigin(partialText("start", "half reply"), CHILD_ID),
      withOrigin(partialThinking("start", "half thought"), CHILD_ID),
      withOrigin(mcpConnectBegin(["docs"]), CHILD_ID),
      withOrigin(requestEnd("retryable", { attempt: 1, errorCode: "rate_limited" }), CHILD_ID),
      withOrigin(
        compactionBegin({ reason: "context", mode: "summarize", context: 50_000, turns: 4 }),
        CHILD_ID,
      ),
      withOrigin(
        withOrigin(
          toolCall({ name: "exec_command", arguments: '{"cmd":"sub"}', toolCallId: "g_tool" }),
          GRAND_ID,
        ),
        CHILD_ID,
      ),
      withOrigin(withOrigin(partialText("start", "grand partial"), GRAND_ID), CHILD_ID),
      // Sibling running child that should remain open until it stops too.
      withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"watch"}', toolCallId: "o_tool" }),
        OTHER_CHILD_ID,
      ),
    ]);
    tr.onApprovalRequest({
      type: "approval_request",
      toolCall: childCall,
      origin: [CHILD_ID],
    });
    tr.onApprovalRequest({
      type: "approval_request",
      toolCall: withOrigin(
        withOrigin(
          toolCall({ name: "exec_command", arguments: '{"cmd":"sub"}', toolCallId: "g_tool" }),
          GRAND_ID,
        ),
        CHILD_ID,
      ),
      origin: [CHILD_ID, GRAND_ID],
    });

    // Authoritative stop for CHILD_ID (`running: false`), while OTHER_CHILD_ID stays running.
    tr.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [
        { sessionId: CHILD_ID, subagentId: "bg-1", running: false },
        { sessionId: OTHER_CHILD_ID, subagentId: "bg-2", running: true },
      ],
    });

    const childSub = tr.subagents.get(CHILD_ID)!;
    const childTool = tr.findToolCall("c_tool", [CHILD_ID])!;
    const childPartialTool = tr.findToolCall("c_partial", [CHILD_ID])!;
    const grandTool = tr.findToolCall("g_tool", [CHILD_ID, GRAND_ID])!;
    const grandSub = childSub.subagents.get(GRAND_ID)!;

    expect(childTool.outputComplete).toBe(true);
    expect(childTool.outputStatus).toBe("aborted");
    expect(childTool.outputStreaming).toBe(false);
    expect(childTool.approvalPending).toBe(false);
    expect(childPartialTool.callStreaming).toBe(false);
    expect(
      childSub.entries.find((e): e is AssistantTextEntry => e.kind === "assistant_text")!.streaming,
    ).toBe(false);
    expect(childSub.entries.find((e): e is ThinkingEntry => e.kind === "thinking")!.streaming).toBe(
      false,
    );
    expect(
      childSub.entries.find((e): e is CompactionEntry => e.kind === "compaction")!.running,
    ).toBe(false);
    expect(
      childSub.entries.find((e): e is McpConnectEntry => e.kind === "mcp_connect")!.running,
    ).toBe(false);
    expect(childSub.entries.find((e): e is ReconnectEntry => e.kind === "reconnect")!.gaveUp).toBe(
      true,
    );

    expect(grandTool.outputComplete).toBe(true);
    expect(grandTool.outputStatus).toBe("aborted");
    expect(grandTool.approvalPending).toBe(false);
    expect(
      grandSub.entries.find((e): e is AssistantTextEntry => e.kind === "assistant_text")!.streaming,
    ).toBe(false);
    expect(tr.pendingApprovals.size).toBe(0);

    // Sibling still marked running remains open until omitted on a subsequent idle task_state.
    const otherTool = tr.findToolCall("o_tool", [OTHER_CHILD_ID])!;
    expect(otherTool.outputComplete).toBe(false);

    tr.onTaskState({ type: "task_state", state: "idle" });
    expect(otherTool.outputComplete).toBe(true);
    expect(otherTool.outputStatus).toBe("aborted");
  });

  it("closes stopped background children during an active parent run and closes nested sync children on endTask", () => {
    const tr = new Transcript();
    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [{ sessionId: CHILD_ID, subagentId: "bg-1", running: true }],
    });

    // Background child + untracked synchronous child with a nested grandchild.
    tr.handleMany([
      withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"bg"}', toolCallId: "bg_call" }),
        CHILD_ID,
      ),
      withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"sync"}', toolCallId: "sync_call" }),
        OTHER_CHILD_ID,
      ),
      withOrigin(
        withOrigin(
          toolCall({
            name: "exec_command",
            arguments: '{"cmd":"sync-grand"}',
            toolCallId: "sync_grand_call",
          }),
          GRAND_ID,
        ),
        OTHER_CHILD_ID,
      ),
    ]);

    // Previously-running CHILD_ID disappears from task_state.subagents while parent stays running.
    tr.onTaskState({ type: "task_state", state: "running" });

    expect(tr.findToolCall("bg_call", [CHILD_ID])!.outputComplete).toBe(true);
    expect(tr.findToolCall("bg_call", [CHILD_ID])!.outputStatus).toBe("aborted");
    // Synchronous child (never tracked as running in runtime) stays open while parent runs.
    expect(tr.findToolCall("sync_call", [OTHER_CHILD_ID])!.outputComplete).toBe(false);
    expect(tr.findToolCall("sync_grand_call", [OTHER_CHILD_ID, GRAND_ID])!.outputComplete).toBe(
      false,
    );

    // Regular parent end closes both the synchronous child and its nested grandchild recursively.
    tr.endTask(50);
    expect(tr.findToolCall("sync_call", [OTHER_CHILD_ID])!.outputComplete).toBe(true);
    expect(tr.findToolCall("sync_call", [OTHER_CHILD_ID])!.outputStatus).toBe("aborted");
    expect(tr.findToolCall("sync_grand_call", [OTHER_CHILD_ID, GRAND_ID])!.outputComplete).toBe(
      true,
    );
    expect(tr.findToolCall("sync_grand_call", [OTHER_CHILD_ID, GRAND_ID])!.outputStatus).toBe(
      "aborted",
    );
  });
});
