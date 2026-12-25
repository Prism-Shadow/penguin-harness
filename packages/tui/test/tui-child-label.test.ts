/**
 * Behavior tests for TUI canonical child display IDs and live footer prompt fallback summaries.
 *
 * Scenarios:
 * - Given genuine canonical `session-YYYY-MM-DD-HH-mm-ss-<8hex>` IDs and non-canonical lookalikes,
 *   when projecting transcript tool entries, subagent notices, and single/multi-hop approvals,
 *   then canonical IDs display their 8-hex suffix (`agent-<8hex>`, `Subagent <8hex>`) while
 *   preserving `shortId` fallback for all other formats and leaving `originKey`, `id`, and `tag`
 *   unchanged.
 * - Given `/tasks` entries with canonical and non-canonical child IDs, matching/distinct/null
 *   `subagentId`s, shared 3-char tails, and colliding 8-hex suffixes, when building list and
 *   detail pickers, then `/tasks` shows the 8-hex suffix without repeating an identical handle,
 *   avoids false 3-char collisions, disambiguates true collisions with full IDs, and preserves
 *   `shortId` fallback for non-canonical IDs.
 * - Given live subagents whose first `user_text` carries a leading `Caller agent: ...` preamble
 *   (inline sentence, first line, CJK punctuation, or preamble-only), when projecting the footer
 *   and `/tasks` details, then the footer prefers current live action (`formatLiveTailDetail`),
 *   drops only the leading preamble when falling back to user input, omits empty fallback detail,
 *   and `/tasks` details preserve the actual prompt.
 */
import {
  partialText,
  partialThinking,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { describe, expect, it } from "vitest";
import {
  Transcript,
  callTag,
  type SubagentEntry,
  type ToolCallEntry,
} from "@prismshadow/penguin-cli-runtime/transcript";
import { getTuiCopy } from "../src/copy.js";
import { projectFooterAgents } from "../src/footer-agents.js";
import { projectApprovalRequest, projectTranscriptItems } from "../src/projection.js";
import type { NoticeTranscriptItem, ToolTranscriptItem } from "../src/screen/types.js";
import {
  buildTaskDetailPickerOptions,
  buildTasksPickerOptions,
  collectSubagentTasks,
} from "../src/tasks.js";

const CANONICAL_A = "session-2026-12-14-16-32-15-b9fcda03";
const CANONICAL_B = "session-2026-12-14-16-32-16-c0ffee12";
const CANONICAL_SAME_TAIL = "session-2026-12-14-16-32-17-12345a03";

function makeToolEntry(id: number, origin: readonly string[]): ToolCallEntry {
  return {
    kind: "tool_call",
    id,
    toolCallId: `call-${id}`,
    tag: callTag(`call-${id}`, origin),
    origin,
    name: "read_file",
    argumentsText: "",
    preview: "read_file a.ts",
    callStreaming: false,
    callComplete: true,
    output: "ok",
    outputTruncated: false,
    imageCount: 0,
    outputStreaming: false,
    outputComplete: true,
    isDiffOutput: false,
    approvalPending: false,
  };
}

describe("TUI canonical child display IDs and footer fallback summaries", () => {
  it("displays canonical 8-hex suffixes on transcript and approval origins while preserving shortId fallbacks and internal keys", () => {
    const nonCanonical = [
      ["sess-abc123", "123"],
      ["session-custom-b9fcda03", "a03"],
      ["session-2026-12-14-16-32-15-b9fcda0", "da0"],
      ["session-2026-12-14-16-32-15-b9fcda0z", "a0z"],
      ["child_bbb_11111111", "111"],
    ] as const;

    const entries: (ToolCallEntry | SubagentEntry)[] = [
      makeToolEntry(1, [CANONICAL_A]),
      makeToolEntry(2, [CANONICAL_A, CANONICAL_B]),
      { kind: "subagent", id: 3, sessionId: CANONICAL_A, origin: [CANONICAL_A] },
      ...nonCanonical.map(([id], idx) => makeToolEntry(10 + idx, [id])),
    ];

    const items = projectTranscriptItems(entries, [], getMessages("en"), getTuiCopy("en"));
    expect(items[0] as ToolTranscriptItem).toMatchObject({
      origin: "agent-b9fcda03",
      originKey: JSON.stringify([CANONICAL_A]),
    });
    expect(items[1] as ToolTranscriptItem).toMatchObject({
      origin: "agent-c0ffee12",
      originKey: JSON.stringify([CANONICAL_A, CANONICAL_B]),
    });
    expect((items[2] as NoticeTranscriptItem).text).toBe("Subagent b9fcda03");

    for (let i = 0; i < nonCanonical.length; i += 1) {
      const [rawId, expectedShort] = nonCanonical[i]!;
      expect(items[3 + i] as ToolTranscriptItem).toMatchObject({
        origin: `agent-${expectedShort}`,
        originKey: JSON.stringify([rawId]),
      });
    }

    // Internal CLI pairing tags remain untouched.
    expect(callTag("call-1", [CANONICAL_A])).toBe("agent-a03-tool-l-1");

    const transcript = new Transcript();
    const tc = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "ls" }),
      toolCallId: "ap-1",
    });
    transcript.onApprovalRequest({
      type: "approval_request",
      origin: [CANONICAL_A, CANONICAL_B],
      toolCall: tc,
    });
    const pending = [...transcript.pendingApprovals.values()][0]!;
    const canonicalReq = projectApprovalRequest(tc, pending);
    expect(canonicalReq.id).toBe(`${CANONICAL_A}/${CANONICAL_B}:ap-1`);
    expect(canonicalReq.origin).toBe("agent-b9fcda03 › agent-c0ffee12");

    const fallbackReq = projectApprovalRequest(
      withOrigin(
        toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "pwd" }),
          toolCallId: "ap-2",
        }),
        "session-custom-b9fcda03",
      ),
    );
    expect(fallbackReq.id).toBe("session-custom-b9fcda03:ap-2");
    expect(fallbackReq.origin).toBe("agent-a03");
  });

  it("displays canonical 8-hex suffixes in /tasks without repeating identical handles and preserves fallback and collision disambiguation", () => {
    const transcript = new Transcript({ sessionId: "session-2026-12-14-16-30-00-00000001" });
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: CANONICAL_A, subagentId: "b9fcda03", running: true },
        { sessionId: CANONICAL_B, subagentId: "explorer", running: true },
        { sessionId: CANONICAL_SAME_TAIL, subagentId: null, running: true },
        { sessionId: "sub_custom_bbbb2222", subagentId: "builder", running: false },
      ],
    });

    const tasksEn = collectSubagentTasks(transcript, "en");
    const pickerEn = buildTasksPickerOptions(tasksEn, "en");
    const labelById = new Map(pickerEn.items.map((item) => [item.id, item.label]));

    expect(labelById.get(CANONICAL_A)).toBe("b9fcda03");
    expect(labelById.get(CANONICAL_B)).toBe("explorer (c0ffee12)");
    expect(labelById.get(CANONICAL_SAME_TAIL)).toBe("Subagent 12345a03");
    expect(labelById.get("sub_custom_bbbb2222")).toBe("builder (222)");

    const detail = buildTaskDetailPickerOptions(
      tasksEn.find((t) => t.sessionId === CANONICAL_A)!,
      "en",
    );
    expect(detail.title).toBe("b9fcda03");
    expect(detail.subtitle).toContain(CANONICAL_A);

    const tasksZh = collectSubagentTasks(transcript, "zh");
    const pickerZh = buildTasksPickerOptions(tasksZh, "zh");
    expect(pickerZh.items.find((item) => item.id === CANONICAL_SAME_TAIL)?.label).toBe(
      "子 Agent 12345a03",
    );

    // True collision on the same 8-hex suffix still disambiguates with the full session ID.
    const colliding = new Transcript();
    const dup1 = "session-2026-12-14-16-32-15-cafe0001";
    const dup2 = "session-2026-12-14-16-32-18-cafe0001";
    colliding.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: dup1, subagentId: "cafe0001", running: true },
        { sessionId: dup2, subagentId: "cafe0001", running: true },
      ],
    });
    const dupPicker = buildTasksPickerOptions(collectSubagentTasks(colliding, "en"), "en");
    expect(dupPicker.items.map((i) => i.label)).toEqual([
      `cafe0001 (${dup1})`,
      `cafe0001 (${dup2})`,
    ]);
  });

  it("prefers live footer tail action over user text, drops leading Caller agent preamble on fallback, and preserves actual prompt in /tasks details", () => {
    const transcript = new Transcript();
    const inlinePrompt = "Caller agent: default_agent. Read only the file src/tui/tasks.ts";
    const linePrompt = "Caller agent: default_agent\nRead only the file src/tui/projection.ts";
    const headerLinePrompt = "Caller agent: default_agent (review pass)\nInspect exports";
    const inlineMultilinePrompt = "Caller agent: default_agent. Read a.ts\nand summarize exports";
    const cjkPrompt = "Caller agent: default_agent。只读 src/tui/tasks.ts";
    const preambleOnly = "Caller agent: default_agent.";
    const midLinePrompt = "Inspect logs\nCaller agent: default_agent";

    transcript.handle(withOrigin(userText(inlinePrompt, "parent_agent"), CANONICAL_A));
    transcript.handle(withOrigin(partialThinking("start", "checking"), CANONICAL_A));
    transcript.handle(withOrigin(userText(linePrompt, "parent_agent"), "child-line"));
    transcript.handle(withOrigin(userText(headerLinePrompt, "parent_agent"), "child-header"));
    transcript.handle(withOrigin(userText(inlineMultilinePrompt, "parent_agent"), "child-multi"));
    transcript.handle(withOrigin(userText(cjkPrompt, "parent_agent"), "child-cjk"));
    transcript.handle(withOrigin(userText(preambleOnly, "parent_agent"), "child-empty"));
    transcript.handle(withOrigin(userText(midLinePrompt, "parent_agent"), "child-mid"));

    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: CANONICAL_A, subagentId: "b9fcda03", running: true },
        { sessionId: "child-line", subagentId: "line", running: true },
        { sessionId: "child-header", subagentId: "header", running: true },
        { sessionId: "child-multi", subagentId: "multi", running: true },
        { sessionId: "child-cjk", subagentId: "cjk", running: true },
        { sessionId: "child-empty", subagentId: "empty", running: true },
        { sessionId: "child-mid", subagentId: "mid", running: true },
      ],
    });

    // While streaming thinking/text, live tail action wins over the child's initial user prompt.
    const liveEn = projectFooterAgents(transcript, "en");
    expect(liveEn[0]).toEqual({
      id: CANONICAL_A,
      label: "b9fcda03",
      task: "Read only the file src/tui/tasks.ts",
      detail: "thinking",
      startedAtMs: expect.any(Number),
    });
    expect(projectFooterAgents(transcript, "zh")[0]).toEqual({
      id: CANONICAL_A,
      label: "b9fcda03",
      task: "Read only the file src/tui/tasks.ts",
      detail: "思考中",
      startedAtMs: expect.any(Number),
    });

    // Fallback summaries drop only the leading Caller agent preamble; empty result omits detail.
    const detailById = new Map(liveEn.map((a) => [a.id, a.detail]));
    expect(detailById.get("child-line")).toBe("Read only the file src/tui/projection.ts");
    expect(detailById.get("child-header")).toBe("Inspect exports");
    expect(detailById.get("child-multi")).toBe("Read a.ts and summarize exports");
    expect(detailById.get("child-cjk")).toBe("只读 src/tui/tasks.ts");
    expect(detailById.get("child-empty")).toBeUndefined();
    expect(detailById.get("child-mid")).toBe("Inspect logs Caller agent: default_agent");

    // Streaming assistant text also wins over user prompt, then settling falls back to stripped prompt.
    transcript.handle(withOrigin(partialText("start", "replying"), CANONICAL_A));
    expect(projectFooterAgents(transcript, "en")[0]?.detail).toBe("responding");

    transcript.handle(
      withOrigin(
        toolCall({
          name: "read_file",
          arguments: JSON.stringify({ file_path: "src/tui/tasks.ts" }),
          toolCallId: "rf-1",
        }),
        CANONICAL_A,
      ),
    );
    transcript.handle(
      withOrigin(
        toolCallOutput({ toolCallId: "rf-1", output: "ok", status: "completed" }),
        CANONICAL_A,
      ),
    );
    expect(projectFooterAgents(transcript, "en")[0]?.detail).toBe(
      "Read only the file src/tui/tasks.ts",
    );

    // /tasks detail view preserves the actual prompt verbatim (sanitized, without stripping preamble).
    const taskA = collectSubagentTasks(transcript, "en").find((t) => t.sessionId === CANONICAL_A)!;
    expect(taskA.taskPrompt).toBe(inlinePrompt);
    const detailA = buildTaskDetailPickerOptions(taskA, "en");
    const taskRow = detailA.items.find((item) => item.id === "task");
    expect(taskRow?.detail).toBe(inlinePrompt);
  });
});
