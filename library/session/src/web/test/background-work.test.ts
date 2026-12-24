/**
 * backgroundWork: which of a conversation's subagents the composer's background tray shows, and
 * how each one stands.
 *
 * - A subagent the runtime calls running and lists with a handle shows under the description its
 *   call gave it; one still inside its call's window (no handle) does not.
 * - Given a call without a description, the row has none: the prompt never stands in for it.
 * - It is at the last step it finished asking for, and its time counts from the message that sent
 *   it to work, not from a notice it answered later.
 * - Given its Task closed while its round lasts, it waits; given its own subagent works meanwhile,
 *   it is still at work, and that subagent gets no row of its own.
 * - Given others still run, one that ended keeps its row with how it ended and how long it took,
 *   unless it was over before the oldest of them began; given none runs, nothing shows.
 * - Given its records are not on the page, a running one shows all the same.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  sessionMeta,
  taskBegin,
  taskEnd,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/amsp";
import type { AmspRecord } from "@prismshadow/amsp";
import { buildBackgroundTaskDoneMessage } from "@prismshadow/amsp/markers";
import { createStreamModel, pushMessage } from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";
import type { SubagentRuntimeInfo } from "@prismshadow/penguin-server/api";
import { backgroundWork } from "@prismshadow/penguin-library-session/web/chat/background-work/background-work";

const T0 = Date.parse("2026-12-23T10:00:00.000Z");
const at = <M extends AmspRecord>(record: M, second: number): M => ({
  ...record,
  timestamp: new Date(T0 + second * 1000).toISOString(),
});

/** A conversation whose own clock agrees with the server's. */
function conversation() {
  const model = createStreamModel();
  const push = (record: AmspRecord, second: number, ...origin: string[]) => {
    const placed = origin.reduceRight((r, id) => withOrigin(r, id), at(record, second));
    pushMessage(model, placed, T0 + second * 1000);
  };
  push(userText("go"), 0);
  /** One Task of a child, from the message that opens it. */
  const task = (second: number, prompt: string, ...origin: string[]) => {
    push(taskBegin(), second, ...origin);
    push(userText(prompt), second, ...origin);
  };
  const spawn = (id: string, args: object, second: number, ...parents: string[]) => {
    const call = `call-${id}`;
    push(
      toolCall({ name: "run_subagent", arguments: JSON.stringify(args), toolCallId: call }),
      second,
      ...parents,
    );
    push(approvalDecision("allow", call), second, ...parents);
    push(
      sessionMeta({
        session_id: id,
        model_id: "m",
        provider: "custom",
        model_context_window: 200000,
        system_prompt: "",
        agent_state: "/a",
        workspace: "/w",
        source: "subagent",
      }),
      second,
      ...parents,
      id,
    );
    push(
      toolCallOutput({ output: "started", toolCallId: call, status: "completed" }),
      second,
      ...parents,
    );
    task(second, "read the brief at /tmp/secret", ...parents, id);
  };
  return { model, push, spawn, task };
}

const runs = (sessionId: string): SubagentRuntimeInfo => ({
  sessionId,
  subagentId: `subagent-${sessionId}`,
  running: true,
});
const idle = (sessionId: string) => ({ ...runs(sessionId), running: false });
const show = (model: StreamModel, list: SubagentRuntimeInfo[]) => backgroundWork(model, list);

describe("backgroundWork", () => {
  it("shows a background subagent under its description, and none its call still waits for", () => {
    const c = conversation();
    c.spawn("one", { description: "Count the files", prompt: "p" }, 5);
    expect(show(c.model, [runs("one")])).toMatchObject([
      { sessionId: "one", description: "Count the files", state: "running", origin: ["one"] },
    ]);
    expect(show(c.model, [{ ...runs("one"), subagentId: null }])).toEqual([]);
  });

  it("never offers the prompt of a call without a description", () => {
    const c = conversation();
    c.spawn("one", { prompt: "the new answer is B" }, 5);
    const [row] = show(c.model, [runs("one")]);
    expect(row!.description).toBeNull();
    expect(JSON.stringify(row)).not.toContain("the new answer");
  });

  it("is at its last complete call, counting from the message that sent it to work", () => {
    const c = conversation();
    c.spawn("one", { description: "d", prompt: "p" }, 5);
    c.push(
      toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "a" }),
      8,
      "one",
    );
    c.push(taskEnd(), 9, "one");
    const notice = buildBackgroundTaskDoneMessage(
      { kind: "command", id: "p1", status: "completed", detail: "" },
      "over",
    );
    c.task(60, notice, "one");
    const [row] = show(c.model, [runs("one")]);
    expect(row).toMatchObject({ state: "running", sinceMs: T0 + 5000 });
    expect(row!.step?.name).toBe("exec_command");
  });

  it("waits while its round lasts with no Task open, unless its own subagent works meanwhile", () => {
    const c = conversation();
    c.spawn("one", { description: "d", prompt: "p" }, 5);
    c.spawn("inner", { description: "i", prompt: "p" }, 6, "one");
    c.push(taskEnd(), 10, "one");
    expect(show(c.model, [runs("one"), idle("inner")])).toMatchObject([
      { sessionId: "one", state: "queued", idleSinceMs: T0 + 10_000 },
    ]);
    const working = show(c.model, [runs("one"), runs("inner")]);
    expect(working.map((r) => [r.sessionId, r.state])).toEqual([["one", "running"]]);
  });

  it("keeps the ones that ended beside those still at work, each with how it ended", () => {
    const c = conversation();
    c.spawn("early", { description: "early", prompt: "p" }, 1);
    c.push(taskEnd(), 2, "early");
    c.spawn("long", { description: "long", prompt: "p" }, 5);
    c.spawn("done", { description: "done", prompt: "p" }, 6);
    c.push(assistantText("ready"), 9, "done");
    c.push(taskEnd(), 9, "done");
    c.spawn("cut", { description: "cut", prompt: "p" }, 7);
    c.push(abortEvent("user_abort"), 10, "cut");
    c.push(taskEnd(), 10, "cut");
    const all = [idle("early"), runs("long"), idle("done"), idle("cut")];
    expect(show(c.model, all).map((r) => [r.sessionId, r.state, r.durationMs])).toEqual([
      ["long", "running", undefined],
      ["done", "done", 3000],
      ["cut", "stopped", 3000],
    ]);
    c.push(taskEnd(), 20, "long");
    expect(show(c.model, [idle("early"), idle("long"), idle("done"), idle("cut")])).toEqual([]);
  });

  it("shows a running one whose records are not on the page", () => {
    const c = conversation();
    expect(show(c.model, [runs("older")])).toMatchObject([
      { sessionId: "older", state: "running", description: null, step: null },
    ]);
  });
});
