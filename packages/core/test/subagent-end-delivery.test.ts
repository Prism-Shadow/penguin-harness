/**
 * How the end of a subagent's round reaches the parent, for every way a round comes to run with
 * nobody waiting on it.
 *
 * A round is left on its own when it is launched in the background, promoted when its launch
 * window closes, moved to the background by the user, started by a follow-up, or revived by a
 * message; and when the model puts its stake in a round a person started, by steering it or by
 * having its wait on it moved to the background. In each of them:
 *
 * - Given an idle parent, the host is signaled in the same turn of the event loop the round ends
 *   in, and takes one report.
 * - Given a parent in the middle of a Task, that Task's next request carries the report, and the
 *   host is not signaled.
 * - Given a round that failed, the report says so.
 * - Given a stop, by the model or by a person at the panel, nothing is reported: whoever stopped
 *   it sees the outcome (specs/05-ARCHITECTURE.md, `input_subagent`). The next round reports.
 * - Given that the parent Session ends, nothing is reported.
 *
 * What a poll that sees the end does to the report is background-execution.test.ts's; what a
 * restart recovers is packages/server/test/subagent-restart-recovery.test.ts's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assistantText,
  emptyTokenCounts,
  tokenUsage,
  toolCall,
  userText,
} from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  SessionMetaPayload,
  TextPayload,
  ToolCallOutputPayload,
} from "@prismshadow/amsp/records";
import { parseBackgroundTaskDoneMessage } from "@prismshadow/amsp/markers";
import { Environment } from "../src/environment/index.js";
import { Session } from "../src/index.js";
import type {
  GenerativeModelParameters,
  LLMInterface,
  LLMOutcome,
  RunCutoff,
  SubagentHandle,
  SubagentRunner,
} from "../src/interfaces/index.js";

const META: SessionMetaPayload = {
  session_id: "session-parent-1",
  provider: "custom",
  model_id: "m1",
  model_context_window: 1000,
  system_prompt: "sp",
  agent_state: "/tmp/state",
  workspace: "/tmp",
  source: "user",
};

/** Lets everything that waits only on promises run: one turn of the event loop. */
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

type RoundEnd = "completed" | "failed";

/** The rounds children run: each waits until the test ends it. */
class Rounds {
  private readonly ends = new Map<string, (end: RoundEnd) => void>();
  private spawned = 0;

  readonly runner: SubagentRunner = {
    spawn: async () => this.handle(`session-child-0000000${(this.spawned += 1)}`),
    resume: async ({ sessionId }) => this.handle(sessionId),
  };

  end(sessionId: string, how: RoundEnd): void {
    this.ends.get(sessionId)!(how);
  }

  private handle(sessionId: string): SubagentHandle {
    const ends = this.ends;
    return {
      sessionId,
      steer: () => true,
      async *run({ signal }): AsyncGenerator<AmspRecord, RunCutoff | null> {
        const end = await new Promise<RoundEnd | "stopped">((resolve) => {
          ends.set(sessionId, resolve);
          signal?.addEventListener("abort", () => resolve("stopped"), { once: true });
        });
        if (end === "stopped") return { kind: "abort", errorCode: "user_abort" };
        yield { ...assistantText("the answer"), origin: [sessionId] };
        return end === "failed" ? { kind: "llm_failure" } : null;
      },
      dispose() {},
    };
  }
}

/** The parent's model: answers every request with a text, the first of a Task once `reply` lets it. */
class ParentModel implements LLMInterface {
  readonly requests: string[] = [];
  reply: Promise<void> = Promise.resolve();

  async *streamGenerate({
    newMessages,
  }: GenerativeModelParameters): AsyncGenerator<AmspRecord, LLMOutcome> {
    this.requests.push(newMessages.map((m) => (m.payload as TextPayload).text ?? "").join("\n"));
    await this.reply;
    yield assistantText("noted");
    yield tokenUsage(emptyTokenCounts(), { cache_read: 0, cache_write: 0, output: 1, total: 2 });
    return { status: "completed" };
  }
}

function parentSession() {
  const rounds = new Rounds();
  const environment = new Environment({
    workspaceDir: "/tmp",
    toolConfig: {
      customTools: ["run_subagent", "input_subagent"].map((name) => ({
        name,
        description: name,
        permission: "rw" as const,
        maxOutputLength: 16_000,
      })),
      mcpServers: [],
    },
    services: { subagentRunner: rounds.runner },
  });
  const model = new ParentModel();
  const session = new Session({
    meta: META,
    imagesDir: "/tmp/scratchpad/session-parent-1",
    modelHasVision: true,
    bootstrap: async () => ({ llm: model }),
    environment,
  });
  let signals = 0;
  session.onBackgroundNotice(() => (signals += 1));
  let calls = 0;
  /** Starts a tool call and returns its id and its complete output, still to come. */
  const call = (name: string, args: Record<string, unknown>) => {
    const toolCallId = `call_${(calls += 1)}`;
    const output = (async () => {
      let complete = "";
      for await (const record of environment.executeTool({
        toolCall: toolCall({ name, arguments: JSON.stringify(args), toolCallId }),
        approve: async () => "allow",
      })) {
        const payload = record.payload as Partial<ToolCallOutputPayload>;
        if (payload.type === "tool_call_output" && typeof payload.output === "string") {
          complete = payload.output;
        }
      }
      return complete;
    })();
    return { toolCallId, output };
  };
  return {
    rounds,
    environment,
    model,
    session,
    call,
    signals: () => signals,
    /** The one child these tests have, once it is live. */
    child: () => environment.listBackgroundSubagents()[0]!,
  };
}

type Parent = ReturnType<typeof parentSession>;

/** Runs a child's first round to its end inside its launch window: the parent has the answer. */
async function withIdleChild(parent: Parent): Promise<string> {
  const launch = parent.call("run_subagent", { prompt: "first round" });
  await turn();
  const { sessionId } = parent.child();
  parent.rounds.end(sessionId, "completed");
  await launch.output;
  return sessionId;
}

/** A child in a round a person started from the panel. */
async function withPersonsRound(parent: Parent): Promise<string> {
  await parent.call("run_subagent", { prompt: "first round", run_in_background: true }).output;
  const { sessionId } = parent.child();
  parent.rounds.end(sessionId, "completed");
  await turn();
  parent.session.takeBackgroundNotices();
  await parent.environment.sendToBackgroundSubagent(sessionId, [userText("a person's question")]);
  await turn();
  return sessionId;
}

/** Every way a round comes to run on its own; each returns once the parent's call has. */
const LEFT_ALONE: Record<string, (parent: Parent) => Promise<unknown>> = {
  "launched in the background": (parent) =>
    parent.call("run_subagent", { prompt: "work", run_in_background: true }).output,
  "promoted when its window closed": async (parent) => {
    const launch = parent.call("run_subagent", { prompt: "work" });
    await vi.advanceTimersByTimeAsync(60_000);
    return launch.output;
  },
  "moved to the background by the user": async (parent) => {
    const launch = parent.call("run_subagent", { prompt: "work" });
    await turn();
    expect(parent.environment.detachToolCall(launch.toolCallId)).toBe("detached");
    return launch.output;
  },
  "revived by a message": async (parent) => {
    const id = await withIdleChild(parent);
    return parent.call("input_subagent", { subagent_id: id, prompt: "work" }).output;
  },
  "started by a follow-up": async (parent) => {
    await parent.call("run_subagent", { prompt: "first round", run_in_background: true }).output;
    const { sessionId } = parent.child();
    parent.rounds.end(sessionId, "completed");
    await turn();
    parent.session.takeBackgroundNotices();
    return parent.call("input_subagent", { subagent_id: sessionId, prompt: "work" }).output;
  },
  "a person's, steered by the model": async (parent) => {
    const id = await withPersonsRound(parent);
    return parent.call("input_subagent", { subagent_id: id, prompt: "work" }).output;
  },
  "a person's, the model's wait on it moved to the background": async (parent) => {
    const id = await withPersonsRound(parent);
    const poll = parent.call("input_subagent", { subagent_id: id });
    await turn();
    expect(parent.environment.detachToolCall(poll.toolCallId)).toBe("detached");
    return poll.output;
  },
};

const ways = Object.entries(LEFT_ALONE);
const ends: RoundEnd[] = ["completed", "failed"];

let parent: Parent;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  parent = parentSession();
});
afterEach(async () => {
  await parent.session.dispose();
  vi.useRealTimers();
});

/** The reports in a text the parent's model is given. */
function reportsIn(text: string): { status: string; output: string }[] {
  return text
    .split(/(?=\[background_task_done\])/)
    .map((part) => parseBackgroundTaskDoneMessage(part))
    .filter((parsed) => parsed !== null)
    .map(({ done, rest }) => ({ status: done.status, output: rest }));
}

describe.each(ways)("a round %s", (_way, leaveAlone) => {
  it.each(ends)("reports once to an idle parent, at once, when it %s", async (end) => {
    await leaveAlone(parent);
    const { sessionId, running } = parent.child();
    expect(running).toBe(true);
    const signaled = parent.signals();

    parent.rounds.end(sessionId, end);
    await turn();

    expect(parent.signals()).toBe(signaled + 1);
    const taken = parent.session
      .takeBackgroundNotices()
      .map((m) => (m.payload as TextPayload).text);
    expect(taken.flatMap(reportsIn)).toMatchObject([
      { status: end, output: expect.stringContaining("the answer") as string },
    ]);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(parent.signals()).toBe(signaled + 1);
    expect(parent.session.hasPendingBackgroundNotices()).toBe(false);
  });

  it.each(ends)("reports once inside the Task a busy parent is in, when it %s", async (end) => {
    await leaveAlone(parent);
    const signaled = parent.signals();
    let answer!: () => void;
    parent.model.reply = new Promise((resolve) => (answer = resolve));
    const task = (async () => {
      for await (const record of parent.session.run([userText("something else")])) void record;
    })();
    await turn();
    expect(parent.model.requests).toHaveLength(1);

    parent.rounds.end(parent.child().sessionId, end);
    await turn();
    answer();
    await task;

    expect(parent.model.requests).toHaveLength(2);
    expect(reportsIn(parent.model.requests[1]!)).toMatchObject([{ status: end }]);
    expect(parent.signals()).toBe(signaled);
    expect(parent.session.hasPendingBackgroundNotices()).toBe(false);
  });

  it("is silent when the model stops it: the call that stopped it returns the end", async () => {
    await leaveAlone(parent);
    const { sessionId } = parent.child();
    const signaled = parent.signals();
    const stopped = await parent.call("input_subagent", { subagent_id: sessionId, abort: true })
      .output;
    expect(stopped).toContain("[subagent aborted: user_abort]");
    expect(stopped).toContain(`[subagent idle with subagent_id ${sessionId}`);
    await turn();
    expect(parent.signals()).toBe(signaled);
    expect(parent.session.hasPendingBackgroundNotices()).toBe(false);
  });

  it("is silent when a person stops it, and the round after it reports", async () => {
    await leaveAlone(parent);
    const { sessionId } = parent.child();
    const signaled = parent.signals();
    expect(parent.environment.abortBackgroundSubagentRun(sessionId)).toBe(true);
    await turn();
    expect(parent.child().running).toBe(false);
    expect(parent.signals()).toBe(signaled);

    await parent.call("input_subagent", { subagent_id: sessionId, prompt: "go on" }).output;
    await turn();
    parent.rounds.end(sessionId, "completed");
    await turn();
    expect(parent.signals()).toBe(signaled + 1);
    expect(parent.session.takeBackgroundNotices()).toHaveLength(1);
  });

  it("is silent when the parent Session ends", async () => {
    await leaveAlone(parent);
    const signaled = parent.signals();
    await parent.session.dispose();
    expect(parent.signals()).toBe(signaled);
    expect(parent.session.hasPendingBackgroundNotices()).toBe(false);
  });
});
