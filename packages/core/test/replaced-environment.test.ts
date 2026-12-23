/**
 * A Session whose settings were saved goes on in a new Environment, while a subagent still works in
 * the one before. What a person and the model do with that subagent goes through the new one. The
 * same for commands, and the whole way through a real App, is the server suite's
 * background-work-after-save.test.ts.
 *
 * - Given a poll that waits on the subagent, then it is listed as a running call, and moved to the
 *   background it ends at once, as it would without the replacement.
 * - Given a message while its round runs, then the round takes it; given one after its round ended,
 *   while other work still runs there, then the next round runs on the new Environment.
 * - Given that a round ends, then whoever shows the Session's background work is told so. Given that
 *   the last one does, then the replaced Environment lets go of its subagents, after their reports;
 *   whoever ends the Session then waits for that too.
 * - Given that the Session is replaced again, then the work goes along.
 */
import { beforeEach, expect, it, vi } from "vitest";
import { assistantText, toolCall, userText } from "@prismshadow/amsp/records";
import type { AmspRecord, ToolCallOutputPayload } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import type { BackgroundTaskDoneEvent, SubagentHandle } from "../src/interfaces/index.js";

const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** What the children did, by the Environment they were started or resumed in. */
let events: string[];
/** Ends the round a child is in. */
let end: Map<string, () => void>;
/** What the release of a child waits for. */
let released: Promise<void>;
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
    async *run({ signal }) {
      events.push(`${generation}: ${sessionId} runs`);
      await new Promise<void>((resolve) => {
        end.set(sessionId, resolve);
        signal?.addEventListener("abort", () => resolve(), { once: true });
      });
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
      customTools: ["run_subagent", "input_subagent"].map((name) => ({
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

async function call(env: Environment, name: string, args: object, id = name): Promise<string> {
  let output: AmspRecord | undefined;
  const request = toolCall({ name, toolCallId: id, arguments: JSON.stringify(args) });
  for await (const record of env.executeTool({ toolCall: request })) output = record;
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
  released = Promise.resolve();
  spawned = 0;
  [old, current] = [environment(1), environment(2)];
  await launch(old.env);
  await launch(old.env);
  current.env.takeOver(old.env.handOver());
  events = [];
});

it("a poll on it is a running call that can be moved to the background", async () => {
  const poll = call(current.env, "input_subagent", { subagent_id: "00000001" }, "poll");
  await turn();
  expect(current.env.listToolCalls()).toMatchObject([
    { toolCallId: "poll", subagentSessionId: FIRST },
  ]);
  expect(current.env.detachToolCall("poll")).toBe("detached");
  expect(await poll).toContain("subagent_id 00000001");
  expect(current.env.listToolCalls()).toEqual([]);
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

it("the subagents are let go when the last round has ended, and the Session's end waits for it", async () => {
  let letGo!: () => void;
  released = new Promise((resolve) => (letGo = resolve));
  const [counts, rounds] = [vi.fn(), vi.fn()];
  current.env.setBackgroundStateListener(counts);
  current.env.setSubagentStateListener(rounds);
  end.get(FIRST)!();
  await turn();
  expect([counts.mock.calls.length > 0, rounds.mock.calls.length > 0]).toEqual([true, true]);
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
