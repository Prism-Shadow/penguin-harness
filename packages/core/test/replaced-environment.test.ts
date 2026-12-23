/**
 * A Session whose settings were saved goes on in a new Environment, while a subagent still works in
 * the one before. What a person and the model do with that subagent goes through the new one. The
 * same for commands, and the whole way through a real App, is the server suite's
 * background-work-after-save.test.ts.
 *
 * - Given a poll that waits on the subagent, by any of its addresses, then it is listed as a running
 *   call, and moved to the background it ends at once, as it would without the replacement. Given
 *   that the last round ends just as the poll begins, then the poll returns its answer.
 * - Given a message while its round runs, then the round takes it; given one after its round ended,
 *   while other work still runs there, then the next round runs on the new Environment. So does the
 *   round of a prompt that comes with an abort, once the round before it is over; the subagent is
 *   told of once. Given an interruption before that, then none starts.
 * - Given that the host attaches itself to the new Environment again, as after a hot update, then it
 *   decides who may reach the subagent and answers what the subagent asks.
 * - Given that a round ends, then whoever shows the Session's background work was shown its records
 *   and is told so. Given that the last one does, then the replaced Environment lets go of its
 *   subagents, after their reports; whoever ends the Session then waits for that too. It does so at
 *   the replacement when no round runs, and not before a poll that waits on the last round has
 *   returned.
 * - Given that the Session is replaced again, then the work goes along.
 */
import { beforeEach, expect, it, vi } from "vitest";
import { assistantText, toolCall, userText } from "@prismshadow/amsp/records";
import type { AmspRecord, ToolCallOutputPayload } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import type {
  ApproveFn,
  BackgroundTaskDoneEvent,
  SubagentHandle,
  SubagentResolver,
} from "../src/interfaces/index.js";

const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** What the children did, by the Environment they were started or resumed in. */
let events: string[];
/** Ends the round a child is in. */
let end: Map<string, () => void>;
/** What the release of a child waits for. */
let released: Promise<void>;
/** What a stopped round waits for. */
let stopped: Promise<void>;
/** A child's own way to ask for an approval. */
let ask: Map<string, ApproveFn>;
let spawned: number;

/** The Environment of a Session's runtime number `generation`. */
function environment(generation: number) {
  const child = (sessionId: string): SubagentHandle => ({
    sessionId,
    steer: (input) => {
      events.push(
        `${generation}: ${sessionId} hears ${(input[0]!.payload as { text: string }).text}`,
      );
      return true;
    },
    async *run({ signal, approve }) {
      events.push(`${generation}: ${sessionId} runs`);
      if (approve) ask.set(sessionId, approve);
      await new Promise<void>((resolve) => {
        end.set(sessionId, resolve);
        signal?.addEventListener("abort", () => resolve(), { once: true });
      });
      if (signal?.aborted) {
        await stopped;
        events.push(`${generation}: ${sessionId} stopped`);
        throw signal.reason;
      }
      yield { ...assistantText("the answer"), origin: [sessionId] };
      return null;
    },
    dispose: async () => {
      await released;
      events.push(`${generation}: ${sessionId} released`);
    },
  });
  const reports: BackgroundTaskDoneEvent[] = [];
  const env = new Environment({
    workspaceDir: "/tmp",
    toolConfig: {
      customTools: ["run_subagent", "input_subagent", "exec_command"].map((name) => ({
        name,
        description: name,
        permission: "rw" as const,
      })),
      mcpServers: [],
    },
    services: {
      subagentRunner: {
        spawn: async () => child(`session-child-0000000${(spawned += 1)}`),
        resume: async ({ sessionId }) => child(sessionId),
      },
    },
  });
  env.setBackgroundTaskListener((event) => {
    reports.push(event);
    events.push(`${generation}: told of ${event.id}`);
  });
  return { env, reports };
}

async function call(
  env: Environment,
  name: string,
  args: object,
  id = name,
  signal?: AbortSignal,
): Promise<string> {
  let output: AmspRecord | undefined;
  const request = toolCall({ name, toolCallId: id, arguments: JSON.stringify(args) });
  for await (const record of env.executeTool({ toolCall: request, ...(signal ? { signal } : {}) }))
    output = record;
  return (output!.payload as ToolCallOutputPayload).output as string;
}
const launch = (env: Environment) =>
  call(env, "run_subagent", { prompt: "work", run_in_background: true });

const [FIRST, SECOND] = ["session-child-00000001", "session-child-00000002"];
let old: ReturnType<typeof environment>;
let current: ReturnType<typeof environment>;

beforeEach(async () => {
  events = [];
  end = new Map();
  ask = new Map();
  released = stopped = Promise.resolve();
  spawned = 0;
  [old, current] = [environment(1), environment(2)];
  await launch(old.env);
  await launch(old.env);
  current.env.takeOver(old.env.handOver());
  events = [];
});

it.each(["00000001", "subagent-00000001", FIRST])(
  "a poll on %s is a running call that can be moved to the background",
  async (subagent_id) => {
    const poll = call(current.env, "input_subagent", { subagent_id }, "poll");
    await turn();
    expect(current.env.listToolCalls()).toMatchObject([
      { toolCallId: "poll", subagentSessionId: FIRST },
    ]);
    expect(current.env.detachToolCall("poll")).toBe("detached");
    expect(await poll).toContain(`subagent_id ${subagent_id}`);
    expect(current.env.listToolCalls()).toEqual([]);
  },
);

it("a poll that the last round's end meets as it begins returns the answer", async () => {
  end.get(SECOND)!();
  await turn();
  const args = JSON.stringify({ subagent_id: "00000001" });
  const poll = current.env.executeTool({
    toolCall: toolCall({ name: "input_subagent", toolCallId: "poll", arguments: args }),
  });
  await poll.next();
  end.get(FIRST)!();
  await turn();
  let last: AmspRecord | undefined;
  for await (const record of poll) last = record;
  expect(last!.payload).toMatchObject({ status: "completed" });
  expect((last!.payload as ToolCallOutputPayload).output).toContain("the answer");
  await turn();
  expect(events, "and then it is let go").toContain(`1: ${FIRST} released`);
});

it("its round takes a message; the round after it runs on the new settings", async () => {
  const resume = { agentId: "agent" };
  const send = (text: string) =>
    current.env.sendToBackgroundSubagent(FIRST, [userText(text)], { resume });
  expect(await send("more")).toBe("steered");
  expect(
    await call(current.env, "input_subagent", { subagent_id: FIRST, prompt: "and" }),
  ).toContain("steering message queued");
  end.get(FIRST)!();
  await turn();
  expect(await send("next")).toBe("resumed");
  expect(events).toEqual([
    `1: ${FIRST} hears more`,
    `1: ${FIRST} hears and`,
    "2: told of 00000001",
    `2: ${FIRST} runs`,
  ]);
  expect(current.env.listBackgroundSubagents().map((child) => child.running)).toEqual([true, true]);
});

const known: SubagentResolver = async (address) => ({
  sessionId: address === "00000001" ? FIRST : SECOND,
  agentId: "agent",
  alias: address,
});
const REDIRECT = { subagent_id: "00000001", abort: true, prompt: "the other way" };

it("a redirect ends its round there, and the new one runs on the new settings", async () => {
  current.env.setSubagentResolver(known);
  let letStop!: () => void;
  stopped = new Promise((resolve) => (letStop = resolve));
  const redirected = call(current.env, "input_subagent", REDIRECT);
  await turn();
  expect(events, "the old round is still ending").toEqual([]);
  letStop();
  const told = await redirected;
  expect(events).toEqual([`1: ${FIRST} stopped`, `2: ${FIRST} runs`]);
  const plain = environment(3);
  await launch(plain.env);
  const id = { subagent_id: "00000003" };
  const plainly = await call(plain.env, "input_subagent", { ...REDIRECT, ...id });
  expect(told, "as it is told without a replacement").toBe(
    plainly.replaceAll("00000003", "00000001"),
  );
  end.get(FIRST)!();
  await turn();
  expect(current.reports.map(({ id, status }) => [id, status])).toEqual([
    ["00000001", "completed"],
  ]);
});

it("a redirect that is interrupted while the round ends starts none", async () => {
  current.env.setSubagentResolver(known);
  stopped = new Promise(() => {});
  const task = new AbortController();
  const redirected = call(current.env, "input_subagent", REDIRECT, "redirect", task.signal);
  await turn();
  task.abort();
  await redirected;
  expect(events).toEqual([]);
});

it("a host that attaches itself again answers for it", async () => {
  const approve = vi.fn<ApproveFn>(async () => "allow");
  current.env.setSubagentApprovalFallback(approve);
  const command = toolCall({ name: "exec_command", toolCallId: "ask", arguments: "{}" });
  expect(await ask.get(FIRST)!(command)).toBe("allow");
  expect(approve).toHaveBeenCalledOnce();

  current.env.setSubagentResolver(async () => {
    throw new Error("Session access is unavailable.");
  });
  expect(
    await call(current.env, "input_subagent", { subagent_id: FIRST, prompt: "and" }),
  ).toContain("Session access is unavailable.");
  expect(events).toEqual([]);
});

it("the subagents are let go when the last round has ended, and the Session's end waits for it", async () => {
  let letGo!: () => void;
  released = new Promise((resolve) => (letGo = resolve));
  const [counts, rounds, records] = [vi.fn(), vi.fn(), vi.fn()];
  current.env.setBackgroundStateListener(counts);
  current.env.setSubagentStateListener(rounds);
  current.env.setBackgroundMessageListener(records);
  end.get(FIRST)!();
  await turn();
  for (const listener of [counts, rounds, records]) expect(listener).toHaveBeenCalled();
  expect(current.env.hasReportingBackgroundWork(), "one still runs").toBe(true);
  end.get(SECOND)!();
  await turn();
  expect(current.env.listBackgroundSubagents()).toEqual([]);
  expect(current.env.hasReportingBackgroundWork()).toBe(false);
  expect(current.reports.map(({ id, output }) => [id, output])).toEqual([
    ["00000001", "the answer"],
    ["00000002", "the answer"],
  ]);

  void current.env.dispose().then(() => events.push("ended"));
  await turn();
  expect(events).not.toContain("ended");
  letGo();
  await turn();
  expect(events.slice(-3)).toEqual([`1: ${FIRST} released`, `1: ${SECOND} released`, "ended"]);
});

it("a stop that a poll waits for is reported when that poll is interrupted", async () => {
  end.get(SECOND)!();
  await turn();
  const task = new AbortController();
  const poll = call(
    current.env,
    "input_subagent",
    { subagent_id: "00000001" },
    "poll",
    task.signal,
  );
  await turn();
  current.env.setSubagentStateListener(() => task.abort());
  expect(current.env.abortBackgroundSubagentRun(FIRST, "the user")).toBe(true);
  await poll;
  await turn();
  expect(current.reports.map(({ status }) => status)).toEqual(["completed", "stopped"]);
  expect(events).toContain(`1: ${FIRST} released`);
});

it("an idle subagent is let go at the replacement, a command beside it runs on", async () => {
  const [before, after] = [environment(3), environment(4)];
  await launch(before.env);
  end.get("session-child-00000003")!();
  await turn();
  await call(before.env, "exec_command", { cmd: "sleep 60", run_in_background: true });
  after.env.takeOver(before.env.handOver());
  await turn();
  expect(events).toContain("3: session-child-00000003 released");
  expect(after.env.listBackgroundCommands()).toMatchObject([{ running: true }]);
  await after.env.dispose();
});

it("the work goes along when the Session is replaced again", async () => {
  const next = environment(3);
  next.env.takeOver(current.env.handOver());
  await current.env.dispose();
  expect(next.env.listBackgroundSubagents().map((child) => child.running)).toEqual([true, true]);
  end.get(FIRST)!();
  await turn();
  expect([current.reports, next.reports.map(({ id }) => id)]).toEqual([[], ["00000001"]]);
  expect(next.env.abortBackgroundSubagentRun(SECOND, "the user")).toBe(true);
  await next.env.dispose();
  expect(events).toContain(`1: ${SECOND} released`);
});
