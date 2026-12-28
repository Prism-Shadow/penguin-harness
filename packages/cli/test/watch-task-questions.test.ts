/**
 * watchTask: what becomes of the open approval questions when the watch ends.
 *
 * - Given a question of the run and one of its subagent, when the run ends, then the run's closes,
 *   and the subagent's stays until it is answered, since the subagent outlives the run.
 * - Given the same, when the watch leaves before the run ends (its deadline passed, or its stream
 *   closed or was lost for good), then both close: the server still holds them for whoever comes.
 */
import { describe, expect, it } from "vitest";
import { toolCall, withOrigin } from "@prismshadow/amsp/records";
import type { ApprovalDecision } from "@prismshadow/amsp/records";
import { getMessages } from "@prismshadow/penguin-server/cli";
import type { ServerClient, SseFrame } from "@prismshadow/penguin-server/cli";
import { watchTask } from "../src/server-task.js";
import type { SessionStream } from "../src/server-task.js";

const event = (data: object): SseFrame => ({ event: "server_event", data: JSON.stringify(data) });
const asks = (id: string, child?: string): SseFrame => {
  const call = toolCall({ name: "exec_command", arguments: "{}", toolCallId: id });
  return event({ type: "approval_request", toolCall: child ? withOrigin(call, child) : call });
};
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

/** A watch over a stream that carries a question of the run, one of its subagent, then `end`. */
function watching(end: () => Promise<SseFrame | null>, deadlineMs?: number) {
  const frames = [asks("own"), asks("childs", "child")];
  const stream = { next: async () => frames.shift() ?? end() };
  const asked = new Map<string, (decision: ApprovalDecision) => void>();
  const closed: string[] = [];
  const answered: string[] = [];
  const client = {
    request: async (_method: string, path: string) => void answered.push(path.split("/").at(-1)!),
  };
  const watch = watchTask(stream as unknown as SessionStream, {
    client: client as unknown as ServerClient,
    sessionId: "s",
    t: getMessages("en"),
    ...(deadlineMs !== undefined ? { deadlineMs } : {}),
    approvalPrompt: (tc, withdrawn) =>
      new Promise((resolve) => {
        const id = tc.payload.tool_call_id;
        asked.set(id, resolve);
        withdrawn.addEventListener("abort", () => {
          closed.push(id);
          resolve("deny");
        });
      }),
  });
  return { watch, asked, closed, answered };
}

describe("the open questions of a watch", () => {
  it("the run's closes when the run ends, and its subagent's waits for its answer", async () => {
    const { watch, asked, closed, answered } = watching(async () => {
      await settle();
      return event({ type: "task_state", state: "idle" });
    });
    await expect.poll(() => [...asked.keys()]).toEqual(["own", "childs"]);
    asked.get("childs")!("allow");
    await watch;
    expect([closed, answered]).toEqual([["own"], ["childs"]]);
  });

  it.each([
    ["its deadline passes", () => new Promise<never>(() => {}), 50],
    ["its stream closes", async () => (await settle(), null), undefined],
  ])("all close when %s before the run ends", async (_why, end, inMs) => {
    const { watch, asked, closed, answered } = watching(
      end,
      inMs === undefined ? undefined : Date.now() + inMs,
    );
    await watch;
    // The subagent's was waiting behind it, and is never put to anyone.
    expect([[...asked.keys()], closed, answered]).toEqual([["own"], ["own"], []]);
  });

  it("all close when the stream is lost for good, which the caller hears", async () => {
    const { watch, asked, closed, answered } = watching(async () => {
      await settle();
      throw new Error("connection lost");
    });
    await expect(watch).rejects.toThrow("connection lost");
    await settle();
    expect([[...asked.keys()], closed, answered]).toEqual([["own"], ["own"], []]);
  });
});
