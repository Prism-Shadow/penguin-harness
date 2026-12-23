/**
 * The chat stream's model (lib/amsp/stream-model.ts): records in, the items the chat
 * renders out, and the same items whether a conversation arrives live or is rebuilt from
 * history.
 *
 * - Streaming fragments accumulate into one item that the complete message then replaces;
 *   an orphan fragment (joined mid-stream) is ignored; a late streaming copy never duplicates
 *   a card history already built; tool-output images show as soon as a delta carries them.
 * - A live-tail start carrying an accumulated prefix seeds its item on top of history, and a
 *   start for an already complete call or output changes nothing.
 * - Approval decisions annotate their card (manual when registered here, even across a resync
 *   rebuild; remote otherwise), including decisions that arrive before the card; fatal errors
 *   and aborts render their own items.
 * - A compaction renders one banner: its summary and thinking stream onto it, its tool calls
 *   become work cards on it (an approval finds them), the summary draft starts over at each of
 *   its requests, each body
 *   section is timed over the window it shows itself running (retries included), history
 *   replay rebuilds the same banner, and a quit or aborted compaction settles as failed.
 * - A completed end carrying the error pair keeps no result, whatever a request was cut off
 *   writing, but keeps its thinking, its work and the error, live and rebuilt alike, and clears
 *   the context figure as any completion does; a fatal end keeps the context and settles a
 *   retry line still waiting.
 * - A request the provider refused, answered by a hand-off, is a retry line that resolves at the
 *   next context's first request and a degraded compaction row with no request inside it: no
 *   error item, the Task stays open, and the row is the Session's refusal hand-off until a later
 *   compaction ends otherwise — live and rebuilt alike. An old Trace's abandoned compaction
 *   (`retryable`, `failed`) is no such row.
 * - The MCP connect row sums tools, keeps per-server outcomes and its wall time, and names a
 *   server skipped for a vault key or a sign-in as waiting rather than failed.
 * - Retries render one ladder line per streak, with their countdown inputs, settling as
 *   gave-up on abort, exhaustion or a new Task; request events inside a compaction do not.
 * - Subagent output routes into the nearest approved, unfinished run_subagent card, one hop
 *   per level, else a standalone card; a child's tokens count toward the parent's stats.
 * - Messages carry their time; a Task starts at a user message or image (or, for a Retry, at
 *   the first request after the failure or the stop that ended the run) and closes with a
 *   stats row (tokens, output speed, elapsed from Trace timestamps, the copy target, the fork
 *   position), compaction and approval waits attributed by position.
 * - Compaction-internal messages and steering never start a Task; background notices ride
 *   inside the running Task unless they arrived idle.
 * - Elapsed time survives a reload mid-run and never leaks the local clock.
 * - Tool cards are found at any depth by origin chain, and an approval key tells apart the
 *   same call id under different origins.
 * - Overlap dedup matches identical envelopes in its window (Trace positions ignored, an
 *   image's inline bytes and its history reference taken as one) and discards the matching
 *   in-flight fragment, nested ones included; an image history does not hold is never
 *   taken for one it does.
 * - Thinking and tool durations cover generation and execution, minus approval waits; aborts
 *   and idle close running cards.
 * - A repeated tool_call_id opens a new card and closes the superseded one.
 * - Empty or blank fidelity-only messages render nothing, live or rebuilt.
 * - A Task's stats row lists the memory files it changed (completed writes and edits under
 *   the memory root only).
 * - The Trace's Task records (task_begin / task_end) render nothing and move no Task: history
 *   with them rebuilds the items a history without them does, a Task stopped before any
 *   request included.
 * - Marks in the place of records the disk refused render one line where they stand, several in a
 *   row included, and move no Task.
 * - A Session's first message streams its session_meta ahead of task_begin: it renders nothing
 *   and marks no model change.
 * - The text a context opens with in a summary's place is the hand-over of the compaction row it
 *   follows, by one rule: a degraded compaction's hand-off note, with the Trace file it names, and
 *   a model switch's `[model_switch_from]` hand-over (naming this Session), which also marks the
 *   model-change marker. When the current model could not be reached and no compaction ran, a
 *   settled row is made from the hand-over alone. A summary's opening joins no row. The same
 *   hand-over carried on by a switch with nothing to compact adds no second row, and a note
 *   carried over such a switch still joins its compaction's row; a `/model` block naming another
 *   Session stays a Prompt.
 * - A switch's `session_update` draws the model-change marker under the Session held (one per
 *   record, several in a row included), and the context's same-model session_meta that follows
 *   draws none; a Trace without the record still draws it from two metas. A nested child's
 *   record, one naming no model, and one before any model is held change nothing. The hand-off
 *   that follows it folds into its marker, live and from history; the Task after it is priced on
 *   the target; it adds nothing to a Task's span.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  compactionBegin,
  compactionEnd,
  hookEvent,
  imageUrlMessage,
  mcpConnectBegin,
  mcpConnectEnd,
  toolListReady,
  partialText,
  partialThinking,
  partialToolCall,
  partialToolCallOutput,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionUpdate,
  subagentEvent,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/amsp";
import {
  buildBackgroundTaskDoneMessage,
  buildContextSummaryText,
  buildModelSwitchMessage,
  markerBlock,
  MARKER_TAGS,
} from "@prismshadow/amsp/markers";
import type { AmspRecord, SessionMetaPayload, TokenCounts } from "@prismshadow/amsp";
import { RECORD_UNSAVED } from "@prismshadow/penguin-core/interfaces";
import {
  approvalKey,
  buildDedupIndex,
  createStreamModel,
  discardFragmentFor,
  finalizeHistory,
  findToolCard,
  isDuplicate,
  notifyTaskIdle,
  pushMessage,
  pushMessages,
  registerLocalDecision,
  type AssistantTextItem,
  type BackgroundNoticeItem,
  type CompactionItem,
  type McpConnectItem,
  type ModelChangeItem,
  type ReconnectItem,
  type StreamModel,
  type SubagentItem,
  type TaskStatsItem,
  type ThinkingItem,
  type ToolCallItem,
  type UserSteeringItem,
  type UserTextItem,
} from "../src/lib/amsp/stream-model";
import { refusalHandoff } from "../src/lib/amsp/compaction-summary";
import { liveSessionElapsedMs } from "../src/lib/amsp/task-stats";

/** A completion notice as core delivers it: steered (engine drain) or unstamped (idle take). */
function noticeText(delivery?: "steering"): string {
  return buildBackgroundTaskDoneMessage(
    {
      kind: "command",
      id: "proc-11aa22bb",
      status: "completed",
      detail: "exit code 0",
      ...(delivery ? { delivery } : {}),
    },
    "Background command finished: `sleep 5` (process_id proc-11aa22bb) — exit code 0",
  );
}

/** Override a message timestamp (constructor defaults to the current time). */
function at<M extends AmspRecord>(msg: M, ts: string): M {
  return { ...msg, timestamp: ts };
}

function counts(total: number): TokenCounts {
  return { cache_read: 0, cache_write: 0, output: 0, total };
}

/** Output-only counts (for output-TPS timing cases: request.output = total = n). */
function out(n: number): TokenCounts {
  return { cache_read: 0, cache_write: 0, output: n, total: n };
}

function meta(sessionId: string): AmspRecord<SessionMetaPayload> {
  return sessionMeta({
    session_id: sessionId,
    model_id: "m",
    provider: "custom",
    model_context_window: 200000,
    system_prompt: "",
    agent_state: "/a",
    workspace: "/w",
    source: "user",
  });
}

function items(model: StreamModel) {
  return model.items;
}

describe("read-aloud text on the selected Task footer", () => {
  const footer = (model: StreamModel) =>
    model.items.filter((item) => item.kind === "task_stats").at(-1);
  it("keeps the selected turn and every paragraph of its final response", () => {
    const m = createStreamModel();
    pushMessages(m, [
      userText("Earlier question"),
      requestBegin(),
      assistantText("Earlier answer"),
      requestEnd("completed"),
      taskEnd(),
      userText("Later question"),
      requestBegin(),
      assistantText("Checking the files."),
      toolCall({ name: "ls", arguments: "{}", toolCallId: "ls1" }),
      requestEnd("completed"),
      toolCallOutput({ output: "report.md", toolCallId: "ls1", status: "completed" }),
      requestBegin(),
      thinkingMessage("An internal note"),
      assistantText("One paragraph.\n\nA second paragraph."),
      assistantText("Final text block."),
      requestEnd("completed"),
      taskEnd(),
    ]);
    finalizeHistory(m);
    const [first, last] = m.items.filter((item) => item.kind === "task_stats");
    expect(first?.readAloudText).toBe("Earlier answer");
    expect(last?.readAloudText).toBe("One paragraph.\n\nA second paragraph.\n\nFinal text block.");
    expect(last?.assistantText).toContain("Checking the files.");
  });
  it("keeps narration out of an interrupted tool-only tail and handles a partial history", () => {
    const m = createStreamModel();
    pushMessages(m, [
      userText("Inspect this"),
      assistantText("Checking first."),
      toolCall({ name: "ls", arguments: "{}", toolCallId: "ls1" }),
      taskEnd(),
    ]);
    notifyTaskIdle(m);
    expect(footer(m)?.assistantText).toBe("Checking first.");
    expect(footer(m)?.readAloudText).toBeUndefined();
    pushMessages(m, [userText("Follow-up"), assistantText("Available answer."), taskEnd()]);
    finalizeHistory(m);
    expect(footer(m)?.readAloudText).toBe("Available answer.");
  });
});

describe("the final work step of a Task", () => {
  const first = "2026-11-19T10:00:00.000Z";
  const last = "2026-11-19T10:00:04.000Z";
  const steps = (model: StreamModel) => model.items.filter((item) => item.kind === "thinking");
  it("waits through the answer, then settles only the last group, identically on replay", () => {
    const records = [
      at(userText("question"), first),
      at(requestBegin(), first),
      at(thinkingMessage("inspect"), first),
      at(assistantText("First result"), first),
      at(thinkingMessage("verify"), first),
      at(requestEnd("completed"), last),
    ];
    const live = createStreamModel();
    pushMessages(live, records);
    expect(steps(live).map((item) => item.workOutcome)).toEqual([undefined, undefined]);
    notifyTaskIdle(live);
    const replay = createStreamModel();
    pushMessages(replay, records);
    finalizeHistory(replay);
    for (const model of [live, replay]) {
      expect(steps(model).map((item) => item.workOutcome)).toEqual([undefined, { state: "done" }]);
    }
  });
  it.each([
    [requestEnd("fatal"), "failed"],
    [requestEnd("retryable", { attempt: 3 }), "failed"],
    [abortEvent("user_abort"), "stopped"],
  ] as const)(
    "records an interrupted or failed turn and never overwrites it with a subsequent turn",
    (end, state) => {
      const model = createStreamModel();
      pushMessages(model, [
        at(userText("question"), first),
        at(thinkingMessage("observe"), first),
        at(end, last),
      ]);
      pushMessages(model, [
        at(userText("next question"), last),
        at(requestBegin(), last),
        at(thinkingMessage("new turn"), last),
        at(requestEnd("completed"), last),
      ]);
      finalizeHistory(model);
      const [prior, next] = steps(model);
      expect(next?.workOutcome?.state).toBe("done");
      expect(prior?.workOutcome).toEqual({ state });
    },
  );
  // What ended the run stands below the group at once, the idle comes later (to a subagent's
  // conversation never): the end itself settles it.
  it.each([
    [requestEnd("fatal"), "failed"],
    [requestEnd("retryable", { attempt: 3 }), "failed"],
    [abortEvent("user_abort"), "stopped"],
  ] as const)("settles the last group as soon as its run is cut short", (end, state) => {
    const model = createStreamModel();
    const child = [
      at(userText("subtask"), first),
      at(requestBegin(), first),
      at(thinkingMessage("observe"), first),
      at(end, last),
    ];
    pushMessages(
      model,
      child.map((record) => withOrigin(record, "child1")),
    );
    const card = model.items.find((item) => item.kind === "subagent");
    expect(card && steps(card.model).map((item) => item.workOutcome)).toEqual([{ state }]);
    const main = createStreamModel();
    pushMessages(main, child);
    expect(steps(main).map((item) => item.workOutcome)).toEqual([{ state }]);
  });
  it("leaves an unfinished request without a fabricated completion", () => {
    const model = createStreamModel();
    pushMessages(model, [userText("question"), thinkingMessage("inspecting")]);
    finalizeHistory(model);
    expect(steps(model)[0]?.workOutcome).toBeUndefined();
  });
});

describe("partial aggregation and full-message convergence", () => {
  it("partial_text start/delta/stop accumulates into one streaming item; the full message replaces its content", () => {
    const m = createStreamModel();
    pushMessage(m, partialText("start"));
    pushMessage(m, partialText("delta", "Hel"));
    pushMessage(m, partialText("delta", "lo"));
    expect(items(m)).toHaveLength(1);
    const item = items(m)[0] as AssistantTextItem;
    expect(item.kind).toBe("assistant_text");
    expect(item.text).toBe("Hello");
    expect(item.streaming).toBe(true);

    pushMessage(m, partialText("stop"));
    expect(item.streaming).toBe(false);

    // The full message replaces the fragment content (deliberately different here to prove replacement).
    pushMessage(m, assistantText("Hello!"));
    expect(items(m)).toHaveLength(1);
    expect(item.text).toBe("Hello!");
  });

  it("partial_thinking works the same", () => {
    const m = createStreamModel();
    pushMessage(m, partialThinking("start"));
    pushMessage(m, partialThinking("delta", "thinking"));
    pushMessage(m, partialThinking("stop", ""));
    const item = items(m)[0] as ThinkingItem;
    expect(item.kind).toBe("thinking");
    expect(item.thinking).toBe("thinking");
    expect(item.streaming).toBe(false);
    pushMessage(m, thinkingMessage("thinking (complete)"));
    expect(items(m)).toHaveLength(1);
    expect(item.thinking).toBe("thinking (complete)");
  });

  it("orphan delta/stop (no start seen, joined mid-stream) is ignored; the subsequent full message appends directly", () => {
    const m = createStreamModel();
    pushMessage(m, partialText("delta", "halfway"));
    pushMessage(m, partialText("stop"));
    expect(items(m)).toHaveLength(0);
    pushMessage(m, assistantText("full text"));
    expect(items(m)).toHaveLength(1);
    expect((items(m)[0] as AssistantTextItem).text).toBe("full text");
  });

  it("tool cards: partial_tool_call attaches by tool_call_id; the full message replaces the arguments", () => {
    const m = createStreamModel();
    pushMessage(m, partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "t1" }));
    pushMessage(
      m,
      partialToolCall({ eventType: "delta", name: "", arguments: '{"cmd":"ls', toolCallId: "t1" }),
    );
    pushMessage(m, partialToolCall({ eventType: "stop", name: "", toolCallId: "t1" }));
    const card = items(m)[0] as ToolCallItem;
    expect(card.kind).toBe("tool_call");
    expect(card.name).toBe("exec_command");
    expect(card.argumentsText).toBe('{"cmd":"ls');
    expect(card.callStreaming).toBe(false);

    pushMessage(m, toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "t1" }));
    expect(items(m)).toHaveLength(1);
    expect(card.argumentsText).toBe('{"cmd":"ls"}');
    expect(card.callComplete).toBe(true);

    // Output is appended while streaming; the full output replaces it.
    pushMessage(m, partialToolCallOutput({ eventType: "start", toolCallId: "t1" }));
    pushMessage(
      m,
      partialToolCallOutput({ eventType: "delta", output: "a.txt\n", toolCallId: "t1" }),
    );
    expect(card.output).toBe("a.txt\n");
    expect(card.outputStreaming).toBe(true);
    pushMessage(m, partialToolCallOutput({ eventType: "stop", toolCallId: "t1" }));
    pushMessage(
      m,
      toolCallOutput({ output: "a.txt\nb.txt\n", toolCallId: "t1", status: "completed" }),
    );
    expect(card.output).toBe("a.txt\nb.txt\n");
    expect(card.outputComplete).toBe(true);
  });

  it("when the full tool_call arrives first (history), the late streaming copy is ignored", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "read_file", arguments: '{"path":"x"}', toolCallId: "t2" }));
    pushMessage(m, partialToolCall({ eventType: "start", name: "read_file", toolCallId: "t2" }));
    pushMessage(
      m,
      partialToolCall({ eventType: "delta", name: "", arguments: "duplicate", toolCallId: "t2" }),
    );
    const card = items(m)[0] as ToolCallItem;
    expect(items(m)).toHaveLength(1);
    expect(card.argumentsText).toBe('{"path":"x"}');
  });

  it("orphan output deltas without a call card are ignored; the full output creates the card", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      partialToolCallOutput({ eventType: "delta", output: "orphan", toolCallId: "t3" }),
    );
    expect(items(m)).toHaveLength(0);
    pushMessage(
      m,
      toolCallOutput({ output: "full output", toolCallId: "t3", status: "completed" }),
    );
    expect(items(m)).toHaveLength(1);
    expect((items(m)[0] as ToolCallItem).output).toBe("full output");
  });

  it("tool-output images land on the tool card as soon as a streaming delta carries them whole; the full message converges again", () => {
    const dataUrl = "data:image/png;base64,AAAA";
    const m = createStreamModel();
    pushMessage(
      m,
      toolCall({ name: "read_file", arguments: '{"file_path":"a.png"}', toolCallId: "t4" }),
    );
    const card = items(m)[0] as ToolCallItem;
    expect(card.images).toBeUndefined();
    // Streaming: start → text delta → image delta (a single delta carries the whole image) → stop.
    pushMessage(m, partialToolCallOutput({ eventType: "start", toolCallId: "t4" }));
    pushMessage(
      m,
      partialToolCallOutput({ eventType: "delta", output: "image/png, 4 B", toolCallId: "t4" }),
    );
    pushMessage(
      m,
      partialToolCallOutput({ eventType: "delta", toolCallId: "t4", images: [dataUrl] }),
    );
    // The image becomes visible as soon as the streaming delta arrives, without waiting for the full message.
    expect(card.images).toEqual([dataUrl]);
    pushMessage(m, partialToolCallOutput({ eventType: "stop", toolCallId: "t4" }));
    // Full message converges: text is replaced, image is overwritten with the same value.
    pushMessage(
      m,
      toolCallOutput({
        output: "image/png, 4 B",
        toolCallId: "t4",
        images: [dataUrl],
        status: "completed",
      }),
    );
    expect(card.output).toBe("image/png, 4 B");
    expect(card.images).toEqual([dataUrl]);
    expect(card.outputComplete).toBe(true);
  });
});

describe("live-tail synthetic starts (mid-stream join seeding)", () => {
  it("a text start carrying the accumulated prefix opens a streaming item on top of history; deltas continue and the full message replaces", () => {
    const m = createStreamModel();
    pushMessage(m, userText("question"));
    pushMessage(m, partialText("start", "Already streamed prefix"));
    const item = items(m)[1] as AssistantTextItem;
    expect(item.kind).toBe("assistant_text");
    expect(item.text).toBe("Already streamed prefix");
    expect(item.streaming).toBe(true);
    pushMessage(m, partialText("delta", " + live tail"));
    expect(item.text).toBe("Already streamed prefix + live tail");
    pushMessage(m, partialText("stop"));
    pushMessage(m, assistantText("Already streamed prefix + live tail."));
    expect(items(m).filter((i) => i.kind === "assistant_text")).toHaveLength(1);
    expect(item.text).toBe("Already streamed prefix + live tail.");
  });

  it("a thinking start carrying the accumulated prefix seeds a streaming thinking item with its start time", () => {
    const m = createStreamModel();
    pushMessage(m, at(partialThinking("start", "half a thought"), "2026-07-05T00:00:01.000Z"));
    const item = items(m)[0] as ThinkingItem;
    expect(item.thinking).toBe("half a thought");
    expect(item.streaming).toBe(true);
    expect(item.startedAtMs).toBe(Date.parse("2026-07-05T00:00:01.000Z"));
  });

  it("an output start seeds the prefix (and images) onto a call-complete card; a start on an outputComplete card is ignored", () => {
    const dataUrl = "data:image/png;base64,AAAA";
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "exec_command", arguments: '{"cmd":"x"}', toolCallId: "t1" }));
    const card = items(m)[0] as ToolCallItem;
    // Synthetic start carries the accumulated prefix + the whole image set.
    pushMessage(
      m,
      partialToolCallOutput({
        eventType: "start",
        output: "line 1\nline 2\n",
        toolCallId: "t1",
        images: [dataUrl],
      }),
    );
    expect(card.output).toBe("line 1\nline 2\n");
    expect(card.outputStreaming).toBe(true);
    expect(card.images).toEqual([dataUrl]);
    pushMessage(
      m,
      partialToolCallOutput({ eventType: "delta", output: "line 3\n", toolCallId: "t1" }),
    );
    expect(card.output).toBe("line 1\nline 2\nline 3\n");
    // Once the output is complete, a stray synthetic start must not reopen or append.
    pushMessage(m, toolCallOutput({ output: "final", toolCallId: "t1", status: "completed" }));
    pushMessage(
      m,
      partialToolCallOutput({ eventType: "start", output: "stale", toolCallId: "t1" }),
    );
    expect(card.output).toBe("final");
    expect(card.outputStreaming).toBe(false);
  });

  it("an arguments start for an id whose call is already complete is ignored (no duplicate card, no reset)", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "exec_command", arguments: '{"cmd":"x"}', toolCallId: "t1" }));
    pushMessage(
      m,
      partialToolCall({
        eventType: "start",
        name: "exec_command",
        arguments: '{"cmd":"x"}',
        toolCallId: "t1",
      }),
    );
    expect(items(m)).toHaveLength(1);
    expect((items(m)[0] as ToolCallItem).argumentsText).toBe('{"cmd":"x"}');
  });

  it("an arguments start carrying accumulated arguments seeds a card that the full message then completes", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      partialToolCall({
        eventType: "start",
        name: "exec_command",
        arguments: '{"cmd":"seq 1',
        toolCallId: "t1",
      }),
    );
    const card = items(m)[0] as ToolCallItem;
    expect(card.argumentsText).toBe('{"cmd":"seq 1');
    expect(card.callStreaming).toBe(true);
    pushMessage(
      m,
      partialToolCall({ eventType: "delta", name: "", arguments: ' 40"}', toolCallId: "t1" }),
    );
    pushMessage(m, partialToolCall({ eventType: "stop", name: "", toolCallId: "t1" }));
    pushMessage(
      m,
      toolCall({ name: "exec_command", arguments: '{"cmd":"seq 1 40"}', toolCallId: "t1" }),
    );
    expect(items(m)).toHaveLength(1);
    expect(card.argumentsText).toBe('{"cmd":"seq 1 40"}');
    expect(card.callComplete).toBe(true);
  });
});

describe("approvals and events", () => {
  it("approval_decision annotates the matching tool card; locally registered ones are manual, the rest remote", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "a", arguments: "{}", toolCallId: "t1" }));
    pushMessage(m, toolCall({ name: "b", arguments: "{}", toolCallId: "t2" }));
    registerLocalDecision(m, "t1");
    pushMessage(m, approvalDecision("allow", "t1"));
    pushMessage(m, approvalDecision("deny", "t2"));
    const [c1, c2] = items(m) as [ToolCallItem, ToolCallItem];
    expect(c1.decision).toBe("allow");
    expect(c1.decisionSource).toBe("manual");
    expect(c2.decision).toBe("deny");
    expect(c2.decisionSource).toBe("remote");
  });

  it("approval decisions arriving before the card are backfilled when the card is created", () => {
    const m = createStreamModel();
    pushMessage(m, approvalDecision("allow", "t9"));
    pushMessage(m, toolCall({ name: "x", arguments: "{}", toolCallId: "t9" }));
    expect((items(m)[0] as ToolCallItem).decision).toBe("allow");
  });

  it("a fatal request_end renders the error banner; an interim-build abort duplicate is dropped", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      requestEnd("fatal", { errorCode: "auth", errorMessage: "401 invalid x-api-key" }),
    );
    expect(items(m)).toHaveLength(1);
    expect(items(m)[0]).toMatchObject({
      kind: "llm_error",
      errorCode: "auth",
      errorMessage: "401 invalid x-api-key",
    });
  });

  it("abort events produce an abort marker item carrying the unified error pair", () => {
    const m = createStreamModel();
    pushMessage(m, abortEvent());
    expect(items(m)[0]).toMatchObject({ kind: "abort", errorCode: "user_abort" });
    pushMessage(m, abortEvent("backoff_interrupted"));
    expect(items(m)[1]).toMatchObject({ kind: "abort", errorCode: "backoff_interrupted" });
    // A legacy Trace's abort carries only the English prose — kept verbatim on the item.
    const legacy = abortEvent();
    delete (legacy.payload as { error_code?: string }).error_code;
    (legacy.payload as { reason?: string }).reason = "llm request error: 401 nope";
    pushMessage(m, legacy);
    expect(items(m)[2]).toMatchObject({
      kind: "abort",
      reason: "llm request error: 401 nope",
    });
    expect((items(m)[2] as { errorCode?: string }).errorCode).toBeUndefined();
  });

  it("compaction begin/end produce a banner item; tokens accounting for the completion row", () => {
    const m = createStreamModel();
    pushMessage(m, tokenUsage(counts(1000), counts(1000)));
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 }),
    );
    const banner = items(m)[0] as CompactionItem;
    expect(banner.kind).toBe("compaction");
    expect(banner.running).toBe(true);
    // Compaction request's own usage.
    pushMessage(m, tokenUsage(counts(1300), counts(300)));
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    expect(banner.running).toBe(false);
    expect(banner.status).toBe("completed");
    // The banner doesn't show Token: that usage already lands in this round's stats row
    // and cost (see the tokensDelta assertion below).
    expect(banner).not.toHaveProperty("tokens");
  });

  it("compaction_end carries its RetryDetail share onto the banner (error shown on failure)", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
    );
    const banner = items(m)[0] as CompactionItem;
    pushMessage(
      m,
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "retryable",
        attempt: 5,
        errorMessage: "the response contained no usable summary",
      }),
    );
    expect(banner.running).toBe(false);
    expect(banner.status).toBe("retryable");
    expect(banner.errorMessage).toBe("the response contained no usable summary");
  });

  it("a Session's first message streams its session_meta ahead of task_begin, and nothing renders for it", () => {
    const m = createStreamModel();
    pushMessage(m, meta("s1"));
    pushMessage(m, taskBegin());
    pushMessage(m, userText("first question"));
    expect(items(m).map((i) => i.kind)).not.toContain("model_change");
    expect(items(m)).toHaveLength(1);
    expect(m.contextModel).toMatchObject({ sessionId: "s1" });
  });

  it("marks of missing records are one line in their place, and no part of a Task", () => {
    const mark = (timestamp: string) =>
      ({
        timestamp,
        type: "event_msg",
        payload: { type: RECORD_UNSAVED },
      }) as unknown as AmspRecord;
    const m = createStreamModel();
    pushMessage(m, at(userText("first question"), "2026-09-17T08:00:00.000Z"));
    pushMessage(m, at(assistantText("first answer"), "2026-09-17T08:00:02.000Z"));
    pushMessage(m, at(requestEnd("completed"), "2026-09-17T08:00:02.000Z"));
    pushMessage(m, mark("2026-09-17T09:00:00.000Z"));
    pushMessage(m, mark("2026-09-17T09:00:01.000Z"));
    pushMessage(m, at(userText("third question"), "2026-09-17T10:00:00.000Z"));
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
      "missing_part",
      "user_text",
    ]);
  });

  it("a main-session session_meta on another model pushes a model_change item after the compaction row; the window's first meta, a same-pair rewrite and a nested child's meta push none", () => {
    const onModel = (provider: string, modelId: string, sessionId = "s1") =>
      sessionMeta({ ...meta(sessionId).payload, provider, model_id: modelId });
    const markers = (model: StreamModel) => model.items.filter((i) => i.kind === "model_change");
    const m = createStreamModel();
    // The window's first meta only sets the context model.
    pushMessage(m, onModel("anthropic", "a-1"));
    expect(items(m)).toEqual([]);
    expect(m.contextModel).toEqual({ sessionId: "s1", provider: "anthropic", modelId: "a-1" });

    // A switch streams an ordinary manual pair, then the new context's meta on another model.
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 }),
    );
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    pushMessage(m, at(onModel("openai", "b-2"), "2026-09-17T08:00:00.000Z"));
    expect(items(m).map((i) => i.kind)).toEqual(["compaction", "model_change"]);
    expect(items(m)[1]).toEqual({
      kind: "model_change",
      id: expect.any(Number),
      from: { provider: "anthropic", modelId: "a-1" },
      to: { provider: "openai", modelId: "b-2" },
      tsMs: Date.parse("2026-09-17T08:00:00.000Z"),
    });
    expect(m.contextModel).toEqual({ sessionId: "s1", provider: "openai", modelId: "b-2" });

    // A same-pair rewrite — an ordinary rotation's meta, or the same record served twice by
    // history and the live tail — pushes nothing.
    pushMessage(m, onModel("openai", "b-2"));
    expect(markers(m)).toHaveLength(1);

    // A nested child's metas are that child's identity, never a switch of this Session, even
    // when two of them name different models.
    pushMessage(m, withOrigin(onModel("zhipu", "glm-5", "child1"), "child1"));
    pushMessage(m, withOrigin(onModel("deepseek", "ds-1", "child1"), "child1"));
    const child = items(m).find((i) => i.kind === "subagent") as SubagentItem;
    expect(child.model.meta).toMatchObject({ provider: "deepseek", modelId: "ds-1" });
    expect(markers(child.model)).toEqual([]);
    expect(markers(m)).toHaveLength(1);
    expect(m.contextModel).toEqual({ sessionId: "s1", provider: "openai", modelId: "b-2" });
  });

  it("a switch whose compaction gave no summary shows its Trace hand-over on that compaction's row and marks the marker: no bubble, no Task, no second row; a /model block naming another Session is still the user's message", () => {
    const onModel = (modelId: string) => sessionMeta({ ...meta("s1").payload, model_id: modelId });
    const handoffText = (sessionId: string) =>
      buildModelSwitchMessage({
        sessionId,
        tracePath: "/data/traces/s1_001.jsonl",
        prevModelId: "a-1",
      });
    const handoff = (sessionId: string) => userText(handoffText(sessionId));
    const m = createStreamModel();
    pushMessage(m, onModel("a-1"));
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 }),
    );
    // The summary could not be had: the compaction completes with the error pair, and the next
    // context, on the new model, opens with the hand-over instead.
    pushMessage(
      m,
      compactionEnd({
        reason: "manual",
        mode: "summarize",
        status: "completed",
        errorCode: "malformed",
        errorMessage: "the response contained no usable summary",
      }),
    );
    pushMessage(m, mcpConnectBegin(["docs"]));
    pushMessage(
      m,
      mcpConnectEnd({
        status: "completed",
        results: [
          { server: "docs", transport: "stdio", status: "completed", duration_ms: 5, tools: 1 },
        ],
      }),
    );
    pushMessage(m, onModel("b-2"));
    pushMessage(m, handoff("s1"));

    expect(items(m).map((i) => i.kind)).toEqual(["compaction", "mcp_connect", "model_change"]);
    expect(items(m)[0]).toMatchObject({
      running: false,
      status: "completed",
      errorCode: "malformed",
      handover: { text: handoffText("s1"), tracePath: "/data/traces/s1_001.jsonl" },
    });
    expect(items(m)[2]).toMatchObject({ handover: { tracePath: "/data/traces/s1_001.jsonl" } });
    expect(m.taskOpen).toBe(false);

    // A conversation /model opened names the Session it came from: that block is a Prompt.
    const opened = createStreamModel();
    pushMessage(opened, meta("s2"));
    pushMessage(opened, handoff("s1"));
    expect(items(opened).map((i) => i.kind)).toEqual(["user_text"]);
  });

  describe("a compaction's hand-off note, with no model switch", () => {
    const TRACE = "/data/traces/s1_001.jsonl";
    /** A hand-off note as the harness writes it: the template filled, its Trace line last but one. */
    const note = (tracePath: string) =>
      buildContextSummaryText(
        [
          "No summary of the earlier conversation could be written, so the harness wrote this note in its place.",
          "",
          "The user's messages, oldest first:",
          "Trace file: quoted from the user, not the harness's line",
          "",
          `Trace file (JSONL, one record per line): ${tracePath}`,
          "Carry on with the task from where it stopped.",
        ].join("\n"),
      );
    /**
     * A Session that answered once and compacted, then the next file's head and its first Task;
     * `switchTo` puts a switch with nothing to compact between the two files.
     */
    const compacted = (end: AmspRecord, opening: AmspRecord, switchTo?: string) => {
      const m = createStreamModel();
      pushMessage(m, meta("s1"));
      pushMessage(m, userText("task 1"));
      pushMessage(m, requestBegin());
      pushMessage(m, assistantText("re: task 1"));
      pushMessage(m, requestEnd("completed"));
      pushMessage(
        m,
        compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 1 }),
      );
      pushMessage(m, end);
      if (switchTo !== undefined) {
        pushMessage(m, sessionUpdate({ provider: "custom", model_id: switchTo }));
      }
      pushMessage(m, taskBegin());
      pushMessage(m, sessionMeta({ ...meta("s1").payload, model_id: switchTo ?? "m" }));
      pushMessage(m, toolListReady([]));
      pushMessage(m, opening);
      pushMessage(m, userText("task 2"));
      finalizeHistory(m);
      return m;
    };
    const degradedEnd = compactionEnd({
      reason: "manual",
      mode: "summarize",
      status: "completed",
      errorCode: "malformed",
      errorMessage: "the response contained no usable summary",
    });

    it("is the hand-over of the degraded row it follows, with the Trace file it names last, and no bubble", () => {
      const m = compacted(degradedEnd, userText(note(TRACE)));
      const texts = items(m).flatMap((i) => (i.kind === "user_text" ? [i.text] : []));
      expect(texts).toEqual(["task 1", "task 2"]);
      expect(items(m).find((i) => i.kind === "compaction")).toMatchObject({
        status: "completed",
        errorCode: "malformed",
        handover: { text: note(TRACE), tracePath: TRACE },
      });
    });

    it("names no Trace file when the note's line holds the empty placeholder", () => {
      const m = compacted(degradedEnd, userText(note("(not recorded)")));
      const row = items(m).find((i): i is CompactionItem => i.kind === "compaction")!;
      expect(row.handover).toEqual({ text: note("(not recorded)") });
    });

    it("a full summary's opening joins no row: the row keeps the summary as its result", () => {
      const m = createStreamModel();
      pushMessage(m, meta("s1"));
      pushMessage(m, userText("task 1"));
      pushMessage(m, requestBegin());
      pushMessage(m, assistantText("re: task 1"));
      pushMessage(m, requestEnd("completed"));
      pushMessage(
        m,
        compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 1 }),
      );
      pushMessage(m, requestBegin());
      pushMessage(m, assistantText(markerBlock(MARKER_TAGS.summary, "the plan")));
      pushMessage(m, requestEnd("completed"));
      pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
      pushMessage(m, taskBegin());
      pushMessage(m, meta("s1"));
      pushMessage(m, userText(buildContextSummaryText("the plan", TRACE)));
      finalizeHistory(m);
      const row = items(m).find((i): i is CompactionItem => i.kind === "compaction")!;
      expect(row.handover).toBeUndefined();
      expect(row.summaryText).toBe(markerBlock(MARKER_TAGS.summary, "the plan"));
    });

    /** A degraded end that carries its hand-off, as cores that write the field record it. */
    const recordedEnd = (text: string, tracePath?: string) =>
      compactionEnd({
        reason: "manual",
        mode: "summarize",
        status: "completed",
        errorCode: "malformed",
        errorMessage: "the response contained no usable summary",
        handoff: { text, ...(tracePath !== undefined ? { tracePath } : {}) },
      });

    it("an end that carries its hand-off gives the row its hand-over at once, with the Trace file the record names rather than one read out of the note", () => {
      // A template that words no Trace line: only the record says where the history is.
      const worded = buildContextSummaryText("No summary. Ask the user where to look.");
      const m = createStreamModel();
      pushMessage(m, meta("s1"));
      pushMessage(m, userText("task 1"));
      pushMessage(m, requestBegin());
      pushMessage(m, assistantText("re: task 1"));
      pushMessage(m, requestEnd("completed"));
      pushMessage(
        m,
        compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 1 }),
      );
      pushMessage(m, recordedEnd(worded, TRACE));

      // Live, nothing follows the end until the next message: the row has its section already.
      const row = items(m).find((i): i is CompactionItem => i.kind === "compaction")!;
      expect(row.handover).toEqual({ text: worded, tracePath: TRACE });
      // A Session that writes no Trace names no file.
      const bare = createStreamModel();
      pushMessage(bare, recordedEnd(worded));
      expect(items(bare)[0]).toMatchObject({ handover: { text: worded } });
      expect((items(bare)[0] as CompactionItem).handover).not.toHaveProperty("tracePath");
    });

    it("the opening that follows an end carrying its hand-off adds neither a second row nor a bubble", () => {
      const m = compacted(recordedEnd(note(TRACE), TRACE), userText(note(TRACE)));
      const texts = items(m).flatMap((i) => (i.kind === "user_text" ? [i.text] : []));
      expect(texts).toEqual(["task 1", "task 2"]);
      const rows = items(m).filter((i): i is CompactionItem => i.kind === "compaction");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.handover).toEqual({ text: note(TRACE), tracePath: TRACE });
    });

    it("a switch's hand-off carried on its compaction's end keeps one row, and the block that follows still marks the divider as handed over by Trace", () => {
      const block = buildModelSwitchMessage({
        sessionId: "s1",
        tracePath: TRACE,
        prevModelId: "m",
      });
      const m = compacted(recordedEnd(block, TRACE), userText(block), "m2");
      const rows = items(m).filter((i): i is CompactionItem => i.kind === "compaction");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.handover).toEqual({ text: block, tracePath: TRACE });
      const marker = items(m).find((i): i is ModelChangeItem => i.kind === "model_change")!;
      expect(marker.handover).toEqual({ tracePath: TRACE });
    });

    it("a note carried over a switch with nothing to compact still joins its compaction's row, and the marker stays unmarked", () => {
      const m = compacted(degradedEnd, userText(note(TRACE)), "m2");
      expect(items(m).filter((i) => i.kind === "model_change")).toHaveLength(1);
      const row = items(m).find((i): i is CompactionItem => i.kind === "compaction")!;
      expect(row.handover).toEqual({ text: note(TRACE), tracePath: TRACE });
      const marker = items(m).find((i): i is ModelChangeItem => i.kind === "model_change")!;
      expect(marker.handover).toBeUndefined();
    });
  });

  it("a round settled behind a switch's compaction row and marker places its stats row above both", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      at(sessionMeta({ ...meta("s1").payload, model_id: "a-1" }), "2026-09-17T08:00:00.000Z"),
    );
    pushMessage(m, at(userText("task"), "2026-09-17T08:00:01.000Z"));
    pushMessage(m, at(requestBegin(), "2026-09-17T08:00:02.000Z"));
    pushMessage(m, at(assistantText("half a reply"), "2026-09-17T08:00:03.000Z"));
    pushMessage(m, at(tokenUsage(counts(100), counts(100)), "2026-09-17T08:00:04.000Z"));
    // Interrupted: the round's last item is the abort, so the compaction below does not settle
    // it on arrival — the history rebuild settles it at its end.
    pushMessage(m, at(abortEvent(), "2026-09-17T08:00:05.000Z"));
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 100, turns: 1 }),
    );
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    pushMessage(m, sessionMeta({ ...meta("s1").payload, model_id: "b-2" }));
    finalizeHistory(m);
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "abort",
      "task_stats",
      "compaction",
      "model_change",
    ]);
    // The round is priced on the model it ran on, though it was settled after the new context's
    // meta had arrived.
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(stats.model).toEqual({ provider: meta("s1").payload.provider, modelId: "a-1" });
  });

  it("a Task's stats row names the model its context ran on; one that began before any meta names none", () => {
    const round = (m: StreamModel, n: number): void => {
      const t = (s: number) => `2026-09-17T08:0${n}:0${s}.000Z`;
      pushMessage(m, at(userText(`task ${n}`), t(1)));
      pushMessage(m, at(requestBegin(), t(2)));
      pushMessage(m, at(assistantText(`reply ${n}`), t(3)));
      pushMessage(m, at(tokenUsage(counts(100 * n), counts(100)), t(4)));
    };
    const models = (m: StreamModel) =>
      items(m).flatMap((i) => (i.kind === "task_stats" ? [i.model?.modelId] : []));
    const m = createStreamModel();
    // A window that starts partway into a context: no meta ahead of its first Task.
    round(m, 1);
    pushMessage(m, sessionMeta({ ...meta("s1").payload, model_id: "a-1" }));
    round(m, 2);
    pushMessage(m, sessionMeta({ ...meta("s1").payload, model_id: "b-2" }));
    round(m, 3);
    finalizeHistory(m);
    expect(models(m)).toEqual([undefined, "a-1", "b-2"]);
  });

  describe("a switch's session_update", () => {
    const A = { provider: "anthropic", modelId: "a-1" };
    const B = { provider: "openai", modelId: "b-2" };
    const metaOn = (to: typeof A, sessionId = "s1") =>
      sessionMeta({ ...meta(sessionId).payload, provider: to.provider, model_id: to.modelId });
    const update = (to: typeof A) => sessionUpdate({ provider: to.provider, model_id: to.modelId });
    const markers = (model: StreamModel) =>
      model.items.filter((i): i is ModelChangeItem => i.kind === "model_change");
    /** A completed Task on the held model: its input, one request, its reply and usage. */
    const round = (m: StreamModel, text: string, t: (s: number) => string): void => {
      pushMessage(m, at(userText(text), t(1)));
      pushMessage(m, at(requestBegin(), t(2)));
      pushMessage(m, at(assistantText(`re: ${text}`), t(3)));
      pushMessage(m, at(tokenUsage(counts(100), counts(100)), t(4)));
      pushMessage(m, at(requestEnd("completed"), t(5)));
    };
    const first = (s: number) => `2026-11-19T08:00:0${s}.000Z`;
    const second = (s: number) => `2026-11-19T09:00:0${s}.000Z`;
    /** A Session on A that answered once, then switched to B through a compaction. */
    const switched = (): StreamModel => {
      const m = createStreamModel();
      pushMessage(m, at(metaOn(A), first(0)));
      round(m, "task 1", first);
      pushMessage(
        m,
        compactionBegin({ reason: "manual", mode: "summarize", context: 100, turns: 1 }),
      );
      pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
      pushMessage(m, at(update(B), "2026-11-19T08:30:00.000Z"));
      return m;
    };

    it("draws the marker from the record, under the Session held, and the context's same-model session_meta that follows adds no second one", () => {
      const m = switched();
      expect(items(m).map((i) => i.kind)).toEqual([
        "user_text",
        "assistant_text",
        "task_stats",
        "compaction",
        "model_change",
      ]);
      expect(markers(m)[0]).toEqual({
        kind: "model_change",
        id: expect.any(Number),
        from: A,
        to: B,
        tsMs: Date.parse("2026-11-19T08:30:00.000Z"),
      });
      expect(m.contextModel).toEqual({ sessionId: "s1", ...B });

      // The first message opens the next file: its task_begin, then the context's meta on B.
      pushMessage(m, taskBegin());
      pushMessage(m, metaOn(B));
      round(m, "task 2", second);
      expect(markers(m)).toHaveLength(1);
    });

    it("a Trace with several switches and no message between draws one marker for each", () => {
      const m = switched();
      const C = { provider: "zhipu", modelId: "glm-5" };
      pushMessage(m, update(C));
      expect(markers(m).map((i) => [i.from, i.to])).toEqual([
        [A, B],
        [B, C],
      ]);
      expect(m.contextModel).toEqual({ sessionId: "s1", ...C });
    });

    it("changes nothing from a nested child, nor when it names no model, nor before any model is held", () => {
      const m = switched();
      pushMessage(m, withOrigin(metaOn({ provider: "zhipu", modelId: "glm-5" }, "c1"), "c1"));
      pushMessage(m, withOrigin(update({ provider: "deepseek", modelId: "ds-1" }), "c1"));
      // A later setting the record may carry: no model, so no marker and no move.
      pushMessage(m, sessionUpdate({}));
      const child = items(m).find((i) => i.kind === "subagent") as SubagentItem;
      expect(child.model.meta).toMatchObject({ provider: "zhipu", modelId: "glm-5" });
      expect(markers(child.model)).toEqual([]);
      expect(markers(m)).toHaveLength(1);
      expect(m.contextModel).toEqual({ sessionId: "s1", ...B });

      // A window holding no model yet has no Session to name: the context's meta says it.
      const bare = createStreamModel();
      pushMessage(bare, update(B));
      expect(bare.contextModel).toBeNull();
      pushMessage(bare, metaOn(B));
      expect(items(bare)).toEqual([]);
      expect(bare.contextModel).toEqual({ sessionId: "s1", ...B });
    });

    it("a switch whose current model could not be reached writes no compaction, so its hand-over makes a settled compaction row above the marker, streamed at once or read back from the next file's head", () => {
      const text = buildModelSwitchMessage({
        sessionId: "s1",
        tracePath: "/data/traces/s1_001.jsonl",
        prevModelId: A.modelId,
      });
      const handoff = userText(text);
      // Live: the switch streams the record, then the block.
      const live = createStreamModel();
      pushMessage(live, metaOn(A));
      round(live, "task 1", first);
      pushMessage(live, update(B));
      pushMessage(live, handoff);
      // History: the block sits at the next file's head, behind the context's meta.
      const history = createStreamModel();
      pushMessage(history, metaOn(A));
      round(history, "task 1", first);
      pushMessage(history, update(B));
      pushMessage(history, taskBegin());
      pushMessage(history, metaOn(B));
      pushMessage(history, toolListReady([]));
      pushMessage(history, handoff);

      for (const m of [live, history]) {
        finalizeHistory(m);
        // No bubble and no Task of its own: one Task, settled above the switch's two rows.
        expect(items(m).map((i) => i.kind)).toEqual([
          "user_text",
          "assistant_text",
          "task_stats",
          "compaction",
          "model_change",
        ]);
        // Settled as a completion without a summary: no error pair, since nothing was asked,
        // and no times, since nothing ran.
        expect(items(m)[3]).toEqual({
          kind: "compaction",
          id: expect.any(Number),
          reason: "manual",
          mode: "summarize",
          running: false,
          status: "completed",
          handover: { text, tracePath: "/data/traces/s1_001.jsonl" },
        });
        expect(markers(m)[0]).toMatchObject({
          from: A,
          to: B,
          handover: { tracePath: "/data/traces/s1_001.jsonl" },
        });
      }
    });

    it("a hand-over a later switch carries on, before its context completed a turn, marks that switch's marker too but adds no row: that switch ran no compaction", () => {
      const C = { provider: "zhipu", modelId: "glm-5" };
      const handoff = userText(
        buildModelSwitchMessage({
          sessionId: "s1",
          tracePath: "/data/traces/s1_001.jsonl",
          prevModelId: A.modelId,
        }),
      );
      const m = createStreamModel();
      pushMessage(m, metaOn(A));
      round(m, "task 1", first);
      pushMessage(m, update(B));
      pushMessage(m, taskBegin());
      pushMessage(m, metaOn(B));
      pushMessage(m, handoff);
      // A Task on B that never completed a request, then the switch to C: the next file opens
      // with the same hand-over rewritten at its head.
      pushMessage(m, at(userText("task 2"), second(1)));
      pushMessage(m, at(requestBegin(), second(2)));
      pushMessage(m, at(abortEvent(), second(3)));
      pushMessage(m, update(C));
      pushMessage(m, taskBegin());
      pushMessage(m, metaOn(C));
      pushMessage(m, handoff);
      finalizeHistory(m);

      expect(items(m).filter((i) => i.kind === "compaction")).toHaveLength(1);
      expect(markers(m).map((i) => [i.from, i.to, i.handover])).toEqual([
        [A, B, { tracePath: "/data/traces/s1_001.jsonl" }],
        [B, C, { tracePath: "/data/traces/s1_001.jsonl" }],
      ]);
    });

    it("prices the Task after the switch on the target and the Task before it on the model it ran on", () => {
      const m = switched();
      pushMessage(m, taskBegin());
      pushMessage(m, metaOn(B));
      round(m, "task 2", second);
      finalizeHistory(m);
      const priced = items(m).flatMap((i) => (i.kind === "task_stats" ? [i.model] : []));
      expect(priced).toEqual([A, B]);
    });

    it("adds no Task timing: a stopped Task it follows an hour later keeps its own span", () => {
      const m = createStreamModel();
      pushMessage(m, at(metaOn(A), first(0)));
      // Stopped mid-reply: no request_end, so the Task's span runs to its last record.
      pushMessage(m, at(userText("task 1"), first(1)));
      pushMessage(m, at(requestBegin(), first(2)));
      pushMessage(m, at(assistantText("half a reply"), first(3)));
      pushMessage(m, at(tokenUsage(counts(100), counts(100)), first(3)));
      pushMessage(m, at(abortEvent(), first(4)));
      // The switch away from a context that never answered: no compaction, the record alone.
      pushMessage(m, at(update(B), second(0)));
      expect(items(m).map((i) => i.kind)).toEqual([
        "user_text",
        "assistant_text",
        "abort",
        "model_change",
      ]);
      finalizeHistory(m);
      const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
      expect(stats.stats!.elapsedDeltaMs).toBe(3_000);
    });
  });

  it("compaction wall time is derived from the begin/end message timestamps", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      at(
        compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 }),
        "2026-01-01T00:00:00.000Z",
      ),
    );
    pushMessage(
      m,
      at(
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
        "2026-01-01T00:00:04.500Z",
      ),
    );
    const banner = items(m)[0] as CompactionItem;
    expect(banner.durationMs).toBe(4500);
  });

  it("the span's partial_text accumulates the streamed summary onto the running banner (issue #290)", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
    );
    const banner = items(m)[0] as CompactionItem;
    pushMessage(m, partialText("start"));
    pushMessage(m, partialText("delta", "[summary]the "));
    pushMessage(m, partialText("delta", "plan[/summary]"));
    pushMessage(m, partialText("stop"));
    expect(banner.summaryText).toBe("[summary]the plan[/summary]");
    // The span's text renders no transcript item of its own.
    expect(items(m).filter((i) => i.kind === "assistant_text")).toHaveLength(0);
    pushMessage(m, compactionEnd({ reason: "context", mode: "summarize", status: "completed" }));
    // The accumulated text survives the end: the settled banner still shows the summary.
    expect(banner.summaryText).toBe("[summary]the plan[/summary]");
    // After the span, partial_text is ordinary model output again — it opens an assistant
    // text item instead of appending to the settled banner.
    pushMessage(m, partialText("start"));
    pushMessage(m, partialText("delta", "next answer"));
    expect(banner.summaryText).toBe("[summary]the plan[/summary]");
    const after = items(m).filter((i) => i.kind === "assistant_text") as AssistantTextItem[];
    expect(after).toHaveLength(1);
    expect(after[0]!.text).toBe("next answer");
  });

  it("the span's partial_thinking accumulates the request's thinking onto the running banner, streaming until its stop", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
    );
    const banner = items(m)[0] as CompactionItem;
    // A content-free start opens the fragment without leaving an empty draft behind.
    pushMessage(m, partialThinking("start"));
    expect(banner.thinkingText).toBeUndefined();
    expect(banner.thinkingStreaming).toBe(true);
    pushMessage(m, partialThinking("delta", "what matters "));
    pushMessage(m, partialThinking("delta", "is the plan"));
    expect(banner.thinkingText).toBe("what matters is the plan");
    expect(banner.thinkingStreaming).toBe(true);
    pushMessage(m, partialThinking("stop"));
    expect(banner.thinkingStreaming).toBe(false);
    // The summary follows on its own draft; the thinking is never summary material.
    pushMessage(m, partialText("start"));
    pushMessage(m, partialText("delta", "[summary]the plan[/summary]"));
    pushMessage(m, partialText("stop"));
    expect(banner.summaryText).toBe("[summary]the plan[/summary]");
    expect(banner.thinkingText).toBe("what matters is the plan");
    // The span's thinking renders no transcript item of its own.
    expect(items(m).filter((i) => i.kind === "thinking")).toHaveLength(0);
    pushMessage(m, compactionEnd({ reason: "context", mode: "summarize", status: "completed" }));
    expect(banner).toMatchObject({
      thinkingText: "what matters is the plan",
      thinkingStreaming: false,
    });
    // After the span, partial_thinking is ordinary model output again: a thinking item.
    pushMessage(m, partialThinking("start"));
    pushMessage(m, partialThinking("delta", "next thought"));
    expect(banner.thinkingText).toBe("what matters is the plan");
    const after = items(m).filter((i) => i.kind === "thinking") as ThinkingItem[];
    expect(after).toHaveLength(1);
    expect(after[0]!.thinking).toBe("next thought");
  });

  it("the end event settles a thinking fragment whose stop never arrived", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 }),
    );
    const banner = items(m)[0] as CompactionItem;
    pushMessage(m, partialThinking("start"));
    pushMessage(m, partialThinking("delta", "half a thought"));
    pushMessage(m, partialText("start"));
    pushMessage(m, partialText("delta", "[summary]the plan[/summary]"));
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    expect(banner).toMatchObject({ thinkingText: "half a thought", thinkingStreaming: false });
    // Its wall time settles with the flag, so the row never shows a settled section with no number.
    expect(banner.thinkingDurationMs).toBeGreaterThanOrEqual(0);
  });

  it("times each body section over exactly the window it shows itself running (live fragments)", () => {
    const m = createStreamModel();
    const t = (sec: number) => `2026-01-01T00:00:${String(sec).padStart(2, "0")}.000Z`;
    const ms = (sec: number) => Date.parse(t(sec));
    pushMessage(
      m,
      at(compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }), t(0)),
    );
    const banner = items(m)[0] as CompactionItem;
    // A content-free start opens the fragment but starts no clock: the section is not on
    // screen yet, and a request that never thinks must leave no stray wall time behind.
    pushMessage(m, at(partialThinking("start"), t(1)));
    expect(banner.thinkingStartedAtMs).toBeUndefined();
    pushMessage(m, at(partialThinking("delta", "weighing "), t(2)));
    pushMessage(m, at(partialThinking("delta", "the transcript"), t(3)));
    expect(banner.thinkingStartedAtMs).toBe(ms(2));
    expect(banner.thinkingDurationMs).toBeUndefined();
    // Thinking settles at its own stop — the moment its spinner stops.
    pushMessage(m, at(partialThinking("stop"), t(6)));
    expect(banner.thinkingDurationMs).toBe(4000);
    // The result section's clock starts at its first token, not at its fragment's start.
    pushMessage(m, at(partialText("start"), t(6)));
    expect(banner.summaryStartedAtMs).toBeUndefined();
    pushMessage(m, at(partialText("delta", "[summary]the plan[/summary]"), t(7)));
    expect(banner.summaryStartedAtMs).toBe(ms(7));
    // ...and runs on past its own stop, because the section keeps showing itself running
    // until the row does: settling earlier would print a number the spinner contradicts.
    pushMessage(m, at(partialText("stop"), t(8)));
    expect(banner.summaryDurationMs).toBeUndefined();
    pushMessage(
      m,
      at(compactionEnd({ reason: "context", mode: "summarize", status: "completed" }), t(10)),
    );
    expect(banner).toMatchObject({
      durationMs: 10000,
      thinkingDurationMs: 4000,
      summaryDurationMs: 3000,
    });
  });

  it("a retried compaction concatenates its thinking over the whole span, and its result starts over with the request that wrote the summary", () => {
    const m = createStreamModel();
    const t = (sec: number) => `2026-01-01T00:00:${String(sec).padStart(2, "0")}.000Z`;
    pushMessage(
      m,
      at(compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }), t(0)),
    );
    const banner = items(m)[0] as CompactionItem;
    // Attempt 1: thinks, starts writing, then the request dies and the engine resends.
    pushMessage(m, at(requestBegin(), t(0)));
    pushMessage(m, at(partialThinking("start"), t(1)));
    pushMessage(m, at(partialThinking("delta", "first pass"), t(2)));
    pushMessage(m, at(partialThinking("stop"), t(3)));
    pushMessage(m, at(partialText("delta", "[summary]half"), t(4)));
    pushMessage(m, at(requestEnd("retryable", { retryInMs: 1 }), t(4)));
    // Attempt 2 is a request of its own: the half-written draft was no summary.
    pushMessage(m, at(requestBegin(), t(5)));
    pushMessage(m, at(partialThinking("start"), t(5)));
    pushMessage(m, at(partialThinking("delta", " second pass"), t(6)));
    pushMessage(m, at(partialThinking("stop"), t(9)));
    pushMessage(m, at(partialText("delta", "[summary]the plan[/summary]"), t(10)));
    pushMessage(m, at(requestEnd("completed"), t(11)));
    pushMessage(
      m,
      at(compactionEnd({ reason: "context", mode: "summarize", status: "completed" }), t(12)),
    );
    // The thinking start is recorded once and each later stop only extends it: the wall time
    // covers the span that produced the prose on screen, the failed attempt included. The
    // result is the last request's text, timed from its first summary token: an end without
    // the error pair is a summary, whatever an earlier attempt left.
    expect(banner).toMatchObject({
      thinkingText: "first pass second pass",
      thinkingStartedAtMs: Date.parse(t(2)),
      thinkingDurationMs: 7000,
      summaryText: "[summary]the plan[/summary]",
      summaryStartedAtMs: Date.parse(t(10)),
      summaryDurationMs: 2000,
    });
  });

  /**
   * A compaction that took a tool round, as the stream and the Trace carry it: the round's
   * request (text, a write_file call), its decision and output, then the summary's request.
   */
  const roundLive = (): AmspRecord[] => [
    compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 }),
    requestBegin(),
    partialText("start"),
    partialText("delta", "Writing the plan first."),
    partialText("stop"),
    partialToolCall({ eventType: "start", name: "write_file", toolCallId: "h1" }),
    partialToolCall({
      eventType: "delta",
      name: "",
      arguments: '{"file_path":"/s/handoff/plan.md","content":"1. ship"}',
      toolCallId: "h1",
    }),
    partialToolCall({ eventType: "stop", name: "", toolCallId: "h1" }),
    toolCall({
      name: "write_file",
      arguments: '{"file_path":"/s/handoff/plan.md","content":"1. ship"}',
      toolCallId: "h1",
    }),
    tokenUsage(counts(900), counts(900)),
    requestEnd("completed"),
    approvalDecision("allow", "h1"),
    toolCallOutput({ output: "Wrote /s/handoff/plan.md", toolCallId: "h1", status: "completed" }),
    requestBegin(),
    partialText("start"),
    partialText("delta", "[summary]see plan.md[/summary]"),
    partialText("stop"),
    tokenUsage(counts(950), counts(1850)),
    requestEnd("completed"),
    compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
  ];
  const roundHistory = (): AmspRecord[] => [
    compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 }),
    userText("COMPACT NOW"),
    requestBegin(),
    assistantText("Writing the plan first."),
    toolCall({
      name: "write_file",
      arguments: '{"file_path":"/s/handoff/plan.md","content":"1. ship"}',
      toolCallId: "h1",
    }),
    tokenUsage(counts(900), counts(900)),
    requestEnd("completed"),
    approvalDecision("allow", "h1"),
    toolCallOutput({ output: "Wrote /s/handoff/plan.md", toolCallId: "h1", status: "completed" }),
    requestBegin(),
    assistantText("[summary]see plan.md[/summary]"),
    tokenUsage(counts(950), counts(1850)),
    requestEnd("completed"),
    compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
  ];
  const workOf = (banner: CompactionItem) =>
    (banner.work ?? []).map((c) => ({
      name: c.name,
      argumentsText: c.argumentsText,
      output: c.output,
      outputStatus: c.outputStatus,
      decision: c.decision,
      callComplete: c.callComplete,
      outputComplete: c.outputComplete,
    }));

  it("a compaction's tool round is a work card on its banner, the same live and from history, and never a transcript item", () => {
    const live = createStreamModel();
    for (const msg of roundLive()) pushMessage(live, msg);
    const rebuilt = createStreamModel();
    for (const msg of roundHistory()) pushMessage(rebuilt, msg);

    for (const m of [live, rebuilt]) {
      expect(items(m).map((i) => i.kind)).toEqual(["compaction"]);
      const banner = items(m)[0] as CompactionItem;
      expect(workOf(banner)).toEqual([
        {
          name: "write_file",
          argumentsText: '{"file_path":"/s/handoff/plan.md","content":"1. ship"}',
          output: "Wrote /s/handoff/plan.md",
          outputStatus: "completed",
          decision: "allow",
          callComplete: true,
          outputComplete: true,
        },
      ]);
      // The result is the last request's text: the round's own words are no summary.
      expect(banner.summaryText).toBe("[summary]see plan.md[/summary]");
      // Housekeeping, not the Task's tool work.
      expect(m.stats.taskToolIntervals).toEqual([]);
    }
  });

  it("an approval request for a round's call finds its work card, so the banner can show the buttons", () => {
    const m = createStreamModel();
    for (const msg of roundLive().slice(0, 11)) pushMessage(m, msg);
    const banner = items(m)[0] as CompactionItem;
    expect(findToolCard(m, [], "h1")).toBe(banner.work![0]);
    expect(banner.work![0]!.outputComplete).toBe(false);
  });

  /** A summary cut off at the output limit, inside its open tag. */
  const cutSummary = (lead: string, repeat: number) =>
    `[summary]\n## Request\n${`${lead} Fix the three broken links in the release-notes draft. `.repeat(repeat)}`;
  /** What the banner settles to, for comparing a live model with one rebuilt from history. */
  const rowOf = (m: StreamModel) => {
    const banner = items(m).find((i) => i.kind === "compaction") as CompactionItem;
    return {
      running: banner.running,
      status: banner.status,
      errorCode: banner.errorCode,
      errorMessage: banner.errorMessage,
      summaryText: banner.summaryText,
      thinkingText: banner.thinkingText,
      work: workOf(banner),
    };
  };
  const degradedEnd = (
    errorCode: "malformed" | "rejected" | "output_truncated",
    errorMessage: string,
    attempt?: number,
  ) =>
    compactionEnd({
      reason: "context",
      mode: "summarize",
      status: "completed",
      ...(attempt !== undefined ? { attempt } : {}),
      errorCode,
      errorMessage,
    });

  it("a completed end with the error pair keeps no result after a summary cut off at the output limit, and keeps the thinking and the error, live and from history alike", () => {
    const cut = cutSummary("Cut.", 9);
    const end = () => degradedEnd("output_truncated", "stopped at the output limit", 1);
    const live = createStreamModel();
    for (const msg of [
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
      requestBegin(),
      partialThinking("start"),
      partialThinking("delta", "what the next context needs"),
      partialThinking("stop"),
      partialText("start"),
      partialText("delta", cut),
      partialText("stop"),
      requestEnd("retryable", { errorCode: "output_truncated", attempt: 1 }),
      end(),
    ]) {
      pushMessage(live, msg);
    }
    const rebuilt = createStreamModel();
    for (const msg of [
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
      userText("COMPACT NOW"),
      requestBegin(),
      thinkingMessage("what the next context needs"),
      assistantText(cut),
      requestEnd("retryable", { errorCode: "output_truncated", attempt: 1 }),
      end(),
    ]) {
      pushMessage(rebuilt, msg);
    }
    // One presentation for every completion without a full summary: the cut-off text the row
    // streamed is no result.
    expect(rowOf(live)).toEqual({
      running: false,
      status: "completed",
      errorCode: "output_truncated",
      errorMessage: "stopped at the output limit",
      summaryText: undefined,
      thinkingText: "what the next context needs",
      work: [],
    });
    expect(rowOf(rebuilt)).toEqual(rowOf(live));
    const banner = items(live)[0] as CompactionItem;
    expect(banner.summaryStartedAtMs).toBeUndefined();
    expect(banner.summaryDurationMs).toBeUndefined();
  });

  it("a degraded end keeps the work its tool rounds did", () => {
    const m = createStreamModel();
    for (const msg of roundLive().slice(0, -1)) pushMessage(m, msg);
    pushMessage(m, degradedEnd("rejected", "400 prompt is too long", 2));
    expect(rowOf(m)).toMatchObject({ errorCode: "rejected", summaryText: undefined });
    expect(rowOf(m).work.map((c) => c.output)).toEqual(["Wrote /s/handoff/plan.md"]);
  });

  it("a degraded end clears the context figure like any completion; a fatal end keeps the failed row and the context", () => {
    const degraded = createStreamModel();
    pushMessage(degraded, tokenUsage(counts(1000), counts(1000)));
    pushMessage(
      degraded,
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
    );
    pushMessage(degraded, degradedEnd("rejected", "400 Bad Request", 1));
    expect(degraded.stats.contextStale).toBe(true);

    const fatal = createStreamModel();
    pushMessage(fatal, tokenUsage(counts(1000), counts(1000)));
    pushMessage(
      fatal,
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
    );
    pushMessage(fatal, partialText("delta", "[summary]the plan[/summary]"));
    pushMessage(
      fatal,
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "fatal",
        attempt: 1,
        errorMessage: "no model client could be built",
      }),
    );
    expect(fatal.stats.contextStale).toBe(false);
    expect(rowOf(fatal)).toMatchObject({
      status: "fatal",
      errorCode: undefined,
      errorMessage: "no model client could be built",
      summaryText: undefined,
    });
  });

  const REFUSAL = "400 prompt is too long: 140000 tokens > 131072 maximum";
  /** The refused request and its request-less hand-off span, as the stream and the Trace both carry them. */
  const refusedRequest = (end: "completed" | "fatal"): AmspRecord[] => [
    requestBegin(),
    requestEnd("retryable", {
      errorCode: "rejected",
      errorMessage: REFUSAL,
      attempt: 2,
      retryInMs: 0,
    }),
    compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 1 }),
    end === "completed"
      ? degradedEnd("rejected", REFUSAL)
      : compactionEnd({
          reason: "context",
          mode: "summarize",
          status: "fatal",
          errorMessage: "no model client could be built",
        }),
  ];
  /** A Task whose second request the provider refuses: the hand-off opens the next context, where the turn is sent again. */
  const refusedTask = (history: boolean): AmspRecord[] => [
    meta("s1"),
    taskBegin(),
    userText("fix the links"),
    requestBegin(),
    toolCall({ name: "read_file", arguments: '{"path":"/w/notes.md"}', toolCallId: "t1" }),
    tokenUsage(counts(1000), counts(1000)),
    requestEnd("completed"),
    toolCallOutput({ output: "a very long file", toolCallId: "t1", status: "completed" }),
    ...refusedRequest("completed"),
    meta("s1"),
    // The hand-off note opens the next context in the Trace; the stream never carries it.
    ...(history
      ? [userText("[context_summary]\nthe harness's hand-off note\n[/context_summary]")]
      : []),
    requestBegin(),
    ...(history
      ? [assistantText("Read it in parts; the links are fixed.")]
      : [
          partialText("start"),
          partialText("delta", "Read it in parts; the links are fixed."),
          partialText("stop"),
          assistantText("Read it in parts; the links are fixed."),
        ]),
    tokenUsage(counts(1200), counts(400)),
    requestEnd("completed"),
  ];
  /** What a refusal's hand-off leaves on screen, for comparing live with rebuilt. */
  const handOffView = (m: StreamModel) => ({
    kinds: items(m).map((i) => i.kind),
    retry: items(m)
      .filter((i): i is ReconnectItem => i.kind === "reconnect")
      .map((r) => ({
        errorCode: r.errorCode,
        attempt: r.attempt,
        retrying: r.retrying,
        gaveUp: r.gaveUp,
      })),
    row: rowOf(m),
    refusal: refusalHandoff(m.items) !== null,
    taskOpen: m.taskOpen,
    runEnded: m.runEnded,
  });

  it("a request the provider refused, answered by a hand-off, shows no error and keeps the Task open; the retry line resolves at the next context's first request — live and from history alike", () => {
    const live = createStreamModel();
    for (const msg of refusedTask(false)) pushMessage(live, msg);
    const rebuilt = createStreamModel();
    pushMessages(rebuilt, refusedTask(true));
    expect(handOffView(live)).toEqual({
      kinds: ["user_text", "tool_call", "reconnect", "compaction", "assistant_text"],
      retry: [{ errorCode: "rejected", attempt: 2, retrying: true, gaveUp: undefined }],
      row: {
        running: false,
        status: "completed",
        errorCode: "rejected",
        errorMessage: REFUSAL,
        summaryText: undefined,
        thinkingText: undefined,
        work: [],
      },
      refusal: true,
      taskOpen: true,
      runEnded: false,
    });
    expect(handOffView(rebuilt)).toEqual(handOffView(live));
  });

  it("the Session's refusal hand-off is its latest compaction row until a later compaction ends otherwise", () => {
    const m = createStreamModel();
    for (const msg of refusedTask(false)) pushMessage(m, msg);
    const first = refusalHandoff(m.items)?.occurrence;
    expect(first).toBeDefined();
    // A later refusal is an occurrence of its own, so a dismissed notice is raised again for it.
    for (const msg of refusedRequest("completed")) {
      pushMessage(m, at(msg, "2026-01-01T00:05:00.000Z"));
    }
    const second = refusalHandoff(m.items)?.occurrence;
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    // A later compaction that completes normally takes it down; so does one that fails.
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 900, turns: 2 }),
    );
    expect(refusalHandoff(m.items)).toBeNull();
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    expect(refusalHandoff(m.items)).toBeNull();
    for (const msg of refusedRequest("completed")) pushMessage(m, msg);
    expect(refusalHandoff(m.items)).not.toBeNull();
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 900, turns: 2 }),
    );
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "aborted" }));
    expect(refusalHandoff(m.items)).toBeNull();
    // A compaction request the provider refused presents the same way as a refused turn.
    pushMessage(
      m,
      compactionBegin({ reason: "context", mode: "summarize", context: 900, turns: 3 }),
    );
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("fatal", { errorCode: "rejected", errorMessage: REFUSAL }));
    pushMessage(m, degradedEnd("rejected", REFUSAL, 1));
    expect(refusalHandoff(m.items)).not.toBeNull();
    // Any other degraded end is no refusal.
    pushMessage(
      m,
      compactionBegin({ reason: "context", mode: "summarize", context: 900, turns: 4 }),
    );
    pushMessage(m, degradedEnd("malformed", "the response contained no usable summary", 3));
    expect(refusalHandoff(m.items)).toBeNull();
  });

  it("a refusal whose hand-off could not open the next context settles the retry line it announced", () => {
    const m = createStreamModel();
    for (const msg of refusedRequest("fatal")) pushMessage(m, msg);
    const retry = items(m).find((i) => i.kind === "reconnect") as ReconnectItem;
    expect(retry.gaveUp).toBe(true);
    expect(rowOf(m)).toMatchObject({ status: "fatal", summaryText: undefined });
    expect(refusalHandoff(m.items)).toBeNull();
    // The next run's first request is no retry of it.
    pushMessage(m, requestBegin());
    expect(retry.retrying).toBe(false);
  });

  it("an old Trace's abandoned compaction is no refusal hand-off, whatever its code", () => {
    for (const status of ["retryable", "failed"]) {
      const m = createStreamModel();
      pushMessage(
        m,
        compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }),
      );
      pushMessage(m, requestBegin());
      pushMessage(m, assistantText("[summary]half-writ"));
      pushMessage(
        m,
        compactionEnd({
          reason: "context",
          mode: "summarize",
          // `failed` is an old Trace's spelling, outside today's StopReason.
          status: status as "retryable",
          errorCode: "rejected",
          errorMessage: "400 Bad Request",
        }),
      );
      expect(rowOf(m)).toMatchObject({
        status,
        errorMessage: "400 Bad Request",
        summaryText: undefined,
        thinkingText: undefined,
      });
      expect(refusalHandoff(m.items)).toBeNull();
    }
  });

  it("a compaction that does not complete drops its work with its drafts, and a call it cut short settles", () => {
    const m = createStreamModel();
    for (const msg of roundLive().slice(0, 10)) pushMessage(m, msg);
    const banner = items(m)[0] as CompactionItem;
    const card = banner.work![0]!;
    pushMessage(m, requestEnd("aborted"));
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "aborted" }));
    expect(banner.work).toBeUndefined();
    expect(card).toMatchObject({ outputComplete: true, outputStatus: "aborted" });
  });

  it("history replay rebuilds the same section timings from the span's complete messages", () => {
    // The Trace records no fragments, so each section's start is approximated by the previous
    // message's time — the ThinkingItem convention — and a reload lands within a message hop
    // of what the live viewer watched tick.
    const m = createStreamModel();
    const t = (sec: number) => `2026-01-01T00:00:${String(sec).padStart(2, "0")}.000Z`;
    pushMessage(
      m,
      at(compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 3 }), t(0)),
    );
    pushMessage(m, at(userText("COMPACT NOW"), t(1)));
    pushMessage(m, at(requestBegin(), t(2)));
    pushMessage(m, at(thinkingMessage("planning"), t(6)));
    pushMessage(m, at(assistantText("[summary]the plan[/summary]"), t(9)));
    pushMessage(m, at(requestEnd("completed"), t(9)));
    pushMessage(
      m,
      at(compactionEnd({ reason: "context", mode: "summarize", status: "completed" }), t(10)),
    );
    const banner = items(m).find((i) => i.kind === "compaction") as CompactionItem;
    expect(banner).toMatchObject({
      thinkingStartedAtMs: Date.parse(t(2)),
      thinkingDurationMs: 4000,
      summaryStartedAtMs: Date.parse(t(6)),
      summaryDurationMs: 4000,
    });
  });

  it("history replay rebuilds the banner's summary text from the compaction span's assistant output", () => {
    // Live, the deltas carried the text; the Trace records the same text as the span's
    // complete assistant messages. A reload must show the same summary the live viewer saw.
    const m = createStreamModel();
    pushMessage(m, userText("q1"));
    pushMessage(m, requestBegin());
    pushMessage(m, assistantText("a1"));
    pushMessage(m, tokenUsage(counts(1000), counts(1000)));
    pushMessage(m, requestEnd("completed"));
    pushMessage(
      m,
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 1 }),
    );
    pushMessage(m, userText("COMPACT NOW")); // the compaction prompt: user text, never summary material
    pushMessage(m, requestBegin());
    pushMessage(m, thinkingMessage("planning")); // thinking is not summary text: it rebuilds the thinking section
    pushMessage(m, assistantText("[summary]the plan[/summary]"));
    pushMessage(m, requestEnd("completed"));
    pushMessage(m, compactionEnd({ reason: "context", mode: "summarize", status: "completed" }));
    const banner = items(m).find((i) => i.kind === "compaction") as CompactionItem;
    expect(banner.summaryText).toBe("[summary]the plan[/summary]");
    expect(banner).toMatchObject({ thinkingText: "planning", thinkingStreaming: false });
    // Span-internal messages still render nothing of their own.
    expect(items(m).filter((i) => i.kind === "assistant_text")).toHaveLength(1);
    expect(items(m).filter((i) => i.kind === "thinking")).toHaveLength(0);
  });

  it("a compaction the user quit out of is closed as failed on load; the conversation after it renders (issue #288)", () => {
    // The process died mid-compaction, leaving compaction_begin with no end. Core's resume
    // closes the span with a `failed` compaction_end before appending anything else, so
    // everything after it is ordinary conversation again — not hidden as compaction-internal.
    const m = createStreamModel();
    pushMessage(m, userText("q1"));
    pushMessage(
      m,
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 1 }),
    );
    pushMessage(m, userText("COMPACT NOW"));
    pushMessage(m, requestBegin());
    pushMessage(m, thinkingMessage("weighing the transcript"));
    pushMessage(m, assistantText("[summary]half-writ")); // the draft the crash interrupted
    // ...process died here; the resume closes the span as retryable before writing anything else:
    pushMessage(m, compactionEnd({ reason: "context", mode: "summarize", status: "retryable" }));
    // The conversation continues and must render.
    pushMessage(m, userText("q2 after the crash"));
    pushMessage(m, requestBegin());
    pushMessage(m, toolCall({ name: "exec", arguments: "{}", toolCallId: "t1" }));
    pushMessage(m, requestEnd("completed"));
    pushMessage(m, toolCallOutput({ output: "ok", toolCallId: "t1", status: "completed" }));

    const users = items(m).filter((i) => i.kind === "user_text") as UserTextItem[];
    expect(users.map((u) => u.text)).toContain("q2 after the crash");
    // The tool card carries its real name — no "(unknown tool)" orphan output card.
    const cards = items(m).filter((i) => i.kind === "tool_call") as ToolCallItem[];
    expect(cards).toHaveLength(1);
    expect(cards[0]!.name).toBe("exec");
    expect(cards[0]!.output).toBe("ok");
    // The interrupted compaction reads as failed, and its half-written draft is discarded
    // rather than shown as if it were the adopted summary — the thinking behind it too.
    const banner = items(m).find((i) => i.kind === "compaction") as CompactionItem;
    expect(banner).toMatchObject({ running: false, status: "retryable" });
    expect(banner.summaryText).toBeUndefined();
    expect(banner.thinkingText).toBeUndefined();
  });

  it("an aborted compaction discards its partial summary and thinking too (live interrupt)", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 }),
    );
    pushMessage(m, partialThinking("start"));
    pushMessage(m, partialThinking("delta", "half a thought"));
    pushMessage(m, partialThinking("stop"));
    pushMessage(m, partialText("start"));
    pushMessage(m, partialText("delta", "[summary]partial draft"));
    const banner = items(m)[0] as CompactionItem;
    expect(banner.summaryText).toBe("[summary]partial draft");
    expect(banner.thinkingText).toBe("half a thought");
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "aborted" }));
    expect(banner.status).toBe("aborted");
    expect(banner.summaryText).toBeUndefined();
    expect(banner.thinkingText).toBeUndefined();
    expect(banner.thinkingStreaming).toBeUndefined();
    // Nothing is left to time either: no section renders, so no wall time may survive it.
    expect(banner.thinkingStartedAtMs).toBeUndefined();
    expect(banner.thinkingDurationMs).toBeUndefined();
    expect(banner.summaryStartedAtMs).toBeUndefined();
    expect(banner.summaryDurationMs).toBeUndefined();
  });

  it("a completed compaction keeps its summary for the collapsed body", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 3 }),
    );
    pushMessage(m, partialText("start"));
    pushMessage(m, partialText("delta", "[summary]the plan[/summary]"));
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    const banner = items(m)[0] as CompactionItem;
    expect(banner.status).toBe("completed");
    expect(banner.summaryText).toBe("[summary]the plan[/summary]");
  });

  it("mcp connect row: end sums the discovered-tool count, keeps per-server outcomes, and derives the wall time", () => {
    const m = createStreamModel();
    pushMessage(m, at(mcpConnectBegin(["fx", "bad"]), "2026-01-01T00:00:00.000Z"));
    const row = items(m)[0] as McpConnectItem;
    expect(row).toMatchObject({ kind: "mcp_connect", running: true, servers: ["fx", "bad"] });
    pushMessage(
      m,
      at(
        mcpConnectEnd({
          status: "fatal",
          results: [
            { server: "fx", transport: "stdio", status: "completed", duration_ms: 180, tools: 2 },
            {
              server: "bad",
              transport: "stdio",
              status: "fatal",
              duration_ms: 60,
              error_code: "connect_failed",
              error_message: "spawn nope ENOENT",
            },
          ],
        }),
        "2026-01-01T00:00:01.200Z",
      ),
    );
    expect(row.running).toBe(false);
    expect(row.durationMs).toBe(1200);
    expect(row.toolCount).toBe(2);
    expect(row.failed).toEqual(["bad"]);
    // Per-server outcomes back the expanded server groups (failure reasons and causes live there).
    expect(row.results).toEqual([
      { server: "fx", status: "completed", durationMs: 180, tools: 2 },
      {
        server: "bad",
        status: "fatal",
        durationMs: 60,
        error: "spawn nope ENOENT",
        errorCode: "connect_failed",
      },
    ]);
  });

  it("mcp connect row: a server skipped for a vault key or a sign-in is named as waiting, not as failed", () => {
    const m = createStreamModel();
    pushMessage(m, mcpConnectBegin(["fx", "mail", "cf"]));
    pushMessage(
      m,
      mcpConnectEnd({
        status: "fatal",
        results: [
          { server: "fx", transport: "stdio", status: "completed", duration_ms: 90, tools: 1 },
          {
            server: "mail",
            transport: "http",
            status: "fatal",
            duration_ms: 0,
            error_code: "mcp_sign_in_required",
            error_message: "requires OAuth sign-in, which this version does not support yet",
          },
          {
            server: "cf",
            transport: "http",
            status: "fatal",
            duration_ms: 0,
            error_code: "mcp_needs_setup",
            error_message: "needs setup: vault key CLOUDFLARE_API_TOKEN is not set",
          },
        ],
      }),
    );
    const row = items(m)[0] as McpConnectItem;
    expect(row.failed).toBeUndefined();
    expect(row.waiting).toEqual(["mail", "cf"]);
    expect(row.results?.map((r) => r.errorCode)).toEqual([
      undefined,
      "mcp_sign_in_required",
      "mcp_needs_setup",
    ]);
  });

  it('mcp connect row: a legacy Trace\'s "failed" spelling still lists the server as failed', () => {
    const m = createStreamModel();
    pushMessage(m, mcpConnectBegin(["old"]));
    const legacy = mcpConnectEnd({
      status: "fatal",
      results: [{ server: "old", transport: "stdio", status: "fatal", duration_ms: 10 }],
    });
    // Traces written before the one-vocabulary convergence spell the failure "failed"
    // and carry the detail as `error`.
    (legacy.payload as { status: string }).status = "failed";
    const legacyResult = (legacy.payload as { results: { status: string; error?: string }[] })
      .results[0]!;
    legacyResult.status = "failed";
    legacyResult.error = "gone";
    pushMessage(m, legacy);
    const row = items(m)[0] as McpConnectItem;
    expect(row.running).toBe(false);
    expect(row.failed).toEqual(["old"]);
  });

  it("tool_list_ready attaches the MCP share of the toolset to the connect row (built-ins filtered out)", () => {
    const m = createStreamModel();
    pushMessage(m, mcpConnectBegin(["fx"]));
    pushMessage(
      m,
      mcpConnectEnd({
        status: "completed",
        results: [
          { server: "fx", transport: "stdio", status: "completed", duration_ms: 100, tools: 1 },
        ],
      }),
    );
    pushMessage(
      m,
      toolListReady([
        { name: "read_file", description: "Read a file", parameters: {} },
        { name: "mcp__fx__echo", description: "Echo back", parameters: {} },
      ]),
    );
    const row = items(m)[0] as McpConnectItem;
    expect(row.tools).toEqual([{ name: "mcp__fx__echo", description: "Echo back" }]);
    // Without a connect row (no MCP servers configured), tool_list_ready renders nothing.
    const bare = createStreamModel();
    pushMessage(bare, toolListReady([{ name: "read_file", description: "Read", parameters: {} }]));
    expect(items(bare)).toHaveLength(0);
  });

  it("request_begin/end (normal final state) and main-session session_meta do not render", () => {
    const m = createStreamModel();
    pushMessage(m, meta("session-x"));
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("completed"));
    expect(items(m)).toHaveLength(0);
  });

  it("a retryable request_end produces a retry notice item (with the stamped attempt); request_begin marks it as resent", () => {
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    // The core stamps the authoritative ordinal — and the planned backoff — on every
    // mid-ladder retryable request_end.
    pushMessage(m, requestEnd("retryable", { attempt: 1, retryInMs: 2000 }));
    const retry = items(m)[0] as ReconnectItem;
    expect(retry).toMatchObject({
      kind: "reconnect",
      status: "retryable",
      attempt: 1,
      retrying: false,
    });
    // Retry request sent: the notice is marked as retrying.
    pushMessage(m, requestBegin());
    expect(retry.retrying).toBe(true);
    // Retry fails again: the SAME line advances rather than a second one appearing — one line
    // per ladder, carrying the latest ordinal (see continuedLadder).
    pushMessage(m, requestEnd("retryable", { attempt: 2, retryInMs: 4000 }));
    expect(items(m)).toHaveLength(1);
    expect(items(m)[0]).toMatchObject({ kind: "reconnect", status: "retryable", attempt: 2 });
    // The id is kept through the replacement, so the rendered row updates instead of
    // remounting and replaying its entry animation as if it were a new failure.
    expect((items(m)[0] as ReconnectItem).id).toBe(retry.id);
    // Retry succeeds: no new entry. The next round's failure restarts at attempt 1, which is
    // what tells it apart from a continuation — it opens its own line even though the previous
    // ladder's line is still the last item, nothing having been pushed in between.
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("completed"));
    expect(items(m)).toHaveLength(1);
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("retryable", { attempt: 1, retryInMs: 2000 }));
    expect(items(m)).toHaveLength(2);
    expect((items(m)[1] as ReconnectItem).attempt).toBe(1);
    // A Trace written before the field existed lacks it: rendered as attempt 1. The line above
    // is still waiting rather than gave-up, so it is the ORDINAL that decides here — 1 does not
    // climb past 1, so nothing is superseded and the replay is exactly what it always was.
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("retryable", { retryInMs: 2000 }));
    expect(items(m)).toHaveLength(3);
    expect((items(m)[2] as ReconnectItem).attempt).toBe(1);
  });

  it("a ladder with no attempt ordinal at all never collapses: one line per attempt, as before", () => {
    // "Written before the ordinal existed" means the field is ABSENT, not that it is 1. Every
    // rung then reads as attempt 1, the ordinal never climbs, and nothing is ever superseded —
    // the safe direction for a record this model cannot re-derive.
    const legacyEnd = (status: string) => requestEnd(status as Parameters<typeof requestEnd>[0]);
    const m = createStreamModel();
    for (const status of ["timeout", "failed", "malformed"]) {
      pushMessage(m, requestBegin());
      pushMessage(m, legacyEnd(status));
    }
    expect((items(m) as ReconnectItem[]).map((i) => [i.status, i.attempt])).toEqual([
      ["timeout", 1],
      ["failed", 1],
      ["malformed", 1],
    ]);
  });

  it("an attempt that already streamed output breaks the ladder's adjacency, so it does not collapse", () => {
    // The collapse only ever supersedes the item directly before it. An attempt cut off after it
    // had produced text leaves that text between the rungs, so the ladder renders one line per
    // attempt exactly as it did before — the conservative direction, since deciding where a
    // replacement belongs among the content it skipped is a question this model cannot answer.
    const m = createStreamModel();
    for (const attempt of [1, 2]) {
      pushMessage(m, requestBegin());
      pushMessage(m, partialText("start"));
      pushMessage(m, partialText("delta", "Let me "));
      pushMessage(m, partialText("stop"));
      pushMessage(m, assistantText("Let me "));
      pushMessage(m, requestEnd("retryable", { attempt, retryInMs: 2000 }));
    }
    expect(items(m).map((i) => i.kind)).toEqual([
      "assistant_text",
      "reconnect",
      "assistant_text",
      "reconnect",
    ]);
  });

  it("a ladder that gave up keeps its line: the next failure opens a new one", () => {
    // The gave-up line carries the final failure and its detail, which is the one retry line
    // worth keeping on screen — a later incident must not overwrite it.
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("retryable", { attempt: 4, errorMessage: "socket hang up" }));
    expect(items(m)).toHaveLength(1);
    expect(items(m)[0]).toMatchObject({ gaveUp: true, attempt: 4 });
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("retryable", { attempt: 5, retryInMs: 2000 }));
    expect(items(m)).toHaveLength(2);
    expect((items(m)[0] as ReconnectItem).errorMessage).toBe("socket hang up");
  });

  it("a terminal retryable (no retry planned) settles as gave-up at creation, detail attached", () => {
    // The ladder ran out: the run ends on this request_end — no abort event follows.
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("retryable", { attempt: 6, errorMessage: "socket hang up" }));
    const item = items(m)[0] as ReconnectItem;
    expect(item).toMatchObject({
      kind: "reconnect",
      status: "retryable",
      attempt: 6,
      gaveUp: true,
      errorMessage: "socket hang up",
    });
    // The legacy spellings never self-settle (their era stamped no retry_in_ms mid-ladder).
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("timeout" as never, { attempt: 1 }));
    const legacy = items(m)[1] as ReconnectItem;
    expect(legacy.gaveUp).toBeUndefined();
  });

  it("the retry notice carries its countdown inputs and give-up target", () => {
    // Without an item there is no countdown and findLastWaitingReconnect returns null, so
    // "Retry now" / "Give up" never render either — the session would just stall with
    // nothing on screen.
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    pushMessage(
      m,
      requestEnd("retryable", {
        errorMessage: "Upstream HTTP/2 stream failed (upstream_http2_stream_error)",
        retryInMs: 4000,
      }),
      111_000,
    );
    const retry = items(m)[0] as ReconnectItem;
    expect(retry).toMatchObject({
      kind: "reconnect",
      status: "retryable",
      attempt: 1,
      retrying: false,
      plannedDelayMs: 4000, // the countdown
      arrivedAtMs: 111_000, // its client-clock anchor
    });
    // Waiting, so it is the item the retry-now / give-up controls attach to; the retry then
    // flips it out of the waiting state.
    pushMessage(m, requestBegin());
    expect(retry.retrying).toBe(true);
  });

  it("a legacy-trace mixed ladder keeps counting: the finer pre-convergence spellings still render", () => {
    // Traces written before the stop-reason convergence spell retryable ends as
    // timeout/failed/malformed; replay renders the same ladder with each event's ordinal.
    const legacyEnd = (status: string, retry?: { attempt?: number; errorMessage?: string }) =>
      requestEnd(status as Parameters<typeof requestEnd>[0], retry);
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    pushMessage(m, legacyEnd("timeout", { attempt: 1 }));
    pushMessage(m, requestBegin());
    pushMessage(m, legacyEnd("failed", { errorMessage: "502 bad gateway", attempt: 2 }));
    pushMessage(m, requestBegin());
    pushMessage(m, legacyEnd("malformed", { attempt: 3 }));
    // One ladder, one line, carrying the latest attempt and ITS spelling. The finer
    // pre-convergence statuses still render — the line shows whichever one the ladder is on —
    // but a superseded attempt's cause leaves the transcript with it. That is the trade the
    // collapse makes, and the attempt count is what survives it.
    expect((items(m) as ReconnectItem[]).map((i) => [i.status, i.attempt])).toEqual([
      ["malformed", 3],
    ]);
    // After a normal finish the next run's first failure is stamped #1 again, so it opens its
    // own line rather than continuing the ladder above.
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("completed"));
    pushMessage(m, requestBegin());
    pushMessage(m, legacyEnd("failed", { attempt: 1 }));
    expect((items(m)[1] as ReconnectItem).attempt).toBe(1);
  });

  it("request_end(fatal) stays out of the ladder: terminal, so no retry notice", () => {
    // The status the engine does not retry — an item would promise a countdown and a
    // "Retry now" that will never happen.
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("retryable", { attempt: 1 }));
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("fatal", { errorMessage: "401 invalid x-api-key", attempt: 2 }));
    expect((items(m) as ReconnectItem[]).filter((i) => i.kind === "reconnect")).toHaveLength(1);
  });

  it("retries exhausted: an arriving abort marks the waiting retry notice gaveUp and resets the consecutive-failure count", () => {
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    // Legacy flow: a pre-convergence Trace (spelling "timeout", no retry_in_ms) whose
    // exhaustion was marked by the abort event.
    const legacyEnd = requestEnd("retryable");
    (legacyEnd.payload as { status: string }).status = "timeout";
    pushMessage(m, legacyEnd);
    const legacyAbort = abortEvent();
    delete (legacyAbort.payload as { error_code?: string }).error_code;
    (legacyAbort.payload as { reason?: string }).reason = "llm request failed after 5 retries";
    pushMessage(m, legacyAbort);
    const retry = items(m)[0] as ReconnectItem;
    expect(retry).toMatchObject({
      kind: "reconnect",
      status: "timeout",
      retrying: false,
      gaveUp: true,
    });
    expect(items(m)[1]).toMatchObject({ kind: "abort" });
    // A new failure in the next run starts back at 1; a gaveUp notice isn't revived by request_begin.
    pushMessage(m, requestBegin());
    expect(retry.retrying).toBe(false);
    pushMessage(m, requestEnd("retryable", { retryInMs: 2000 }));
    expect((items(m)[2] as ReconnectItem).attempt).toBe(1);
  });

  it("request_end.retry_in_ms lands on the waiting item with the CLIENT arrival anchor (the countdown's inputs)", () => {
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    // The engine announced a 4s backoff before retry #1; nowMs (the injected client clock)
    // is the countdown anchor — NOT the envelope timestamp, so server clock skew cannot
    // bend the ticker.
    pushMessage(
      m,
      requestEnd("retryable", {
        errorMessage: "429 rate limited (slow down)",
        retryInMs: 4000,
      }),
      111_000,
    );
    const item = items(m)[0] as ReconnectItem;
    expect(item).toMatchObject({
      kind: "reconnect",
      status: "retryable",
      attempt: 1,
      retrying: false,
      plannedDelayMs: 4000,
      arrivedAtMs: 111_000,
    });
    // An event without the field (old Traces / final failures) leaves the fields unset —
    // the view keeps the plain waiting text.
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("retryable"));
    const plain = items(m)[1] as ReconnectItem;
    expect(plain.plannedDelayMs).toBeUndefined();
    expect(plain.arrivedAtMs).toBeUndefined();
  });

  it("history replay of a retried failure leaves no live countdown: the following request_begin/abort flips the state", () => {
    // Replay delivers the whole Trace back-to-back: the waiting state (the only state the
    // countdown and the retry-now/give-up controls render for) never persists.
    const retried = createStreamModel();
    pushMessages(retried, [
      userText("go"),
      requestBegin(),
      requestEnd("retryable", { errorMessage: "quota", retryInMs: 30_000 }),
      requestBegin(), // the engine's retry — replayed immediately after
      requestEnd("completed"),
    ]);
    finalizeHistory(retried);
    const item = items(retried).find((i) => i.kind === "reconnect") as ReconnectItem;
    expect(item.retrying).toBe(true); // not waiting -> no countdown, no controls

    const aborted = createStreamModel();
    pushMessages(aborted, [
      userText("go"),
      requestBegin(),
      requestEnd("retryable", { errorMessage: "quota", retryInMs: 30_000 }),
      abortEvent("backoff_interrupted"), // the user gave up mid-wait
    ]);
    finalizeHistory(aborted);
    const gaveUp = items(aborted).find((i) => i.kind === "reconnect") as ReconnectItem;
    expect(gaveUp.gaveUp).toBe(true); // not waiting -> no countdown, no controls
  });

  it("a page opened in the middle of a wait for the next attempt counts what is left of it", () => {
    const failedAt = Date.parse("2026-07-05T00:00:10.000Z");
    const wait = requestEnd("retryable", { errorMessage: "quota", retryInMs: 90_000 });
    const opened = (after: number) => {
      const m = createStreamModel();
      // The page's clock is an hour behind the server's.
      const here = failedAt + after - 3_600_000;
      pushMessages(
        m,
        [userText("go"), at(wait, "2026-07-05T00:00:10.000Z")],
        here,
        failedAt + after,
      );
      const item = items(m).find((i) => i.kind === "reconnect") as ReconnectItem;
      return item.arrivedAtMs! + item.plannedDelayMs! - here;
    };
    expect(opened(74_000)).toBe(16_000);
    expect(opened(0)).toBe(90_000);
    expect(opened(200_000)).toBe(0);
  });

  it("a new Task closes the previous Task's dangling retry notice (server died in the backoff window, no abort in the Trace)", () => {
    const m = createStreamModel();
    pushMessage(m, userText("go"));
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("retryable")); // dangling at the tail: no abort, no retry begin
    const dangling = items(m).find((i) => i.kind === "reconnect") as ReconnectItem;
    expect(dangling.retrying).toBe(false);
    // New Task: the dangling item is marked gaveUp (the new request isn't its retry), count resets.
    pushMessage(m, userText("next"));
    pushMessage(m, requestBegin());
    expect(dangling.gaveUp).toBe(true);
    expect(dangling.retrying).toBe(false);
    pushMessage(m, requestEnd("retryable"));
    const fresh = items(m).filter((i) => i.kind === "reconnect")[1] as ReconnectItem;
    expect(fresh.attempt).toBe(1);
  });

  it("a tool call the stream cut short settles as aborted once its Request ends, instead of showing as running", () => {
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    pushMessage(
      m,
      partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "tc-broken" }),
    );
    pushMessage(
      m,
      partialToolCall({
        eventType: "delta",
        name: "",
        arguments: '{"cmd": "ec',
        toolCallId: "tc-broken",
      }),
    );
    pushMessage(m, partialToolCall({ eventType: "stop", name: "", toolCallId: "tc-broken" }));
    // The call is written whole with the arguments that arrived, and never dispatched.
    pushMessage(
      m,
      toolCall({ name: "exec_command", arguments: '{"cmd": "ec', toolCallId: "tc-broken" }),
    );
    const card = findToolCard(m, undefined, "tc-broken")!;
    expect(card.callComplete).toBe(true);
    expect(card.outputComplete).toBe(false);
    // Its Request ends without completing and with no decision on it: it will never run, so the
    // card closes rather than spin its timer.
    pushMessage(m, requestEnd("retryable", { retryInMs: 2000 }));
    expect(card.callStreaming).toBe(false);
    expect(card.outputComplete).toBe(true);
    expect(card.outputStatus).toBe("aborted");
  });

  it("a call its unfinished Request dispatched keeps running until its output arrives", () => {
    const m = createStreamModel();
    pushMessage(m, requestBegin());
    pushMessage(m, toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "t1" }));
    pushMessage(m, approvalDecision("allow", "t1"));
    pushMessage(m, requestEnd("retryable", { retryInMs: 2000 }));
    const card = findToolCard(m, undefined, "t1")!;
    expect(card.outputComplete).toBe(false);
    pushMessage(m, toolCallOutput({ output: "a.txt", toolCallId: "t1", status: "completed" }));
    expect(card.outputStatus).toBe("completed");
  });

  it("request events inside a compaction span produce no retry notice (history rebuild exposes only the event pair for compaction)", () => {
    const m = createStreamModel();
    pushMessage(m, compactionBegin({ reason: "context", mode: "summarize", context: 1, turns: 1 }));
    pushMessage(m, requestBegin());
    pushMessage(m, requestEnd("retryable"));
    pushMessage(m, compactionEnd({ reason: "context", mode: "summarize", status: "completed" }));
    expect(items(m).filter((i) => i.kind === "reconnect")).toHaveLength(0);
  });
});

describe("a subagent the history page named only by its pointer", () => {
  const spawned = (id: string, child: string) =>
    `[subagent idle with subagent_id sa_${id}; Session ID: ${child}]`;

  it("puts the child on its run_subagent card, so the card opens the child", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "t1" }));
    pushMessage(m, approvalDecision("allow", "t1"));
    pushMessage(m, subagentEvent("session-a"));
    pushMessage(
      m,
      toolCallOutput({ output: spawned("1", "session-a"), toolCallId: "t1", status: "completed" }),
    );
    const card = items(m)[0] as ToolCallItem;
    expect(card.subagentPointer).toBe("session-a");
    expect(card.subagent).toBeUndefined();
    expect(m.subagents.size).toBe(0);
  });

  it("calls running side by side trade children once each output names its own", () => {
    const m = createStreamModel();
    for (const id of ["t1", "t2"]) {
      pushMessage(m, toolCall({ name: "run_subagent", arguments: "{}", toolCallId: id }));
      pushMessage(m, approvalDecision("allow", id));
    }
    // By position both pointers bind newest-first, the wrong way round for t1 and t2.
    pushMessage(m, subagentEvent("session-a"));
    pushMessage(m, subagentEvent("session-b"));
    pushMessage(
      m,
      toolCallOutput({ output: spawned("1", "session-a"), toolCallId: "t1", status: "completed" }),
    );
    pushMessage(
      m,
      toolCallOutput({ output: spawned("2", "session-b"), toolCallId: "t2", status: "completed" }),
    );
    const [first, second] = items(m) as ToolCallItem[];
    expect(first!.subagentPointer).toBe("session-a");
    expect(second!.subagentPointer).toBe("session-b");
  });

  it("a child whose records arrive after its pointer lands on the card the pointer named", () => {
    const m = createStreamModel();
    for (const id of ["t1", "t2"]) {
      pushMessage(m, toolCall({ name: "run_subagent", arguments: "{}", toolCallId: id }));
      pushMessage(m, approvalDecision("allow", id));
    }
    pushMessage(m, subagentEvent("session-a"));
    pushMessage(m, withOrigin(meta("session-a"), "session-a"));
    const named = (items(m) as ToolCallItem[]).find((c) => c.subagentPointer === "session-a")!;
    expect(named.subagentSessionId).toBe("session-a");
    expect(named.subagent).toBe(m.subagents.get("session-a"));
    // The other card stays free for its own child.
    pushMessage(m, withOrigin(meta("session-b"), "session-b"));
    const other = (items(m) as ToolCallItem[]).find((c) => c !== named)!;
    expect(other.subagentSessionId).toBe("session-b");
  });
});

describe("origin nested routing", () => {
  it("child session_meta binds to the nearest approved, unfinished run_subagent tool card and renders recursively inside it", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "t1" }));
    pushMessage(m, approvalDecision("allow", "t1"));
    pushMessage(m, withOrigin(meta("child1"), "child1"));

    const card = items(m)[0] as ToolCallItem;
    expect(card.subagent).toBeDefined();
    expect(card.subagentSessionId).toBe("child1");

    // Child-session messages (after stripping the first hop) go into the card's nested model.
    pushMessage(m, withOrigin(userText("subtask"), "child1"));
    pushMessage(m, withOrigin(assistantText("child reply"), "child1"));
    const sub = card.subagent!;
    expect(sub.items).toHaveLength(2);
    expect(sub.items[0]).toMatchObject({ kind: "user_text", text: "subtask" });
    expect(sub.items[1]).toMatchObject({ kind: "assistant_text", text: "child reply" });
  });

  it("deeper origin chains route by stripping one hop per level (grandchild session)", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "t1" }));
    pushMessage(m, approvalDecision("allow", "t1"));
    pushMessage(m, withOrigin(meta("child1"), "child1"));
    // Grandchild-session message: origin = [child1, child2].
    pushMessage(m, withOrigin(withOrigin(assistantText("grandchild reply"), "child2"), "child1"));

    const sub = (items(m)[0] as ToolCallItem).subagent!;
    // Within the child model, child2 has no run_subagent card to bind to -> standalone SubagentCard.
    const nested = sub.items.find((i) => i.kind === "subagent") as SubagentItem;
    expect(nested).toBeDefined();
    expect(nested.sessionId).toBe("child2");
    expect(nested.model.items[0]).toMatchObject({
      kind: "assistant_text",
      text: "grandchild reply",
    });
  });

  it("builds a standalone SubagentCard when no bindable card exists; denied cards do not bind", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "t1" }));
    pushMessage(m, approvalDecision("deny", "t1"));
    pushMessage(m, withOrigin(meta("childX"), "childX"));
    const standalone = items(m).find((i) => i.kind === "subagent") as SubagentItem;
    expect(standalone).toBeDefined();
    expect(standalone.sessionId).toBe("childX");
    expect((items(m)[0] as ToolCallItem).subagent).toBeUndefined();
  });

  it("draws no subagent row for the detached Session a stop hook spawned", () => {
    const m = createStreamModel();
    pushMessages(m, [
      userText("optimise the app"),
      requestBegin(),
      assistantText("done"),
      requestEnd("completed"),
      // What a stop hook's `subagent` answer streams at the end of the Task: its event naming
      // the child, then the child's session_meta. No child record follows either.
      hookEvent({ hook: "stop", name: "continual-learning", output: { session_id: "hooked" } }),
      withOrigin(meta("hooked"), "hooked"),
    ]);
    expect(items(m).some((i) => i.kind === "subagent")).toBe(false);
    expect(m.subagents.has("hooked")).toBe(false);
  });

  it("a mid-run message from an older child does not lock a run_subagent card against the card's own child", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      toolCall({ name: "run_subagent", arguments: '{"prompt":"fresh task"}', toolCallId: "t1" }),
    );
    pushMessage(m, approvalDecision("allow", "t1"));
    // An already-running background child emits a mid-run assistant reply before t1's child starts.
    pushMessage(m, withOrigin(assistantText("older background reply"), "old-child"));
    expect(m.unconfirmedSubagents.has("old-child")).toBe(true);
    // Now t1's own child starts with its session_meta and opening prompt: it claims t1.
    pushMessage(m, withOrigin(meta("new-child"), "new-child"));
    pushMessage(m, withOrigin(userText("fresh task", "parent_agent"), "new-child"));
    const card = items(m)[0] as ToolCallItem;
    expect(card.subagentSessionId).toBe("new-child");
  });

  it("child-session token_usage counts toward parent stats (tokens include child sessions, context does not)", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("task"), "2026-07-05T00:00:00.000Z"));
    pushMessage(m, at(tokenUsage(counts(1000), counts(1000)), "2026-07-05T00:00:01.000Z"));
    pushMessage(
      m,
      at(withOrigin(tokenUsage(counts(400), counts(400)), "c1"), "2026-07-05T00:00:02.000Z"),
    );
    notifyTaskIdle(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(stats.stats!.tokens).toBe(1400);
    expect(stats.stats!.tokensDelta).toBe(1400);
    expect(stats.stats!.context).toBe(1000);
  });
});

describe("message timestamps (footer hover display)", () => {
  it("user and assistant messages both carry atMs; streaming assistant uses start as a placeholder, switching to the completion time when the full message arrives", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("Q"), "2026-07-05T00:00:00.000Z"));
    // Streaming: the start timestamp is used as a placeholder first.
    pushMessage(m, at(partialText("start"), "2026-07-05T00:00:01.000Z"));
    pushMessage(m, at(partialText("delta", "A"), "2026-07-05T00:00:02.000Z"));
    const reply = items(m)[1] as AssistantTextItem;
    expect(reply.atMs).toBe(Date.parse("2026-07-05T00:00:01.000Z"));
    // Full message arrives -> switch to the **completion** timestamp (matches Trace's
    // convention: Trace records completion time).
    pushMessage(m, at(partialText("stop"), "2026-07-05T00:00:03.000Z"));
    pushMessage(m, at(assistantText("answer done"), "2026-07-05T00:00:04.000Z"));

    const user = items(m)[0] as UserTextItem;
    expect(user.atMs).toBe(Date.parse("2026-07-05T00:00:00.000Z"));
    expect(reply.atMs).toBe(Date.parse("2026-07-05T00:00:04.000Z"));
  });

  it("assistant messages from history rebuild (no streaming fragments) also carry atMs", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("Q"), "2026-07-05T00:00:00.000Z"));
    pushMessage(m, at(assistantText("A"), "2026-07-05T00:00:05.000Z"));
    expect((items(m)[1] as AssistantTextItem).atMs).toBe(Date.parse("2026-07-05T00:00:05.000Z"));
  });
});

describe("Task segmentation and stats triggering", () => {
  it("user text/image starts a new Task; the next Task's start backfills the previous Task's stats row (history accounting)", () => {
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("first question"), "2026-07-05T00:00:00.000Z"),
      at(assistantText("first answer"), "2026-07-05T00:00:03.000Z"),
      at(tokenUsage(counts(1000), counts(1000)), "2026-07-05T00:00:05.000Z"),
      at(userText("second question"), "2026-07-05T00:01:00.000Z"),
    ]);
    // Order: user1, text1, stats(task1), user2.
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
      "user_text",
    ]);
    const stats = items(m)[2] as TaskStatsItem;
    expect(stats.stats!.context).toBe(1000);
    expect(stats.stats!.elapsedDeltaMs).toBe(5000); // time span from the first to the last message
  });

  it("aggregates every assistant text segment in a Task into the footer copy target", () => {
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("build it"), "2026-07-05T00:00:00.000Z"),
      at(assistantText("Creating `package.json`."), "2026-07-05T00:00:01.000Z"),
      at(tokenUsage(counts(400), counts(400)), "2026-07-05T00:00:02.000Z"),
      at(assistantText("Installation finished."), "2026-07-05T00:00:03.000Z"),
      at(tokenUsage(counts(700), counts(300)), "2026-07-05T00:00:04.000Z"),
    ]);

    finalizeHistory(m);

    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(stats.assistantText).toBe("Creating `package.json`.\n\nInstallation finished.");
  });

  it("carries the final assistant Trace position into the forkable Task footer", () => {
    const m = createStreamModel();
    const reply = {
      ...at(assistantText("fork here"), "2026-07-05T00:00:03.000Z"),
      tracePosition: { fileIndex: 2, ordinal: 17 },
    };
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      requestBegin(),
      reply,
      requestEnd("completed"),
    ]);
    finalizeHistory(m);
    const stats = items(m).find((item) => item.kind === "task_stats") as TaskStatsItem;
    expect(stats.forkable).toBe(true);
    expect(stats.forkPosition).toEqual({ fileIndex: 2, ordinal: 17 });
  });

  it("a reply whose Request did not complete is no fork point, and a Request cut off at its cap gets a retry line", () => {
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      requestBegin(),
      at(assistantText("Half an ans"), "2026-07-05T00:00:01.000Z"),
      requestEnd("retryable", { errorCode: "output_truncated", errorMessage: "cut", attempt: 6 }),
    ]);
    finalizeHistory(m);
    const line = items(m).find((i) => i.kind === "reconnect") as ReconnectItem;
    expect(line).toMatchObject({
      status: "retryable",
      errorCode: "output_truncated",
      attempt: 6,
      gaveUp: true,
    });
    const stats = items(m).find((item) => item.kind === "task_stats") as TaskStatsItem;
    expect(stats.forkable).toBe(false);
  });

  it("stream end (finalizeHistory) closes the last Task; rounds without usage get no stats figures but still get a footer", () => {
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("with usage"), "2026-07-05T00:00:00.000Z"),
      at(tokenUsage(counts(500), counts(500)), "2026-07-05T00:00:01.000Z"),
      at(userText("no usage"), "2026-07-05T00:01:00.000Z"),
      at(assistantText("direct answer"), "2026-07-05T00:01:01.000Z"),
    ]);
    finalizeHistory(m);
    const statsItems = items(m).filter((i) => i.kind === "task_stats") as TaskStatsItem[];
    expect(statsItems).toHaveLength(2);
    expect(statsItems[0]!.stats).not.toBeNull(); // has token_usage -> has stats
    // No token_usage (e.g. the reply was aborted mid-stream) -> no stats to show, but this item
    // must still be produced: it doubles as this reply's footer (timestamp + copy). Otherwise an
    // aborted reply would have neither a timestamp nor a copy button.
    expect(statsItems[1]!.stats).toBeNull();
    expect(statsItems[1]!.assistantText).toBe("direct answer");
    expect(statsItems[1]!.atMs).toBe(Date.parse("2026-07-05T00:01:01.000Z"));
  });

  it("rounds with neither usage nor body text produce no items", () => {
    const m = createStreamModel();
    pushMessages(m, [at(userText("no-op"), "2026-07-05T00:00:00.000Z")]);
    finalizeHistory(m);
    expect(items(m).filter((i) => i.kind === "task_stats")).toHaveLength(0);
  });

  it("live streams close at task_state:idle, measuring the delta from Trace timestamps", () => {
    const m = createStreamModel();
    // The local clock advances 5.1s across this round, but only the message timestamps decide
    // the settled figure — the same span a reload would replay out of the Trace.
    pushMessage(m, at(userText("live question"), "2026-07-05T00:00:00.000Z"), 10_000);
    pushMessage(m, at(tokenUsage(counts(800), counts(800)), "2026-07-05T00:00:01.000Z"), 11_000);
    notifyTaskIdle(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(stats.stats!.elapsedDeltaMs).toBe(1_000);
    expect(stats.stats!.tokens).toBe(800);
  });

  it.each<[string, AmspRecord[], string]>([
    [
      "failed",
      [
        at(
          requestEnd("fatal", { errorCode: "rejected", errorMessage: "400 Bad Request" }),
          "2026-07-05T00:00:04.000Z",
        ),
      ],
      "llm_error",
    ],
    [
      "stopped",
      [
        at(requestEnd("aborted"), "2026-07-05T00:00:04.000Z"),
        at(abortEvent("user_abort"), "2026-07-05T00:00:04.000Z"),
      ],
      "abort",
    ],
  ])(
    "a Retry's request after a %s run opens its own Task, live and rebuilt alike",
    (_, closing, kind) => {
      // A Retry sends the unfinished turn's held input with no new message: its request_begin is
      // the new run's first record, so the ended run keeps its stats row and the Retry gets its own.
      const ended = [
        at(userText("Q"), "2026-07-05T00:00:00.000Z"),
        at(requestBegin(), "2026-07-05T00:00:01.000Z"),
        at(tokenUsage(counts(300), counts(300)), "2026-07-05T00:00:02.000Z"),
        at(requestEnd("completed"), "2026-07-05T00:00:02.000Z"),
        at(requestBegin(), "2026-07-05T00:00:03.000Z"),
        ...closing,
      ];
      const retry = [
        at(requestBegin(), "2026-07-05T00:01:00.000Z"),
        at(assistantText("A"), "2026-07-05T00:01:01.000Z"),
        at(tokenUsage(counts(900), counts(600)), "2026-07-05T00:01:02.000Z"),
        at(requestEnd("completed"), "2026-07-05T00:01:02.000Z"),
      ];
      const live = createStreamModel();
      for (const msg of ended) pushMessage(live, msg);
      notifyTaskIdle(live);
      for (const msg of retry) pushMessage(live, msg);
      notifyTaskIdle(live);
      // A rebuild sees no task_state:idle between the two runs.
      const rebuilt = createStreamModel();
      pushMessages(rebuilt, [...ended, ...retry]);
      finalizeHistory(rebuilt);
      for (const m of [live, rebuilt]) {
        expect(items(m).map((i) => i.kind)).toEqual([
          "user_text",
          kind,
          "task_stats",
          "assistant_text",
          "task_stats",
        ]);
        expect(items(m)[1]).toMatchObject({ sentAgainAtMs: Date.parse(retry[0]!.timestamp) });
        const [first, second] = items(m).filter((i) => i.kind === "task_stats") as TaskStatsItem[];
        expect(first!.stats!.tokensDelta).toBe(300);
        expect(first!.stats!.elapsedDeltaMs).toBe(4_000);
        expect(second!.stats!.tokensDelta).toBe(600);
        expect(second!.stats!.elapsedDeltaMs).toBe(2_000);
        expect(second!.assistantText).toBe("A");
      }
    },
  );

  it("a full image_url message also starts a new Task", () => {
    const m = createStreamModel();
    pushMessage(m, tokenUsage(counts(100), counts(100))); // outside the Task boundary
    pushMessage(m, imageUrlMessage("data:image/png;base64,xx"));
    pushMessage(m, tokenUsage(counts(700), counts(600)));
    notifyTaskIdle(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    // Counts reset when the Task starts: the 100 outside the boundary isn't part of this Task's delta.
    expect(stats.stats!.tokensDelta).toBe(600);
  });

  it("manual compaction usage between Tasks is not misattributed to the next Task's delta", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("one"), "2026-07-05T00:00:00.000Z"));
    pushMessage(m, at(tokenUsage(counts(1000), counts(1000)), "2026-07-05T00:00:01.000Z"));
    notifyTaskIdle(m);
    // Manual /compact (outside the Task boundary).
    pushMessage(
      m,
      compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 1 }),
    );
    pushMessage(m, tokenUsage(counts(1300), counts(300)));
    pushMessage(m, compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }));
    // Next Task.
    pushMessage(m, at(userText("two"), "2026-07-05T00:02:00.000Z"));
    pushMessage(m, at(tokenUsage(counts(1800), counts(500)), "2026-07-05T00:02:01.000Z"));
    notifyTaskIdle(m);
    const statsItems = items(m).filter((i) => i.kind === "task_stats") as TaskStatsItem[];
    const last = statsItems[statsItems.length - 1]!;
    expect(last.stats!.tokensDelta).toBe(500); // excludes the compaction's 300
    expect(last.stats!.context).toBe(500);
  });

  it("round end takes the last request_end: the next round's injection arriving after it does not inflate this round's elapsed time", () => {
    // During history rebuild, the compaction summary `[context_summary]` is written alongside the
    // next round, with its timestamp landing in that next round — it arrives while the previous
    // round is still open. If round-end took the latest message seen, this injection would
    // artificially inflate the previous round's elapsed time (the old bug where elapsed grows
    // after a refresh); taking the last request_end instead naturally excludes it from the round.
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(tokenUsage(out(100), out(100)), "2026-07-05T00:00:02.000Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"), // this round's last request_end
      // Next round's summary injection, timestamped much later; it arrives while this round hasn't closed yet.
      at(userText("[context_summary]\nsummary\n[/context_summary]"), "2026-07-05T00:00:50.000Z"),
      at(userText("next question"), "2026-07-05T00:01:00.000Z"), // startTask: closes the previous round
    ]);
    finalizeHistory(m);
    const first = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(first.stats!.elapsedDeltaMs).toBe(3_000); // 00:00 -> 00:03, excludes the @00:50 injection
  });
});

describe("output TPS (request event pair timing)", () => {
  it("request_begin/request_end pairs accumulate this Task's LLM duration, producing output TPS (includes tool-argument generation, excludes tool execution)", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("q"), "2026-07-05T00:00:00.000Z"));
    pushMessage(m, at(requestBegin(), "2026-07-05T00:00:01.000Z"));
    // Main session outputs 900 tokens; request wall clock 01->04 = 3s (tool execution
    // happening between the two requests isn't counted).
    pushMessage(m, at(tokenUsage(out(900), out(900)), "2026-07-05T00:00:03.500Z"));
    pushMessage(m, at(requestEnd("completed"), "2026-07-05T00:00:04.000Z"));
    notifyTaskIdle(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(stats.stats!.outputTps).toBe(300); // 900 / 3s
    expect(stats.stats!.tokensByBucket).toEqual({ cacheRead: 0, cacheWrite: 0, output: 900 });
  });

  it("multiple request rounds in one Task accumulate duration; TPS is null without request pairs", () => {
    const m = createStreamModel();
    // No request events -> no LLM timing -> TPS is null.
    pushMessage(m, at(userText("q1"), "2026-07-05T00:00:00.000Z"));
    pushMessage(m, at(tokenUsage(out(100), out(100)), "2026-07-05T00:00:01.000Z"));
    notifyTaskIdle(m);
    const s1 = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(s1.stats!.outputTps).toBeNull();
    // Next Task: two request rounds of 2s each, 400 output tokens each -> 800 / 4s = 200 tok/s.
    pushMessage(m, at(userText("q2"), "2026-07-05T00:01:00.000Z"));
    pushMessage(m, at(requestBegin(), "2026-07-05T00:01:01.000Z"));
    pushMessage(m, at(tokenUsage(out(400), out(400)), "2026-07-05T00:01:02.500Z"));
    pushMessage(m, at(requestEnd("completed"), "2026-07-05T00:01:03.000Z")); // 2s
    pushMessage(m, at(requestBegin(), "2026-07-05T00:01:05.000Z"));
    pushMessage(m, at(tokenUsage(out(400), out(400)), "2026-07-05T00:01:06.500Z"));
    pushMessage(m, at(requestEnd("completed"), "2026-07-05T00:01:07.000Z")); // 2s
    notifyTaskIdle(m);
    const stats = items(m).filter((i) => i.kind === "task_stats") as TaskStatsItem[];
    expect(stats[stats.length - 1]!.stats!.outputTps).toBe(200);
  });

  it("human approval wait is excluded from the TPS denominator (same convention as the Trace page's activeMs)", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("q"), "2026-07-05T00:00:00.000Z"));
    pushMessage(m, at(requestBegin(), "2026-07-05T00:00:01.000Z"));
    // core does `await approve(tc)` in the streaming loop: until approval returns, it won't
    // consume the next chunk and request_end won't fire either, so this 30s of human approval
    // wait sits entirely between the pair of request events.
    pushMessage(
      m,
      at(
        toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" }),
        "2026-07-05T00:00:02.000Z",
      ),
    );
    pushMessage(m, at(approvalDecision("allow", "t1"), "2026-07-05T00:00:32.000Z"));
    pushMessage(m, at(tokenUsage(out(1000), out(1000)), "2026-07-05T00:00:32.500Z"));
    pushMessage(m, at(requestEnd("completed"), "2026-07-05T00:00:33.000Z"));
    notifyTaskIdle(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    // Wall clock 32s, minus 30s approval -> 2s of generation: 1000 / 2s = 500 tok/s
    // (without subtracting it, it would be only 31 tok/s).
    expect(stats.stats!.outputTps).toBe(500);
  });

  it("compaction requests contribute neither timing nor output to TPS (only normal requests count, matching the Trace page where compaction is its own round)", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("q"), "2026-07-05T00:00:00.000Z"));
    pushMessage(m, at(requestBegin(), "2026-07-05T00:00:01.000Z"));
    pushMessage(m, at(tokenUsage(out(600), out(600)), "2026-07-05T00:00:02.000Z"));
    pushMessage(m, at(requestEnd("completed"), "2026-07-05T00:00:03.000Z")); // 2s
    // Compaction span: both its request timing and its output should be skipped.
    pushMessage(
      m,
      at(
        compactionBegin({ reason: "manual", mode: "summarize", context: 600, turns: 1 }),
        "2026-07-05T00:00:04.000Z",
      ),
    );
    pushMessage(m, at(requestBegin(), "2026-07-05T00:00:04.500Z"));
    pushMessage(m, at(tokenUsage(out(999), out(1599)), "2026-07-05T00:00:19.000Z")); // compaction summary output
    pushMessage(m, at(requestEnd("completed"), "2026-07-05T00:00:20.000Z")); // compaction request, 15.5s, excluded
    pushMessage(
      m,
      at(
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:21.000Z",
      ),
    );
    notifyTaskIdle(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(stats.stats!.outputTps).toBe(300); // 600 / 2s (the compaction request's 999 output and 15.5s are excluded)
  });
});

describe("compaction attribution by position: in-round counts toward the round, post-round does not", () => {
  it("round elapsed stops at the last request_end; tail compaction sits outside the round and naturally does not count; the stats row precedes the compaction banner", () => {
    // Auto-compaction triggered at the **end** of a round: compaction is itself a full LLM
    // request (here 20s). It sits entirely **after** the round's last request_end. Using "the
    // last request_end" as the round boundary naturally excludes it — no need to walk each
    // message or specially subtract time for tail compaction (consistent with its Token / TPS
    // already being excluded).
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(assistantText("A"), "2026-07-05T00:00:02.500Z"),
      at(tokenUsage(out(600), out(600)), "2026-07-05T00:00:02.900Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"), // this round's last request_end
      // Tail compaction: 00:04 -> 00:24, a full 20s, entirely after the round end
      at(
        compactionBegin({ reason: "context", mode: "summarize", context: 600, turns: 1 }),
        "2026-07-05T00:00:04.000Z",
      ),
      at(tokenUsage(out(300), out(300)), "2026-07-05T00:00:20.000Z"), // the compaction request's own usage
      at(
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:24.000Z",
      ),
    ]);
    finalizeHistory(m);

    // The stats row comes **before** the compaction banner: it's about this round of
    // conversation, not the compaction result.
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
      "compaction",
    ]);

    const stats = items(m)[2] as TaskStatsItem;
    // This round: 00:00 -> last request_end 00:03 = 3s. Compaction sits entirely after the round end, none of it counts.
    expect(stats.stats!.elapsedDeltaMs).toBe(3_000);
  });

  it("a wrap-up compaction settles the round's stats row as it begins, so the banner is born below it", () => {
    // The row's final position was already right, but it used to be spliced in at task-idle —
    // after the compaction request had finished. A compaction runs against the largest
    // context of the session, so for those seconds the banner sat directly under the reply
    // and then jumped down once the row appeared above it. The round is over the moment a
    // wrap-up compaction starts, so its ledger is settled right there.
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(assistantText("A"), "2026-07-05T00:00:02.500Z"),
      at(tokenUsage(out(600), out(600)), "2026-07-05T00:00:02.900Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"),
      at(
        compactionBegin({ reason: "context", mode: "summarize", context: 600, turns: 1 }),
        "2026-07-05T00:00:04.000Z",
      ),
    ]);

    // Already in place while the compaction is still running — no later reordering.
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
      "compaction",
    ]);
    expect((items(m)[3] as CompactionItem).running).toBe(true);
    expect((items(m)[2] as TaskStatsItem).stats!.elapsedDeltaMs).toBe(3_000);

    // Finishing the compaction adds nothing and moves nothing.
    pushMessage(
      m,
      at(
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:24.000Z",
      ),
    );
    finalizeHistory(m);
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
      "compaction",
    ]);
  });

  it("a compaction after tool outputs is mid-Task: the round stays open and keeps one ledger, at the end", () => {
    // The counter-case for the rule above: this turn owes the model its tool results, so the
    // Task continues after the compaction and its row must not be settled early.
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(toolCall({ name: "exec", arguments: "{}", toolCallId: "t1" }), "2026-07-05T00:00:02.000Z"),
      at(tokenUsage(out(100), out(100)), "2026-07-05T00:00:02.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"),
      at(
        toolCallOutput({ output: "ok", toolCallId: "t1", status: "completed" }),
        "2026-07-05T00:00:04.000Z",
      ),
      at(
        compactionBegin({ reason: "context", mode: "summarize", context: 100, turns: 1 }),
        "2026-07-05T00:00:05.000Z",
      ),
    ]);
    // No ledger yet: the round is still working.
    expect(items(m).filter((i) => i.kind === "task_stats")).toHaveLength(0);

    pushMessages(m, [
      at(
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:06.000Z",
      ),
      at(requestBegin(), "2026-07-05T00:00:07.000Z"),
      at(assistantText("done"), "2026-07-05T00:00:08.000Z"),
      at(tokenUsage(out(200), out(200)), "2026-07-05T00:00:08.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:09.000Z"),
    ]);
    finalizeHistory(m);
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "tool_call",
      "compaction",
      "assistant_text",
      "task_stats",
    ]);
  });

  it("steering delivered during a wrap-up compaction opens the continuation's own round", () => {
    // The one way a Task outlives a wrap-up compaction: steering queued while it ran is
    // delivered afterwards and the loop keeps going. The settled row stands, and the
    // continuation gets a ledger of its own rather than a reply with no footer.
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(assistantText("A"), "2026-07-05T00:00:02.000Z"),
      at(tokenUsage(out(600), out(600)), "2026-07-05T00:00:02.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"),
      at(
        compactionBegin({ reason: "context", mode: "summarize", context: 600, turns: 1 }),
        "2026-07-05T00:00:04.000Z",
      ),
      at(
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:20.000Z",
      ),
      at(userText("[context_summary]\nsummary\n[/context_summary]"), "2026-07-05T00:00:21.000Z"),
      at(
        userText("[user_steering]\nalso check the tests\n[/user_steering]"),
        "2026-07-05T00:00:22.000Z",
      ),
      at(requestBegin(), "2026-07-05T00:00:23.000Z"),
      at(assistantText("checked"), "2026-07-05T00:00:24.000Z"),
      at(tokenUsage(out(100), out(700)), "2026-07-05T00:00:24.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:25.000Z"),
    ]);
    finalizeHistory(m);

    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
      "compaction",
      "user_steering",
      "assistant_text",
      "task_stats",
    ]);
    const rows = items(m).filter((i) => i.kind === "task_stats") as TaskStatsItem[];
    // The first round's ledger stops at its own request_end; the continuation measures from
    // the steering that started it.
    expect(rows[0]!.stats!.elapsedDeltaMs).toBe(3_000);
    expect(rows[1]!.stats!.elapsedDeltaMs).toBe(3_000);
    expect(rows[1]!.assistantText).toBe("checked");
  });

  it("**mid-round** compaction: inside the round's span, both elapsed time and Tokens count toward the round", () => {
    // After compaction, the engine keeps running with the carry-over, and this round still has a
    // normal Request after compaction — so compaction sits between two of this round's
    // request_ends. It genuinely is time and cost spent to finish this round's work, so both
    // elapsed time (naturally spanned) and Token count it toward this round. The test is
    // "is there still a normal Request after compaction within this round?": yes -> counted
    // (within the round); no -> after the round (excluded, see the previous test case).
    // Compaction's output still doesn't count toward TPS (it isn't generation for a user request).
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(tokenUsage(out(100), out(100)), "2026-07-05T00:00:02.000Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"), // own1: 2s, 100 output tokens
      // Mid-round compaction: 00:03 -> 00:23, a full 20s, 50 output tokens
      at(
        compactionBegin({ reason: "context", mode: "summarize", context: 100, turns: 1 }),
        "2026-07-05T00:00:03.000Z",
      ),
      at(requestBegin(), "2026-07-05T00:00:04.000Z"),
      at(tokenUsage(out(50), out(50)), "2026-07-05T00:00:20.000Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:22.000Z"), // compaction request, excluded from TPS
      at(
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:23.000Z",
      ),
      // This round keeps running after compaction
      at(requestBegin(), "2026-07-05T00:00:24.000Z"),
      at(assistantText("A"), "2026-07-05T00:00:25.000Z"),
      at(tokenUsage(out(200), out(200)), "2026-07-05T00:00:25.000Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:26.000Z"), // own2: 2s, 200 output tokens
    ]);
    finalizeHistory(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    // Elapsed = first message 00:00 -> last request_end 00:26 = 26s (includes the 20s of
    // compaction in between, which took up this round's wall clock).
    expect(stats.stats!.elapsedDeltaMs).toBe(26_000);
    // Token / cost includes compaction's 50: own1 100 + own2 200 + compaction 50 = 350.
    expect(stats.stats!.tokensByBucket.output).toBe(350);
    // But TPS only counts the two normal requests: 300 output / 4s LLM time (own1 2s + own2 2s,
    // compaction's 18s excluded) = 75 tok/s.
    expect(stats.stats!.outputTps).toBe(75);
  });

  it("next message sent long after the round was aborted: the previous round's elapsed excludes the gap", () => {
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(tokenUsage(out(100), out(100)), "2026-07-05T00:00:02.000Z"),
      at(requestEnd("aborted"), "2026-07-05T00:00:03.000Z"),
      at(abortEvent(), "2026-07-05T00:00:03.000Z"),
      // The user doesn't send the next message until 60 seconds later
      at(userText("ask again"), "2026-07-05T00:01:03.000Z"),
      at(requestBegin(), "2026-07-05T00:01:04.000Z"),
      at(tokenUsage(out(50), out(50)), "2026-07-05T00:01:05.000Z"),
      at(requestEnd("completed"), "2026-07-05T00:01:06.000Z"),
    ]);
    finalizeHistory(m);
    const all = items(m).filter((i) => i.kind === "task_stats") as TaskStatsItem[];
    expect(all[0]!.stats!.elapsedDeltaMs).toBe(3_000); // excludes the 60s the user was away
    expect(all[1]!.stats!.elapsedDeltaMs).toBe(3_000);
  });

  it("manual /compact between two rounds: the previous round's tally does not absorb compaction (history rebuild must match the live stream)", () => {
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(tokenUsage(out(100), out(100)), "2026-07-05T00:00:02.000Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"),
      // This round ends here. The user reads the reply, thinks for 10 seconds, then types
      // /compact — in the live stream this round already closed at idle, so compaction's
      // usage and duration don't count toward it.
      at(
        compactionBegin({ reason: "manual", mode: "summarize", context: 100, turns: 1 }),
        "2026-07-05T00:00:13.000Z",
      ),
      at(requestBegin(), "2026-07-05T00:00:13.000Z"),
      at(tokenUsage(out(900), out(900)), "2026-07-05T00:00:32.000Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:33.000Z"),
      at(
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:33.000Z",
      ),
      at(userText("[context_summary]\nsummary\n[/context_summary]"), "2026-07-05T00:00:33.000Z"),
    ]);
    finalizeHistory(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    // Elapsed only runs to this round's last message (00:03) — it excludes both the 10-second
    // thinking gap and the 20-second compaction.
    expect(stats.stats!.elapsedDeltaMs).toBe(3_000);
    // Compaction's 900 output tokens also aren't charged to this round (otherwise cost would
    // double out of nowhere after a refresh).
    expect(stats.stats!.tokensByBucket.output).toBe(100);
  });
});

describe("compaction-internal messages (#17: history rebuild aligned with the live stream)", () => {
  it("compaction prompt and summary output inside the span neither render nor affect Task segmentation; the context figure is not polluted", () => {
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("task"), "2026-07-05T00:00:00.000Z"),
      at(tokenUsage(counts(10000), counts(10000)), "2026-07-05T00:00:05.000Z"),
      at(
        compactionBegin({ reason: "context", mode: "summarize", context: 10000, turns: 5 }),
        "2026-07-05T00:00:06.000Z",
      ),
      // Compaction prompt (user text) and the compaction request's summary output (assistant text): internal messages.
      at(userText("Summarize the above (compaction prompt)"), "2026-07-05T00:00:06.100Z"),
      at(assistantText("[summary]summary content[/summary]"), "2026-07-05T00:00:09.000Z"),
      at(tokenUsage(counts(11000), counts(1000)), "2026-07-05T00:00:09.500Z"),
      at(
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:10.000Z",
      ),
      // Summary injected at the start of the new context file: internal input.
      at(
        userText("[context_summary]\nsummary content\n[/context_summary]"),
        "2026-07-05T00:00:10.500Z",
      ),
      at(userText("next question"), "2026-07-05T00:01:00.000Z"),
      at(tokenUsage(counts(3000), counts(3000)), "2026-07-05T00:01:05.000Z"),
    ]);
    finalizeHistory(m);
    // Order: user(task), **stats(task1)**, compaction banner, user(next question), stats(task2)
    // — internal messages don't appear. The stats row comes **before** the compaction banner:
    // it's about this round of conversation, while compaction is housekeeping outside this
    // round, listed after the tally.
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "task_stats",
      "compaction",
      "user_text",
      "task_stats",
    ]);
    // The compaction-complete row only states "compaction happened, succeeded or not" — it doesn't show Token counts.
    const banner = items(m)[2] as CompactionItem;
    expect(banner.running).toBe(false);
    expect(banner).not.toHaveProperty("tokens");
    // task1: context takes the total from the normal pre-compaction request (the compaction
    // request doesn't update the context figure).
    const stats1 = items(m)[1] as TaskStatsItem;
    expect(stats1.stats!.context).toBe(10000);
    expect(stats1.stats!.tokensDelta).toBe(10000); // excludes compaction request usage: compaction is its own round, not attributed to a user round
    // task2: context is the actual usage after compaction, so the delta can be negative.
    const stats2 = items(m)[4] as TaskStatsItem;
    expect(stats2.stats!.context).toBe(3000);
    expect(stats2.stats!.contextDelta).toBe(-7000);
    expect(stats2.stats!.tokensDelta).toBe(3000); // excludes compaction usage
  });

  it("mid-Task compaction: messages after the span still belong to the same Task; context_summary does not start a new Task", () => {
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("fix a bug"), "2026-07-05T00:00:00.000Z"),
      at(tokenUsage(counts(9000), counts(9000)), "2026-07-05T00:00:05.000Z"),
      at(
        compactionBegin({ reason: "context", mode: "summarize", context: 9000, turns: 3 }),
        "2026-07-05T00:00:06.000Z",
      ),
      at(userText("compaction prompt"), "2026-07-05T00:00:06.100Z"),
      at(assistantText("[summary]progress summary[/summary]"), "2026-07-05T00:00:08.000Z"),
      at(
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:09.000Z",
      ),
      // Mid-round compaction: the summary is written as the new context's first input, after end.
      at(
        userText("[context_summary]\nprogress summary\n[/context_summary]"),
        "2026-07-05T00:00:09.500Z",
      ),
      at(assistantText("continue fixing and finish"), "2026-07-05T00:00:12.000Z"),
    ]);
    finalizeHistory(m);
    const kinds = items(m).map((i) => i.kind);
    // Only one Task: user, banner, assistant (output after compaction continues), stats.
    expect(kinds).toEqual(["user_text", "compaction", "assistant_text", "task_stats"]);
    expect((items(m)[2] as AssistantTextItem).text).toBe("continue fixing and finish");
    expect(items(m).filter((i) => i.kind === "user_text")).toHaveLength(1);
  });

  it("legacy <context_summary> prefix (old Traces) is still treated as internal input, not a user bubble", () => {
    // Old Traces contain the angle-bracket form; re-rendering them must keep hiding the
    // summary injection exactly like the current [context_summary] form.
    const m = createStreamModel();
    pushMessages(m, [
      at(
        userText("<context_summary>\nold summary\n</context_summary>"),
        "2026-07-05T00:00:00.000Z",
      ),
      at(userText("continue the task"), "2026-07-05T00:00:01.000Z"),
      at(assistantText("resuming"), "2026-07-05T00:00:02.000Z"),
    ]);
    finalizeHistory(m);
    const users = items(m).filter((i) => i.kind === "user_text") as UserTextItem[];
    expect(users.map((u) => u.text)).toEqual(["continue the task"]);
  });

  it("[user_steering] user text renders as a steering message inside the running Task — it never starts a new Task", () => {
    // Mid-run steering is delivered as a standalone [user_steering] user message: it must
    // stay inside the current Task (one stats row, one task) but render in-flow, marker
    // stripped, as a user_steering item.
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("fix the bug"), "2026-07-05T00:00:00.000Z"),
      at(assistantText("looking"), "2026-07-05T00:00:02.000Z"),
      at(tokenUsage(counts(100), counts(100)), "2026-07-05T00:00:03.000Z"),
      at(
        userText("[user_steering]\nalso check the tests\n[/user_steering]"),
        "2026-07-05T00:00:04.000Z",
      ),
      at(assistantText("checking the tests too"), "2026-07-05T00:00:06.000Z"),
      at(tokenUsage(counts(200), counts(100)), "2026-07-05T00:00:07.000Z"),
    ]);
    finalizeHistory(m);
    const kinds = items(m).map((i) => i.kind);
    // One Task: user, assistant, steering message, assistant, one stats row at the end.
    expect(kinds).toEqual([
      "user_text",
      "assistant_text",
      "user_steering",
      "assistant_text",
      "task_stats",
    ]);
    const steering = items(m).find((i) => i.kind === "user_steering") as UserSteeringItem;
    expect(steering.text).toBe("also check the tests");
    // Only the real prompt is a user bubble.
    expect(items(m).filter((i) => i.kind === "user_text")).toHaveLength(1);
  });

  // The server's Trace twin of this case lives in trace-service.test.ts.
  it("a steered background notice (delivery: steering) rides inside the running Task — banner item, no new Task, one stats row", () => {
    // A run_in_background completion delivered while the loop runs: core stamps
    // `delivery: steering` on the block and the reducer must treat it like steering — the
    // round keeps going, and its ledger still lands exactly once, at task end.
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("build it"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(assistantText("kicked off, waiting"), "2026-07-05T00:00:02.000Z"),
      at(tokenUsage(counts(100), counts(100)), "2026-07-05T00:00:02.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"),
      at(userText(noticeText("steering"), "harness"), "2026-07-05T00:00:08.000Z"),
      at(requestBegin(), "2026-07-05T00:00:09.000Z"),
      at(assistantText("it finished cleanly"), "2026-07-05T00:00:10.000Z"),
      at(tokenUsage(counts(200), counts(100)), "2026-07-05T00:00:10.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:11.000Z"),
    ]);
    finalizeHistory(m);
    // One Task: the notice is a banner item inside it, and only one stats row closes it.
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "background_notice",
      "assistant_text",
      "task_stats",
    ]);
    // The item keeps the raw text: the renderer and the topology scan re-parse the block.
    const notice = items(m).find((i) => i.kind === "background_notice") as BackgroundNoticeItem;
    expect(notice.text).toContain("[background_task_done]");
    expect(notice.text).toContain("delivery: steering");
  });

  it("an UNSTAMPED notice landing while tool outputs are pending stays in-task (pre-stamp traces)", () => {
    // Legacy shape: a 0.2.4 core wrote no delivery stamp. A Task can never end between a
    // turn's paired tool outputs and the continuation request, so position alone proves the
    // notice is in-task — the reducer must not flush a mid-task stats row for it (the same
    // rule trace analysis applies via its tool-call continuation).
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("build it"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(
        toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" }),
        "2026-07-05T00:00:02.000Z",
      ),
      at(tokenUsage(counts(100), counts(100)), "2026-07-05T00:00:02.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"),
      at(
        toolCallOutput({ output: "launched", toolCallId: "t1", status: "completed" }),
        "2026-07-05T00:00:04.000Z",
      ),
      at(userText(noticeText(), "harness"), "2026-07-05T00:00:08.000Z"),
      at(requestBegin(), "2026-07-05T00:00:09.000Z"),
      at(assistantText("it finished cleanly"), "2026-07-05T00:00:10.000Z"),
      at(tokenUsage(counts(200), counts(100)), "2026-07-05T00:00:10.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:11.000Z"),
    ]);
    finalizeHistory(m);
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "tool_call",
      "background_notice",
      "assistant_text",
      "task_stats",
    ]);
  });

  it("an unstamped completion notice (idle-launched notice task input) still starts its own Task", () => {
    // The idle path launches a task whose input IS the notice — no delivery stamp, and the
    // independent turn (its own stats row) is exactly the intended rendering.
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("build it"), "2026-07-05T00:00:00.000Z"),
      at(assistantText("kicked off"), "2026-07-05T00:00:02.000Z"),
      at(tokenUsage(counts(100), counts(100)), "2026-07-05T00:00:02.500Z"),
      at(userText(noticeText(), "harness"), "2026-07-05T00:01:00.000Z"),
      at(assistantText("it finished cleanly"), "2026-07-05T00:01:02.000Z"),
      at(tokenUsage(counts(200), counts(100)), "2026-07-05T00:01:02.500Z"),
    ]);
    finalizeHistory(m);
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
      "user_text",
      "assistant_text",
      "task_stats",
    ]);
  });

  it("a steered notice delivered during a wrap-up compaction reopens the continuation's own round", () => {
    // Notices drain before steering at the same boundary, so a notice alone can be what
    // keeps the Task going past a wrap-up compaction — same reopen rule as the steering message.
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("Q"), "2026-07-05T00:00:00.000Z"),
      at(requestBegin(), "2026-07-05T00:00:01.000Z"),
      at(assistantText("A"), "2026-07-05T00:00:02.000Z"),
      at(tokenUsage(out(600), out(600)), "2026-07-05T00:00:02.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:03.000Z"),
      at(
        compactionBegin({ reason: "context", mode: "summarize", context: 600, turns: 1 }),
        "2026-07-05T00:00:04.000Z",
      ),
      at(
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        "2026-07-05T00:00:20.000Z",
      ),
      at(userText("[context_summary]\nsummary\n[/context_summary]"), "2026-07-05T00:00:21.000Z"),
      at(userText(noticeText("steering"), "harness"), "2026-07-05T00:00:22.000Z"),
      at(requestBegin(), "2026-07-05T00:00:23.000Z"),
      at(assistantText("noted"), "2026-07-05T00:00:24.000Z"),
      at(tokenUsage(out(100), out(700)), "2026-07-05T00:00:24.500Z"),
      at(requestEnd("completed"), "2026-07-05T00:00:25.000Z"),
    ]);
    finalizeHistory(m);
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "task_stats",
      "compaction",
      "background_notice",
      "assistant_text",
      "task_stats",
    ]);
    const rows = items(m).filter((i) => i.kind === "task_stats") as TaskStatsItem[];
    // The continuation's ledger measures from the notice that started it.
    expect(rows[1]!.stats!.elapsedDeltaMs).toBe(3_000);
    expect(rows[1]!.assistantText).toBe("noted");
  });

  it("images sent with a steering message join it; a later standalone image still starts a Task", () => {
    // Core delivers a steering message's images as user image messages right behind its text.
    // They belong to that chip — no bubble of their own and, crucially, no new Task — while an
    // image arriving with anything in between is an ordinary Prompt again.
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("fix the bug"), "2026-07-05T00:00:00.000Z"),
      at(assistantText("looking"), "2026-07-05T00:00:02.000Z"),
      at(userText("[user_steering]\nlike this mock\n[/user_steering]"), "2026-07-05T00:00:04.000Z"),
      at(imageUrlMessage("data:image/png;base64,AAAA"), "2026-07-05T00:00:04.100Z"),
      // A subagent message belongs to another session's stream: it routes away before the
      // window is touched, so the image after it still joins the chip (the server matches).
      at(withOrigin(assistantText("child thinking"), "child1"), "2026-07-05T00:00:04.150Z"),
      at(imageUrlMessage("data:image/png;base64,BBBB"), "2026-07-05T00:00:04.200Z"),
      at(assistantText("matching the mock"), "2026-07-05T00:00:06.000Z"),
      at(tokenUsage(counts(200), counts(100)), "2026-07-05T00:00:07.000Z"),
      // A new Prompt that is nothing but an image: a Task of its own.
      at(imageUrlMessage("data:image/png;base64,CCCC"), "2026-07-05T00:00:20.000Z"),
      at(assistantText("on it"), "2026-07-05T00:00:22.000Z"),
    ]);
    finalizeHistory(m);
    // The subagent gets its own card, but no `user_image` bubble appears before the last one:
    // both of the steering message's images joined it, across the subagent's records.
    expect(items(m).map((i) => i.kind)).toEqual([
      "user_text",
      "assistant_text",
      "user_steering",
      "subagent",
      "assistant_text",
      "task_stats",
      "user_image",
      "assistant_text",
      "task_stats",
    ]);
    const steering = items(m).find((i) => i.kind === "user_steering") as UserSteeringItem;
    expect(steering.text).toBe("like this mock");
    expect(steering.images).toEqual(["data:image/png;base64,AAAA", "data:image/png;base64,BBBB"]);
  });

  it("an images-only steering message keeps an empty text (the images are the message)", () => {
    const m = createStreamModel();
    pushMessages(m, [
      at(userText("fix the bug"), "2026-07-05T00:00:00.000Z"),
      at(assistantText("looking"), "2026-07-05T00:00:02.000Z"),
      at(userText("[user_steering]\n\n[/user_steering]"), "2026-07-05T00:00:04.000Z"),
      at(imageUrlMessage("data:image/png;base64,AAAA"), "2026-07-05T00:00:04.100Z"),
      at(assistantText("got it"), "2026-07-05T00:00:06.000Z"),
    ]);
    finalizeHistory(m);
    const steering = items(m).find((i) => i.kind === "user_steering") as UserSteeringItem;
    expect(steering.text).toBe("");
    expect(steering.images).toEqual(["data:image/png;base64,AAAA"]);
    expect(items(m).filter((i) => i.kind === "user_image")).toHaveLength(0);
  });
});

describe("elapsed comes from Trace timestamps (#5/#20: settled spans, reload-stable live anchor)", () => {
  it("reloading mid-run resumes the header's live elapsed instead of restarting it", () => {
    const m = createStreamModel();
    const loadNow = 1_000_000;
    // The Task started 60s ago and is STILL running — nothing finalizes it, so the header
    // renders sessionElapsedMs + (now − taskStartLocalMs). Every message in a rebuild is fed
    // the same `nowMs`, so without the re-anchor that addend would be 0 and the chip would
    // drop back to the settled total and climb from zero on every reload.
    pushMessages(
      m,
      [
        at(userText("long-running task"), "2026-07-05T00:00:00.000Z"),
        at(assistantText("working"), "2026-07-05T00:01:00.000Z"),
      ],
      loadNow,
    );
    expect(m.taskOpen).toBe(true);
    expect(loadNow - m.taskStartLocalMs).toBe(60_000);
    // No `Date` header came back, so the Trace's own span decides the anchor. Note the local
    // clock here is nowhere near the server timestamps, and the figure is unaffected: only
    // differences between server-side values ever reach it.
    expect(liveSessionElapsedMs(m.stats, m.taskOpen, m.taskStartLocalMs, loadNow + 5000)).toBe(
      65_000,
    );
  });

  it("a reload while an event is still in flight counts it, from the server's own clock", () => {
    // A tool started executing 10s into the Task and is STILL running 300s later. Nothing has
    // been appended to the Trace since it began, so its span reaches only those first 10s —
    // the server's clock at read time is the only thing that sees the other 290s.
    const replay = [
      at(userText("run the build"), "2026-07-05T00:00:00.000Z"),
      at(toolCall({ name: "bash", arguments: "{}", toolCallId: "t1" }), "2026-07-05T00:00:10.000Z"),
    ];
    const serverNow = Date.parse("2026-07-05T00:05:00.000Z");
    // The client's clock is deliberately nothing like the server's: a 90-minute offset that must
    // not reach the figure, since both ends of the measured interval are server-side values.
    const loadNow = serverNow + 90 * 60_000;
    const m = createStreamModel();
    pushMessages(m, replay, loadNow, serverNow);
    expect(m.taskOpen).toBe(true);
    expect(liveSessionElapsedMs(m.stats, m.taskOpen, m.taskStartLocalMs, loadNow)).toBe(300_000);
    // Without the header the Trace's span is the floor: short, but never an overshoot.
    const noHeader = createStreamModel();
    pushMessages(noHeader, replay, loadNow, null);
    expect(
      liveSessionElapsedMs(noHeader.stats, noHeader.taskOpen, noHeader.taskStartLocalMs, loadNow),
    ).toBe(10_000);
  });

  it("a live stream is unaffected: the anchor stays the real Task start", () => {
    const m = createStreamModel();
    // One message at a time with the real current clock — the Trace span is still 0 when the
    // Task opens, so the re-anchor is a no-op and must not shift the origin.
    pushMessage(m, at(userText("live question"), "2026-07-05T00:00:00.000Z"), 10_000);
    expect(m.taskStartLocalMs).toBe(10_000);
  });

  it("a Task ending right after a refresh: elapsed takes the message-timestamp span, not the local-clock delta", () => {
    const m = createStreamModel();
    const loadNow = 1_000_000;
    // History replay: the Task actually ran for 60s.
    pushMessages(
      m,
      [
        at(userText("long-running task"), "2026-07-05T00:00:00.000Z"),
        at(assistantText("output"), "2026-07-05T00:01:00.000Z"),
        at(tokenUsage(counts(500), counts(500)), "2026-07-05T00:01:00.000Z"),
      ],
      loadNow,
    );
    // task_state:idle arrives 2s after joining.
    notifyTaskIdle(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(stats.stats!.elapsedDeltaMs).toBe(60_000);
    expect(stats.stats!.elapsedMs).toBe(60_000); // sessionElapsedMs is corrected in sync
  });

  it("a degenerate round settles to the same figure live and replayed — the local clock never leaks in", () => {
    // No request_end anywhere (interrupted before its first Request ran), which used to be the
    // one case that fell back to the local clock. Watching it live and replaying it out of the
    // Trace must now agree, or the header would silently change on reload.
    const msgs = [
      at(userText("live question"), "2026-07-05T00:00:00.000Z"),
      at(tokenUsage(counts(800), counts(800)), "2026-07-05T00:00:01.000Z"),
    ];
    const live = createStreamModel();
    pushMessage(live, msgs[0]!, 10_000);
    pushMessage(live, msgs[1]!, 11_000);
    notifyTaskIdle(live); // idle detected 4.1s later by the local clock — irrelevant now
    const replayed = createStreamModel();
    pushMessages(replayed, msgs, 9_000_000); // reloaded much later, different clock entirely
    finalizeHistory(replayed);
    const of = (m: StreamModel) =>
      (items(m).find((i) => i.kind === "task_stats") as TaskStatsItem).stats!.elapsedDeltaMs;
    expect(of(live)).toBe(1_000);
    expect(of(replayed)).toBe(of(live));
  });
});

describe("approval keys and tool-card lookup (#7/#19)", () => {
  it("approvalKey distinguishes identical toolCallIds by origin chain", () => {
    expect(approvalKey([], "t1")).toBe(approvalKey(undefined, "t1"));
    const keys = [
      approvalKey(undefined, "t1"),
      approvalKey(["c1"], "t1"),
      approvalKey(["c1", "c2"], "t1"),
      approvalKey(["c1"], "t2"),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("findToolCard locates tool cards at any depth by origin chain", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "t1" }));
    pushMessage(m, approvalDecision("allow", "t1"));
    // A child-session tool card with the same toolCallId.
    pushMessage(m, withOrigin(meta("c1"), "c1"));
    pushMessage(
      m,
      withOrigin(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" }), "c1"),
    );

    const main = findToolCard(m, undefined, "t1");
    const nested = findToolCard(m, ["c1"], "t1");
    expect(main?.name).toBe("run_subagent");
    expect(nested?.name).toBe("exec_command");
    expect(main).not.toBe(nested);
    expect(findToolCard(m, ["cX"], "t1")).toBeNull();
    expect(findToolCard(m, ["c1"], "tX")).toBeNull();
  });
});

describe("localDecisions shared set (#22: survives resync rebuild)", () => {
  it("a new model injected with the shared set still marks previously registered approvals as manual", () => {
    const shared = new Set<string>();
    const m1 = createStreamModel(shared);
    registerLocalDecision(m1, "t1");
    // resync rebuild: inject the same set into a fresh model, replaying history.
    const m2 = createStreamModel(shared);
    pushMessage(m2, toolCall({ name: "x", arguments: "{}", toolCallId: "t1" }));
    pushMessage(m2, approvalDecision("allow", "t1"));
    expect((items(m2)[0] as ToolCallItem).decisionSource).toBe("manual");
  });
});

describe("overlap dedup (contract §7.2)", () => {
  it("buildDedupIndex indexes only the last limit messages; isDuplicate matches on an identical envelope JSON", () => {
    const m1 = at(userText("one"), "2026-07-05T00:00:00.000Z");
    const m2 = at(assistantText("two"), "2026-07-05T00:00:01.000Z");
    const m3 = at(assistantText("three"), "2026-07-05T00:00:02.000Z");
    const index = buildDedupIndex([m1, m2, m3], 2);
    expect(isDuplicate(index, m1)).toBe(false); // already slid out of the window
    expect(isDuplicate(index, m2)).toBe(true);
    expect(isDuplicate(index, { ...m3 })).toBe(true); // matches on identical structure
  });

  it("history-only Trace positions do not defeat overlap dedup against the live envelope", () => {
    const live = at(assistantText("same"), "2026-07-05T00:00:01.000Z");
    const history = { ...live, tracePosition: { fileIndex: 1, ordinal: 9 } };
    expect(isDuplicate(buildDedupIndex([history]), live)).toBe(true);
  });

  it("an image a history page carries by reference matches the stream's inline copy of the same record", () => {
    const bytes = "data:image/png;base64,iVBORw0KGgo=";
    const ref = (query: string) => `/api/sessions/s1/trace-image?${query}`;
    const userImage = at(imageUrlMessage(bytes), "2026-07-05T00:00:00.000Z");
    const shot = at(
      toolCallOutput({
        output: "two shots",
        toolCallId: "c1",
        images: [bytes, bytes],
        status: "completed",
      }),
      "2026-07-05T00:00:04.000Z",
    );
    // The page's copies: positioned Trace records whose images became route URLs.
    const pageImage = {
      ...userImage,
      payload: { ...userImage.payload, image_url: ref("file=1&ordinal=4") },
      tracePosition: { fileIndex: 1, ordinal: 4 },
    };
    const pageShot = {
      ...shot,
      payload: {
        ...shot.payload,
        images: [ref("file=1&ordinal=6&i=0"), ref("file=1&ordinal=6&i=1")],
      },
      tracePosition: { fileIndex: 1, ordinal: 6 },
    };
    const page = buildDedupIndex([pageImage, pageShot]);
    expect(isDuplicate(page, userImage)).toBe(true);
    expect(isDuplicate(page, shot)).toBe(true);
    // A user image the Session recorded as a scratchpad reference is the same record too.
    const recorded = at(
      imageUrlMessage("penguin-file:upload-0a1b2c3d.png"),
      "2026-07-05T00:00:00.000Z",
    );
    expect(isDuplicate(page, recorded)).toBe(true);
  });

  it("an image the stream carries by link matches the history's copy of the same record, inline or by reference", () => {
    const bytes = "data:image/png;base64,iVBORw0KGgo=";
    const link = `/api/sessions/s1/stream-image/${"ab".repeat(32)}`;
    const sent = at(imageUrlMessage(bytes), "2026-07-05T00:00:00.000Z");
    const shot = at(
      toolCallOutput({ output: "a shot", toolCallId: "c1", images: [bytes], status: "completed" }),
      "2026-07-05T00:00:04.000Z",
    );
    // The stream's copies: the same records, each image written as its link.
    const streamed = { ...sent, payload: { ...sent.payload, image_url: link } };
    const streamedShot = { ...shot, payload: { ...shot.payload, images: [link] } };
    const pageRef = {
      ...sent,
      payload: { ...sent.payload, image_url: "/api/sessions/s1/trace-image?file=1&ordinal=4" },
      tracePosition: { fileIndex: 1, ordinal: 4 },
    };

    expect(isDuplicate(buildDedupIndex([sent, shot]), streamed)).toBe(true);
    expect(isDuplicate(buildDedupIndex([sent, shot]), streamedShot)).toBe(true);
    expect(isDuplicate(buildDedupIndex([pageRef]), streamed)).toBe(true);
    // The same picture sent again later is still a new message.
    expect(
      isDuplicate(buildDedupIndex([sent]), { ...streamed, timestamp: "2026-07-05T00:01:00.000Z" }),
    ).toBe(false);
  });

  it("an image the history does not hold is never taken for one it does", () => {
    const bytes = "data:image/png;base64,iVBORw0KGgo=";
    const held = at(imageUrlMessage(bytes), "2026-07-05T00:00:00.000Z");
    const page = buildDedupIndex([
      {
        ...held,
        payload: { ...held.payload, image_url: "/api/sessions/s1/trace-image?file=1&ordinal=4" },
      },
    ]);
    // The same picture sent again later is a new message.
    expect(isDuplicate(page, at(imageUrlMessage(bytes), "2026-07-05T00:01:00.000Z"))).toBe(false);
    // Web addresses are compared as written: a different picture at the same moment stays apart.
    const web = (url: string) => at(imageUrlMessage(url), "2026-07-05T00:00:00.000Z");
    expect(
      isDuplicate(buildDedupIndex([web("https://a.test/1.png")]), web("https://a.test/2.png")),
    ).toBe(false);
    // A tool output with one more image than history's copy is not that copy.
    const out = (images: string[]) =>
      at(
        toolCallOutput({ output: "shot", toolCallId: "c1", images, status: "completed" }),
        "2026-07-05T00:00:04.000Z",
      );
    expect(isDuplicate(buildDedupIndex([out([bytes])]), out([bytes, bytes]))).toBe(false);
  });

  it("a full message hitting dedup discards the matching in-flight fragment (discardFragmentFor)", () => {
    const m = createStreamModel();
    // History already contains the full message.
    const complete = at(assistantText("hello"), "2026-07-05T00:00:00.000Z");
    pushMessage(m, complete);
    expect(items(m)).toHaveLength(1);
    // The streaming copy from the replay buffer reaches the reducer first.
    pushMessage(m, partialText("start"));
    pushMessage(m, partialText("delta", "hello"));
    expect(items(m)).toHaveLength(2);
    // The subsequent full message matches on dedup -> the in-flight fragment is discarded.
    discardFragmentFor(m, complete);
    expect(items(m)).toHaveLength(1);
    expect((items(m)[0] as AssistantTextItem).text).toBe("hello");
  });

  it("nested (origin-tagged) in-flight fragments can be discarded too", () => {
    const m = createStreamModel();
    pushMessage(m, withOrigin(meta("c1"), "c1"));
    pushMessage(m, withOrigin(partialText("start"), "c1"));
    pushMessage(m, withOrigin(partialText("delta", "child text"), "c1"));
    const sub = (items(m).find((i) => i.kind === "subagent") as SubagentItem).model;
    expect(sub.items).toHaveLength(1);
    discardFragmentFor(m, withOrigin(assistantText("child text"), "c1"));
    expect(sub.items).toHaveLength(0);
  });
});

describe("thinking/tool durations (collapsed-row display data)", () => {
  const T0 = "2026-07-07T00:00:00.000Z";
  const T1 = "2026-07-07T00:00:03.200Z";
  const T2 = "2026-07-07T00:00:08.000Z";
  const TAPPROVE = "2026-07-07T00:00:05.000Z";

  it("streaming tool (with approval): duration = generation segment + execution segment, minus the approval wait", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      at(partialToolCall({ eventType: "start", name: "exec_command", toolCallId: "ta" }), T0),
    );
    pushMessage(m, at(partialToolCall({ eventType: "stop", name: "", toolCallId: "ta" }), T1));
    // Approval waits between T1 and TAPPROVE (1.8s), which isn't counted toward duration.
    pushMessage(m, at(approvalDecision("allow", "ta"), TAPPROVE));
    pushMessage(m, at(partialToolCallOutput({ eventType: "start", toolCallId: "ta" }), TAPPROVE));
    pushMessage(m, at(partialToolCallOutput({ eventType: "stop", toolCallId: "ta" }), T2));
    const card = items(m)[0] as ToolCallItem;
    // Generation segment T0->T1 (3200ms) + execution segment TAPPROVE->T2 (3000ms) = 6200ms; the 1800ms approval wait is subtracted.
    expect(card.durationMs).toBe(6200);
  });

  it("streaming thinking: partial start records the start; the full message settles duration by timestamp", () => {
    const m = createStreamModel();
    pushMessage(m, at(partialThinking("start"), T0));
    pushMessage(m, at(partialThinking("delta", "reasoning"), T0));
    pushMessage(m, at(partialThinking("stop"), T1));
    pushMessage(m, at(thinkingMessage("reasoning"), T1));
    const th = items(m)[0] as ThinkingItem;
    expect(th.startedAtMs).toBe(Date.parse(T0));
    expect(th.durationMs).toBe(3200);
  });

  it("only times historical thinking with a recorded first fragment", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("question"), T0));
    pushMessage(m, at(thinkingMessage("old note"), T1));
    const measured = thinkingMessage("more thinking");
    measured.payload.started_at = T1;
    pushMessage(m, at(measured, T2));
    const [older, newer] = items(m).filter((i) => i.kind === "thinking");
    expect(older?.durationMs).toBeUndefined();
    expect(newer?.durationMs).toBe(4800);
  });

  it("tool duration: tool_call close → full tool_call_output (same convention as Trace analysis)", () => {
    const m = createStreamModel();
    pushMessage(m, at(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" }), T1));
    const card = items(m)[0] as ToolCallItem;
    expect(card.callStartedAtMs).toBe(Date.parse(T1));
    expect(card.durationMs).toBeUndefined();
    pushMessage(m, at(toolCallOutput({ output: "ok", toolCallId: "t1", status: "completed" }), T2));
    expect(card.durationMs).toBe(4800);
  });

  it("tool duration subtracts the approval wait: measured from approval time (not call time) to output", () => {
    const m = createStreamModel();
    const Ta = "2026-07-07T00:00:05.000Z"; // approval granted: after call(T1), before output(T2)
    pushMessage(m, at(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" }), T1));
    pushMessage(m, at(approvalDecision("allow", "t1"), Ta));
    pushMessage(m, at(toolCallOutput({ output: "ok", toolCallId: "t1", status: "completed" }), T2));
    const card = items(m)[0] as ToolCallItem;
    expect(card.approvalAtMs).toBe(Date.parse(Ta));
    expect(card.durationMs).toBe(3000); // T2 - Ta (subtracting the T1->Ta approval wait), not 4800
  });

  it("abort close-out: running tool cards stop ticking (outputComplete set, duration left unset)", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("Q"), T0));
    pushMessage(m, at(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "ta" }), T1));
    pushMessage(m, at(abortEvent(), T2));
    const card = items(m).find((i) => i.kind === "tool_call") as ToolCallItem;
    expect(card.outputComplete).toBe(true);
    expect(card.outputStreaming).toBe(false);
    expect(card.durationMs).toBeUndefined();
    // Never produced a result: it must be recorded as aborted, otherwise it renders as a "completed" checkmark.
    expect(card.outputStatus).toBe("aborted");
  });

  it("Task close-out (task_state:idle) also closes running tool cards", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("Q"), T0));
    pushMessage(m, at(toolCall({ name: "x", arguments: "{}", toolCallId: "tb" }), T1));
    notifyTaskIdle(m);
    const card = items(m).find((i) => i.kind === "tool_call") as ToolCallItem;
    expect(card.outputComplete).toBe(true);
    expect(card.outputStatus).toBe("aborted");
  });

  it("does not charge a preceding message gap as argument generation on older calls", () => {
    const m = createStreamModel();
    pushMessage(m, at(userText("question"), T0));
    pushMessage(m, at(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "th" }), T1));
    pushMessage(m, at(toolCallOutput({ output: "ok", toolCallId: "th", status: "completed" }), T2));
    const card = items(m).find((i) => i.kind === "tool_call") as ToolCallItem;
    expect(card.argStartedAtMs).toBeUndefined();
    expect(card.durationMs).toBe(4800);
  });

  it("streaming tool: duration = argument-generation segment + execution segment (no approval); the full message does not shrink it", () => {
    const m = createStreamModel();
    pushMessage(
      m,
      at(partialToolCall({ eventType: "start", name: "read_file", toolCallId: "t2" }), T0),
    );
    pushMessage(m, at(partialToolCall({ eventType: "stop", name: "", toolCallId: "t2" }), T1));
    const card = items(m)[0] as ToolCallItem;
    expect(card.argStartedAtMs).toBe(Date.parse(T0));
    expect(card.callStartedAtMs).toBe(Date.parse(T1));
    pushMessage(m, at(partialToolCallOutput({ eventType: "start", toolCallId: "t2" }), T1));
    pushMessage(m, at(partialToolCallOutput({ eventType: "stop", toolCallId: "t2" }), T2));
    // Generation segment T0->T1 (3200ms) + execution segment T1->T2 (4800ms) = 8000ms (no approval wait).
    expect(card.durationMs).toBe(8000);
    // The later full tool_call_output only fills in the execution segment, without overwriting the generation segment already included.
    pushMessage(m, at(toolCallOutput({ output: "x", toolCallId: "t2", status: "completed" }), T2));
    expect(card.durationMs).toBe(8000);
  });
});

describe("multiple calls with a repeated tool_call_id (fallback for legacy Traces of name-as-id providers)", () => {
  it("a completed card receiving another full tool_call with the same id: a new card is built, the old one untouched", () => {
    const m = createStreamModel();
    // Round 1: get_time(Tokyo) call + output.
    pushMessage(
      m,
      toolCall({ name: "get_time", arguments: '{"city":"Tokyo"}', toolCallId: "get_time" }),
    );
    pushMessage(
      m,
      toolCallOutput({ output: "10:00 Tokyo", toolCallId: "get_time", status: "completed" }),
    );
    // Round 2: same id called again (a legacy Trace where Gemini uses the function name as id).
    pushMessage(
      m,
      toolCall({ name: "get_time", arguments: '{"city":"Paris"}', toolCallId: "get_time" }),
    );
    pushMessage(
      m,
      toolCallOutput({ output: "03:00 Paris", toolCallId: "get_time", status: "completed" }),
    );

    const cards = items(m).filter((it) => it.kind === "tool_call") as ToolCallItem[];
    expect(cards).toHaveLength(2);
    expect(cards[0]!.argumentsText).toBe('{"city":"Tokyo"}');
    expect(cards[0]!.output).toBe("10:00 Tokyo");
    expect(cards[0]!.outputComplete).toBe(true);
    expect(cards[1]!.argumentsText).toBe('{"city":"Paris"}');
    expect(cards[1]!.output).toBe("03:00 Paris");
    expect(cards[1]!.outputComplete).toBe(true);
  });

  it("second call with a repeated id: streaming output and approval decisions attach to the newest card", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "exec", arguments: '{"cmd":"a"}', toolCallId: "exec" }));
    pushMessage(m, toolCallOutput({ output: "out-a", toolCallId: "exec", status: "completed" }));
    pushMessage(m, toolCall({ name: "exec", arguments: '{"cmd":"b"}', toolCallId: "exec" }));
    pushMessage(m, approvalDecision("allow", "exec"));
    pushMessage(m, partialToolCallOutput({ eventType: "start", toolCallId: "exec" }));
    pushMessage(
      m,
      partialToolCallOutput({ eventType: "delta", output: "out-b", toolCallId: "exec" }),
    );
    pushMessage(m, partialToolCallOutput({ eventType: "stop", toolCallId: "exec" }));

    const cards = items(m).filter((it) => it.kind === "tool_call") as ToolCallItem[];
    expect(cards).toHaveLength(2);
    expect(cards[0]!.output).toBe("out-a"); // old card isn't touched by the second call
    expect(cards[0]!.decision).toBeUndefined();
    expect(cards[1]!.decision).toBe("allow");
    expect(cards[1]!.output).toBe("out-b");
  });

  it("old card still running (no output) when superseded: closed as aborted instead of waiting for output", () => {
    const m = createStreamModel();
    pushMessage(m, toolCall({ name: "exec", arguments: '{"cmd":"slow"}', toolCallId: "exec" }));
    // Old card's output isn't closed (callComplete with outputComplete=false) when a new same-id call arrives.
    pushMessage(m, toolCall({ name: "exec", arguments: '{"cmd":"next"}', toolCallId: "exec" }));

    const cards = items(m).filter((it) => it.kind === "tool_call") as ToolCallItem[];
    expect(cards).toHaveLength(2);
    expect(cards[0]!.outputComplete).toBe(true);
    expect(cards[0]!.outputStatus).toBe("aborted");
    expect(cards[1]!.outputComplete).toBe(false); // new card waits for output as normal
  });
});

describe("fidelity-only messages render nothing (empty assistant bubble after thinking)", () => {
  // Core emits a complete text/thinking message with an empty body when a provider attaches an
  // opaque payload to an otherwise empty part (Gemini's thoughtSignature on a text part, GPT-5's
  // encrypted-reasoning phase markers) — see flushText / flushThinking. It must exist so the
  // fidelity round-trips into history; it must not become a visible item.
  it("an empty assistant text after thinking adds no item", () => {
    const m = createStreamModel();
    pushMessage(m, userText("hi"));
    pushMessage(m, thinkingMessage("pondering"));
    pushMessage(m, assistantText(""));
    expect(items(m).map((i) => i.kind)).toEqual(["user_text", "thinking"]);
  });

  it("a whitespace-only body counts as empty too", () => {
    const m = createStreamModel();
    pushMessage(m, assistantText("\n  \n"));
    pushMessage(m, thinkingMessage("   "));
    expect(items(m)).toEqual([]);
  });

  it("real content is unaffected, including a lone space inside real text", () => {
    const m = createStreamModel();
    pushMessage(m, thinkingMessage("thought"));
    pushMessage(m, assistantText("answer"));
    expect(items(m).map((i) => i.kind)).toEqual(["thinking", "assistant_text"]);
    expect((items(m)[1] as AssistantTextItem).text).toBe("answer");
  });

  it("a streamed segment is still settled by its complete message, not dropped", () => {
    // The guard must only skip the append path — a fragment that streamed real content is
    // replaced by its complete message as before.
    const m = createStreamModel();
    pushMessage(m, partialText("start", "Hel"));
    pushMessage(m, partialText("delta", "lo"));
    pushMessage(m, partialText("stop"));
    pushMessage(m, assistantText("Hello"));
    const texts = items(m).filter((i) => i.kind === "assistant_text");
    expect(texts).toHaveLength(1);
    expect((texts[0] as AssistantTextItem).text).toBe("Hello");
    expect((texts[0] as AssistantTextItem).streaming).toBe(false);
  });

  // A blank body can also arrive through a fragment: core starts a text segment on the first
  // truthy delta (`if (!item.text) break;`), and "\n\n" is truthy, so a whitespace-only segment
  // really does stream. Guarding only the append path would leave live and after-refresh
  // disagreeing — the fragment kept a blank bubble that a reload then dropped.
  it("a blank streamed text segment is discarded, so live matches the history rebuild", () => {
    const live = createStreamModel();
    pushMessage(live, thinkingMessage("pondering"));
    pushMessage(live, partialText("start", "\n\n"));
    pushMessage(live, partialText("stop"));
    pushMessage(live, assistantText("\n\n"));

    const history = createStreamModel();
    pushMessage(history, thinkingMessage("pondering"));
    pushMessage(history, assistantText("\n\n"));

    expect(items(live).map((i) => i.kind)).toEqual(["thinking"]);
    expect(items(live).map((i) => i.kind)).toEqual(items(history).map((i) => i.kind));
  });

  it("a blank streamed thinking segment is discarded too", () => {
    const live = createStreamModel();
    pushMessage(live, partialThinking("start", "  "));
    pushMessage(live, partialThinking("stop"));
    pushMessage(live, thinkingMessage("  "));

    const history = createStreamModel();
    pushMessage(history, thinkingMessage("  "));

    expect(items(live)).toEqual([]);
    expect(items(history)).toEqual([]);
  });

  it("discarding a blank fragment clears the open-fragment slots, leaving no stuck spinner", () => {
    // The fragment must be removed rather than blanked: a leftover openText would keep
    // `streaming: true` forever (a permanent blinking cursor), and a stale pendingText would
    // let the next complete message replace the wrong item.
    const m = createStreamModel();
    pushMessage(m, partialText("start", " "));
    pushMessage(m, partialText("stop"));
    pushMessage(m, assistantText(" "));
    expect(items(m)).toEqual([]);

    // The next real reply must append cleanly, not resurrect the discarded fragment.
    pushMessage(m, partialText("start", "Hi"));
    pushMessage(m, partialText("stop"));
    pushMessage(m, assistantText("Hi"));
    const texts = items(m).filter((i) => i.kind === "assistant_text");
    expect(texts).toHaveLength(1);
    expect((texts[0] as AssistantTextItem).text).toBe("Hi");
    expect((texts[0] as AssistantTextItem).streaming).toBe(false);
  });
});

describe("task_stats memory changes", () => {
  const MEM = "/a/memory"; // meta() sets agent_state to "/a"

  /** One completed file-tool call (write_file / edit_file) against `path`. */
  function fileTool(m: StreamModel, name: string, path: string, id: string, stop = "completed") {
    pushMessage(
      m,
      toolCall({ name, arguments: JSON.stringify({ file_path: path }), toolCallId: id }),
    );
    pushMessage(m, toolCallOutput({ output: "ok", toolCallId: id, status: stop as "completed" }));
  }

  it("collects completed write_file/edit_file under the memory root; write dominates the merged row", () => {
    const m = createStreamModel();
    pushMessage(m, meta("s1"));
    pushMessage(m, userText("remember this"));
    fileTool(m, "write_file", `${MEM}/user/prefs.md`, "t1");
    fileTool(m, "edit_file", `${MEM}/user/prefs.md`, "t2");
    fileTool(m, "edit_file", `${MEM}/ws-1/conventions.md`, "t3");
    pushMessage(m, tokenUsage(counts(100), counts(100)));
    notifyTaskIdle(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    // toMatchObject: rows also carry the latest call's start timestamp, which the builders stamp.
    expect(stats.memoryChanges).toMatchObject([
      { scope: "user", file: "prefs.md", op: "write" },
      { scope: "workspace", scopeKey: "ws-1", file: "conventions.md", op: "edit" },
    ]);
    expect(stats.memoryChanges).toHaveLength(2);
  });

  it("excludes failed/denied calls, index rewrites, non-memory paths, and other tools", () => {
    const m = createStreamModel();
    pushMessage(m, meta("s1"));
    pushMessage(m, userText("q"));
    fileTool(m, "write_file", `${MEM}/user/failed.md`, "t1", "failed");
    fileTool(m, "write_file", `${MEM}/user/denied.md`, "t2", "aborted");
    fileTool(m, "edit_file", `${MEM}/user/MEMORY.md`, "t3");
    fileTool(m, "write_file", "/w/src/app.ts", "t4");
    fileTool(m, "exec_command", `${MEM}/user/via-shell.md`, "t5");
    pushMessage(m, tokenUsage(counts(100), counts(100)));
    notifyTaskIdle(m);
    const stats = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(stats.memoryChanges).toBeUndefined();
  });

  it("without session_meta no rows are derived; a later Task doesn't inherit an earlier Task's rows", () => {
    const m = createStreamModel();
    pushMessage(m, userText("q"));
    fileTool(m, "write_file", `${MEM}/user/x.md`, "t0");
    pushMessage(m, tokenUsage(counts(100), counts(100)));
    notifyTaskIdle(m);
    const first = items(m).find((i) => i.kind === "task_stats") as TaskStatsItem;
    expect(first.memoryChanges).toBeUndefined(); // no agent_state known yet

    pushMessage(m, meta("s1"));
    pushMessage(m, userText("task 2 with memory"));
    fileTool(m, "edit_file", `${MEM}/user/y.md`, "t6");
    pushMessage(m, tokenUsage(counts(100), counts(100)));
    notifyTaskIdle(m);
    pushMessage(m, userText("task 3 without memory"));
    pushMessage(m, tokenUsage(counts(100), counts(100)));
    notifyTaskIdle(m);
    const all = items(m).filter((i) => i.kind === "task_stats") as TaskStatsItem[];
    expect(all).toHaveLength(3);
    expect(all[1]!.memoryChanges).toMatchObject([{ scope: "user", file: "y.md", op: "edit" }]);
    expect(all[2]!.memoryChanges).toBeUndefined(); // walk stops at the previous task_stats
  });
});

describe("Task records", () => {
  it("render nothing and move no Task: history with the pair rebuilds the items history without it does", () => {
    const ts = (mmss: string) => `2026-07-20T10:${mmss}Z`;
    const tasks: AmspRecord[][] = [
      [
        at(userText("q1"), ts("00:00.000")),
        at(requestBegin(), ts("00:01.000")),
        at(assistantText("a1"), ts("00:02.000")),
        at(tokenUsage(counts(100), out(40)), ts("00:02.500")),
        at(requestEnd("completed"), ts("00:03.000")),
      ],
      // Stopped before any request: its elapsed time runs to its last record, so the next
      // Task's task_begin, minutes later, must not stretch it.
      [at(userText("q2"), ts("01:00.000")), at(abortEvent(), ts("01:01.000"))],
      [
        at(userText("q3"), ts("05:00.000")),
        at(requestBegin(), ts("05:01.000")),
        at(assistantText("a3"), ts("05:02.000")),
        at(tokenUsage(counts(200), out(40)), ts("05:02.500")),
        at(requestEnd("completed"), ts("05:03.000")),
      ],
    ];
    const ends = [ts("00:03.100"), ts("01:01.000"), ts("05:03.100")];
    const NOW_MS = Date.parse(ts("06:00.000"));

    const plain = createStreamModel();
    pushMessages(plain, tasks.flat(), NOW_MS);
    finalizeHistory(plain);
    const paired = createStreamModel();
    pushMessages(
      paired,
      tasks.flatMap((task, i) => [
        at(taskBegin(), task[0]!.timestamp),
        ...task,
        at(taskEnd(), ends[i]!),
      ]),
      NOW_MS,
    );
    finalizeHistory(paired);

    expect(items(paired)).toEqual(items(plain));
    // The session's elapsed time is the same sum: 3s for the first Task, 1s for the stopped one,
    // 3s for the last.
    expect(paired.stats).toEqual(plain.stats);
    expect(paired.stats.sessionElapsedMs).toBe(3000 + 1000 + 3000);
  });
});
