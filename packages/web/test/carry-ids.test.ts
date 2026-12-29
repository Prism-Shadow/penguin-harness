/**
 * lib/amsp/carry-ids.ts — a transcript read again keeps the ids of what it shares with the one on
 * screen.
 *
 * - Given a Task the old transcript lacked, everything around it keeps its id, and the Task's items
 *   get ids in between: all different, all rising.
 * - Given a thinking block, which bears no time of its own, it keeps its id by where it stands.
 * - Given a subagent, its transcript keeps its ids too.
 * - Given a missing part in the newest Task, the model goes on in it: its footer holds that Task's
 *   reply alone, and what follows gets ids of its own.
 * - Given a message that took the place of its queued row, it still makes no entrance.
 * - Given a transcript that shares nothing with the old one, its ids stay as they were made.
 */
import { describe, expect, it } from "vitest";
import {
  assistantText,
  thinkingMessage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
  type AmspRecord,
} from "@prismshadow/amsp";
import { carryIds } from "../src/lib/amsp/carry-ids";
import {
  createStreamModel,
  notifyTaskIdle,
  pushMessage,
  pushMessages,
  type StreamModel,
} from "../src/lib/amsp/stream-model";

let minute = 0;
const next = <M extends AmspRecord>(msg: M): M => ({
  ...msg,
  timestamp: `2026-07-04T00:${String(minute++).padStart(2, "0")}:00.000Z`,
});
const task = (name: string): AmspRecord[] => [
  next(userText(`question ${name}`)),
  next(thinkingMessage(`thought ${name}`)),
  next(assistantText(`answer ${name}`)),
];
const read = (records: readonly AmspRecord[]): StreamModel => {
  const model = createStreamModel();
  pushMessages(model, [...records], 0, null);
  return model;
};
const idsOf = (model: StreamModel) => model.items.map((item) => item.id);
const rises = (ids: readonly number[]) => ids.every((id, i) => i === 0 || id > ids[i - 1]!);

describe("carryIds", () => {
  it("leaves every known item its id and numbers a Task that came in between", () => {
    const [a, b, c] = [task("a"), task("b"), task("c")];
    const shown = read([...a, ...c]);
    const fresh = read([...a, ...b, ...c]);
    const come = fresh.items.length - shown.items.length;
    const known = [...idsOf(shown)];
    carryIds(shown, fresh, fresh);
    const now = idsOf(fresh);
    expect(rises(now)).toBe(true);
    expect(now.filter((id) => known.includes(id))).toEqual(known);
    expect(now.filter((id) => !known.includes(id))).toHaveLength(come);
    expect(fresh.nextItemId).toBeGreaterThan(now.at(-1)!);
  });

  it("carries the ids of a subagent's transcript", () => {
    const call = next(
      toolCall({ name: "run_subagent", arguments: '{"prompt":"go"}', toolCallId: "call-1" }),
    );
    const child = [task("x"), task("y"), task("z")].map((t) =>
      t.map((m) => withOrigin(m, "child-1")),
    );
    const done = next(
      toolCallOutput({ output: "done", toolCallId: "call-1", status: "completed" }),
    );
    const head = [next(userText("start")), call];
    const shown = read([...head, ...child[0]!, ...child[2]!, done]);
    const fresh = read([...head, ...child.flat(), done]);
    const before = shown.subagents.get("child-1")!;
    const after = fresh.subagents.get("child-1")!;
    expect(after.items.length).toBeGreaterThan(before.items.length);
    carryIds(shown, fresh, fresh);
    expect(idsOf(after).filter((id) => idsOf(before).includes(id))).toEqual(idsOf(before));
    expect(rises(idsOf(after))).toBe(true);
  });

  it("keeps the mark of a message that took the place of its queued row", () => {
    const [a, b, c] = [task("a"), task("b"), task("c")];
    const shown = read([...a, ...c]);
    const fresh = read([...a, ...b, ...c]);
    const messages = (model: StreamModel) => model.items.filter((i) => i.kind === "user_text");
    messages(shown).at(-1)!.replacesPending = true;
    carryIds(shown, fresh, fresh);
    expect(messages(fresh).map((i) => i.replacesPending)).toEqual([undefined, undefined, true]);
  });

  it("leaves the newest Task open to what follows", () => {
    const [a, b, c] = [task("a"), task("b"), task("c")];
    const shown = read([...a, ...c]);
    const fresh = read([...a, ...b, ...c]);
    carryIds(shown, fresh, fresh);
    pushMessage(fresh, next(assistantText("and more")), 0);
    notifyTaskIdle(fresh);
    const footer = fresh.items.at(-1)!;
    expect(footer).toMatchObject({ kind: "task_stats" });
    expect(footer.kind === "task_stats" && footer.assistantText).not.toContain("answer b");
    expect(rises(idsOf(fresh))).toBe(true);
  });

  it("leaves a transcript alone that shares nothing with the old one", () => {
    const shown = read(task("a"));
    const fresh = read(task("b"));
    const made = idsOf(fresh);
    carryIds(shown, fresh, fresh);
    expect(idsOf(fresh)).toEqual(made);
  });
});
