/**
 * The Session's background work as a stop hook and a host see it, and silencing it.
 *
 * - Given a command launched with `run_in_background`, it is listed as reporting; given one
 *   that merely outlived its foreground window, it is listed as polled only; once a command has
 *   exited it is not listed.
 * - Given a background subagent round, it is listed as reporting, and later reports, under the
 *   first line of what it was asked: not the caller's id that its prompt begins with.
 * - Given a Task that ends while background work runs, the stop hook is told that work.
 * - Given a command that outlived its window, once a host asks for its report its end is
 *   reported, once, also when it ended before the host asked; one that reports already, or has
 *   reported, is not reported twice.
 * - Given a reporting command somebody stops, it stays listed and its report stays owed until its
 *   process is gone, and it can still be silenced; one the model stops itself reports nothing
 *   and leaves the list at once.
 * - Given reports silenced from a moment on, work that was to report before then still does. Work
 *   started later, a command only made to report later, and a subagent's later round keep
 *   running and stay listed, and their ends are not reported; a report of theirs already queued
 *   on the Session is dropped while earlier ones stay queued.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  assistantText,
  emptyTokenCounts,
  tokenUsage,
  toolCall,
  userText,
} from "@prismshadow/amsp/records";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import { Session } from "../src/index.js";
import type {
  BackgroundTaskDoneEvent,
  BackgroundWorkInfo,
  EnvironmentInterface,
  GenerativeModelParameters,
  LLMInterface,
  LLMOutcome,
  SubagentRunner,
  ToolConfig,
} from "../src/interfaces/index.js";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

function toolConfig(): ToolConfig {
  const def = (name: string) => ({
    name,
    description: name,
    permission: "rw" as const,
    maxOutputLength: 16000,
  });
  return {
    customTools: ["exec_command", "input_command", "run_subagent", "input_subagent"].map(def),
    mcpServers: [],
  };
}

const CHILD = "session-child-0000beef";

/** A runner whose rounds wait on a gate per prompt, so a test decides when a round settles. */
function gatedRunner(gates: Map<string, () => void>): SubagentRunner {
  return {
    async spawn() {
      const hop = CHILD;
      return {
        sessionId: hop,
        async *run({ messages }): AsyncGenerator<AmspRecord, null> {
          const prompt = messages.map((m) => (m.payload as { text?: string }).text ?? "").join("");
          await new Promise<void>((resolve) => gates.set(prompt, resolve));
          yield { ...assistantText(`answer to: ${prompt}`), origin: [hop] };
          return null;
        },
        steer: () => true,
        dispose() {},
      };
    },
  };
}

async function makeEnv(gates = new Map<string, () => void>()): Promise<Environment> {
  const dir = await mkdtemp(path.join(tmpdir(), "penguin-work-"));
  const env = new Environment({
    workspaceDir: dir,
    toolConfig: toolConfig(),
    services: { subagentRunner: gatedRunner(gates) },
  });
  cleanups.push(async () => {
    env.dispose();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  return env;
}

async function runTool(
  env: Environment,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  let text = "";
  for await (const msg of env.executeTool({
    toolCall: toolCall({ name, arguments: JSON.stringify(args), toolCallId: `call_${name}` }),
    approve: async () => "allow",
  })) {
    const p = msg.payload as { type?: string; output?: string };
    if (p.type === "tool_call_output") text = p.output ?? "";
  }
  return text;
}

const idOf = (text: string, kind: "process_id" | "subagent_id"): string =>
  new RegExp(`${kind} ([\\w-]+)`).exec(text)![1]!;

async function waitFor(pred: () => boolean): Promise<void> {
  await vi.waitFor(
    () => {
      if (!pred()) throw new Error("not yet");
    },
    { timeout: 5000, interval: 20 },
  );
}

describe("listing background work", () => {
  it("a background launch reports, a command that outlived its window is polled only, an exited one is gone", async () => {
    const env = await makeEnv();
    const launched = idOf(
      await runTool(env, "exec_command", { cmd: "sleep 30", run_in_background: true }),
      "process_id",
    );
    const outlived = idOf(
      await runTool(env, "exec_command", { cmd: "sleep 30", yield_time_ms: 50 }),
      "process_id",
    );
    const short = idOf(
      await runTool(env, "exec_command", { cmd: "printf x", run_in_background: true }),
      "process_id",
    );
    await waitFor(() => !env.listBackgroundWork().some((w) => w.id === short));
    expect(env.listBackgroundWork()).toEqual([
      { kind: "command", id: launched, label: "sleep 30", reports: true },
      { kind: "command", id: outlived, label: "sleep 30", reports: false },
    ]);
  });

  it.each([
    ["Caller agent: default_agent\n\nevaluate candidate A\nwith the held-out set"],
    ["Caller agent: default_agent — evaluate candidate A"],
    ["evaluate candidate A\nwith the held-out set"],
  ])("a background subagent round goes under what it was asked: %j", async (prompt) => {
    const gates = new Map<string, () => void>();
    const env = await makeEnv(gates);
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const id = idOf(
      await runTool(env, "run_subagent", { prompt, run_in_background: true }),
      "subagent_id",
    );
    expect(env.listBackgroundWork()).toEqual([
      { kind: "subagent", id, label: "evaluate candidate A", reports: true },
    ]);
    await waitFor(() => gates.size === 1);
    [...gates.values()][0]!();
    await waitFor(() => env.listBackgroundWork().length === 0);
    expect(events).toMatchObject([{ id, label: "evaluate candidate A" }]);
  });
});

describe("asking for a command's report", () => {
  it("a command that outlived its window reports its end once asked, one that reports already only once", async () => {
    const env = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const polled = idOf(
      await runTool(env, "exec_command", { cmd: "sleep 0.5; echo slow", yield_time_ms: 250 }),
      "process_id",
    );
    const launched = idOf(
      await runTool(env, "exec_command", { cmd: "sleep 0.2", run_in_background: true }),
      "process_id",
    );
    env.reportBackgroundWork([
      { kind: "command", id: polled },
      { kind: "command", id: launched },
      { kind: "command", id: "proc-unknown" },
    ]);
    expect(env.listBackgroundWork().every((w) => w.reports)).toBe(true);
    await waitFor(() => env.listBackgroundWork().length === 0);
    await waitFor(() => events.length === 2);
    await new Promise((r) => setTimeout(r, 50));
    expect(events.map((e) => e.id).sort()).toEqual([polled, launched].sort());
    expect(events.find((e) => e.id === polled)).toMatchObject({
      status: "completed",
      output: expect.stringContaining("slow"),
    });
  });

  it("a command that ended before the host asked is reported at once", async () => {
    const env = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const id = idOf(
      await runTool(env, "exec_command", { cmd: "sleep 0.4", yield_time_ms: 250 }),
      "process_id",
    );
    await waitFor(() => env.listBackgroundWork().length === 0);
    expect(events).toEqual([]);
    env.reportBackgroundWork([{ kind: "command", id }]);
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "command", id, status: "completed" });
  });

  it("a command that ended before the host asked, and has reported it, is not reported again", async () => {
    const env = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const id = idOf(
      await runTool(env, "exec_command", { cmd: "echo done", run_in_background: true }),
      "process_id",
    );
    await waitFor(() => events.length === 1);
    env.reportBackgroundWork([{ kind: "command", id }]);
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(1);
  });
});

describe("a command that is being stopped", () => {
  /** One that ignores the first signal of a stop, and so outlives it by a second. */
  async function stubborn() {
    const env = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const cmd = "trap '' TERM; while :; do sleep 0.05; done";
    const id = idOf(
      await runTool(env, "exec_command", { cmd, run_in_background: true }),
      "process_id",
    );
    const { pid } = env.listBackgroundCommands()[0]!;
    const gone = () =>
      waitFor(() => {
        try {
          process.kill(pid!, 0);
          return false;
        } catch {
          return true;
        }
      });
    return { env, events, id, cmd, gone };
  }

  it("stays listed, its report owed, until its process is gone", async () => {
    const { env, events, id, cmd } = await stubborn();
    env.killBackgroundCommand(id);
    expect(env.listBackgroundCommands()).toEqual([]);
    expect(env.listBackgroundWork()).toEqual([{ kind: "command", id, label: cmd, reports: true }]);
    expect(env.hasReportingBackgroundWork()).toBe(true);
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ id, status: "stopped" });
    expect(env.listBackgroundWork()).toEqual([]);
    expect(env.hasReportingBackgroundWork()).toBe(false);
  });

  it("silenced meanwhile, it ends without a report", async () => {
    const { env, events, id, gone } = await stubborn();
    env.killBackgroundCommand(id);
    env.silenceBackgroundWork(() => true);
    expect(env.hasReportingBackgroundWork()).toBe(false);
    await gone();
    await new Promise((r) => setTimeout(r, 100));
    expect(events).toEqual([]);
  });

  it("stopped by the model, it owes nothing and leaves the list at once", async () => {
    const { env, events, id, gone } = await stubborn();
    await runTool(env, "input_command", { process_id: id, kill: true });
    expect(env.listBackgroundWork()).toEqual([]);
    expect(env.hasReportingBackgroundWork()).toBe(false);
    await gone();
    expect(events).toEqual([]);
  });
});

describe("silencing background work", () => {
  it("takes back the reports owed since then, and leaves the ones owed before", async () => {
    const gates = new Map<string, () => void>();
    const env = await makeEnv(gates);
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const cmd = "until [ -e go ]; do sleep 0.02; done";
    const launch = async () =>
      idOf(await runTool(env, "exec_command", { cmd, run_in_background: true }), "process_id");
    const earlier = await launch();
    const polled = idOf(
      await runTool(env, "exec_command", { cmd, yield_time_ms: 250 }),
      "process_id",
    );
    await new Promise((r) => setTimeout(r, 5));
    const since = Date.now();
    const later = await launch();
    env.reportBackgroundWork([{ kind: "command", id: polled }]);
    const subagent = idOf(
      await runTool(env, "run_subagent", { prompt: "evaluate", run_in_background: true }),
      "subagent_id",
    );

    env.silenceBackgroundWork((owedSince) => owedSince >= since);
    // All of it keeps running and stays listed; the polled command is what it was before.
    expect(new Map(env.listBackgroundWork().map((w) => [w.id, w.reports]))).toEqual(
      new Map([
        [earlier, true],
        [polled, false],
        [later, false],
        [subagent, false],
      ]),
    );
    await runTool(env, "exec_command", { cmd: "touch go" });
    await waitFor(() => gates.has("evaluate"));
    gates.get("evaluate")!();
    await waitFor(() => env.listBackgroundWork().length === 0);
    await new Promise((r) => setTimeout(r, 100));
    expect(events.map((e) => e.id)).toEqual([earlier]);
  });

  it("goes by a subagent's round: one begun before still reports, the next one does not", async () => {
    const gates = new Map<string, () => void>();
    const env = await makeEnv(gates);
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const id = idOf(
      await runTool(env, "run_subagent", { prompt: "first", run_in_background: true }),
      "subagent_id",
    );
    const end = async (prompt: string) => {
      await waitFor(() => gates.has(prompt));
      gates.get(prompt)!();
      await waitFor(() => env.listBackgroundWork().length === 0);
      await new Promise((r) => setTimeout(r, 20));
    };
    await new Promise((r) => setTimeout(r, 5));
    const since = Date.now();
    env.silenceBackgroundWork((owedSince) => owedSince >= since);
    await end("first");
    await runTool(env, "input_subagent", { subagent_id: id, prompt: "second" });
    env.silenceBackgroundWork((owedSince) => owedSince >= since);
    await end("second");
    // A round of the user's own is owed to the parent from the moment the model steers it.
    await env.sendToBackgroundSubagent(CHILD, [userText("the user's own")]);
    await new Promise((r) => setTimeout(r, 5));
    const steered = Date.now();
    await runTool(env, "input_subagent", { subagent_id: id, prompt: "mind the tests" });
    expect(env.listBackgroundWork()).toMatchObject([{ id, reports: true }]);
    env.silenceBackgroundWork((owedSince) => owedSince >= steered);
    expect(env.listBackgroundWork()).toMatchObject([{ id, reports: false }]);
    await end("the user's own");
    expect(events.map((e) => e.label)).toEqual(["first"]);
  });
});

const META: SessionMetaPayload = {
  session_id: "session-work-1",
  provider: "custom",
  model_id: "m1",
  model_context_window: 1000,
  system_prompt: "sp",
  agent_state: "/tmp/state",
  workspace: "/tmp/w",
  source: "user",
};
const IMAGES = { imagesDir: "/tmp/scratchpad/session-work-1", modelHasVision: true } as const;

class ReplyLLM implements LLMInterface {
  async *streamGenerate(
    _params: GenerativeModelParameters,
  ): AsyncGenerator<AmspRecord, LLMOutcome> {
    yield assistantText("done");
    yield tokenUsage(emptyTokenCounts(), { cache_read: 0, cache_write: 0, output: 1, total: 2 });
    return { status: "completed" };
  }
}

/** An Environment with fixed background work, whose completion listener a test can fire. */
function fixedEnvironment(work: BackgroundWorkInfo[]): {
  environment: EnvironmentInterface;
  fire: (e: BackgroundTaskDoneEvent) => void;
  silenced: Array<(owedSince: number) => boolean>;
} {
  let listener: ((e: BackgroundTaskDoneEvent) => void) | null = null;
  const silenced: Array<(owedSince: number) => boolean> = [];
  return {
    environment: {
      listTools: async () => [],
      executeTool: async function* () {
        throw new Error("not used");
      },
      toolPermission: () => undefined,
      listBackgroundWork: () => work,
      silenceBackgroundWork: (which) => void silenced.push(which),
      setBackgroundTaskListener: (l) => (listener = l),
    },
    fire: (e) => listener?.(e),
    silenced,
  };
}

const done = (id: string, owedSince?: number): BackgroundTaskDoneEvent => ({
  kind: "command",
  id,
  label: "sleep",
  status: "completed",
  detail: "exit code 0",
  output: "",
  ...(owedSince !== undefined ? { owedSince } : {}),
});

describe("the Session's background work", () => {
  it("a stop hook is told the work still running when the Task ends", async () => {
    const work: BackgroundWorkInfo[] = [
      { kind: "command", id: "proc-1", label: "python eval.py", reports: true },
    ];
    const { environment } = fixedEnvironment(work);
    const seen: unknown[] = [];
    const session = new Session({
      meta: META,
      ...IMAGES,
      bootstrap: async () => ({ llm: new ReplyLLM() }),
      environment,
      hooks: {
        stop: [{ name: "probe", run: async (input) => void seen.push(input.backgroundWork) }],
      },
    });
    for await (const _ of session.run([userText("hi")])) void _;
    expect(seen).toEqual([work]);
  });

  it("silencing drops the queued reports owed since then and keeps the others", async () => {
    const { environment, fire, silenced } = fixedEnvironment([]);
    const session = new Session({
      meta: META,
      ...IMAGES,
      bootstrap: async () => ({ llm: new ReplyLLM() }),
      environment,
    });
    fire(done("proc-later", 100));
    fire(done("proc-earlier", 99));
    fire(done("proc-undated"));
    const which = (owedSince: number) => owedSince >= 100;
    session.silenceBackgroundWork(which);
    expect(silenced).toEqual([which]);
    const left = session.takeBackgroundNotices().map((m) => (m.payload as { text: string }).text);
    expect(left).toEqual([
      expect.stringContaining("id: proc-earlier"),
      expect.stringContaining("id: proc-undated"),
    ]);
  });
});
