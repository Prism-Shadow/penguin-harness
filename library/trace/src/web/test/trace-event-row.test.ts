// @vitest-environment jsdom
/**
 * One step of a Trace round (library/trace/src/web/traces/trace-event-row.tsx), as a reader opens it.
 *
 * - The line says what happened in words; the name the file gives the record is not on it, and is
 *   in the opened step.
 * - A call's line says the tool in the words the conversation uses (its own name with the switch
 *   off), what it acted on, and how long it ran; opened, it holds its arguments, the decision and
 *   the output.
 * - A step that failed, was stopped or refused, waits or still runs says so on its closed line
 *   with a shape of its own and a word, and opened with the recorded status; one that completed
 *   carries neither. What has no end is running only while the conversation runs.
 * - Opened, a call says what was decided on it, when, and how long that took.
 * - Every record of a file, whatever its type, is in some opened row as it was written.
 * - A request's line says its tokens, and the thinking level only where it changes, by its name.
 * - A record this app does not know keeps its own name: there is no other word for it.
 * - Icons wear the timeline's colours: thinking, a call and a reply each their own.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { AmspRecord } from "@prismshadow/amsp";
import { EventRow } from "@prismshadow/penguin-library-trace/web/traces/trace-event-row";
import { traceSteps } from "@prismshadow/penguin-library-trace/web/traces/trace-steps";
import type { LevelChange } from "@prismshadow/penguin-library-trace/web/traces/trace-levels";
import { S, formatTime } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const at = "2026-10-23T02:32:26.000Z";
const record = (
  type: "model_msg" | "event_msg" | "session_meta",
  payload: Record<string, unknown>,
): AmspRecord => ({ timestamp: at, type, payload }) as unknown as AmspRecord;

/** Renders the steps these records make and returns their rows, in order. */
async function rows(
  msgs: AmspRecord[],
  {
    levelChange,
    toolAliases = true,
    live = false,
  }: { levelChange?: LevelChange; toolAliases?: boolean; live?: boolean } = {},
): Promise<HTMLElement[]> {
  await mount(
    h(
      "div",
      null,
      traceSteps(msgs).map((step, i) =>
        h(EventRow, {
          key: i,
          step,
          rowKey: `0-${i}`,
          matched: false,
          toolAliases,
          live,
          ...(levelChange !== undefined ? { levelChange } : {}),
        }),
      ),
    ),
  );
  return [...document.querySelectorAll<HTMLElement>("[data-trace-row]")];
}

/** The row's line, as read: the text of its toggle. */
const line = (row: HTMLElement): string => row.querySelector("button")?.textContent ?? "";
const ink = (row: HTMLElement): string | undefined =>
  /text-kind-\d/.exec(row.querySelector('[data-slot="trace-icon"]')?.className ?? "")?.[0];

const CALL = [
  record("model_msg", {
    type: "tool_call",
    role: "assistant",
    name: "exec_command",
    arguments: '{"cmd":"ls data"}',
    tool_call_id: "c1",
  }),
  record("event_msg", { type: "approval_decision", decision: "allow", tool_call_id: "c1" }),
];
const output = (status: string, more: object = {}): AmspRecord =>
  ({
    ...record("model_msg", {
      type: "tool_call_output",
      role: "user",
      tool_call_id: "c1",
      output: "tides.csv",
      status,
      ...more,
    }),
    timestamp: "2026-10-23T02:32:28.500Z",
  }) as AmspRecord;

describe("a step of a Trace round", () => {
  afterEach(() => unmountAll());

  it("says what happened in words, and the record's own name only once opened", async () => {
    const [user, reply, image, thinking] = await rows([
      record("model_msg", { type: "text", role: "user", text: "list the files" }),
      record("model_msg", { type: "text", role: "assistant", text: "Done." }),
      record("model_msg", { type: "inline_data", role: "user", mime_type: "image/png", data: "" }),
      record("model_msg", { type: "thinking", role: "assistant", thinking: "Hmm." }),
    ]);

    expect(line(user!)).toContain(`${S.traces.steps.userMessage}list the files`);
    expect(line(reply!)).toContain(`${S.traces.kindModelReply}Done.`);
    expect(line(image!)).toContain(S.traces.steps.image);
    expect(line(image!)).not.toContain("inline_data");
    expect(line(thinking!)).toContain(`${S.traces.kindThinking}Hmm.`);
    expect([user, reply, thinking].map((r) => ink(r!))).toEqual([
      undefined,
      "text-kind-6",
      "text-kind-4",
    ]);

    await click(image!.querySelector("button")!);
    expect(image!.textContent).toContain("inline_data");
  });

  it("holds a call, the decision on it and its output in one row", async () => {
    const drawn = await rows([...CALL, output("completed")]);
    expect(drawn).toHaveLength(1);
    const row = drawn[0]!;
    expect(line(row)).toContain(`${S.chat.toolAliases["exec_command"]}ls data`);
    expect(line(row)).toContain("2.5s");
    expect(ink(row)).toBe("text-kind-1");

    await click(row.querySelector("button")!);
    for (const text of ["exec_command", "c1", S.chat.approved, '{"cmd":"ls data"}', "tides.csv"]) {
      expect(row.textContent).toContain(text);
    }
    expect(row.textContent).toContain("tool_call, approval_decision, tool_call_output");
    expect(row.textContent).not.toContain("completed");
  });

  it("calls a tool by its own name with the switch off", async () => {
    const [row] = await rows(CALL, { toolAliases: false });
    expect(line(row!)).toContain("exec_commandls data");
  });

  it("shows on the closed line, by a shape and a word, that a step did not simply complete", async () => {
    const decided = (decision: string): AmspRecord =>
      record("event_msg", { type: "approval_decision", decision, tool_call_id: "c1" });
    const cases: [AmspRecord[], boolean, string, string][] = [
      [[...CALL, output("timeout")], false, "error", S.chat.workStepsFailed],
      [[...CALL, output("aborted")], false, "stopped", S.chat.workStopped],
      [[CALL[0]!, decided("deny"), output("aborted")], false, "warning", S.chat.denied],
      [[CALL[0]!, decided("forbidden"), output("aborted")], false, "warning", S.chat.deniedByRule],
      [[CALL[0]!], true, "pending", S.chat.approvalWaiting],
      [CALL, true, "running", S.chat.workRunning],
      [CALL, false, "idle", S.traces.steps.noEnd],
    ];
    for (const [records, live, shape, word] of cases) {
      const [row] = await rows(records, { live });
      const status = row!.querySelector('button [data-slot="status"]');
      expect(status?.textContent).toBe(word);
      expect(status?.querySelector("svg")?.getAttribute("data-status")).toBe(shape);
      await unmountAll();
    }
    // Its title says it already.
    const [abort] = await rows([record("event_msg", { type: "abort", error_code: "user_abort" })]);
    expect(abort!.textContent!.split(S.chat.workStopped)).toHaveLength(2);
    await unmountAll();
    const [done] = await rows([...CALL, output("completed")], { live: true });
    expect(done!.querySelector('[data-slot="status"]')).toBeNull();
  });

  it("gives a refused call no run time, and a failed request its reason on the line", async () => {
    const [refused] = await rows([
      CALL[0]!,
      record("event_msg", { type: "approval_decision", decision: "deny", tool_call_id: "c1" }),
      output("aborted"),
    ]);
    expect(refused!.textContent).not.toContain("0ms");
    await unmountAll();
    const [request] = await rows([
      record("event_msg", { type: "request_begin" }),
      record("event_msg", {
        type: "request_end",
        status: "failed",
        error_message: "socket hang up",
      }),
    ]);
    expect(request!.textContent).toContain("socket hang up");
  });

  it("opened, says what was decided on a call, when, and how long that took", async () => {
    const allowed = { ...CALL[1]!, timestamp: "2026-10-23T02:32:30.000Z" } as AmspRecord;
    const [row] = await rows([CALL[0]!, allowed, output("completed")]);
    await click(row!.querySelector("button")!);
    expect(row!.textContent).toContain(
      `${S.chat.approved} · ${formatTime(allowed.timestamp)} · ${S.traces.steps.waited("4s")}`,
    );
  });

  it("holds every record of a file, as it was written, in some row", async () => {
    const usage = { cache_read: 1, cache_write: 2, output: 3, total: 6 };
    const file = [
      record("session_meta", { session_id: "s-1", system_prompt: "Be brief." }),
      record("event_msg", { type: "task_begin" }),
      record("model_msg", { type: "text", role: "user", text: "hello" }),
      record("event_msg", { type: "tool_list_ready", tools: [{ name: "read_file" }] }),
      record("event_msg", { type: "mcp_connect_begin", servers: ["harbour"] }),
      record("event_msg", { type: "mcp_connect_end", status: "completed", results: [] }),
      record("event_msg", { type: "request_begin", thinking_level: "high" }),
      record("model_msg", { type: "thinking", role: "assistant", thinking: "Hmm." }),
      ...CALL,
      record("event_msg", { type: "token_usage", request: usage, session: usage }),
      record("event_msg", { type: "request_end", status: "retryable", error_message: "hung up" }),
      output("completed", { images: ["data:image/png;base64,"] }),
      record("event_msg", { type: "compaction_begin", mode: "summarize", reason: "manual" }),
      record("event_msg", { type: "compaction_end", mode: "summarize", status: "completed" }),
      record("event_msg", { type: "hook", name: "after-task", output: { files: 2 } }),
      record("event_msg", { type: "subagent", session_id: "child-1" }),
      record("event_msg", { type: "session_update", provider: "p", model_id: "m" }),
      record("event_msg", { type: "abort", error_code: "user_abort", error_message: "stopped" }),
      record("event_msg", { type: "something_new", value: 7 }),
      record("model_msg", { type: "tool_call_output", tool_call_id: "earlier", output: "late" }),
      record("event_msg", { type: "task_end" }),
    ];
    const seen: string[] = [];
    for (const row of await rows(file)) {
      await click(row.querySelector("button")!);
      const raw = [...row.querySelectorAll("button")].find((b) =>
        b.textContent?.includes(S.traces.steps.asRecorded),
      );
      await click(raw!);
      for (const code of row.querySelectorAll("pre")) {
        if (code.textContent?.includes('"timestamp"')) {
          seen.push(JSON.stringify(JSON.parse(code.textContent)));
        }
      }
    }
    expect(seen.sort()).toEqual(file.map((r) => JSON.stringify(r)).sort());
  });

  it("opened, the first record lists the conversation's fields", async () => {
    const [meta] = await rows([
      record("session_meta", {
        session_id: "s-1",
        source: "user",
        provider: "deepseek",
        model_id: "deepseek-v4",
        model_context_window: 1_000_000,
        agent_state: "/a",
        workspace: "/w",
        system_prompt: "",
      }),
    ]);
    await click(meta!.querySelector("button")!);

    for (const value of ["s-1", "deepseek", "deepseek-v4", "1000000", "/a", "/w", "session_meta"]) {
      expect(meta!.textContent).toContain(value);
    }
  });

  it("names the model a settings change sets, and keeps the name of a record it does not know", async () => {
    const [update, unknown] = await rows([
      record("event_msg", {
        type: "session_update",
        provider: "anthropic",
        model_id: "claude-fable-5-2",
      }),
      record("event_msg", { type: "something_new", provider: "anthropic" }),
    ]);

    expect(line(update!)).toContain(`${S.traces.sessionUpdate}anthropic / claude-fable-5-2`);
    expect(line(unknown!)).toContain("something_new");
    await click(unknown!.querySelector("button")!);
    expect(unknown!.textContent).toContain("anthropic");
  });

  it("a request's line says its tokens, and the thinking level where it changes", async () => {
    const request = [
      record("event_msg", { type: "request_begin", thinking_level: "high" }),
      record("event_msg", {
        type: "token_usage",
        request: { cache_read: 30_000, cache_write: 2_000, output: 1_234, total: 33_234 },
        session: { cache_read: 30_000, cache_write: 2_000, output: 1_234, total: 33_234 },
      }),
      record("event_msg", { type: "request_end", status: "completed" }),
    ];
    const [plain] = await rows(request);
    expect(line(plain!)).toContain(`${S.traces.steps.input} 32k`);
    expect(line(plain!)).not.toContain(S.chat.thinkingLevel);
    await unmountAll();

    const [changed] = await rows(request, { levelChange: { from: "medium", to: "high" } });
    const names = S.chat.thinkingLevelNames;
    expect(line(changed!)).toContain(
      `${S.chat.thinkingLevel} ${names["medium"]} → ${names["high"]}`,
    );
  });
});
