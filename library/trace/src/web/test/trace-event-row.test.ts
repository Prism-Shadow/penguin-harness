// @vitest-environment jsdom
/**
 * One step of a Trace round (library/trace/src/web/traces/trace-event-row.tsx), as a reader opens it.
 *
 * - The line says what happened in words; the name the file gives the record is not on it, and is
 *   in the opened step.
 * - A call's line says the tool in the words the conversation uses (its own name with the switch
 *   off), what it acted on, and how long it ran; opened, it holds its arguments, the decision and
 *   the output.
 * - A step that did not complete says so in words on its line, and opened with the recorded
 *   status; one that completed carries no such word.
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
import { S } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const at = "2026-10-23T02:32:26.000Z";
const record = (
  type: "model_msg" | "event_msg" | "session_meta",
  payload: Record<string, unknown>,
): AmspRecord => ({ timestamp: at, type, payload }) as unknown as AmspRecord;

/** Renders the steps these records make and returns their rows, in order. */
async function rows(
  msgs: AmspRecord[],
  { levelChange, toolAliases = true }: { levelChange?: LevelChange; toolAliases?: boolean } = {},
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

  it("says on the line that a step was stopped, failed or refused", async () => {
    for (const [records, word] of [
      [[...CALL, output("aborted")], S.chat.workStopped],
      [[...CALL, output("timeout")], S.chat.workStepsFailed],
      [
        [
          CALL[0]!,
          record("event_msg", { type: "approval_decision", decision: "deny", tool_call_id: "c1" }),
          output("aborted"),
        ],
        S.chat.denied,
      ],
    ] as const) {
      const [row] = await rows([...records]);
      expect(line(row!)).toContain(word);
      await unmountAll();
    }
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
