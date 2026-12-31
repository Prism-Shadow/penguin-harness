import { describe, expect, it } from "vitest";
import {
  exchanges,
  newConversation,
  readConversation,
  turnsFor,
} from "../workbenches/slides/ui/conversation.js";
import type { TalkMessage } from "../workbenches/slides/ui/types.js";

describe("Slides conversation from SessionReader records", () => {
  it("keeps each step beneath its user, with the complete thought, arguments, output and answer once", () => {
    const model = newConversation();
    const emit = (payload: object, origin?: string[]) =>
      readConversation(model, { payload, ...(origin && { origin }) });
    emit({ type: "task_begin" });
    emit({
      type: "text",
      role: "user",
      text: "Deck file: /internal\nTheir request: Add a slide\nUse the bento-slides skill. Edit the file.",
    });
    emit({ type: "task_begin" }, ["helper"]);
    emit({ type: "partial_thinking", event_type: "start", role: "assistant", thinking: "" });
    emit({ type: "partial_thinking", event_type: "delta", role: "assistant", thinking: "Read" });
    emit({ type: "thinking", role: "assistant", thinking: "Read the deck." });
    emit({ type: "tool_call", tool_call_id: "t", name: "read_file", arguments: '{"path":"deck"}' });
    emit({ type: "tool_call_output", tool_call_id: "t", output: "before" });
    emit({ type: "tool_call", tool_call_id: "t", name: "write_file", arguments: "new slide" });
    emit({ type: "tool_call_output", tool_call_id: "t", output: "saved" });
    emit({ type: "text", role: "assistant", text: "Added one slide." });
    emit({ type: "task_end" });
    expect(model.turns).toHaveLength(1);
    const turn = turnsFor([{ role: "user", text: "Add a slide" }], model).get(0)!;
    expect(turn.status).toBe("completed");
    expect(turn.parts.map((p) => p.kind)).toEqual(["thinking", "tool", "tool", "text"]);
    expect(turn.parts[0]).toMatchObject({ text: "Read the deck." });
    expect(turn.parts[1]).toMatchObject({ output: "before" });
    expect(turn.parts[2]).toMatchObject({ output: "saved" });
  });
  it("distinguishes a failed, interrupted and retried request; an older identical turn cannot take a queued prompt", () => {
    const model = newConversation();
    const emit = (payload: object, timestamp?: string) =>
      readConversation(model, { payload, ...(timestamp && { timestamp }) });
    emit({ type: "task_begin" }, "2026-01-01T01:00:02Z");
    emit({ type: "text", role: "user", text: "Repeat" });
    emit({ type: "request_end", status: "failed", error_message: "could not read" });
    emit({ type: "task_end" });
    const msgs: TalkMessage[] = [
      { role: "user", text: "Repeat", at: "2026-01-01T01:00:01Z" },
      { role: "user", text: "Repeat", at: "2026-01-01T01:01:01Z" },
    ];
    const linked = turnsFor(msgs, model);
    expect(linked.get(0)?.error).toBe("could not read");
    expect(linked.has(1)).toBe(false);
    emit({ type: "task_begin" }, "2026-01-01T01:01:02Z");
    emit({ type: "text", role: "user", text: "Repeat" });
    emit({ type: "abort", reason: "Stopped" });
    emit({ type: "task_end" });
    expect(turnsFor(msgs, model).get(1)?.status).toBe("interrupted");
  });
});

/**
 * What the chat panel draws: a request keeps its place while the Agent works on it and after the
 * page has read the messages anew; the next one waits; the Agent's questions belong to the first.
 * An answer the Session has already told is not told twice, and a failure says why.
 */
describe("the conversation as the panel draws it", () => {
  const started = () => {
    const model = newConversation();
    const emit = (payload: object) =>
      readConversation(model, { payload, timestamp: "10:00:00.100" });
    emit({ type: "task_begin" });
    emit({ type: "text", role: "user", text: "Check the page" });
    emit({ type: "tool_call", tool_call_id: "file", name: "read_file", arguments: "{}" });
    return { model, emit };
  };
  const first: TalkMessage = { role: "user", text: "Check the page", at: "10:00:00.010" };

  it("keeps a request's key across the refresh, and lets the next one wait", () => {
    const { model } = started();
    const next: TalkMessage = { role: "user", text: "Check the next page", at: "10:00:00.150" };
    const [one, two] = exchanges([first, next], model, true);
    expect(one).toMatchObject({ status: "running", current: true });
    expect(two).toMatchObject({ status: "queued", current: false, parts: [] });
    const saved = exchanges([{ ...first, at: "10:00:00.060" }, next], model, true);
    expect(saved[0]!.key).toBe(one!.key);
  });

  it("tells the answer once, from the Session or from the kept messages", () => {
    const { model, emit } = started();
    const answer: TalkMessage = { role: "assistant", text: "The totals match." };
    emit({ type: "text", role: "assistant", text: "The totals match." });
    emit({ type: "task_end" });
    const [told] = exchanges([first, answer], model, false);
    expect(told!.status).toBe("completed");
    expect(told!.parts.map((part) => part.kind)).toEqual(["tool", "text"]);
    const [kept] = exchanges([first, answer], newConversation(), false);
    expect(kept!.parts).toEqual([{ kind: "text", text: "The totals match.", partial: false }]);
  });

  it("tells a failure's reason and a stop apart", () => {
    const { model, emit } = started();
    emit({ type: "request_end", status: "failed", error_message: "Disconnected" });
    emit({ type: "task_end" });
    expect(exchanges([first], model, false)[0]).toMatchObject({
      status: "failed",
      error: "Disconnected",
    });
    const stopped = started();
    stopped.emit({ type: "abort", reason: "Stopped" });
    stopped.emit({ type: "task_end" });
    expect(exchanges([first], stopped.model, false)[0]!.status).toBe("stopped");
    const aborted: TalkMessage = { role: "error", text: "Task aborted" };
    expect(exchanges([first, aborted], stopped.model, false)[0]!.status).toBe("stopped");
    const refused: TalkMessage = { role: "error", text: "No model" };
    expect(exchanges([first, refused], newConversation(), false)[0]).toMatchObject({
      status: "failed",
      error: "No model",
    });
  });
});
