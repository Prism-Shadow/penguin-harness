/**
 * backgroundWork: which of a conversation's subagents the composer's background tray shows, and
 * how each one stands.
 *
 * - A subagent the runtime calls running and lists with a handle shows under the description its
 *   call gave it; one still inside its call's window (no handle) does not.
 * - Given a call without a description, the row has none: the prompt never stands in for it.
 * - It is at the last step it finished asking for, and its time is the time it was at work: a wait
 *   in between adds nothing.
 * - Given its Task closed while its round lasts, it waits and its time stands still; given its own
 *   subagent works meanwhile, it is still at work, and that subagent gets no row of its own.
 * - No row, and not the subagents taken together, read more than the conversation's own time.
 * - Given others still run, one that ended keeps its row with how it ended and how long it took,
 *   unless it was over before the oldest of them began; given none runs, nothing shows.
 * - Given its records are not on the page, a running one shows all the same.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  requestEnd,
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
import { createStreamModel, pushMessage, sessionWork } from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";
import type { SubagentRuntimeInfo } from "@prismshadow/penguin-server/api";
import { backgroundWork } from "@prismshadow/penguin-library-session/web/chat/background-work/background-work";
import { workTime } from "@prismshadow/penguin-library-session/web/chat/work-time";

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
const show = (model: StreamModel, list: SubagentRuntimeInfo[], second = 70) =>
  backgroundWork(
    model,
    list,
    {
      pendingApprovals: new Map(),
      subagents: {
        live: new Set(list.filter((s) => s.running).map((s) => s.sessionId)),
        nowServerMs: T0 + second * 1000,
      },
    },
    T0 + second * 1000,
  );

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

  it("is at its last complete call, and counts the time it worked without the wait between", () => {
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
    // At work from 5 to 8 (its last record of that Task) and again from 60: 13 s by second 70.
    expect(row).toMatchObject({ state: "running", sinceMs: T0 + 57_000 });
    expect(sessionWork(c.model, T0 + 70_000).totalMs).toBeGreaterThanOrEqual(13_000);
    expect(row!.step?.name).toBe("exec_command");
  });

  it("keeps the time a stopped one had, though its last request ended long before", () => {
    const c = conversation();
    c.spawn("one", { description: "d", prompt: "p" }, 5);
    c.spawn("two", { description: "d", prompt: "p" }, 5);
    c.push(requestEnd("completed"), 6, "one");
    c.push(abortEvent("user_abort"), 45, "one");
    c.push(taskEnd(), 45, "one");
    const rows = show(c.model, [idle("one"), runs("two")]);
    expect(rows[0]).toMatchObject({ state: "stopped", durationMs: 40_000 });
  });

  it("waits while its round lasts with no Task open, unless its own subagent works meanwhile", () => {
    const c = conversation();
    c.spawn("one", { description: "d", prompt: "p" }, 5);
    c.spawn("inner", { description: "i", prompt: "p" }, 6, "one");
    c.push(taskEnd(), 10, "one");
    const working = show(c.model, [runs("one"), runs("inner")]);
    expect(working.map((r) => [r.sessionId, r.state])).toEqual([["one", "running"]]);
    c.push(assistantText("done"), 40, "one", "inner");
    c.push(taskEnd(), 40, "one", "inner");
    const waiting = { sessionId: "one", state: "queued", pausedMs: 35_000 };
    expect(show(c.model, [runs("one"), idle("inner")], 60)).toMatchObject([waiting]);
    expect(show(c.model, [runs("one"), idle("inner")], 600)).toMatchObject([waiting]);
  });

  it("reads no more than the conversation's own time, alone or together", () => {
    const c = conversation();
    c.spawn("one", { description: "one", prompt: "p" }, 5);
    c.spawn("two", { description: "two", prompt: "p" }, 10);
    c.push(assistantText("over to the other"), 30, "one");
    c.push(taskEnd(), 30, "one");
    const now = T0 + 100_000;
    const rows = show(c.model, [runs("one"), runs("two")], 100);
    const timeOf = (row: { sinceMs?: number; pausedMs?: number }) =>
      row.pausedMs ?? now - row.sinceMs!;
    expect(rows.map(timeOf)).toEqual([25_000, 90_000]);
    const together = timeOf(
      workTime(
        c.model,
        rows.map((row) => row.model!),
        now,
      ),
    );
    expect(together).toBe(95_000);
    expect(sessionWork(c.model, now).totalMs).toBeGreaterThanOrEqual(together);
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
