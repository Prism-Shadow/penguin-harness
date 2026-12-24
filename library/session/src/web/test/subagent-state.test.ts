/**
 * subagentState: the one state the background tray, the row in the reply and the agents panel
 * show of a subagent.
 *
 * - Given a Task of its own or of a subagent under it going on, it runs; given an approval waiting
 *   anywhere under it as well, it waits for the person.
 * - Given its Task closed while the runtime still calls it running, it waits, once that has lasted
 *   a moment; before that it still reads as running.
 * - Given its round over, it is done, failed or stopped, by what its records end on.
 * - Given its records are not on the page, the runtime and the server's listing answer.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  assistantText,
  requestEnd,
  sessionMeta,
  taskBegin,
  taskEnd,
  userText,
  withOrigin,
} from "@prismshadow/amsp";
import type { AmspRecord } from "@prismshadow/amsp";
import { createStreamModel, pushMessage } from "@prismshadow/penguin-web/internal";
import type { PendingApproval } from "@prismshadow/penguin-library-session/web/chat/use-session-stream";
import { subagentState } from "@prismshadow/penguin-library-session/web/chat/subagent-state";

const T0 = Date.parse("2026-12-24T10:00:00.000Z");

/** A child whose records are these, one second apart, and its state so long after the last. */
function childOf(...records: Array<AmspRecord | [AmspRecord, ...string[]]>) {
  const model = createStreamModel();
  const push = (record: AmspRecord, second: number, ...origin: string[]) =>
    pushMessage(
      model,
      origin.reduceRight((r, id) => withOrigin(r, id), {
        ...record,
        timestamp: new Date(T0 + second * 1000).toISOString(),
      } as AmspRecord),
      T0 + second * 1000,
    );
  records.forEach((r, i) => {
    const [record, ...below] = Array.isArray(r) ? r : [r];
    push(record, i, "child", ...below);
  });
  const lastMs = T0 + (records.length - 1) * 1000;
  return (over: { live?: boolean; pending?: string; afterMs?: number } = {}) =>
    subagentState(
      { sessionId: "child", model: model.subagents.get("child"), origin: ["child"] },
      {
        pendingApprovals: new Map(
          over.pending ? [[over.pending, {} as unknown as PendingApproval]] : [],
        ),
        subagents: {
          live: new Set(over.live === false ? [] : ["child"]),
          nowServerMs: lastMs + (over.afterMs ?? 10_000),
        },
      },
    );
}

const start = [sessionMeta(metaOf("child")), taskBegin(), userText("go")];

describe("subagentState", () => {
  it("runs while its own Task is open, and waits for the person while an approval does", () => {
    const child = childOf(...start);
    expect(child()).toBe("running");
    expect(child({ pending: "child call-1" })).toBe("waiting");
    expect(child({ pending: "child/grandchild call-1" })).toBe("waiting");
    expect(child({ pending: "another call-1" })).toBe("running");
  });

  it("waits once its Task has been closed for a moment while its round lasts", () => {
    const child = childOf(...start, assistantText("over to them"), taskEnd());
    expect(child({ afterMs: 200 })).toBe("running");
    expect(child({ afterMs: 5_000 })).toBe("queued");
    expect(child({ live: false })).toBe("done");
  });

  it("is at work while only a subagent under it works", () => {
    const child = childOf(
      ...start,
      [sessionMeta(metaOf("grandchild")), "grandchild"],
      [taskBegin(), "grandchild"],
      [userText("part"), "grandchild"],
      taskEnd(),
    );
    expect(child()).toBe("running");
  });

  it("ends as stopped after an abort, and as failed after a request nothing retried", () => {
    expect(childOf(...start, abortEvent("user_abort"), taskEnd())({ live: false })).toBe("stopped");
    const failed = requestEnd("fatal", { errorMessage: "invalid key" });
    expect(childOf(...start, failed, taskEnd())({ live: false })).toBe("failed");
  });

  it("goes by the runtime and the listing for a child whose records are not here", () => {
    const at = (live: string[], listed: [string, boolean][]) =>
      subagentState(
        { sessionId: "child", model: null, origin: ["child"] },
        {
          pendingApprovals: new Map(),
          subagents: { live: new Set(live), listed: new Map(listed), nowServerMs: T0 },
        },
      );
    expect(at(["child"], [])).toBe("running");
    expect(at([], [["child", true]])).toBe("running");
    expect(at([], [["child", false]])).toBe("done");
  });
});

function metaOf(session_id: string) {
  return {
    session_id,
    model_id: "m",
    provider: "custom",
    model_context_window: 200000,
    system_prompt: "",
    agent_state: "/a",
    workspace: "/w",
    source: "subagent" as const,
  };
}
