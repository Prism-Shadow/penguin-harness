/**
 * Structured `Transcript` model behavior: history replay, live streaming convergence,
 * tool pairing, subagent origins, reasoning, usage accounting, pending approvals, and goal
 * progress.
 *
 * - Given streamed partial_text followed by a complete assistant text (including an a2ui block),
 *   converges into one assistant_text entry with raw text and fallback displayText, never two.
 * - Given streamed partial_thinking under a request thinking_level followed by complete thinking,
 *   converges into one thinking entry with duration and level, while blank fidelity-only records
 *   produce no empty entries.
 * - Given loadHistory followed by future identical records (including identical timestamps),
 *   does not falsely deduplicate future records while preserving partial→complete convergence.
 * - Given oversized complete or streamed tool outputs, bounds retained text to head+tail within
 *   maxToolOutputChars and signals outputTruncated, totalChars, omittedChars, and totalLines.
 * - Given giant base64 image attachments on tool outputs, steering, or user images, retains only
 *   image counts and lightweight placeholders without keeping base64 payloads in memory.
 * - Given onTaskState omitting optional queue/steering/subagent arrays, clears previously set
 *   arrays cleanly.
 * - Given loadHistory with a tail cutoff, hides pre-cutoff entries while keeping compaction
 *   state and tool names for post-cutoff outputs.
 * - Given a summarize compaction that rotates the context, keeps compaction drafts off the main
 *   timeline, hides the generated [context_summary] opening, and preserves user-quoted markers.
 * - Given user messages carrying in-place model-switch, steering (plus image), and background
 *   completion markers, classifies each into its structured entry instead of raw marker text.
 * - Given tool_list_ready schemas, streamed tool calls, and streamed/complete tool outputs with
 *   images, pairs everything into one tool_call entry and creates a fresh entry on legacy id reuse.
 * - Given an orphan tool_call_output without a prior call, creates an outputOnly entry; given
 *   cut-off streaming entries at endTask, closes streams and marks unreturned calls aborted.
 * - Given nested origin records (including grandchildren), routes them into recursive subagent
 *   transcripts, binds to open run_subagent calls (or emits a standalone subagent entry), isolates
 *   colliding tool_call_ids, and folds child token usage into parent task and session totals.
 * - Given main, subagent, mid-turn compaction, wrap-up compaction, and manual compaction usage,
 *   reports accurate live usage snapshots, task_stats deltas (including negative context delta),
 *   and ignores session_update for task clock start.
 * - Given approval_request before partial/complete tool_call (main and nested), populates
 *   pendingApprovals with file payload preview and reason, suppresses late partials, converges
 *   without duplication, and clears on local decision, remote event, abort, or endTask.
 * - Given live GoalServerEvents interleaved with goal stop-hook records, tracks goal progress
 *   without duplicating goal_finished or emitting a generic hook entry; given history with goal
 *   hooks only, reconstructs goal progress and round/finished entries.
 * - Given retryable/exhausted/fatal request_end, abort, mcp_connect, and non-goal hooks, records
 *   each structured lifecycle entry and notifies subscribers once per batch with monotonic version.
 */
import { describe, expect, it, vi } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  buildBackgroundTaskDoneMessage,
  buildContextSummaryText,
  buildModelSwitchMessage,
  compactionBegin,
  compactionEnd,
  hookEvent,
  imageUrlMessage,
  mcpConnectBegin,
  mcpConnectEnd,
  partialText,
  partialThinking,
  partialToolCall,
  partialToolCallOutput,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionUpdate,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  toolListReady,
  userSteeringText,
  userText,
  withOrigin,
  type AmspRecord,
} from "@prismshadow/penguin-core";

import {
  DEFAULT_MAX_TOOL_OUTPUT_CHARS,
  IMAGE_PLACEHOLDER,
  Transcript,
  callKey,
  callTag,
  humanizeDuration,
  signedDelta,
  type AssistantTextEntry,
  type CompactionEntry,
  type McpConnectEntry,
  type ReconnectEntry,
  type TaskStatsEntry,
  type ThinkingEntry,
  type ToolCallEntry,
  type UserImageEntry,
  type UserSteeringEntry,
} from "../src/transcript/index.js";

function at<M extends { timestamp: string }>(ts: string, msg: M): M {
  return { ...msg, timestamp: ts };
}

function usageRec(
  req: { cache_read?: number; cache_write?: number; output?: number; total: number },
  sess: { cache_read?: number; cache_write?: number; output?: number; total: number },
) {
  return tokenUsage(
    {
      cache_read: sess.cache_read ?? 0,
      cache_write: sess.cache_write ?? 0,
      output: sess.output ?? 0,
      total: sess.total,
    },
    {
      cache_read: req.cache_read ?? 0,
      cache_write: req.cache_write ?? 0,
      output: req.output ?? 0,
      total: req.total,
    },
  );
}

describe("Transcript — history replay and partial streaming convergence", () => {
  it("converges streamed partial_text and complete assistant text into one entry with a2ui fallback", () => {
    const tr = new Transcript();
    const a2uiBlock = [
      "Pick one:",
      "```a2ui",
      JSON.stringify({
        type: "choice",
        question: "Continue?",
        options: [{ label: "Yes" }, { label: "No" }],
      }),
      "```",
    ].join("\n");

    tr.handle(at("2026-12-14T00:00:01.000Z", partialText("start", "Pick one:\n```a2")));
    expect(tr.entries).toHaveLength(1);
    const streaming = tr.entries[0] as AssistantTextEntry;
    expect(streaming.kind).toBe("assistant_text");
    expect(streaming.streaming).toBe(true);
    expect(streaming.displayText).toBe("Pick one:\n"); // unfinished a2ui opener held back

    tr.handle(
      at(
        "2026-12-14T00:00:02.000Z",
        partialText("delta", a2uiBlock.slice("Pick one:\n```a2".length)),
      ),
    );
    tr.handle(at("2026-12-14T00:00:02.500Z", partialText("stop")));
    expect(streaming.streaming).toBe(false);
    expect(streaming.displayText).toContain("Continue?");
    expect(streaming.displayText).not.toContain("```a2ui");

    // Complete record replaces in place — no duplicate entry.
    tr.handle(at("2026-12-14T00:00:03.000Z", assistantText(a2uiBlock)));
    expect(tr.entries).toHaveLength(1);
    const final = tr.entries[0] as AssistantTextEntry;
    expect(final.id).toBe(streaming.id);
    expect(final.text).toBe(a2uiBlock);
    expect(final.displayText).toContain("Continue?");
    expect(final.atMs).toBe(Date.parse("2026-12-14T00:00:03.000Z"));
  });

  it("converges streamed partial_thinking with thinking level and duration, and skips blank fidelity records", () => {
    const tr = new Transcript();
    tr.handle(at("2026-12-14T00:00:00.000Z", requestBegin("high")));
    tr.handle(at("2026-12-14T00:00:01.000Z", partialThinking("start", "Step 1. ")));
    tr.handle(at("2026-12-14T00:00:02.000Z", partialThinking("delta", "Step 2.")));
    tr.handle(at("2026-12-14T00:00:03.000Z", partialThinking("stop")));
    const completeThinking = at("2026-12-14T00:00:03.500Z", thinkingMessage("Step 1. Step 2."));
    completeThinking.payload.started_at = "2026-12-14T00:00:01.000Z";
    tr.handle(completeThinking);

    // Fidelity-only whitespace records (no visible prose) must not leave empty entries.
    tr.handle(partialThinking("start", "   "));
    tr.handle(partialThinking("stop"));
    tr.handle(thinkingMessage("   "));
    tr.handle(assistantText("   "));
    tr.handle(partialText("start", "\n"));
    tr.handle(partialText("stop"));
    tr.handle(assistantText("\n"));

    expect(tr.entries).toHaveLength(1);
    const th = tr.entries[0] as ThinkingEntry;
    expect(th.kind).toBe("thinking");
    expect(th.text).toBe("Step 1. Step 2.");
    expect(th.streaming).toBe(false);
    expect(th.level).toBe("high");
    expect(th.durationMs).toBe(2500);
    expect(tr.session.thinkingLevel).toBe("high");
  });

  it("does not falsely deduplicate future records after loadHistory while keeping partial convergence", () => {
    const tr = new Transcript();
    const u1 = at("2026-12-14T00:00:01.000Z", userText("retry"));
    const a1 = at("2026-12-14T00:00:02.000Z", assistantText("done"));
    tr.loadHistory([u1, a1]);
    expect(tr.entries.map((e) => e.kind)).toEqual(["user_text", "assistant_text"]);

    // Future identical record (even with same timestamp/content) must NOT be falsely swallowed.
    tr.handle(u1);
    expect(tr.entries).toHaveLength(3);

    // Partial streaming followed by complete still converges into one entry (no duplicates).
    tr.handle(at("2026-12-14T00:00:03.000Z", partialText("start", "do")));
    tr.handle(at("2026-12-14T00:00:03.500Z", partialText("delta", "ne")));
    tr.handle(at("2026-12-14T00:00:04.000Z", partialText("stop")));
    tr.handle(a1);
    expect(tr.entries).toHaveLength(4);
    expect((tr.entries[3] as AssistantTextEntry).text).toBe("done");
    expect((tr.entries[3] as AssistantTextEntry).streaming).toBe(false);
  });

  it("bounds oversized complete and streaming tool outputs to head+tail and signals truncation", () => {
    const cap = 200;
    const tr = new Transcript({ maxToolOutputChars: cap });

    // 1. Streaming deltas far exceeding cap stay strictly bounded while preserving head and tail.
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"cat big.log"}', toolCallId: "call_s" }),
    );
    tr.handle(
      partialToolCallOutput({
        eventType: "start",
        output: "HEAD-LINE-1\nHEAD-LINE-2\n",
        toolCallId: "call_s",
      }),
    );
    for (let i = 0; i < 40; i++) {
      tr.handle(
        partialToolCallOutput({
          eventType: "delta",
          output: `middle-line-${i}-xxxxxxxxxxxxxxxxxxxx\n`,
          toolCallId: "call_s",
        }),
      );
    }
    tr.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: "TAIL-VERDICT-OK\n",
        toolCallId: "call_s",
      }),
    );
    const streamed = tr.findToolCall("call_s")!;
    expect(streamed.outputTruncated).toBe(true);
    expect(streamed.output.length).toBeLessThanOrEqual(cap);
    expect(streamed.output).toContain("HEAD-LINE-1");
    expect(streamed.output).toContain("TAIL-VERDICT-OK");
    expect(streamed.outputTotalLines).toBe(43);
    expect(streamed.outputOmittedChars).toBeGreaterThan(0);
    expect(streamed.outputTotalChars).toBeGreaterThan(cap);

    // 2. Complete oversized tool_call_output replaces cleanly with the same bounded head+tail shape.
    const bigLines = [
      "FIRST-COMPLETE-LINE",
      ...Array.from({ length: 100 }, (_, i) => `body-${i}-${"y".repeat(30)}`),
      "FINAL-EXIT-0",
    ].join("\n");
    tr.handle(toolCallOutput({ output: bigLines, toolCallId: "call_s", status: "completed" }));
    expect(streamed.outputTruncated).toBe(true);
    expect(streamed.output.length).toBeLessThanOrEqual(cap);
    expect(streamed.output).toContain("FIRST-COMPLETE-LINE");
    expect(streamed.output).toContain("FINAL-EXIT-0");
    expect(streamed.outputTotalChars).toBe(bigLines.length);
    expect(streamed.outputTotalLines).toBe(102);
    expect(streamed.outputOmittedChars).toBe(bigLines.length - streamed.output.length);

    // 3. Normal-sized output stays exact and signals outputTruncated = false.
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"pwd"}', toolCallId: "call_ok" }),
    );
    tr.handle(
      toolCallOutput({ output: "/workspace\n", toolCallId: "call_ok", status: "completed" }),
    );
    const small = tr.findToolCall("call_ok")!;
    expect(small.output).toBe("/workspace\n");
    expect(small.outputTruncated).toBe(false);
    expect(small.outputTotalChars).toBeUndefined();
    expect(DEFAULT_MAX_TOOL_OUTPUT_CHARS).toBeGreaterThan(0);
  });

  it("drops giant base64 image payloads on tool outputs, steering, and user images while keeping counts", () => {
    const giantBase64 = `data:image/png;base64,${"A".repeat(120_000)}`;
    const tr = new Transcript();

    tr.handle(
      toolCall({
        name: "read_file",
        arguments: '{"file_path":"/w/pic.png"}',
        toolCallId: "call_img",
      }),
    );
    tr.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: "",
        toolCallId: "call_img",
        images: [giantBase64, giantBase64],
      }),
    );
    const tc = tr.findToolCall("call_img")!;
    expect(tc.imageCount).toBe(2);
    expect(tc.images).toEqual([IMAGE_PLACEHOLDER, IMAGE_PLACEHOLDER]);

    tr.handle(
      toolCallOutput({
        output: "",
        toolCallId: "call_img",
        status: "completed",
        images: [giantBase64, giantBase64, giantBase64],
      }),
    );
    expect(tc.imageCount).toBe(3);
    expect(tc.images).toEqual([IMAGE_PLACEHOLDER, IMAGE_PLACEHOLDER, IMAGE_PLACEHOLDER]);

    tr.handleMany([
      userText(userSteeringText("look at this")),
      imageUrlMessage(giantBase64),
      userText("next"),
      imageUrlMessage(giantBase64),
      imageUrlMessage("https://example.com/a.png"),
    ]);
    const steer = tr.entries[1] as UserSteeringEntry;
    expect(steer.imageCount).toBe(1);
    expect(steer.images).toEqual([IMAGE_PLACEHOLDER]);
    const dataImg = tr.entries[3] as UserImageEntry;
    expect(dataImg.imageUrl).toBe("data:image/png;base64");
    expect(dataImg.imageUrl.length).toBeLessThan(64);
    const httpImg = tr.entries[4] as UserImageEntry;
    expect(httpImg.imageUrl).toBe("https://example.com/a.png");
  });

  it("clears pendingSteering, returnedSteering, pendingFollowUps, and subagents when omitted on task_state", () => {
    const tr = new Transcript();
    tr.onTaskState({
      type: "task_state",
      state: "running",
      pendingSteering: [{ id: "st-1", text: "steer", images: 0, files: 0 }],
      returnedSteering: [{ id: "rs-1", text: "returned", images: 0, files: 0 }],
      pendingFollowUps: [{ id: "fu-1", text: "follow", images: 0, files: 0 }],
      subagents: [{ sessionId: "sub-1", subagentId: "sub-1", running: true }],
    });
    expect(tr.pendingSteering).toHaveLength(1);
    expect(tr.returnedSteering).toHaveLength(1);
    expect(tr.pendingFollowUps).toHaveLength(1);
    expect(tr.subagentRuntime).toHaveLength(1);

    // Server omits empty arrays on the next task_state flip.
    tr.onTaskState({ type: "task_state", state: "idle" });
    expect(tr.pendingSteering).toEqual([]);
    expect(tr.returnedSteering).toEqual([]);
    expect(tr.pendingFollowUps).toEqual([]);
    expect(tr.subagentRuntime).toEqual([]);
  });

  it("applies tail cutoffs in loadHistory while preserving compaction state and tool names", () => {
    const tr = new Transcript();
    const records: AmspRecord[] = [
      sessionMeta({
        session_id: "s-tail",
        provider: "openai",
        model_id: "gpt-5",
        model_context_window: 128_000,
        system_prompt: "",
        agent_state: "/a",
        workspace: "/w",
        source: "user",
      }),
      toolCall({ name: "edit_file", arguments: '{"file_path":"/w/a.ts"}', toolCallId: "call_001" }),
      compactionBegin({ reason: "context", mode: "summarize", context: 90_000, turns: 10 }),
      assistantText("hidden compaction draft"),
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      // Tail cutoff begins after compaction_end; tool output still resolves its call name.
      toolCallOutput({ output: "+added", toolCallId: "call_001", status: "completed" }),
    ];

    tr.loadHistory(records, { tail: 1 });
    expect(tr.entries).toHaveLength(1);
    const out = tr.entries[0] as ToolCallEntry;
    expect(out.kind).toBe("tool_call");
    expect(out.outputOnly).toBe(true);
    expect(out.name).toBe("edit_file");
    expect(out.isDiffOutput).toBe(true);
    expect(out.output).toBe("+added");
    expect(tr.usage.contextWindow).toBe(128_000);
  });

  it("keeps compaction internals on the compaction entry, hides rotated openings, and preserves user-quoted markers", () => {
    const tr = new Transcript({ sessionId: "s-comp" });
    const summaryOpening = buildContextSummaryText("summarized history");

    tr.loadHistory([
      sessionMeta({
        session_id: "s-comp",
        provider: "anthropic",
        model_id: "claude",
        model_context_window: 200_000,
        system_prompt: "",
        agent_state: "/a",
        workspace: "/w",
        source: "user",
      }),
      at("2026-12-14T00:00:01.000Z", userText("first prompt")),
      at(
        "2026-12-14T00:00:02.000Z",
        compactionBegin({ reason: "context", mode: "summarize", context: 150_000, turns: 12 }),
      ),
      at("2026-12-14T00:00:03.000Z", partialThinking("start", "compacting...")),
      at("2026-12-14T00:00:04.000Z", partialText("start", "[summary]short[/summary]")),
      at("2026-12-14T00:00:05.000Z", usageRec({ total: 4000 }, { total: 4000 })),
      at(
        "2026-12-14T00:00:06.000Z",
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      ),
      sessionMeta({
        session_id: "s-comp",
        provider: "anthropic",
        model_id: "claude",
        model_context_window: 200_000,
        system_prompt: "",
        agent_state: "/a",
        workspace: "/w",
        source: "user",
      }),
      // Generated opening after rotated context -> hidden.
      at("2026-12-14T00:00:07.000Z", userText(summaryOpening)),
      // Later literal user quote of the same marker -> must stay visible!
      at("2026-12-14T00:00:08.000Z", userText(summaryOpening)),
    ]);

    expect(tr.entries.map((e) => e.kind)).toEqual(["user_text", "compaction", "user_text"]);
    const comp = tr.entries[1] as CompactionEntry;
    expect(comp.running).toBe(false);
    expect(comp.status).toBe("completed");
    expect(comp.thinkingText).toBe("compacting...");
    expect(comp.summaryText).toBe("[summary]short[/summary]");
    expect(comp.tokensUsed).toBe(4000);
    expect(comp.durationMs).toBe(4000);
    expect(tr.usage.contextStale).toBe(true);
  });

  it("classifies in-place model switches, steering (with trailing image), and background notices", () => {
    const tr = new Transcript({ sessionId: "s-markers" });
    const handover = buildModelSwitchMessage({
      sessionId: "s-markers",
      tracePath: "/traces/001.jsonl",
      prevProvider: "openai",
      prevModelId: "gpt-4o",
    });
    const crossSession = buildModelSwitchMessage({
      sessionId: "s-other",
      tracePath: "/traces/other.jsonl",
    });
    const bgDone = buildBackgroundTaskDoneMessage(
      {
        kind: "command",
        id: "proc-1",
        status: "completed",
        detail: "exit 0",
        delivery: "steering",
      },
      "all tests passed",
    );

    tr.handleMany([
      userText(handover),
      userText(crossSession),
      userText(userSteeringText("focus on tests")),
      imageUrlMessage("data:image/png;base64,AAA"),
      userText(bgDone, "harness"),
      imageUrlMessage("data:image/png;base64,BBB"),
    ]);

    expect(tr.entries.map((e) => e.kind)).toEqual([
      "model_switch",
      "user_text",
      "user_steering",
      "background_notice",
      "user_image",
    ]);
    expect(tr.entries[0]).toMatchObject({
      kind: "model_switch",
      tracePath: "/traces/001.jsonl",
      prevProvider: "openai",
      prevModelId: "gpt-4o",
    });
    expect(tr.entries[2]).toMatchObject({
      kind: "user_steering",
      text: "focus on tests",
      imageCount: 1,
      images: [IMAGE_PLACEHOLDER],
    });
    expect(tr.entries[3]).toMatchObject({
      kind: "background_notice",
      done: { kind: "command", id: "proc-1", status: "completed", delivery: "steering" },
      body: "all tests passed",
    });
  });
});

describe("Transcript — tool pairing, subagents, usage, approvals, and goal progress", () => {
  it("pairs streamed and complete tool calls with outputs, images, schemas, and legacy id reuse", () => {
    const tr = new Transcript();
    tr.handle(
      toolListReady([
        {
          name: "exec_command",
          description: "run cmd",
          parameters: { properties: { description: { type: "string" }, cmd: { type: "string" } } },
        },
      ]),
    );

    tr.handle(
      at(
        "2026-12-14T00:00:01.000Z",
        partialToolCall({
          eventType: "start",
          name: "exec_command",
          arguments: '{"cmd":"ls"',
          toolCallId: "call_123",
        }),
      ),
    );
    const tc = tr.findToolCall("call_123")!;
    expect(tc).toBeDefined();
    expect(tc.tag).toBe("tool-123");
    expect(tc.callStreaming).toBe(true);
    // Schema expects description, so preview waits until description streams or arguments settle.
    expect(tc.preview).toBeNull();

    tr.handle(
      partialToolCall({
        eventType: "delta",
        name: "exec_command",
        arguments: ',"description":"list files"}',
        toolCallId: "call_123",
      }),
    );
    expect(tc.preview).toBe("exec_command <- list files ($ ls)");

    tr.handle(partialToolCall({ eventType: "stop", name: "exec_command", toolCallId: "call_123" }));
    const completeCall = at(
      "2026-12-14T00:00:02.000Z",
      toolCall({
        name: "exec_command",
        arguments: '{"cmd":"ls","description":"list files"}',
        toolCallId: "call_123",
      }),
    );
    completeCall.payload.started_at = "2026-12-14T00:00:01.000Z";
    tr.handle(completeCall);
    expect(tr.entries).toHaveLength(1);
    expect(tc.callComplete).toBe(true);

    tr.handle(
      partialToolCallOutput({ eventType: "start", output: "a.ts\n", toolCallId: "call_123" }),
    );
    tr.handle(
      partialToolCallOutput({
        eventType: "delta",
        output: "b.ts\n",
        toolCallId: "call_123",
        images: ["data:image/png;base64,XYZ"],
      }),
    );
    expect(tc.outputStreaming).toBe(true);
    expect(tc.output).toBe("a.ts\nb.ts\n");
    expect(tc.imageCount).toBe(1);
    expect(tc.images).toEqual([IMAGE_PLACEHOLDER]);

    tr.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "call_123" }));
    tr.handle(
      at(
        "2026-12-14T00:00:04.000Z",
        toolCallOutput({
          output: "a.ts\nb.ts\n",
          images: ["data:image/png;base64,XYZ"],
          toolCallId: "call_123",
          status: "completed",
        }),
      ),
    );
    expect(tr.entries).toHaveLength(1);
    expect(tc.outputComplete).toBe(true);
    expect(tc.outputStatus).toBe("completed");
    expect(tc.imageCount).toBe(1);
    expect(tc.images).toEqual([IMAGE_PLACEHOLDER]);
    expect(tc.durationMs).toBe(3000);

    // Late partial after completion is ignored; a fresh complete call with reused id starts a second entry.
    tr.handle(
      partialToolCallOutput({ eventType: "delta", output: "late", toolCallId: "call_123" }),
    );
    expect(tc.output).toBe("a.ts\nb.ts\n");

    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"pwd"}', toolCallId: "call_123" }),
    );
    expect(tr.entries).toHaveLength(2);
    expect(tr.findToolCall("call_123")!.id).not.toBe(tc.id);
  });

  it("handles orphan tool outputs and closes cut-off streams as aborted on endTask", () => {
    const tr = new Transcript();
    tr.handle(toolCallOutput({ output: "orphan result", toolCallId: "call_orp", status: "fatal" }));
    const orphan = tr.findToolCall("call_orp")!;
    expect(orphan.outputOnly).toBe(true);
    expect(orphan.outputStatus).toBe("fatal");

    tr.handle(partialText("start", "half reply"));
    tr.handle(partialThinking("start", "half thought"));
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"sleep 9"}', toolCallId: "call_run" }),
    );
    tr.endTask(250);

    const running = tr.findToolCall("call_run")!;
    expect(running.outputComplete).toBe(true);
    expect(running.outputStatus).toBe("aborted");
    expect((tr.entries[1] as AssistantTextEntry).streaming).toBe(false);
    expect((tr.entries[2] as ThinkingEntry).streaming).toBe(false);
  });

  it("routes nested subagent origins recursively, binds run_subagent, isolates colliding ids, and folds usage", () => {
    const tr = new Transcript();
    // Parent call with id "call_1" AND run_subagent call.
    tr.handle(
      toolCall({ name: "read_file", arguments: '{"file_path":"/w/a.ts"}', toolCallId: "call_1" }),
    );
    tr.handle(
      toolCall({ name: "run_subagent", arguments: '{"prompt":"inspect"}', toolCallId: "call_sub" }),
    );

    // Child session records (same tool_call_id "call_1" as parent!) plus grandchild.
    tr.handle(withOrigin(thinkingMessage("child reasoning"), "sub-aaa"));
    tr.handle(
      withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"echo hi"}', toolCallId: "call_1" }),
        "sub-aaa",
      ),
    );
    tr.handle(
      withOrigin(
        toolCallOutput({ output: "hi\n", toolCallId: "call_1", status: "completed" }),
        "sub-aaa",
      ),
    );
    tr.handle(
      withOrigin(usageRec({ output: 40, total: 500 }, { output: 40, total: 500 }), "sub-aaa"),
    );
    // Grandchild session under sub-aaa (outer-to-inner: ["sub-aaa", "sub-bbb"]).
    tr.handle(withOrigin(withOrigin(assistantText("grandchild note"), "sub-bbb"), "sub-aaa"));
    tr.handle(
      withOrigin(
        withOrigin(usageRec({ output: 10, total: 200 }, { output: 10, total: 200 }), "sub-bbb"),
        "sub-aaa",
      ),
    );

    // Unbound direct child (run_subagent already bound to sub-aaa) -> standalone SubagentEntry at root.
    tr.handle(withOrigin(assistantText("background child"), "sub-ccc"));

    // Main timeline stays clean of child prose; run_subagent binds sub-aaa; sub-ccc is standalone.
    expect(tr.entries.map((e) => e.kind)).toEqual(["tool_call", "tool_call", "subagent"]);
    expect(tr.findToolCall("call_sub")!.subagentSessionId).toBe("sub-aaa");
    expect(tr.entries[2]).toMatchObject({
      kind: "subagent",
      sessionId: "sub-ccc",
      origin: ["sub-ccc"],
    });

    // Parent and child tool_call_ids stay completely isolated.
    const parentCall = tr.findToolCall("call_1")!;
    const childCall = tr.findToolCall("call_1", ["sub-aaa"])!;
    expect(parentCall.name).toBe("read_file");
    expect(parentCall.output).toBe("");
    expect(childCall.name).toBe("exec_command");
    expect(childCall.output).toBe("hi\n");
    expect(childCall.tag).toBe("agent-aaa-tool-l_1");
    expect(childCall.origin).toEqual(["sub-aaa"]);

    // Grandchild is nested recursively under sub-aaa.
    const subA = tr.subagents.get("sub-aaa")!;
    expect(subA.origin).toEqual(["sub-aaa"]);
    expect(subA.subagents.get("sub-bbb")!.origin).toEqual(["sub-aaa", "sub-bbb"]);

    // Subagent usage counted once at root without altering root contextNow.
    expect(tr.usage.subagentTotal).toBe(700);
    expect(tr.usage.taskTokens).toBe(700);
    expect(tr.usage.contextNow).toBe(0);
    expect(subA.usage.sessionTotal).toBe(500);
    expect(subA.usage.subagentTotal).toBe(200);
  });

  it("tracks mid-turn vs wrap-up compaction usage, negative context delta, endCompact, and session_update clock", () => {
    const tr = new Transcript();
    tr.handle(
      sessionMeta({
        session_id: "s-usage",
        provider: "openai",
        model_id: "gpt-5",
        model_context_window: 100_000,
        system_prompt: "",
        agent_state: "/a",
        workspace: "/w",
        source: "user",
      }),
    );

    // session_update far earlier must NOT start task 1's elapsed clock.
    tr.handle(
      at("2026-12-14T00:00:00.000Z", sessionUpdate({ provider: "anthropic", model_id: "claude" })),
    );
    expect(tr.session.nextModel).toEqual({ provider: "anthropic", modelId: "claude" });

    // Task 1: normal request + mid-turn compaction + follow-up request -> mid-turn compaction counts.
    tr.handle(at("2026-12-14T00:01:00.000Z", userText("do work")));
    tr.handle(
      at(
        "2026-12-14T00:01:01.000Z",
        usageRec(
          { cache_read: 10_000, cache_write: 5_000, output: 1_000, total: 60_000 },
          { cache_read: 10_000, cache_write: 5_000, output: 1_000, total: 60_000 },
        ),
      ),
    );
    tr.handle(at("2026-12-14T00:01:02.000Z", requestEnd("completed")));
    tr.handle(
      at(
        "2026-12-14T00:01:03.000Z",
        compactionBegin({ reason: "context", mode: "summarize", context: 60_000, turns: 4 }),
      ),
    );
    tr.handle(at("2026-12-14T00:01:04.000Z", usageRec({ total: 5_000 }, { total: 65_000 })));
    tr.handle(
      at(
        "2026-12-14T00:01:05.000Z",
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      ),
    );
    tr.handle(at("2026-12-14T00:01:06.000Z", usageRec({ total: 20_000 }, { total: 85_000 })));
    tr.handle(at("2026-12-14T00:01:08.000Z", requestEnd("completed")));
    // Wrap-up compaction AFTER last request_end -> excluded from task 1 delta & elapsed.
    tr.handle(
      at(
        "2026-12-14T00:01:09.000Z",
        compactionBegin({ reason: "turns", mode: "summarize", context: 20_000, turns: 5 }),
      ),
    );
    tr.handle(at("2026-12-14T00:01:10.000Z", usageRec({ total: 3_000 }, { total: 88_000 })));
    tr.handle(
      at(
        "2026-12-14T00:01:11.000Z",
        compactionEnd({ reason: "turns", mode: "summarize", status: "completed" }),
      ),
    );
    tr.endTask(99_999);

    const s1 = tr.lastTaskUsage!;
    expect(s1.context).toBe(20_000);
    expect(s1.contextDelta).toBe(20_000);
    expect(s1.contextPercent).toBe(20);
    expect(s1.tokens).toBe(88_000);
    expect(s1.tokensDelta).toBe(85_000); // 60k + 5k mid-turn + 20k; excludes 3k wrap-up
    expect(s1.elapsedDeltaMs).toBe(8_000); // 00:01:00 -> 00:01:08

    // Manual /compact settled via endCompact does not bleed into Task 2.
    tr.handle(compactionBegin({ reason: "manual", mode: "summarize", context: 20_000, turns: 5 }));
    tr.handle(usageRec({ total: 2_000 }, { total: 90_000 }));
    tr.handle(compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    tr.endCompact(500);

    // Task 2 shrinks context further -> negative contextDelta (unclamped).
    tr.handle(at("2026-12-14T00:02:00.000Z", userText("small question")));
    tr.handle(at("2026-12-14T00:02:01.000Z", usageRec({ total: 8_000 }, { total: 98_000 })));
    tr.handle(at("2026-12-14T00:02:02.000Z", requestEnd("completed")));
    tr.endTask();

    const s2 = tr.lastTaskUsage!;
    expect(s2.context).toBe(8_000);
    expect(s2.contextDelta).toBe(-12_000);
    expect(s2.tokensDelta).toBe(8_000);
    expect(s2.elapsedMs).toBe(10_500);
    const statsEntries = tr.entries.filter((e): e is TaskStatsEntry => e.kind === "task_stats");
    expect(statsEntries).toHaveLength(2);
  });

  it("tracks pending approvals before partial/complete calls (main and nested) and resolves idempotently", () => {
    const tr = new Transcript();
    const editCall = toolCall({
      name: "edit_file",
      arguments: JSON.stringify({ file_path: "/w/app.ts", old_string: "a", new_string: "b" }),
      toolCallId: "call_edit",
    });

    // Approval arrives ahead of streaming/complete tool_call.
    tr.onApprovalRequest({
      type: "approval_request",
      toolCall: editCall,
      reason: { kind: "policy", rule: "edit_file" },
    });
    const key = callKey("call_edit");
    expect(tr.pendingApprovals.size).toBe(1);
    const pending = tr.pendingApprovals.get(key)!;
    expect(pending.tag).toBe("tool-dit");
    expect(pending.filePayload).toContain("old_string: a");
    expect(pending.filePayload).toContain("new_string: b");
    expect(pending.reason).toEqual({ kind: "policy", rule: "edit_file" });

    // Late partial is suppressed; complete tool_call converges into the same entry.
    tr.handle(
      partialToolCall({
        eventType: "start",
        name: "edit_file",
        arguments: '{"file_path":',
        toolCallId: "call_edit",
      }),
    );
    tr.handle(editCall);
    expect(tr.entries).toHaveLength(1);
    const entry = tr.findToolCall("call_edit")!;
    expect(entry.approvalPending).toBe(true);
    expect(entry.callComplete).toBe(true);

    // Local decision resolves immediately; subsequent approval_decision event is idempotent.
    tr.noteApprovalDecision(editCall, "allow");
    expect(tr.pendingApprovals.size).toBe(0);
    expect(entry.decision).toBe("allow");
    expect(entry.approvalPending).toBe(false);

    tr.handle(approvalDecision("allow", "call_edit"));
    expect(tr.entries).toHaveLength(1);
    expect(entry.decision).toBe("allow");

    // Nested subagent approval cleared via resolvePendingApproval and abort cleanup.
    const nestedCall = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"rm -rf tmp"}', toolCallId: "call_n1" }),
      "sub-999",
    );
    tr.onApprovalRequest({ type: "approval_request", toolCall: nestedCall, origin: ["sub-999"] });
    expect(tr.pendingApprovals.has(callKey("call_n1", ["sub-999"]))).toBe(true);
    tr.resolvePendingApproval("call_n1", "deny", ["sub-999"]);
    expect(tr.pendingApprovals.size).toBe(0);
    expect(tr.findToolCall("call_n1", ["sub-999"])!.decision).toBe("deny");

    // Pending approval left open when run aborts is cleared automatically.
    const abortedCall = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"ls"}',
      toolCallId: "call_n2",
    });
    tr.onApprovalRequest({ type: "approval_request", toolCall: abortedCall });
    expect(tr.pendingApprovals.size).toBe(1);
    tr.handle(abortEvent("user_abort"));
    expect(tr.pendingApprovals.size).toBe(0);
    expect(tr.findToolCall("call_n2")!.approvalPending).toBe(false);
  });

  it("tracks goal progress from GoalServerEvents and goal hooks without duplicating finished entries", () => {
    const live = new Transcript();
    live.onGoalEvent({
      type: "goal_started",
      sessionId: "s1",
      objective: "Ship TUI",
      budget: 50_000,
    });
    live.onGoalEvent({ type: "goal_round", sessionId: "s1", round: 1, used: 0, budget: 50_000 });
    live.handle(
      hookEvent({
        hook: "stop",
        name: "goal",
        decision: "continue",
        output: { status: "in_progress", round: 1, tokens_used: 12_000, budget: 50_000 },
      }),
    );
    live.onGoalEvent({
      type: "goal_round",
      sessionId: "s1",
      round: 2,
      used: 12_000,
      budget: 50_000,
    });
    live.onGoalEvent({
      type: "goal_finished",
      sessionId: "s1",
      outcome: "complete",
      rounds: 2,
      used: 24_000,
    });
    // Matching AMSP goal stop hook right after goal_finished must NOT duplicate goal_finished or add a hook entry.
    live.handle(
      hookEvent({
        hook: "stop",
        name: "goal",
        decision: "stop",
        output: { status: "complete", round: 2, tokens_used: 24_000, budget: 50_000 },
      }),
    );

    expect(live.goal).toEqual({
      status: "complete",
      objective: "Ship TUI",
      round: 2,
      used: 24_000,
      budget: 50_000,
    });
    expect(live.entries.map((e) => e.kind)).toEqual(["goal_round", "goal_round", "goal_finished"]);

    // History replay with goal hooks only (no GoalServerEvents) still reconstructs goal progress.
    const replayed = new Transcript();
    replayed.loadHistory([
      hookEvent({
        hook: "stop",
        name: "goal",
        decision: "continue",
        output: { status: "in_progress", round: 1, tokens_used: 10_000, budget: 40_000 },
      }),
      hookEvent({
        hook: "stop",
        name: "goal",
        decision: "stop",
        output: { status: "budget_limited", round: 2, tokens_used: 41_000, budget: 40_000 },
      }),
      hookEvent({ hook: "pre_tool_use", name: "guard", decision: "allow", reason: "safe command" }),
    ]);
    expect(replayed.goal).toEqual({
      status: "budget_limited",
      objective: "",
      round: 2,
      used: 41_000,
      budget: 40_000,
    });
    expect(replayed.entries.map((e) => e.kind)).toEqual(["goal_round", "goal_finished", "hook"]);
  });

  it("records reconnect, fatal error, mcp_connect, and notifies subscribers once per batch", () => {
    const tr = new Transcript();
    const seenVersions: number[] = [];
    const unsubscribe = tr.subscribe(() => seenVersions.push(tr.version));

    const mcpBegin = at("2026-12-14T00:00:01.000Z", mcpConnectBegin(["docs", "broken"]));
    const mcpEnd = at(
      "2026-12-14T00:00:02.200Z",
      mcpConnectEnd({
        status: "fatal",
        results: [
          { server: "docs", transport: "stdio", status: "completed", duration_ms: 400, tools: 3 },
          {
            server: "broken",
            transport: "http",
            status: "fatal",
            duration_ms: 800,
            error_code: "connect_failed",
            error_message: "ECONNREFUSED",
          },
        ],
      }),
    );

    tr.handleMany([
      mcpBegin,
      mcpEnd,
      requestEnd("retryable", { attempt: 1, retryInMs: 1000, errorCode: "rate_limited" }),
      requestBegin(),
      requestEnd("retryable", { attempt: 2, errorCode: "rate_limited", errorMessage: "429" }),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "401 unauthorized" }),
    ]);

    expect(seenVersions).toEqual([1]); // one batched notification for handleMany
    const mcp = tr.entries[0] as McpConnectEntry;
    expect(mcp.running).toBe(false);
    expect(mcp.durationMs).toBe(1200);
    expect(mcp.failures).toEqual([{ server: "broken", error: "ECONNREFUSED" }]);

    const retry1 = tr.entries[1] as ReconnectEntry;
    expect(retry1.retrying).toBe(true);
    expect(retry1.gaveUp).toBe(false);
    const retry2 = tr.entries[2] as ReconnectEntry;
    expect(retry2.gaveUp).toBe(true);
    expect(tr.entries[3]).toMatchObject({
      kind: "llm_error",
      errorCode: "auth",
      errorMessage: "401 unauthorized",
    });

    unsubscribe();
    tr.printLine("after unsubscribe");
    expect(seenVersions).toEqual([1]);
    expect(tr.version).toBe(2);

    // Pure formatting helpers used across render.ts and transcript
    expect(callTag("call_abc", ["sub_123"])).toBe("agent-123-tool-abc");
    expect(signedDelta("5k")).toBe("+5k");
    expect(signedDelta("-5k")).toBe("-5k");
    expect(humanizeDuration(119_700)).toBe("2m0s");
  });

  it("resets state cleanly while preserving subscribers", () => {
    const tr = new Transcript({ sessionId: "s-1" });
    const listener = vi.fn();
    tr.subscribe(listener);

    tr.handle(userText("hi"));
    tr.setGoal({ status: "active", objective: "goal", round: 1, used: 100, budget: 1000 });
    tr.onResync();
    expect(tr.resynced).toBe(true);
    expect(tr.entries).toHaveLength(2);

    tr.reset("s-2");
    expect(tr.session.sessionId).toBe("s-2");
    expect(tr.entries).toHaveLength(0);
    expect(tr.goal).toBeNull();
    expect(tr.resynced).toBe(false);
    expect(listener).toHaveBeenCalled();

    // Load history with task_begin / task_end settles historical usage baseline accurately.
    tr.loadHistory([
      at("2026-12-14T00:00:00.000Z", taskBegin()),
      at("2026-12-14T00:00:01.000Z", userText("old")),
      at("2026-12-14T00:00:02.000Z", usageRec({ total: 10_000 }, { total: 10_000 })),
      at("2026-12-14T00:00:03.000Z", requestEnd("completed")),
      at("2026-12-14T00:00:03.000Z", taskEnd()),
    ]);
    expect(tr.usage.sessionTotal).toBe(10_000);
    expect(tr.usage.sessionElapsedMs).toBe(3_000);
    expect(tr.usage.taskTokens).toBe(0);
  });
});
