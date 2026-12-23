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
 * - Given a round a person stopped, the report says "stopped by the user", as it does for a
 *   stopped command, and the next round reports as before.
 * - Given a stop by the model, nothing is reported: the call that stopped it returns the outcome
 *   (specs/05-ARCHITECTURE.md, `input_subagent`).
 * - Given that the parent Session ends, nothing is reported.
 *
 * A round that ends in the instant such a call returns is still reported once, with its answer.
 *
 * The parent learns of a person's stop once, however it stands to the round: the last part.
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

type RoundEnd = "completed" | "failed" | "stopped";

/** The rounds children run: each waits until the test ends it. */
class Rounds {
  private readonly ends = new Map<string, (end: RoundEnd) => void>();
  /** Whether a round that is told to stop goes on until the test ends it as `stopped`. */
  slowToStop = false;
  /** Whether a child says something before it gets to its answer. */
  speakFirst = false;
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
    const stopsAtOnce = () => !this.slowToStop;
    const speaksFirst = () => this.speakFirst;
    return {
      sessionId,
      steer: () => true,
      async *run({ signal }): AsyncGenerator<AmspRecord, RunCutoff | null> {
        if (speaksFirst()) yield { ...assistantText("so far"), origin: [sessionId] };
        const end = await new Promise<RoundEnd>((resolve) => {
          ends.set(sessionId, resolve);
          signal?.addEventListener("abort", () => stopsAtOnce() && resolve("stopped"), {
            once: true,
          });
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
  const call = (name: string, args: Record<string, unknown>, signal?: AbortSignal) => {
    const toolCallId = `call_${(calls += 1)}`;
    const output = (async () => {
      let complete = "";
      for await (const record of environment.executeTool({
        toolCall: toolCall({ name, arguments: JSON.stringify(args), toolCallId }),
        approve: async () => "allow",
        ...(signal ? { signal } : {}),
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
    /** The one child most of these tests have, once it is live. */
    child: () => environment.listBackgroundSubagents()[0]!,
    /** Ends the round of a child: by itself, or by a person's stop at the panel. */
    end: (sessionId: string, how: RoundEnd) => {
      if (how !== "stopped") rounds.end(sessionId, how);
      else expect(environment.abortBackgroundSubagentRun(sessionId, "the user")).toBe(true);
    },
    /** The reports that wait for the host of an idle parent. */
    takeReports: () =>
      session.takeBackgroundNotices().flatMap((m) => reportsIn((m.payload as TextPayload).text)),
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
const ends: RoundEnd[] = ["completed", "failed", "stopped"];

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
function reportsIn(text: string): { id: string; status: string; detail: string; output: string }[] {
  return text
    .split(/(?=\[background_task_done\])/)
    .map((part) => parseBackgroundTaskDoneMessage(part))
    .filter((parsed) => parsed !== null)
    .map(({ done: { id, status, detail }, rest }) => ({ id, status, detail, output: rest }));
}

/** What the report of each end carries. */
const REPORT = {
  completed: { status: "completed", output: expect.stringContaining("the answer") as string },
  failed: { status: "failed", output: expect.stringContaining("the answer") as string },
  stopped: { status: "stopped", detail: "stopped by the user" },
};

describe.each(ways)("a round %s", (_way, leaveAlone) => {
  it.each(ends)("reports once to an idle parent, at once, when it %s", async (end) => {
    await leaveAlone(parent);
    const { sessionId, running } = parent.child();
    expect(running).toBe(true);
    const signaled = parent.signals();

    parent.end(sessionId, end);
    await turn();

    expect(parent.signals()).toBe(signaled + 1);
    expect(parent.takeReports()).toMatchObject([REPORT[end]]);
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

    parent.end(parent.child().sessionId, end);
    await turn();
    answer();
    await task;

    expect(parent.model.requests).toHaveLength(2);
    expect(reportsIn(parent.model.requests[1]!)).toMatchObject([REPORT[end]]);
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

  it("reports the round after the one a person stopped as usual", async () => {
    await leaveAlone(parent);
    const { sessionId } = parent.child();
    parent.end(sessionId, "stopped");
    await turn();
    expect(parent.child().running).toBe(false);
    expect(parent.takeReports()).toHaveLength(1);

    await parent.call("input_subagent", { subagent_id: sessionId, prompt: "go on" }).output;
    await turn();
    parent.end(sessionId, "failed");
    await turn();
    expect(parent.takeReports()).toMatchObject([REPORT.failed]);
  });

  it("is silent when the parent Session ends", async () => {
    await leaveAlone(parent);
    const signaled = parent.signals();
    await parent.session.dispose();
    expect(parent.signals()).toBe(signaled);
    expect(parent.session.hasPendingBackgroundNotices()).toBe(false);
  });
});

/** The model's calls that end with the parent told that the report will come. */
const HANDED_OVER = {
  "the user moves the wait on it to the background": { args: {}, yields: "so far" },
  "the model sends it a message": { args: { prompt: "hurry" }, yields: "steering message queued" },
};

describe.each(Object.entries(HANDED_OVER))("a round that ends as %s", (_way, { args, yields }) => {
  const rounds = {
    "launched in the background": async () => {
      await parent.call("run_subagent", { prompt: "work", run_in_background: true }).output;
      return parent.child().sessionId;
    },
    "started by a person": () => withPersonsRound(parent),
  };
  it.each(
    Object.entries(rounds).flatMap(([name, start]) =>
      ends.map((end) => [name, end, start] as const),
    ),
  )("is reported once: %s, %s", async (_name, end, start) => {
    parent.rounds.speakFirst = true;
    const id = await start();
    const toolCallId = "handed_over";
    const records = parent.environment.executeTool({
      toolCall: toolCall({
        name: "input_subagent",
        arguments: JSON.stringify({ subagent_id: id, ...args }),
        toolCallId,
      }),
      approve: async () => "allow",
    });
    void turn().then(() => parent.environment.detachToolCall(toolCallId));
    let ended = false;
    for await (const record of records) {
      const { type, output } = record.payload as { type: string; output?: string };
      if (ended || type !== "partial_tool_call_output" || !output?.includes(yields)) continue;
      // The call is at its yield while the round comes to its end.
      ended = true;
      parent.end(id, end);
      await turn();
    }
    await turn();
    expect(ended).toBe(true);
    expect(parent.takeReports()).toMatchObject([REPORT[end]]);
  });
});

describe("a person's stop is told to the parent once", () => {
  const launch = { prompt: "work", run_in_background: true };
  const told = "[subagent stopped by the user]";
  /** Nothing is reported, now or later. */
  const nothingReported = async () => {
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(parent.takeReports()).toEqual([]);
  };

  it("by the launch that waits for the child", async () => {
    const waiting = parent.call("run_subagent", { prompt: "work" });
    await turn();
    parent.end(parent.child().sessionId, "stopped");
    expect(await waiting.output).toContain(told);
    await nothingReported();
  });

  it("by the polls that wait for the round, not by a report as well", async () => {
    await parent.call("run_subagent", launch).output;
    const { sessionId } = parent.child();
    const polls = [1, 2].map(() => parent.call("input_subagent", { subagent_id: sessionId }));
    await turn();
    parent.end(sessionId, "stopped");
    for (const poll of polls) expect(await poll.output).toContain(told);
    await nothingReported();
  });

  it("by a report when the poll that waited was interrupted, and by the other poll if there is one", async () => {
    for (const others of [0, 1]) {
      await parent.call("run_subagent", launch).output;
      const { sessionId } = parent.environment.listBackgroundSubagents().at(-1)!;
      const control = new AbortController();
      parent.rounds.slowToStop = true;
      const poll = parent.call("input_subagent", { subagent_id: sessionId }, control.signal);
      const other = others && parent.call("input_subagent", { subagent_id: sessionId });
      await turn();
      parent.end(sessionId, "stopped");
      // The Task of the poll is stopped in the instant the child's round ends.
      parent.rounds.end(sessionId, "stopped");
      control.abort();
      expect(await poll.output).not.toContain(told);
      if (other) expect(await other.output).toContain(told);
      await turn();
      expect(parent.takeReports()).toMatchObject(other ? [] : [REPORT.stopped]);
    }
  });

  it.each(["the model first", "the person first"])(
    "by the model's own abort when both stop it, %s",
    async (order) => {
      await parent.call("run_subagent", launch).output;
      const { sessionId } = parent.child();
      parent.rounds.slowToStop = true;
      const abort = () => parent.call("input_subagent", { subagent_id: sessionId, abort: true });
      if (order === "the person first") parent.end(sessionId, "stopped");
      const own = abort();
      await turn();
      if (order === "the model first") parent.end(sessionId, "stopped");
      parent.rounds.end(sessionId, "stopped");
      expect(await own.output).toContain(`[subagent idle with subagent_id ${sessionId}`);
      await nothingReported();
    },
  );

  it("for each child when several are stopped together", async () => {
    for (let i = 0; i < 3; i += 1) await parent.call("run_subagent", launch).output;
    const children = parent.environment.listBackgroundSubagents();
    for (const child of children) parent.end(child.sessionId, "stopped");
    await turn();
    const reports = parent.takeReports();
    expect(reports).toMatchObject(Array(3).fill(REPORT.stopped));
    expect(reports.map((r) => r.id)).toEqual(children.map((child) => child.subagentId));
    await nothingReported();
  });

  it("not at all for a round the person started and the parent does not wait for", async () => {
    parent.end(await withPersonsRound(parent), "stopped");
    await nothingReported();
  });

  it("not at all when the host names nobody", async () => {
    await parent.call("run_subagent", launch).output;
    const { sessionId } = parent.child();
    expect(parent.environment.abortBackgroundSubagentRun(sessionId)).toBe(true);
    await nothingReported();
  });

  it("not as a stop when the round came to its end first", async () => {
    await parent.call("run_subagent", launch).output;
    const { sessionId } = parent.child();
    parent.rounds.slowToStop = true;
    parent.end(sessionId, "stopped");
    parent.rounds.end(sessionId, "completed");
    await turn();
    expect(parent.takeReports()).toMatchObject([REPORT.completed]);
  });
});
