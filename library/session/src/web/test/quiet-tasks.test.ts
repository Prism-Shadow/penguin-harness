/**
 * What the conversation shows of a flow that runs background subagents through a stop hook
 * (chat/quiet-tasks.ts), from the records of its Trace, read live and from history alike:
 * - Given a turn that only starts subagents, as its hook announced it, nothing of it shows, not
 *   even while it runs.
 * - Given such a turn that says something, uses another tool, is stopped, or whose start waits for
 *   the person or was refused, all of it shows.
 * - Given a completion notice the hook took, so that the model was never asked, it does not show;
 *   one the model is asked about does.
 * - Given the person closed the subagents panel, a turn that only starts subagents is no new Task
 *   that would open it again.
 */
import { describe, expect, it } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  hookEvent,
  requestBegin,
  requestEnd,
  sessionMeta,
  taskBegin,
  taskEnd,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/amsp";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/amsp";
import { buildBackgroundTaskDoneMessage } from "@prismshadow/amsp/markers";
import {
  createStreamModel,
  finalizeHistory,
  pushMessages,
} from "@prismshadow/penguin-web/internal";
import { taskStartCount } from "@prismshadow/penguin-library-session/web/chat/agent-topology";
import { buildOutline } from "@prismshadow/penguin-library-session/web/chat/outline-model";
import { withoutQuietTasks } from "@prismshadow/penguin-library-session/web/chat/quiet-tasks";

const COUNTS = { cache_read: 10, cache_write: 5, output: 1, total: 16 };
const fromHarness = (text: string) => userText(text, "harness");
const begin = requestBegin();
const end = requestEnd("completed");

/** The hook goes on with a Task of calls only. */
const announced = [
  hookEvent({ hook: "stop", name: "flow", decision: "continue", output: { calls_only: true } }),
  taskEnd(),
];
const starting = (rest: AmspRecord[], name = "run_subagent") => [
  ...announced,
  taskBegin(),
  fromHarness("Start the next one."),
  begin,
  toolCall({ name, arguments: '{"description":"next"}', toolCallId: "t1" }),
  ...rest,
];
const started = [
  end,
  toolCallOutput({
    toolCallId: "t1",
    output: "[subagent running in background]",
    status: "completed",
  }),
];
const conversation = [taskBegin(), userText("Do it"), begin, assistantText("I have begun."), end];
const notice = fromHarness(
  buildBackgroundTaskDoneMessage(
    { kind: "subagent", id: "s1", status: "completed", detail: "" },
    "Background subagent finished",
  ),
);

const itemsOf = (records: AmspRecord[], live: boolean) => {
  const model = createStreamModel();
  pushMessages(model, records);
  if (!live) finalizeHistory(model);
  return model.items;
};
const shown = (records: AmspRecord[], { live = false, waits = false } = {}) =>
  withoutQuietTasks(itemsOf(records, live), () => waits)
    .filter((item) => item.kind !== "task_stats")
    .map((item) => item.kind);

const BEFORE = ["user_text", "assistant_text"];

describe("a turn that only starts subagents", () => {
  it("does not show, from its first record on", () => {
    const records = [...conversation, ...starting(started)];
    const from = conversation.length;
    for (let n = from; n <= records.length; n += 1)
      expect(shown(records.slice(0, n), { live: true })).toEqual(BEFORE);
    expect(shown(records)).toEqual(BEFORE);
  });

  it("shows as soon as it is about more than that", () => {
    const said = [...started, begin, assistantText("Two are at work now."), end];
    const all = [...BEFORE, "user_text", "tool_call"];
    expect(shown([...conversation, ...starting(said)])).toEqual([...all, "assistant_text"]);
    expect(shown([...conversation, ...starting([abortEvent()])])).toEqual([...all, "abort"]);
    expect(shown([...conversation, ...starting(started, "exec_command")])).toEqual(all);
  });

  it("shows when the person has to approve the start, or did not", () => {
    const all = [...BEFORE, "user_text", "tool_call"];
    expect(shown([...conversation, ...starting([])], { live: true, waits: true })).toEqual(all);
    const refused = [approvalDecision("deny", "t1"), ...started];
    expect(shown([...conversation, ...starting(refused)])).toEqual(all);
  });

  it("does not open the subagents panel again for whoever closed it", () => {
    const records = [...conversation, ...starting(started), ...starting(started)];
    expect(taskStartCount(itemsOf(records, true))).toBe(1);
  });

  it("is told from one of a hook that wants an answer", () => {
    const records = [
      ...conversation,
      hookEvent({ hook: "stop", name: "goal", decision: "continue" }),
      taskEnd(),
      taskBegin(),
      fromHarness("Go on."),
      begin,
    ];
    expect(shown(records, { live: true })).toEqual([...BEFORE, "user_text"]);
  });
});

describe("a completion notice", () => {
  it("does not show when the hook goes on with words of its own, and is no entry of the outline", () => {
    const told = [
      taskEnd(),
      taskBegin(),
      notice,
      hookEvent({ hook: "stop", name: "flow", decision: "continue" }),
      fromHarness("Tell him."),
      begin,
      assistantText("It is better now."),
      end,
    ];
    const items = itemsOf([...conversation, ...told], false);
    expect(shown([...conversation, ...told])).toEqual([...BEFORE, ...BEFORE]);
    expect(buildOutline(items).map((entry) => entry.question)).toEqual(["Do it"]);
  });

  it("does not show when a hook took it before the model", () => {
    const taken = [taskEnd(), taskBegin(), notice, taskEnd()];
    expect(shown([...conversation, ...taken, ...taken])).toEqual(BEFORE);
    // Nor does what a subagent used in that Task, as the stream tells it.
    const usage = withOrigin(tokenUsage(COUNTS, COUNTS), "s1");
    const meta = withOrigin(
      sessionMeta({
        session_id: "s1",
        agent_state: "/agents/a1/agent_state",
      } as SessionMetaPayload),
      "s1",
    );
    const used = [
      ...starting([meta, ...started]),
      taskEnd(),
      taskBegin(),
      notice,
      usage,
      taskEnd(),
    ];
    const left = withoutQuietTasks(
      itemsOf([...conversation, ...used, ...starting(started)], true),
      () => false,
    );
    // The one row is that of the reply.
    expect(left.map((item) => item.kind)).toEqual([...BEFORE, "task_stats"]);
    // Nor right behind a turn that ended with its calls.
    expect(shown([...conversation, ...starting(started), ...taken, ...starting(started)])).toEqual(
      BEFORE,
    );
    // Nor do the ones before it when the model is asked about something else later.
    const later = [taskBegin(), userText("And now?"), begin, assistantText("Done."), end];
    expect(shown([...conversation, ...taken, ...later])).toEqual([...BEFORE, ...BEFORE]);
  });

  it("shows when the model is asked about it", () => {
    const records = [...conversation, taskEnd(), taskBegin(), notice, begin];
    expect(shown(records, { live: true })).toEqual([...BEFORE, "user_text"]);
  });
});
