// @vitest-environment jsdom
/**
 * A Trace event row (library/trace/src/web/traces/trace-event-row.tsx), as a reader opens it.
 *
 * - The row's one pill names the record's kind, and the role where a kind's role varies:
 *   `text (user)`, `text (assistant)`, `inline_data (user)`; any other kind is bare. The text's
 *   summary is its text alone.
 * - Opened, the `session_meta` row lists the Session's fields, the provider among them.
 * - Opened, a record that completed carries no status badge; one that did not names its status.
 * - A tool result a hook replaced is cut in the row's line, as the result itself is.
 * - A summary the row's context computed (a thinking-level change) replaces the record's own.
 * - A `session_update` row says what the record is and names the model it sets, under its own
 *   glyph — not the bare row an unknown record gets.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { AmspRecord } from "@prismshadow/amsp";
import { EventRow } from "@prismshadow/penguin-library-trace/web/traces/trace-event-row";
import { S } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const at = "2026-10-23T02:32:26.000Z";
const record = (
  type: "model_msg" | "event_msg" | "session_meta",
  payload: Record<string, unknown>,
): AmspRecord => ({ timestamp: at, type, payload }) as unknown as AmspRecord;

/** Renders one row per record and returns the rows, in order. */
async function rows(msgs: AmspRecord[], summary?: string): Promise<HTMLLIElement[]> {
  await mount(
    h(
      "ul",
      null,
      msgs.map((msg, i) =>
        h(EventRow, {
          key: i,
          msg,
          rowKey: `0-${i}`,
          matched: false,
          ...(summary !== undefined ? { summary } : {}),
        }),
      ),
    ),
  );
  return [...document.querySelectorAll<HTMLLIElement>("[data-trace-row]")];
}

/** The row's line, as read: the text of its toggle. */
const line = (row: HTMLLIElement): string => row.querySelector("button")?.textContent ?? "";

/** The row's type glyph, as drawn. */
const glyph = (row: HTMLLIElement): string | null =>
  row.querySelector("button svg path")?.getAttribute("d") ?? null;

describe("a Trace event row", () => {
  afterEach(() => unmountAll());

  it("names the record's kind in its pill, with the role where the kind's role varies", async () => {
    const [user, assistant, image, thinking, call] = await rows([
      record("model_msg", { type: "text", role: "user", text: "list the files" }),
      record("model_msg", { type: "text", role: "assistant", text: "Done." }),
      record("model_msg", { type: "inline_data", role: "user", mime_type: "image/png", data: "" }),
      record("model_msg", { type: "thinking", role: "assistant", thinking: "Hmm." }),
      record("model_msg", { type: "tool_call", role: "assistant", name: "exec_command" }),
    ]);

    expect(line(user!)).toContain("text (user)list the files");
    expect(line(user!)).not.toContain("user:");
    expect(line(assistant!)).toContain("text (assistant)Done.");
    expect(line(image!)).toContain("inline_data (user)");
    expect(line(thinking!)).toContain("thinkingHmm.");
    expect(line(call!)).toContain("tool_callexec_command");
  });

  it("cuts the text a hook put in a result's place, as the row of the result does", async () => {
    const [hook] = await rows([
      record("event_msg", {
        type: "hook",
        hook: "tool_result",
        name: "trim-tests",
        output: { result: "x".repeat(16_000) },
      }),
    ]);
    expect(line(hook!).length).toBeLessThan(250);
  });

  it("opened, the session_meta row lists the Session's fields", async () => {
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

    for (const value of ["s-1", "deepseek", "deepseek-v4", "1000000", "/a", "/w"]) {
      expect(meta!.textContent).toContain(value);
    }
  });

  it("opened, shows a status badge only for a record that did not complete", async () => {
    const [done, nonZero, denied] = await rows([
      record("model_msg", {
        type: "tool_call_output",
        role: "user",
        tool_call_id: "c1",
        output: "a.txt",
        status: "completed",
      }),
      // A command that exited non-zero ran: its status is the output's last note, not a failure.
      record("model_msg", {
        type: "tool_call_output",
        role: "user",
        tool_call_id: "c2",
        output: "ls: cannot access\n[exit code: 2]",
        status: "completed",
      }),
      record("model_msg", {
        type: "tool_call_output",
        role: "user",
        tool_call_id: "c3",
        output: "denied",
        status: "aborted",
      }),
    ]);
    for (const row of [done!, nonZero!, denied!]) await click(row.querySelector("button")!);

    expect(done!.textContent).not.toContain("completed");
    expect(nonZero!.textContent).toContain("[exit code: 2]");
    expect(nonZero!.textContent).not.toContain("completed");
    expect(denied!.textContent).toContain("aborted");
  });

  it("says what a session_update is and names the model it sets, unlike the bare row of an unknown record", async () => {
    const [update, unknown] = await rows([
      record("event_msg", {
        type: "session_update",
        provider: "anthropic",
        model_id: "claude-fable-5-2",
      }),
      record("event_msg", { type: "something_new", provider: "anthropic" }),
    ]);

    expect(line(update!)).toContain(
      `session_update${S.traces.sessionUpdate} · anthropic / claude-fable-5-2`,
    );
    expect(line(unknown!)).not.toContain("anthropic");
    expect(glyph(update!)).not.toBe(glyph(unknown!));
  });

  it("takes a summary its context computed in place of the record's own", async () => {
    const [begin] = await rows(
      [record("event_msg", { type: "request_begin", thinking_level: "high" })],
      "thinking_level=medium → high",
    );
    expect(line(begin!)).toContain("request_beginthinking_level=medium → high");
  });
});
