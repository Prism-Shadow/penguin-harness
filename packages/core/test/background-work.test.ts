/**
 * The Session's background work as a stop hook and a host see it, and silencing it.
 *
 * - Given a command launched with `run_in_background`, it is listed as reporting; given one
 *   that merely outlived its foreground window, it is listed as polled only; once a command has
 *   exited it is not listed.
 * - Given a background subagent round, it is listed as reporting, and later reports, under what
 *   it was asked: not the caller's id that its prompt begins with.
 * - Given calls that say what they are for, the list goes by that: a command's, a subagent's, and
 *   then that of the follow-up which started its next round.
 * - Given a Task that ends while background work runs, the stop hook is told that work.
 * - Given a host that wants every end reported, a command that outlived its window reports, once,
 *   whether it ran already or is left running later, which the call then says; turned off again,
 *   a command left running is polled only. A subagent's round the host stops reports as well, as
 *   stopped, and only then; one the model stops does not. One whose report was taken back before
 *   reports after all, and one that the user started in the subagent does not.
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
  RunCutoff,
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
        async *run({ messages, signal }): AsyncGenerator<AmspRecord, RunCutoff | null> {
          const prompt = messages.map((m) => (m.payload as { text?: string }).text ?? "").join("");
          await new Promise<void>((resolve) => {
            gates.set(prompt, resolve);
            signal?.addEventListener("abort", () => resolve(), { once: true });
          });
          if (signal?.aborted) return { kind: "abort", errorCode: "user_abort" };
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
    const label = prompt.includes("held-out")
      ? "evaluate candidate A with the held-out set"
      : "evaluate candidate A";
    expect(env.listBackgroundWork()).toEqual([{ kind: "subagent", id, label, reports: true }]);
    await waitFor(() => gates.size === 1);
    [...gates.values()][0]!();
    await waitFor(() => env.listBackgroundWork().length === 0);
    expect(events).toMatchObject([{ id, label }]);
  });

  it("work goes under what its call is for, when the model says so", async () => {
    const gates = new Map<string, () => void>();
    const env = await makeEnv(gates);
    const labels = () => env.listBackgroundWork().map((w) => w.label);
    await runTool(env, "exec_command", {
      description: "Serve the report",
      cmd: "sleep 30",
      run_in_background: true,
    });
    const text = await runTool(env, "run_subagent", {
      description: "Evaluate candidate A",
      prompt: "Caller agent: default_agent\n\nRun the evaluation.",
      run_in_background: true,
    });
    expect(labels()).toEqual(["Serve the report", "Evaluate candidate A"]);
    await waitFor(() => gates.size === 1);
    [...gates.values()][0]!();
    await waitFor(() => labels().length === 1);
    await runTool(env, "input_subagent", {
      description: "Check the result again",
      subagent_id: idOf(text, "subagent_id"),
      prompt: "Once more.",
    });
    expect(labels()).toEqual(["Serve the report", "Check the result again"]);
  });
});

describe("reporting every end of background work", () => {
  // (It ends a moment after its last words: an exit does not wait for what is still in the pipe.)
  const cmd = "until [ -e go ]; do sleep 0.02; done; echo slow; sleep 0.1";

  it("takes in the commands that run already, and those a foreground call leaves running after that", async () => {
    const env = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const leave = () => runTool(env, "exec_command", { cmd, yield_time_ms: 250 });
    const before = await leave();
    expect(before).toContain("poll for output");
    const launched = await runTool(env, "exec_command", { cmd, run_in_background: true });
    env.reportAllBackgroundWork(true);
    const after = await leave();
    expect(after).toContain("its completion will arrive");
    env.reportAllBackgroundWork(true);
    expect(env.listBackgroundWork().map((w) => w.reports)).toEqual([true, true, true]);

    await runTool(env, "exec_command", { cmd: "touch go" });
    await waitFor(() => events.length === 3);
    await new Promise((r) => setTimeout(r, 50));
    const ids = [before, launched, after].map((text) => idOf(text, "process_id"));
    expect(events.map((e) => e.id).sort()).toEqual(ids.sort());
    expect(events.every((e) => e.status === "completed" && e.output.includes("slow"))).toBe(true);
  });

  it("turned off, a command left running is polled only again, and one that ended before it was on stays silent", async () => {
    const env = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    await runTool(env, "exec_command", { cmd: "sleep 0.4", yield_time_ms: 250 });
    await waitFor(() => env.listBackgroundWork().length === 0);
    env.reportAllBackgroundWork(true);
    env.reportAllBackgroundWork(false);
    const left = await runTool(env, "exec_command", { cmd: "sleep 0.4", yield_time_ms: 250 });
    expect(left).toContain("poll for output");
    await waitFor(() => env.listBackgroundWork().length === 0);
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toEqual([]);
  });

  it.each([
    ["the host stops it", true, [{ status: "stopped", detail: "stopped by the user" }]],
    ["the host stops it, with nobody asking for every end", false, []],
    ["the model stops it", true, []],
  ])("a subagent's round when %s", async (who, on, reported) => {
    const env = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    env.reportAllBackgroundWork(on);
    const id = idOf(
      await runTool(env, "run_subagent", { prompt: "evaluate", run_in_background: true }),
      "subagent_id",
    );
    if (who.startsWith("the host")) expect(env.abortBackgroundSubagentRun(CHILD)).toBe(true);
    else await runTool(env, "input_subagent", { subagent_id: id, abort: true });
    await waitFor(() => env.listBackgroundWork().length === 0);
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toMatchObject(reported);
    expect(events).toHaveLength(reported.length);
  });

  it("takes in a subagent whose report was taken back, and not the user's own round", async () => {
    const gates = new Map<string, () => void>();
    const env = await makeEnv(gates);
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    await runTool(env, "run_subagent", { prompt: "evaluate", run_in_background: true });
    env.silenceBackgroundWork(() => true);
    expect(env.listBackgroundWork()).toMatchObject([{ reports: false }]);
    const since = Date.now();
    env.reportAllBackgroundWork(true);
    expect(env.listBackgroundWork()).toMatchObject([{ reports: true }]);
    await waitFor(() => gates.has("evaluate"));
    gates.get("evaluate")!();
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "subagent", label: "evaluate" });
    expect(events[0]!.owedSince).toBeGreaterThanOrEqual(since);

    env.reportAllBackgroundWork(false);
    await env.sendToBackgroundSubagent(CHILD, [userText("the user's own")]);
    env.silenceBackgroundWork(() => true);
    env.reportAllBackgroundWork(true);
    expect(env.listBackgroundWork()).toMatchObject([{ reports: false }]);
    gates.get("the user's own")?.();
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
    env.reportAllBackgroundWork(true);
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
