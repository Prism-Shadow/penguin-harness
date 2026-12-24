/**
 * Behavior tests for background execution: `run_in_background` on exec_command /
 * run_subagent, detaching a call that is already executing (the Web App's per-card button),
 * the completion-report pipeline (Environment listener → Session notice queue → engine
 * boundary delivery), input_command's kill termination, and the `sender` marking on user
 * texts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Environment } from "../src/environment/index.js";
import { armCommandDoneReport } from "../src/environment/tools/exec-command.js";
import { ManagedSession } from "../src/environment/tools/command/index.js";
import {
  armSubagentDoneReport,
  createSubagentTool,
} from "../src/environment/tools/run-subagent.js";
import { createInputSubagentTool } from "../src/environment/tools/input-subagent.js";
import {
  ManagedSubagentSession,
  SubagentSessionManager,
} from "../src/environment/tools/subagent/index.js";
import { ContextEngine } from "../src/engine/context-engine.js";
import {
  requestEnd,
  assistantText,
  emptyTokenCounts,
  imageUrlMessage,
  isTaskRecord,
  partialText,
  toolCall,
  tokenUsage,
  userText,
} from "@prismshadow/amsp/records";
import {
  buildBackgroundTaskDoneMessage,
  isSteeredBackgroundNotice,
  parseBackgroundTaskDoneMessage,
  stripLeadingMarkerBlocks,
} from "@prismshadow/amsp/markers";
import { Session } from "../src/index.js";
import type {
  AmspRecord,
  SessionMetaPayload,
  TextPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  BackgroundTaskDoneEvent,
  EnvironmentInterface,
  GenerativeModelParameters,
  LLMInterface,
  LLMOutcome,
  SubagentHandle,
  SubagentRunner,
  ToolConfig,
  ToolDefinitionConfig,
  ToolDetachResult,
} from "../src/interfaces/index.js";
import { DETACHED_TOOL_NOTE_PREFIX } from "../src/interfaces/index.js";
import type { ToolExecutionContext } from "../src/environment/tools/types.js";

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function toolDef(name: string, extra: Partial<ToolDefinitionConfig> = {}): ToolDefinitionConfig {
  return {
    name,
    description: `${name} test`,
    permission: "rw",
    maxOutputLength: 16000,
    ...extra,
  };
}

function commandToolConfig(): ToolConfig {
  return {
    customTools: [
      toolDef("exec_command"),
      toolDef("input_command"),
      toolDef("kill_command"),
      toolDef("read_file", { permission: "r" }),
    ],
    mcpServers: [],
  };
}

interface FinalOutput {
  output: string;
  status?: string;
}

async function runTool(
  env: Environment,
  name: string,
  args: Record<string, unknown>,
): Promise<FinalOutput> {
  let last: AmspRecord | null = null;
  for await (const msg of env.executeTool({
    toolCall: toolCall({ name, arguments: JSON.stringify(args), toolCallId: `call_${name}` }),
  })) {
    if ((msg.payload as { type?: string }).type === "tool_call_output") last = msg;
  }
  const p = (last?.payload ?? {}) as { output?: string; status?: string };
  return { output: p.output ?? "", status: p.status };
}

/**
 * Runs a tool and detaches the call from outside the moment `when` holds against the output
 * seen so far — the Web App's button, fired while the call is still executing.
 */
async function runToolDetachedOn(
  env: Environment,
  name: string,
  args: Record<string, unknown>,
  when: (seen: string) => boolean,
): Promise<FinalOutput & { detach: ToolDetachResult | null; completeOutputs: number }> {
  const toolCallId = `call_${name}_detach`;
  let detach: ToolDetachResult | null = null;
  let seen = "";
  let completeOutputs = 0;
  let last: AmspRecord | null = null;
  for await (const msg of env.executeTool({
    toolCall: toolCall({ name, arguments: JSON.stringify(args), toolCallId }),
  })) {
    const p = msg.payload as { type?: string; output?: string };
    if (p.type === "tool_call_output") {
      completeOutputs += 1;
      last = msg;
    } else {
      seen += p.output ?? "";
    }
    if (detach === null && when(seen)) detach = env.detachToolCall(toolCallId);
  }
  const p = (last?.payload ?? {}) as { output?: string; status?: string };
  return { output: p.output ?? "", status: p.status, detach, completeOutputs };
}

function extractProcessId(output: string): string {
  const m = output.match(/process_id (proc-[0-9a-f]+)/);
  expect(m, `expected a process_id in: ${JSON.stringify(output)}`).toBeTruthy();
  return m![1]!;
}

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function makeEnv(): Promise<{ env: Environment; dir: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "penguin-bg-"));
  const env = new Environment({ workspaceDir: dir, toolConfig: commandToolConfig() });
  cleanups.push(async () => {
    env.dispose();
    // Retries: background commands keep this dir as their cwd, and on Windows a just-killed
    // process releases that lock asynchronously — an immediate recursive rm hits EBUSY.
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  return { env, dir };
}

/** Waits until the predicate holds (events arrive from real process exits). */
async function waitFor(pred: () => boolean, timeoutMs = 5000): Promise<void> {
  await vi.waitFor(
    () => {
      if (!pred()) throw new Error("condition not met yet");
    },
    { timeout: timeoutMs, interval: 20 },
  );
}

// ---------------------------------------------------------------------------
// Marker block and sender field
// ---------------------------------------------------------------------------

describe("[background_task_done] marker and the sender field", () => {
  it("build/parse round-trips the completion facts and the body", () => {
    const text = buildBackgroundTaskDoneMessage(
      { kind: "command", id: "proc-12ab34cd", status: "failed", detail: "exit code 2" },
      "`pnpm test` — exit code 2\n\ntail output",
    );
    const parsed = parseBackgroundTaskDoneMessage(text);
    expect(parsed).not.toBeNull();
    expect(parsed!.done).toEqual({
      kind: "command",
      id: "proc-12ab34cd",
      status: "failed",
      detail: "exit code 2",
    });
    expect(parsed!.rest).toBe("`pnpm test` — exit code 2\n\ntail output");
    // Detail omitted -> parsed back as empty.
    const bare = buildBackgroundTaskDoneMessage(
      { kind: "subagent", id: "subagent-1", status: "completed", detail: "" },
      "",
    );
    expect(parseBackgroundTaskDoneMessage(bare)!.done.detail).toBe("");
  });

  it("stamps and parses the steering delivery field; unstamped blocks read as task input", () => {
    const steered = buildBackgroundTaskDoneMessage(
      { kind: "command", id: "proc-1", status: "completed", detail: "", delivery: "steering" },
      "body",
    );
    expect(parseBackgroundTaskDoneMessage(steered)!.done.delivery).toBe("steering");
    expect(isSteeredBackgroundNotice(steered)).toBe(true);
    // The unstamped form (idle delivery, and every pre-stamp Trace) has no delivery field.
    const plain = buildBackgroundTaskDoneMessage(
      { kind: "command", id: "proc-1", status: "completed", detail: "" },
      "body",
    );
    expect(plain).not.toContain("delivery:");
    expect(parseBackgroundTaskDoneMessage(plain)!.done.delivery).toBeUndefined();
    expect(isSteeredBackgroundNotice(plain)).toBe(false);
    expect(isSteeredBackgroundNotice("plain user text")).toBe(false);
  });

  it("only parses as a leading block, and the title stripper removes it", () => {
    const block = buildBackgroundTaskDoneMessage(
      { kind: "command", id: "proc-1", status: "completed", detail: "" },
      "body",
    );
    expect(parseBackgroundTaskDoneMessage(`hello\n${block}`)).toBeNull();
    expect(stripLeadingMarkerBlocks(block)).toBe("body");
  });

  it("a stopped status reads as a deliberate stop, with the do-not-restart instruction", () => {
    const stopped = buildBackgroundTaskDoneMessage(
      { kind: "command", id: "proc-12ab34cd", status: "stopped", detail: "stopped by SIGTERM" },
      "`pnpm dev` — stopped by SIGTERM",
    );
    expect(parseBackgroundTaskDoneMessage(stopped)!.done).toMatchObject({
      status: "stopped",
      detail: "stopped by SIGTERM",
    });
    expect(stopped).toContain("Do not restart it unless you are asked to.");
    // Everything else keeps the plain "has finished" lead — a real failure still asks to be
    // reacted to.
    const failed = buildBackgroundTaskDoneMessage(
      { kind: "command", id: "proc-12ab34cd", status: "failed", detail: "exit code 2" },
      "",
    );
    expect(failed).toContain("has finished.");
    expect(failed).not.toContain("Do not restart");
  });

  it("userText marks non-human senders and leaves human input unmarked", () => {
    expect((userText("hi").payload as TextPayload).sender).toBeUndefined();
    expect((userText("hi", "user").payload as TextPayload).sender).toBeUndefined();
    expect((userText("hi", "parent_agent").payload as TextPayload).sender).toBe("parent_agent");
    expect((userText("hi", "harness").payload as TextPayload).sender).toBe("harness");
    expect((userText("hi", "server").payload as TextPayload).sender).toBe("server");
  });
});

// ---------------------------------------------------------------------------
// exec_command run_in_background + kill_command
// ---------------------------------------------------------------------------

describe("exec_command run_in_background", () => {
  it("returns a process_id immediately and reports completion with the output tail", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const res = await runTool(env, "exec_command", {
      cmd: "printf 'bg output'; exit 0",
      run_in_background: true,
    });
    expect(res.status).toBe("completed");
    const id = extractProcessId(res.output);
    expect(res.output).toContain("will arrive as a user message");
    await waitFor(() => events.length === 1);
    const e = events[0]!;
    expect(e).toMatchObject({ kind: "command", id, status: "completed", detail: "exit code 0" });
    expect(e.output).toContain("bg output");
    expect(e.label).toContain("printf 'bg output'");
  });

  it("reports a non-zero exit as failed with the exit code", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    await runTool(env, "exec_command", { cmd: "exit 3", run_in_background: true });
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ status: "failed", detail: "exit code 3" });
  });

  it("buffers events fired before the listener attaches", async () => {
    const { env } = await makeEnv();
    const res = await runTool(env, "exec_command", {
      cmd: "printf early; exit 0",
      run_in_background: true,
    });
    extractProcessId(res.output);
    // Let the process exit with no listener attached, then attach.
    await new Promise((r) => setTimeout(r, 300));
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    await waitFor(() => events.length === 1);
    expect(events[0]!.output).toContain("early");
  });

  it("input_command kill terminates a running background command without a completion report", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const res = await runTool(env, "exec_command", {
      cmd: "printf 'pre http://localhost:5199/\\n'; sleep 30",
      run_in_background: true,
    });
    const id = extractProcessId(res.output);
    // Wait for the pre-kill output to reach the session buffer kill_command drains. A fixed
    // sleep raced the pipe on loaded Windows runners, and that buffer is not readable without
    // draining it — so wait on the URL scanner instead: ManagedSession pushes each chunk to
    // the scanner immediately before appending it to that buffer, so a detected serviceUrl
    // proves the line is already buffered.
    await waitFor(() => env.listBackgroundCommands().some((p) => p.serviceUrl !== undefined));
    const killed = await runTool(env, "input_command", { process_id: id, kill: true });
    expect(killed.status).toBe("completed");
    expect(killed.output).toContain("pre");
    expect(killed.output).toContain(`process ${id} killed`);
    // The kill-caused exit must not masquerade as a task completion.
    await new Promise((r) => setTimeout(r, 400));
    expect(events).toHaveLength(0);
    // And the session is gone from the registry.
    const again = await runTool(env, "input_command", { process_id: id, kill: true });
    expect(again.status).toBe("fatal");
  });

  it("input_command kill fails on an unknown process_id; the legacy kill_command name is an unknown tool", async () => {
    const { env } = await makeEnv();
    const res = await runTool(env, "input_command", { process_id: "proc-deadbeef", kill: true });
    expect(res.status).toBe("fatal");
    expect(res.output).toContain("unknown process_id");
    // A stale stored config may still carry the removed tool; the registry no longer
    // assembles it, so a model call collapses to the standard unknown-tool failure.
    const legacy = await runTool(env, "kill_command", { process_id: "proc-deadbeef" });
    expect(legacy.status).toBe("fatal");
    expect(legacy.output).toContain("Unknown tool: kill_command");
  });

  it.skipIf(process.platform === "win32")(
    "a stop signal from outside reports stopped, not a signal failure",
    async () => {
      const { env } = await makeEnv();
      const events: BackgroundTaskDoneEvent[] = [];
      env.setBackgroundTaskListener((e) => events.push(e));
      await runTool(env, "exec_command", { cmd: "sleep 30", run_in_background: true });
      const pid = env.listBackgroundCommands()[0]!.pid!;
      // Nobody told the harness: a Ctrl-C in a terminal sharing the group, a pkill, a
      // supervisor stopping a dev server. Only the signal itself says it was deliberate —
      // and read as a crash, the model's next move is to start the thing back up.
      process.kill(pid, "SIGTERM");
      await waitFor(() => events.length === 1);
      expect(events[0]).toMatchObject({ status: "stopped", detail: "stopped by SIGTERM" });
    },
  );

  it("the host's stop button still reports — as stopped, not as a signal failure", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const res = await runTool(env, "exec_command", { cmd: "sleep 30", run_in_background: true });
    const id = extractProcessId(res.output);
    // The user's stop from the Web App's process list: the conversation still hears about it
    // — the dev server it started is down — it just must not hear "failed".
    expect(env.killBackgroundCommand(id)).toBe(true);
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ id, status: "stopped" });
    expect(env.killBackgroundCommand(id)).toBe(false);
  });

  it("a harness-forced stop (capacity eviction, idle reap) reports stopped", async () => {
    // Those two paths kill through the registry rather than CommandSessionManager.kill, so
    // their report stays armed — and must not blame the process for a stop the harness
    // itself asked for, whatever the platform turns that kill into.
    const { dir } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    const session = new ManagedSession({ cmd: "sleep 30", cwd: dir, env: process.env });
    cleanups.push(() => session.killHard());
    armCommandDoneReport(session, "proc-evicted", { backgroundDone: (e) => events.push(e) });
    session.kill();
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ id: "proc-evicted", status: "stopped" });
  });

  it("dispose suppresses pending completion reports", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "penguin-bg-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
    const env = new Environment({ workspaceDir: dir, toolConfig: commandToolConfig() });
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    await runTool(env, "exec_command", { cmd: "sleep 30", run_in_background: true });
    env.dispose(); // kills the process; its exit must not report
    await new Promise((r) => setTimeout(r, 400));
    expect(events).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Detaching an executing call (the Web App's per-card button)
// ---------------------------------------------------------------------------

describe("detaching an executing tool call", () => {
  it("ends the call as completed with a process_id, kills nothing, and closes out exactly once", async () => {
    const { env } = await makeEnv();
    const res = await runToolDetachedOn(
      env,
      "exec_command",
      // A yield window far longer than the test: the promotion below can only be the detach.
      { cmd: "printf 'before\\n'; sleep 0.3; printf 'after\\n'; sleep 30", yield_time_ms: 60000 },
      (seen) => seen.includes("before"),
    );
    expect(res.detach).toBe("detached");
    // A detach is not an interruption: no aborted stop reason, no interruption marker.
    expect(res.status).toBe("completed");
    expect(res.output).not.toContain("[interrupted");
    expect(res.output).toContain(DETACHED_TOOL_NOTE_PREFIX);
    // Exactly one complete tool_call_output, so the engine's loop closes normally.
    expect(res.completeOutputs).toBe(1);
    // Whatever had been collected stays in this call's output.
    expect(res.output).toContain("before");

    // The process was NOT killed: it is registered, running, and still producing output that
    // a later input_command poll picks up.
    const id = extractProcessId(res.output);
    expect(env.listBackgroundCommands().find((p) => p.processId === id)?.running).toBe(true);
    const polled = await runTool(env, "input_command", { process_id: id, yield_time_ms: 1500 });
    expect(polled.output).toContain("after");
  });

  it("reports the detached command's completion as a background task", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const res = await runToolDetachedOn(
      env,
      "exec_command",
      { cmd: "printf 'before\\n'; sleep 0.4; printf 'done\\n'; exit 0", yield_time_ms: 60000 },
      (seen) => seen.includes("before"),
    );
    const id = extractProcessId(res.output);
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "command", id, status: "completed" });
    expect(events[0]!.output).toContain("done");
  });

  it("moves a long input_command wait to the background: the process keeps running and reports its exit once", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    // Promoted by its yield deadline, so nothing reports its exit yet: the model was polling.
    const launched = await runTool(env, "exec_command", {
      cmd: "printf 'start\\n'; sleep 0.3; printf 'poll me\\n'; sleep 0.8; printf 'finished\\n'",
      yield_time_ms: 100,
    });
    const id = extractProcessId(launched.output);

    const polled = await runToolDetachedOn(
      env,
      "input_command",
      // A yield window far longer than the test: the early return can only be the detach.
      { process_id: id, yield_time_ms: 60000 },
      (seen) => seen.includes("poll me"),
    );
    expect(polled.detach).toBe("detached");
    expect(polled.status).toBe("completed");
    expect(polled.completeOutputs).toBe(1);
    expect(polled.output).not.toContain("[interrupted");
    expect(polled.output).toContain(`${DETACHED_TOOL_NOTE_PREFIX} with process_id ${id}`);
    expect(env.listBackgroundCommands().find((p) => p.processId === id)?.running).toBe(true);

    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "command", id, status: "completed" });
    expect(events[0]!.output).toContain("finished");
    await new Promise((r) => setTimeout(r, 100));
    expect(events).toHaveLength(1);
  });

  it("a moved poll of a run_in_background process still reports its exit exactly once", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const launched = await runTool(env, "exec_command", {
      cmd: "printf 'poll me\\n'; sleep 0.5; printf 'finished\\n'",
      run_in_background: true,
    });
    const id = extractProcessId(launched.output);
    const polled = await runToolDetachedOn(
      env,
      "input_command",
      { process_id: id, yield_time_ms: 60000 },
      (seen) => seen.includes("poll me"),
    );
    expect(polled.output).toContain(DETACHED_TOOL_NOTE_PREFIX);
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "command", id, status: "completed" });
    await new Promise((r) => setTimeout(r, 100));
    expect(events).toHaveLength(1);
  });

  it("answers not_running for an unknown or finished call, and not_detachable for a tool with no background form", async () => {
    const { env, dir } = await makeEnv();
    expect(env.detachToolCall("call_nobody")).toBe("not_running");

    await writeFile(path.join(dir, "note.txt"), "a line to read\n");
    // A file read has no work to hand back, so the call is refused rather than silently
    // ending early.
    const read = await runToolDetachedOn(env, "read_file", { file_path: "note.txt" }, (seen) =>
      seen.includes("a line to read"),
    );
    expect(read.detach).toBe("not_detachable");
    expect(read.status).toBe("completed");
    // The call is over: its detach channel is gone with it.
    expect(env.detachToolCall("call_read_file_detach")).toBe("not_running");
  });
});

describe("background-state listener", () => {
  it("pings on a background launch, again when the process exits, and on a kill", async () => {
    const { env } = await makeEnv();
    let pings = 0;
    env.setBackgroundStateListener(() => {
      pings += 1;
    });
    const res = await runTool(env, "exec_command", {
      cmd: "printf done; exit 0",
      run_in_background: true,
    });
    extractProcessId(res.output);
    // Registration pinged synchronously, inside the launching call.
    expect(pings).toBeGreaterThanOrEqual(1);
    // The exit pings on its own: the row stays listed (exited) but leaves the running set.
    await waitFor(() => env.listBackgroundCommands().every((p) => !p.running));
    await waitFor(() => pings >= 2);

    const settled = pings;
    const long = await runTool(env, "exec_command", { cmd: "sleep 30", run_in_background: true });
    const id = extractProcessId(long.output);
    expect(pings).toBe(settled + 1);
    // A deliberate kill disarms the completion report but not this: the registry removal
    // pings synchronously, and the group's later exit adds nothing the host has to act on.
    const killed = await runTool(env, "input_command", { process_id: id, kill: true });
    expect(killed.status).toBe("completed");
    expect(pings).toBeGreaterThan(settled + 1);
    expect(env.listBackgroundCommands().find((p) => p.processId === id)).toBeUndefined();
  });

  it("pings when a subagent is promoted to the background and when its round settles", async () => {
    const gates = new Map<string, () => void>();
    const runner = runnerOf(async function* ({ prompt }) {
      await new Promise<void>((r) => gates.set(prompt, r));
      yield withHop(assistantText(`answer to: ${prompt}`));
    });
    const dir = await mkdtemp(path.join(tmpdir(), "penguin-bg-"));
    const env = new Environment({
      workspaceDir: dir,
      toolConfig: { customTools: [SUB_DEF], mcpServers: [] },
      services: { subagentRunner: runner },
    });
    cleanups.push(async () => {
      env.dispose();
      await rm(dir, { recursive: true, force: true });
    });
    let pings = 0;
    env.setBackgroundStateListener(() => {
      pings += 1;
    });
    const res = await runTool(env, "run_subagent", { prompt: "bg task", run_in_background: true });
    expect(res.status).toBe("completed");
    expect(pings).toBeGreaterThanOrEqual(1);
    // Promoted (it holds a subagent_id) and mid-round: what a host counts as a background subagent.
    expect(env.listBackgroundSubagents()).toMatchObject([{ running: true }]);
    expect(env.listBackgroundSubagents()[0]!.subagentId).not.toBeNull();

    const launched = pings;
    await waitFor(() => gates.has("bg task"));
    gates.get("bg task")!();
    await waitFor(() => !env.hasRunningBackgroundSubagents());
    // The round settling rides the same listener as the registry changes: one subscription
    // hears everything that moves the count.
    expect(pings).toBeGreaterThan(launched);
    expect(env.listBackgroundSubagents()).toMatchObject([{ running: false }]);

    // Disposal is silent: the Session has ended, and its registries emptying is not news.
    const beforeDispose = pings;
    env.dispose();
    expect(pings).toBe(beforeDispose);
  });
});

// ---------------------------------------------------------------------------
// run_subagent run_in_background + kill_subagent (fake runner)
// ---------------------------------------------------------------------------

const SUB_DEF = toolDef("run_subagent");
const SUB_INPUT_DEF = toolDef("input_subagent");
const CTX: ToolExecutionContext = { workspaceDir: "/tmp/ws", toolCallId: "call_1" };
const HOP = "session-child-12ab34cd";

type RunInput = { prompt: string; signal?: AbortSignal; approve?: ApproveFn };

/**
 * Test fakes still talk in prompt strings; the contract now takes the AmspRecord list a
 * Session's `run` takes, so the adapters below unwrap it once (see SubagentHandle.run).
 */
const promptOf = (messages: AmspRecord[]): string =>
  messages.map((m) => (m.payload as { text?: string }).text ?? "").join("");

function runnerOf(run: (input: RunInput) => AsyncGenerator<AmspRecord>): SubagentRunner {
  return {
    async spawn() {
      // Mirrors the composition layer's one-shot meta seam (SubagentHandle.takeMeta).
      let metaSent = false;
      const handle: SubagentHandle = {
        sessionId: HOP,
        takeMeta() {
          if (metaSent) return null;
          metaSent = true;
          return withHop({
            timestamp: new Date().toISOString(),
            type: "session_meta",
            payload: { session_id: HOP },
          } as unknown as AmspRecord);
        },
        run: ({ messages, ...rest }) => run({ prompt: promptOf(messages), ...rest }),
        dispose() {},
      };
      return handle;
    },
  };
}

async function drive(
  tool: ReturnType<typeof createSubagentTool>,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext = CTX,
): Promise<{ output: string; status?: string; note: string; yielded: AmspRecord[] }> {
  const gen = tool.execute(args, ctx);
  let output = "";
  const yielded: AmspRecord[] = [];
  for (;;) {
    const res = await gen.next();
    if (res.done) {
      const r = res.value ?? undefined;
      return { output, status: r?.status, note: r?.note ?? "", yielded };
    }
    yielded.push(res.value);
    const p = res.value.payload as { type?: string; event_type?: string; output?: string };
    if (p.type === "partial_tool_call_output" && p.event_type === "delta" && p.output) {
      output += p.output;
    }
  }
}

function extractSubagentId(text: string): string {
  const m = text.match(/subagent_id ([0-9a-f]{8})/);
  expect(m, `expected a subagent_id in: ${JSON.stringify(text)}`).toBeTruthy();
  return m![1]!;
}

describe("run_subagent run_in_background", () => {
  it("returns a subagent_id immediately and reports each round's completion", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    // Each round blocks on its own gate, so the test controls when a round settles.
    const gates = new Map<string, () => void>();
    const runner = runnerOf(async function* ({ prompt }) {
      await new Promise<void>((r) => gates.set(prompt, r));
      yield withHop(partialText("delta", `answer to: ${prompt}`));
      yield withHop(assistantText(`answer to: ${prompt}`));
    });
    const events: BackgroundTaskDoneEvent[] = [];
    const services = {
      subagentRunner: runner,
      subagentSessions: manager,
      backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e),
    };
    const tool = createSubagentTool(SUB_DEF, services);
    const res = await drive(tool, {
      prompt: "long analysis task",
      run_in_background: true,
    });
    expect(res.status).toBe("completed");
    const id = extractSubagentId(res.note);
    expect(res.note).toContain("will arrive as a user message");
    // The child's session_meta is forwarded at launch (origin-tagged), so the frontend's
    // subagents panel and the server's registry learn of it before any poll.
    const metas = res.yielded.filter((m) => m.type === "session_meta");
    expect(metas).toHaveLength(1);
    expect(metas[0]!.origin).toEqual([HOP]);
    expect(events).toHaveLength(0); // still running behind the gate
    // A mid-round child pins its Session's runtime entry against idle eviction: evicting it
    // would strand the completion report and the live message stream.
    expect(manager.hasRunning()).toBe(true);
    await waitFor(() => gates.has("long analysis task"));
    gates.get("long analysis task")!();
    await waitFor(() => events.length === 1);
    expect(manager.hasRunning()).toBe(false);
    expect(events[0]).toMatchObject({ kind: "subagent", id, status: "completed" });
    expect(events[0]!.output).toContain("answer to: long analysis task");
    expect(events[0]!.label).toBe("long analysis task");

    // A follow-up round through input_subagent returns at once and reports again on settle,
    // carrying the answer the call never waited for.
    const input = createInputSubagentTool(SUB_INPUT_DEF, services);
    const follow = await drive(input, { subagent_id: id, prompt: "second round" });
    expect(follow.status).toBe("completed");
    expect(follow.note).toContain("still running");
    await waitFor(() => gates.has("second round"));
    gates.get("second round")!();
    await waitFor(() => events.length === 2);
    expect(events[1]!.output).toContain("answer to: second round");
  });

  it("a HOST-started round stays silent: no completion report for the user's own message", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const gates = new Map<string, () => void>();
    const runner = runnerOf(async function* ({ prompt }) {
      await new Promise<void>((r) => gates.set(prompt, r));
      yield withHop(partialText("delta", `answer to: ${prompt}`));
      yield withHop(assistantText(`answer to: ${prompt}`));
    });
    const events: BackgroundTaskDoneEvent[] = [];
    const services = {
      subagentRunner: runner,
      subagentSessions: manager,
      backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e),
    };
    const tool = createSubagentTool(SUB_DEF, services);
    const res = await drive(tool, { prompt: "dispatched work", run_in_background: true });
    const id = extractSubagentId(res.note);
    await waitFor(() => gates.has("dispatched work"));
    gates.get("dispatched work")!();
    await waitFor(() => events.length === 1);

    // The user messages the idle child from the panel: their conversation, not dispatched
    // work — the parent must not be notified when it settles.
    const session = manager.get(id)!;
    session.startRun([userText("user says hi")], { suppressDoneReport: true });
    await waitFor(() => gates.has("user says hi"));
    gates.get("user says hi")!();
    await waitFor(() => !session.running);
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(1);

    // The next MODEL-initiated round reports again (the watcher stayed armed).
    const input = createInputSubagentTool(SUB_INPUT_DEF, services);
    const follow = await drive(input, { subagent_id: id, prompt: "model round" });
    expect(follow.status).toBe("completed");
    await waitFor(() => gates.has("model round"));
    gates.get("model round")!();
    await waitFor(() => events.length === 2);
    expect(events[1]!.output).toContain("answer to: model round");
  });

  it("input_subagent abort ends a running background round without a completion report", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const runner = runnerOf(async function* ({ signal }) {
      await new Promise<void>((resolve) => {
        if (signal?.aborted) return resolve();
        signal?.addEventListener("abort", () => resolve(), { once: true });
      });
      yield withHop(assistantText("late"));
    });
    const events: BackgroundTaskDoneEvent[] = [];
    const services = {
      subagentRunner: runner,
      subagentSessions: manager,
      backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e),
    };
    const tool = createSubagentTool(SUB_DEF, services);
    const res = await drive(tool, { prompt: "will be aborted", run_in_background: true });
    const id = extractSubagentId(res.note);
    const input = createInputSubagentTool(SUB_INPUT_DEF, services);
    const stopped = await drive(input, { subagent_id: id, abort: true, yield_time_ms: 3000 });
    expect(stopped.output).toContain(`aborting subagent ${id}'s current run`);
    expect(stopped.note).toContain(`subagent idle with subagent_id ${id}`);
    // The session survives — a subagent has no kill notion, only its rounds end.
    expect(manager.get(id)).toBeDefined();
    // The abort-caused settle must not masquerade as a task completion.
    await new Promise((r) => setTimeout(r, 100));
    expect(events).toHaveLength(0);
  });

  it("a failing background subagent still reports (status failed) and taps its messages live", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const runner = runnerOf(async function* () {
      // A child-session failure surfaces as its origin-tagged terminal record plus the
      // run's return value (Session.run's contract), never a throw.
      yield withHop(requestEnd("retryable", { attempt: 6, errorMessage: "socket hang up" }));
      return {
        kind: "llm_failure" as const,
        errorCode: "network" as const,
        errorMessage: "socket hang up",
      };
    });
    const events: BackgroundTaskDoneEvent[] = [];
    const tapped: AmspRecord[] = [];
    const services = {
      subagentRunner: runner,
      subagentSessions: manager,
      backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e),
      backgroundForward: (m: AmspRecord) => tapped.push(m),
    };
    const tool = createSubagentTool(SUB_DEF, services);
    const res = await drive(tool, { prompt: "will fail", run_in_background: true });
    extractSubagentId(res.note);
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "subagent", status: "failed" });
    expect(events[0]!.detail).toContain("socket hang up");
    // The failure record reached the live tap too (origin-tagged), not a poll buffer.
    expect(tapped.some((m) => (m.payload as { type?: string }).type === "request_end")).toBe(true);
  });

  it("a background child's approvals resolve through the launching call's standing sink", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const decisions: string[] = [];
    const runner = runnerOf(async function* ({ approve }) {
      const tc = withHop(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }));
      const d = await approve!(tc as AmspRecord<ToolCallPayload>);
      decisions.push(d);
      yield withHop(partialText("delta", `approved:${d}`));
    });
    const events: BackgroundTaskDoneEvent[] = [];
    const services = {
      subagentRunner: runner,
      subagentSessions: manager,
      backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e),
    };
    const tool = createSubagentTool(SUB_DEF, services);
    const approveSpy: ApproveFn = async () => "allow";
    const res = await drive(
      tool,
      { prompt: "needs approval", run_in_background: true },
      { ...CTX, approve: approveSpy },
    );
    extractSubagentId(res.note);
    // Without the standing sink this parks forever: the child's first approval request has
    // no collect window to consult through.
    await waitFor(() => decisions.length === 1);
    expect(decisions[0]).toBe("allow");
    await waitFor(() => events.length === 1);
    expect(events[0]!.status).toBe("completed");
  });

  it("a detached child keeps running, inherits the call's approval sink and message tap, and reports on settle", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const decisions: string[] = [];
    const gates = new Map<string, () => void>();
    const runner = runnerOf(async function* ({ prompt, approve }) {
      // Parked until the test releases it, so the detach lands mid-round.
      await new Promise<void>((r) => gates.set(prompt, r));
      const tc = withHop(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }));
      decisions.push(await approve!(tc as AmspRecord<ToolCallPayload>));
      yield withHop(partialText("delta", "child answer"));
      yield withHop(assistantText("child answer"));
    });
    const events: BackgroundTaskDoneEvent[] = [];
    const tapped: AmspRecord[] = [];
    const services = {
      subagentRunner: runner,
      subagentSessions: manager,
      backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e),
      backgroundForward: (m: AmspRecord) => tapped.push(m),
    };
    const tool = createSubagentTool(SUB_DEF, services);
    const approveSpy: ApproveFn = async () => "allow";
    const detach = new AbortController();
    const timer = setTimeout(() => detach.abort(), 50);
    const res = await drive(
      tool,
      // A yield window far longer than the test: the promotion can only be the detach.
      { prompt: "long job", yield_time_ms: 60000 },
      { ...CTX, approve: approveSpy, detachSignal: detach.signal },
    );
    clearTimeout(timer);
    // Not an interruption: the call completes with a handle, and the child is still alive.
    expect(res.status).toBe("completed");
    expect(res.note).toContain(DETACHED_TOOL_NOTE_PREFIX);
    const id = extractSubagentId(res.note);
    expect(manager.hasRunning()).toBe(true);

    await waitFor(() => gates.has("long job"));
    gates.get("long job")!();
    // Without the standing sink handed over at detach time, this parks forever: no collect
    // window will ever attach another one.
    await waitFor(() => decisions.length === 1);
    expect(decisions[0]).toBe("allow");
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "subagent", id, status: "completed" });
    // And its messages keep streaming to the host past the launching turn's end.
    expect(tapped.some((m) => (m.payload as { type?: string }).type === "text")).toBe(true);
  });

  it("a detached child with a queued approval is not reported as something to poll for", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const decisions: string[] = [];
    const runner = runnerOf(async function* ({ approve }) {
      const tc = withHop(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }));
      decisions.push(await approve!(tc as AmspRecord<ToolCallPayload>));
      yield withHop(assistantText("child answer"));
    });
    const tool = createSubagentTool(SUB_DEF, {
      subagentRunner: runner,
      subagentSessions: manager,
    });
    // The user has not answered yet, so the request is still queued when the detach lands:
    // pendingApprovals is 1 at the moment the note is written.
    let asked = false;
    let held = true;
    const approveSpy: ApproveFn = async () => {
      asked = true;
      await waitFor(() => !held);
      return "allow";
    };
    const detach = new AbortController();
    void waitFor(() => asked).then(() => detach.abort());
    const res = await drive(
      tool,
      { prompt: "long job", yield_time_ms: 60000 },
      { ...CTX, approve: approveSpy, detachSignal: detach.signal },
    );
    expect(res.note).toContain(DETACHED_TOOL_NOTE_PREFIX);
    // The standing sink attached at detach time carries that request to the user itself, so
    // the note must not send the model off to poll for it (a run_in_background launch and a
    // deadline promotion say nothing either).
    expect(res.note).not.toContain("poll to review");
    held = false;
    await waitFor(() => decisions.length === 1);
    expect(decisions[0]).toBe("allow");
  });

  it("a foreground run that outlives its window reports its completion as a notice, with no poll", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const decisions: string[] = [];
    let release!: () => void;
    const parked = new Promise<void>((r) => (release = r));
    const runner = runnerOf(async function* ({ approve }) {
      // Still working when the window closes; its read-write tool asks only afterwards.
      await parked;
      const tc = withHop(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" }));
      decisions.push(await approve!(tc as AmspRecord<ToolCallPayload>));
      yield withHop(assistantText("found 12 TODOs"));
    });
    const events: BackgroundTaskDoneEvent[] = [];
    const tool = createSubagentTool(SUB_DEF, {
      subagentRunner: runner,
      subagentSessions: manager,
      backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e),
    });
    const res = await drive(
      tool,
      { prompt: "count the TODOs", yield_time_ms: 250 },
      { ...CTX, approve: async () => "allow" },
    );
    // Promoted at the deadline, not moved by the user: the running note the web chip and the
    // Trace readers parse, telling the model the result comes on its own.
    expect(res.status).toBe("completed");
    const id = extractSubagentId(res.note);
    expect(res.note.startsWith(`[subagent running with subagent_id ${id};`)).toBe(true);
    expect(res.note).toContain("[background_task_done]");
    expect(res.note).not.toContain(DETACHED_TOOL_NOTE_PREFIX);

    // Nobody polls. The child's approval still reaches the human through the launching call's
    // callback, and its completion arrives once, labelled with the round's prompt.
    release();
    await waitFor(() => decisions.length === 1);
    expect(decisions[0]).toBe("allow");
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({
      kind: "subagent",
      id,
      status: "completed",
      label: "count the TODOs",
      output: "found 12 TODOs",
    });
  });

  it("a foreground run waits one minute by default before moving to the background", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    cleanups.push(() => {
      vi.useRealTimers();
    });
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const runner = runnerOf(async function* ({ signal }) {
      yield withHop(partialText("delta", "working"));
      await new Promise<void>((r) => signal?.addEventListener("abort", () => r(), { once: true }));
    });
    const tool = createSubagentTool(SUB_DEF, { subagentRunner: runner, subagentSessions: manager });
    let settled: { note: string } | undefined;
    void drive(tool, { prompt: "long job" }).then((r) => (settled = r));
    await vi.advanceTimersByTimeAsync(59_000);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(settled?.note).toContain("[subagent running with subagent_id");
  });

  it("input_subagent fails on an id this conversation never allocated (nothing to resume)", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const input = createInputSubagentTool(SUB_INPUT_DEF, { subagentSessions: manager });
    const res = await drive(input, { subagent_id: "subagent-deadbeef" });
    expect(res.status).toBe("fatal");
    expect(res.output).toContain("unknown subagent_id");
  });
});

/** Tags a message with the child hop, as the SubagentHandle contract requires. */
function withHop<M extends AmspRecord>(msg: M): M {
  return { ...msg, origin: [HOP] };
}

// ---------------------------------------------------------------------------
// Engine boundary delivery of queued notices
// ---------------------------------------------------------------------------

/** A fake LLM that always answers with a plain final reply (no tool calls). */
class ReplyLLM implements LLMInterface {
  calls = 0;
  inputs: AmspRecord[][] = [];
  async *streamGenerate(params: GenerativeModelParameters): AsyncGenerator<AmspRecord, LLMOutcome> {
    this.calls += 1;
    this.inputs.push(params.newMessages);
    yield assistantText(`reply ${this.calls}`);
    yield tokenUsage(emptyTokenCounts(), { cache_read: 0, cache_write: 0, output: 1, total: 2 });
    return { status: "completed" };
  }
}

const idleEnvironment: EnvironmentInterface = {
  listTools: async () => [],
  executeTool: async function* () {
    throw new Error("not used");
  },
  toolPermission: () => undefined,
};

const allow: ApproveFn = async () => "allow";

describe("ContextEngine background-notice delivery", () => {
  it("delivers notices queued before the run with the first request input", async () => {
    const llm = new ReplyLLM();
    const queue: AmspRecord[] = [userText("[notice] task one done", "harness")];
    const engine = new ContextEngine({
      llm,
      environment: idleEnvironment,
      backgroundNotices: { drain: () => queue.splice(0), pending: () => queue.length },
    });
    const streamed: AmspRecord[] = [];
    for await (const msg of engine.run([userText("hello")], { approve: allow })) streamed.push(msg);
    expect(llm.calls).toBe(1);
    const texts = llm.inputs[0]!.map((m) => (m.payload as { text?: string }).text);
    expect(texts).toEqual(["hello", "[notice] task one done"]);
    // The notice is also yielded to the consumer (mid-run input the render layer never saw).
    expect(
      streamed.some((m) => (m.payload as { text?: string }).text === "[notice] task one done"),
    ).toBe(true);
  });

  it("a notice arriving mid-run extends the task by one turn to react to it", async () => {
    const llm = new ReplyLLM();
    const queue: AmspRecord[] = [];
    const engine = new ContextEngine({
      llm,
      environment: idleEnvironment,
      backgroundNotices: { drain: () => queue.splice(0), pending: () => queue.length },
    });
    const gen = engine.run([userText("hello")], { approve: allow });
    // Push the notice once the first request is in flight: after the first streamed message.
    let pushed = false;
    for await (const msg of gen) {
      void msg;
      if (!pushed) {
        pushed = true;
        queue.push(userText("[notice] finished late", "harness"));
      }
    }
    // Turn 1 answered, then the notice forced turn 2 whose input is exactly the notice.
    expect(llm.calls).toBe(2);
    const texts = llm.inputs[1]!.map((m) => (m.payload as { text?: string }).text);
    expect(texts).toEqual(["[notice] finished late"]);
  });
});

// ---------------------------------------------------------------------------
// Session wiring: environment events → notice queue → host signal
// ---------------------------------------------------------------------------

const META: SessionMetaPayload = {
  session_id: "session-bg-1",
  provider: "custom",
  model_id: "m1",
  model_context_window: 1000,
  system_prompt: "sp",
  agent_state: "/tmp/state",
  workspace: "/tmp/w",
  source: "user",
};
const IMAGES = { imagesDir: "/tmp/scratchpad/session-bg-1", modelHasVision: true } as const;

/** Fake environment that exposes the background listener attach so tests can fire events. */
function listenerEnvironment(): {
  environment: EnvironmentInterface;
  fire: (e: BackgroundTaskDoneEvent) => void;
  withdraw: (e: BackgroundTaskDoneEvent) => boolean;
} {
  let listener: ((e: BackgroundTaskDoneEvent) => void) | null = null;
  let withdraw: ((e: BackgroundTaskDoneEvent) => boolean) | undefined;
  return {
    environment: {
      ...idleEnvironment,
      setBackgroundTaskListener: (cb, takeBack) => {
        listener = cb;
        withdraw = takeBack;
      },
    },
    fire: (e) => listener?.(e),
    withdraw: (e) => withdraw?.(e) ?? false,
  };
}

const DONE_EVENT: BackgroundTaskDoneEvent = {
  kind: "command",
  id: "proc-11aa22bb",
  status: "completed",
  detail: "exit code 0",
  label: "sleep 1",
  output: "done!",
};

describe("Session background notices", () => {
  it("queues an idle-arrival as a harness user message and signals the host", async () => {
    const { environment, fire } = listenerEnvironment();
    const session = new Session({
      meta: META,
      ...IMAGES,
      bootstrap: async () => ({ llm: new ReplyLLM() }),
      environment,
    });
    let signaled = 0;
    session.onBackgroundNotice(() => (signaled += 1));
    fire(DONE_EVENT);
    expect(signaled).toBe(1);
    const taken = session.takeBackgroundNotices();
    expect(taken).toHaveLength(1);
    const p = taken[0]!.payload as TextPayload;
    expect(p.role).toBe("user");
    expect(p.sender).toBe("harness");
    const parsed = parseBackgroundTaskDoneMessage(p.text);
    expect(parsed!.done).toMatchObject({ kind: "command", id: "proc-11aa22bb" });
    // The host take is the idle path: the notice is the new task's own starting input, so it
    // carries no delivery stamp and keeps its independent turn in every render layer.
    expect(parsed!.done.delivery).toBeUndefined();
    expect(parsed!.rest).toContain("`sleep 1`");
    expect(parsed!.rest).toContain("done!");
    // Taking empties the queue, and the pending flag (the host's eviction pin) tracks it.
    expect(session.hasPendingBackgroundNotices()).toBe(false);
    fire(DONE_EVENT);
    expect(session.hasPendingBackgroundNotices()).toBe(true);
    session.takeBackgroundNotices();
    expect(session.takeBackgroundNotices()).toHaveLength(0);
    expect(session.hasPendingBackgroundNotices()).toBe(false);
  });

  it("a stopped command's notice says stopped, not failed", async () => {
    const { environment, fire } = listenerEnvironment();
    const session = new Session({
      meta: META,
      ...IMAGES,
      bootstrap: async () => ({ llm: new ReplyLLM() }),
      environment,
    });
    fire({ ...DONE_EVENT, status: "stopped", detail: "stopped by SIGTERM" });
    const text = (session.takeBackgroundNotices()[0]!.payload as TextPayload).text;
    // The line the model reads first — "Background command failed … terminated by signal
    // SIGTERM" was the whole problem.
    expect(text).toContain("Background command stopped: `sleep 1` (process_id proc-11aa22bb)");
    expect(text).toContain("stopped by SIGTERM");
    expect(text).not.toContain("failed");
  });

  it("a completed subagent's notice points at reusing that session; a failed one only names it", async () => {
    const { environment, fire } = listenerEnvironment();
    const session = new Session({
      meta: META,
      ...IMAGES,
      bootstrap: async () => ({ llm: new ReplyLLM() }),
      environment,
    });
    const done: BackgroundTaskDoneEvent = {
      kind: "subagent",
      id: "1a2b3c4d",
      label: "count the TODOs",
      status: "completed",
      detail: "",
      output: "7 TODO items.",
    };
    fire(done);
    const text = (session.takeBackgroundNotices()[0]!.payload as TextPayload).text;
    expect(parseBackgroundTaskDoneMessage(text)!.done).toMatchObject({
      kind: "subagent",
      id: "1a2b3c4d",
    });
    expect(text).toContain("7 TODO items.");
    expect(text).toContain(
      'reuse this session with input_subagent(subagent_id="1a2b3c4d", prompt=...)',
    );
    expect(text).toContain("preserves its conversation history and context");

    // A failed run keeps its id visible but is not pushed for reuse; a command has nothing to reuse.
    fire({ ...done, status: "failed", detail: "socket hang up" });
    const failed = (session.takeBackgroundNotices()[0]!.payload as TextPayload).text;
    expect(failed).toContain("(subagent_id 1a2b3c4d)");
    expect(failed).not.toContain("reuse this session");
    fire(DONE_EVENT);
    const command = (session.takeBackgroundNotices()[0]!.payload as TextPayload).text;
    expect(command).not.toContain("input_subagent");
  });

  it("a queued notice can be withdrawn until it is delivered, and only that one goes", () => {
    const { environment, fire, withdraw } = listenerEnvironment();
    const session = new Session({
      meta: META,
      ...IMAGES,
      bootstrap: async () => ({ llm: new ReplyLLM() }),
      environment,
    });
    const other = { ...DONE_EVENT, id: "proc-33cc44dd" };
    fire(DONE_EVENT);
    fire(other);
    expect(withdraw(DONE_EVENT)).toBe(true);
    const texts = session.takeBackgroundNotices().map((m) => (m.payload as TextPayload).text);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain(other.id);
    expect(withdraw(other)).toBe(false);
  });

  it("delivers a queued notice on the next run without a host signal for running tasks", async () => {
    const { environment, fire } = listenerEnvironment();
    const llm = new ReplyLLM();
    const session = new Session({
      meta: META,
      ...IMAGES,
      bootstrap: async () => ({ llm }),
      environment,
    });
    fire(DONE_EVENT); // no listener registered: stays queued
    const streamed: AmspRecord[] = [];
    for await (const msg of session.run([userText("hi")])) streamed.push(msg);
    expect(llm.calls).toBe(1);
    const texts = llm.inputs[0]!.map((m) => (m.payload as { text?: string }).text ?? "");
    expect(texts[0]).toBe("hi");
    expect(texts[1]).toContain("[background_task_done]");
    // Engine drains are the steering delivery path — the notice joined a Task the user's
    // prompt started, so it must carry the steering stamp and never open a turn of its own.
    expect(isSteeredBackgroundNotice(texts[1]!)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Sibling background subagents survive a completion notice (issue #581)
// ---------------------------------------------------------------------------

/**
 * A runner whose every spawn is a distinct child (its own session id, so the registry and
 * the live index tell three children apart) that answers once its gate is released.
 */
function gatedRunner(gates: Map<string, () => void>): SubagentRunner {
  let spawned = 0;
  return {
    async spawn() {
      spawned += 1;
      const hop = `session-child-${String(spawned).padStart(8, "0")}`;
      const tag = <M extends AmspRecord>(msg: M): M => ({ ...msg, origin: [hop] });
      let metaSent = false;
      const handle: SubagentHandle = {
        sessionId: hop,
        takeMeta() {
          if (metaSent) return null;
          metaSent = true;
          return tag({
            timestamp: new Date().toISOString(),
            type: "session_meta",
            payload: { session_id: hop },
          } as unknown as AmspRecord);
        },
        // Typed like the contract: a round's return value is its cutoff, and these rounds
        // always run to completion.
        async *run({ messages }): AsyncGenerator<AmspRecord, null> {
          const prompt = promptOf(messages);
          await new Promise<void>((resolve) => gates.set(prompt, resolve));
          yield tag(assistantText(`answer to: ${prompt}`));
          return null;
        },
        dispose() {},
      };
      return handle;
    },
  };
}

describe("sibling background subagents survive a completion notice (issue #581)", () => {
  it("settling one child ends no sibling, on the idle path or on the steering path", async () => {
    const gates = new Map<string, () => void>();
    const dir = await mkdtemp(path.join(tmpdir(), "penguin-bg-"));
    const env = new Environment({
      workspaceDir: dir,
      toolConfig: { customTools: [SUB_DEF], mcpServers: [] },
      services: { subagentRunner: gatedRunner(gates) },
    });
    cleanups.push(async () => {
      env.dispose();
      await rm(dir, { recursive: true, force: true });
    });
    const llm = new ReplyLLM();
    const session = new Session({
      meta: META,
      ...IMAGES,
      bootstrap: async () => ({ llm }),
      environment: env,
    });
    let signaled = 0;
    session.onBackgroundNotice(() => {
      signaled += 1;
    });
    const running = () =>
      env.listBackgroundSubagents().filter((s) => s.running && s.subagentId !== null);
    const statusOf = (msg: AmspRecord): string =>
      parseBackgroundTaskDoneMessage((msg.payload as TextPayload).text)!.done.status;

    for (const prompt of ["alpha", "beta", "gamma"]) {
      const res = await runTool(env, "run_subagent", { prompt, run_in_background: true });
      expect(res.status).toBe("completed");
    }
    await waitFor(() => gates.size === 3);
    expect(running()).toHaveLength(3);

    // Idle path: alpha settles while no Task runs — the host takes the notice and submits it
    // as a Task of its own, the way the server's idle-arrival signal does.
    gates.get("alpha")!();
    await waitFor(() => signaled === 1);
    const notices = session.takeBackgroundNotices();
    expect(notices).toHaveLength(1);
    expect(statusOf(notices[0]!)).toBe("completed");
    for await (const msg of session.run(notices)) void msg;
    expect(llm.calls).toBe(1);
    expect(running()).toHaveLength(2);
    expect(env.hasRunningBackgroundSubagents()).toBe(true);

    // Steering path: beta settles while a Task runs — the engine drains the notice into that
    // Task at its next boundary, and the host is never signaled. The engine's first record is
    // the moment it runs: the Task's task_begin comes before the engine starts.
    let released = false;
    for await (const msg of session.run([userText("how are they doing?")])) {
      if (!released && !isTaskRecord(msg)) {
        released = true;
        gates.get("beta")!();
        await waitFor(() => session.hasPendingBackgroundNotices());
      }
    }
    expect(llm.calls).toBe(3);
    const steered = llm.inputs[2]!.map((m) => (m.payload as { text?: string }).text ?? "");
    expect(steered).toHaveLength(1);
    expect(isSteeredBackgroundNotice(steered[0]!)).toBe(true);
    expect(parseBackgroundTaskDoneMessage(steered[0]!)!.done.status).toBe("completed");
    expect(signaled).toBe(1);
    expect(running()).toHaveLength(1);
    expect(env.hasRunningBackgroundSubagents()).toBe(true);

    // The last child still ends on its own terms: completed, neither stopped nor failed.
    gates.get("gamma")!();
    await waitFor(() => signaled === 2);
    const last = session.takeBackgroundNotices();
    expect(last).toHaveLength(1);
    expect(statusOf(last[0]!)).toBe("completed");
    expect(running()).toHaveLength(0);
  });
});

/**
 * A runner whose children can be resumed after their slot was freed: every spawn is a
 * distinct child, a resume hands back a new handle on the same child Session, and each round
 * answers once its gate is released. A prompt starting with "guarded" asks for approval
 * before it answers, so the answer records who decided.
 */
function revivableRunner(gates: Map<string, () => void>): SubagentRunner {
  let spawned = 0;
  const handleFor = (hop: string): SubagentHandle => ({
    sessionId: hop,
    async *run({ messages, approve }): AsyncGenerator<AmspRecord, null> {
      const prompt = promptOf(messages);
      await new Promise<void>((resolve) => gates.set(prompt, resolve));
      const decision = prompt.startsWith("guarded")
        ? await approve?.(
            toolCall({ name: "exec_command", arguments: "{}", toolCallId: "call_child" }),
          )
        : undefined;
      const suffix = decision ? ` (${decision})` : "";
      yield { ...assistantText(`answer to: ${prompt}${suffix}`), origin: [hop] };
      return null;
    },
    dispose() {},
  });
  return {
    async spawn() {
      spawned += 1;
      return handleFor(`session-child-${String(spawned).padStart(8, "0")}`);
    },
    async resume({ sessionId }) {
      return handleFor(sessionId);
    },
  };
}

/** A run_subagent / input_subagent pair over a revivable runner, with the host seams recorded. */
function subagentToolsSetup() {
  const manager = new SubagentSessionManager();
  cleanups.push(() => manager.dispose());
  const gates = new Map<string, () => void>();
  const events: BackgroundTaskDoneEvent[] = [];
  const tapped: AmspRecord[] = [];
  const services = {
    subagentRunner: revivableRunner(gates),
    subagentSessions: manager,
    backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e),
    backgroundForward: (m: AmspRecord) => tapped.push(m),
  };
  const release = async (prompt: string): Promise<void> => {
    await waitFor(() => gates.has(prompt));
    gates.get(prompt)!();
  };
  return {
    manager,
    events,
    tapped,
    release,
    run: createSubagentTool(SUB_DEF, services),
    input: createInputSubagentTool(SUB_INPUT_DEF, services),
  };
}

describe("messaging a subagent through input_subagent never blocks on its work", () => {
  const setup = subagentToolsSetup;
  const textsOf = (messages: AmspRecord[]): string[] =>
    messages.map((m) => (m.payload as { text?: string }).text ?? "");

  it("a child resumed after its slot was freed reports the round once, streams it live and gets its approvals answered", async () => {
    const { manager, events, tapped, release, run, input } = setup();
    const launched = await drive(run, { prompt: "launch", run_in_background: true });
    const id = extractSubagentId(launched.note);
    await release("launch");
    await waitFor(() => events.length === 1);
    // Fill the registry with idle children: the settled launch is the first one evicted.
    for (let index = 0; index < 8; index += 1) {
      manager.register(
        new ManagedSubagentSession({
          sessionId: `session-filler-ffff000${index}`,
          // eslint-disable-next-line require-yield
          async *run() {
            return null;
          },
          dispose() {},
        }),
      );
    }
    expect(manager.get(id)).toBeUndefined();
    tapped.length = 0;

    const approvals: string[] = [];
    const approve: ApproveFn = async (call) => {
      approvals.push(call.payload.tool_call_id);
      return "allow";
    };
    const follow = await drive(
      input,
      { subagent_id: id, prompt: "guarded follow-up" },
      { ...CTX, approve },
    );
    expect(follow.output).toContain(`[subagent ${id} resumed]`);
    expect(follow.note).toContain(`still running with subagent_id ${id}`);
    expect(follow.note).toContain("will arrive as a [background_task_done] user message");
    expect(events).toHaveLength(1);

    // The call has returned: the approval the child now asks for has no window to go
    // through, and its answer and completion reach the parent on their own.
    await release("guarded follow-up");
    await waitFor(() => events.length === 2);
    expect(approvals).toEqual(["call_child"]);
    expect(events[1]).toMatchObject({
      kind: "subagent",
      id,
      label: "guarded follow-up",
      status: "completed",
    });
    expect(events[1]!.output).toContain("answer to: guarded follow-up (allow)");
    expect(textsOf(tapped)).toContain("answer to: guarded follow-up (allow)");
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(2);
  });

  it("a follow-up returns before the child finishes, and its round reports once as a notice", async () => {
    const { manager, events, release, run, input } = setup();
    // Promoted when the launch window expired: that round reports on its own, unpolled.
    const started = await drive(run, { prompt: "first", yield_time_ms: 100 });
    const id = extractSubagentId(started.note);
    await release("first");
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "subagent", id, label: "first", status: "completed" });
    await waitFor(() => !manager.hasRunning());

    const follow = await drive(input, { subagent_id: id, prompt: "second" });
    // Back before the child has even been let through its gate: nothing waited on the round.
    expect(follow.status).toBe("completed");
    expect(follow.output).toContain(`follow-up run started on subagent ${id}`);
    expect(follow.output).not.toContain("answer to: second");
    expect(follow.note).toContain(`still running with subagent_id ${id}`);
    expect(follow.note).toContain("[background_task_done]");
    expect(manager.hasRunning()).toBe(true);
    expect(events).toHaveLength(1);

    await release("second");
    await waitFor(() => events.length === 2);
    expect(events[1]).toMatchObject({ kind: "subagent", id, label: "second", status: "completed" });
    expect(events[1]!.output).toContain("answer to: second");
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(2);
  });

  it("steering a running child returns at once; the round's approvals reach the human and it reports once", async () => {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const steers: AmspRecord[][] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const runner: SubagentRunner = {
      async spawn() {
        return {
          sessionId: HOP,
          async *run({ approve }): AsyncGenerator<AmspRecord, null> {
            await gate;
            const decision = await approve?.(
              toolCall({ name: "exec_command", arguments: "{}", toolCallId: "call_steered" }),
            );
            yield withHop(assistantText(`done (${decision}) after ${steers.length} steer(s)`));
            return null;
          },
          steer(messages: AmspRecord[]) {
            steers.push(messages);
            return true;
          },
          dispose() {},
        };
      },
    };
    const events: BackgroundTaskDoneEvent[] = [];
    const services = {
      subagentRunner: runner,
      subagentSessions: manager,
      backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e),
    };
    const started = await drive(createSubagentTool(SUB_DEF, services), {
      prompt: "long job",
      yield_time_ms: 100,
    });
    const id = extractSubagentId(started.note);

    const approvals: string[] = [];
    const approve: ApproveFn = async (call) => {
      approvals.push(call.payload.tool_call_id);
      return "allow";
    };
    const res = await drive(
      createInputSubagentTool(SUB_INPUT_DEF, services),
      { subagent_id: id, prompt: "also check the tests" },
      { ...CTX, approve },
    );
    expect(res.status).toBe("completed");
    expect(res.output).toContain(`steering message queued for subagent ${id}`);
    expect(res.note).toContain("[background_task_done]");
    expect(steers).toHaveLength(1);
    expect(events).toHaveLength(0);

    // The call is long over when the child asks: the request goes to the human through the
    // sink the message left behind, not to a poll that may never come.
    release();
    await waitFor(() => events.length === 1);
    expect(approvals).toEqual(["call_steered"]);
    // Labelled with the round's own work, which the steering only redirected.
    expect(events[0]).toMatchObject({
      kind: "subagent",
      id,
      label: "long job",
      status: "completed",
    });
    expect(events[0]!.output).toContain("done (allow) after 1 steer(s)");
  });
});

describe("moving an input_subagent wait to the background", () => {
  /** Detaches the call shortly after it starts waiting — the user's click on the running card. */
  function detachSoon(): AbortSignal {
    const detach = new AbortController();
    const timer = setTimeout(() => detach.abort(), 50);
    cleanups.push(() => clearTimeout(timer));
    return detach.signal;
  }

  it("ends a long wait on a polled child at once; the child keeps running and its completion arrives as a notice", async () => {
    const { manager, events, release, run, input } = subagentToolsSetup();
    // Promoted when its launch window expired: nothing reports this round, the model polls it.
    const started = await drive(run, { prompt: "count the TODOs", yield_time_ms: 100 });
    const id = extractSubagentId(started.note);

    const startedAt = Date.now();
    const res = await drive(
      input,
      // A yield window far longer than the test: returning at all means the detach ended it.
      { subagent_id: id, prompt: "", yield_time_ms: 60000 },
      { ...CTX, approve: allow, detachSignal: detachSoon() },
    );
    expect(Date.now() - startedAt).toBeLessThan(5000);
    // Not an interruption: the call completes, and the note marks it as moved by the user.
    expect(res.status).toBe("completed");
    expect(res.note).toContain(`${DETACHED_TOOL_NOTE_PREFIX} with subagent_id ${id}`);
    expect(res.note).toContain("[background_task_done]");
    expect(manager.hasRunning()).toBe(true);
    expect(events).toHaveLength(0);

    await release("count the TODOs");
    await waitFor(() => events.length === 1);
    // Labelled with the work the round was doing, not with the (empty) poll.
    expect(events[0]).toMatchObject({
      kind: "subagent",
      id,
      label: "count the TODOs",
      status: "completed",
    });
    expect(events[0]!.output).toContain("answer to: count the TODOs");
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(1);
  });

  it("a wait whose child settles before the move lands returns the answer as usual", async () => {
    const { manager, release, run, input } = subagentToolsSetup();
    const started = await drive(run, { prompt: "quick", yield_time_ms: 100 });
    const id = extractSubagentId(started.note);
    await release("quick");
    await waitFor(() => !manager.hasRunning());
    // Already idle: a detach that fires now finds nothing left to move.
    const detach = new AbortController();
    detach.abort();
    const res = await drive(
      input,
      { subagent_id: id, prompt: "", yield_time_ms: 60000 },
      { ...CTX, detachSignal: detach.signal },
    );
    expect(res.output).toContain("answer to: quick");
    expect(res.note).not.toContain(DETACHED_TOOL_NOTE_PREFIX);
    expect(res.note).toContain(`subagent idle with subagent_id ${id}`);
  });
});

// ---------------------------------------------------------------------------
// A poll that sees the end is the only delivery
// ---------------------------------------------------------------------------

/**
 * Work that reports may also be polled. When the poll is the call that sees the end — the
 * command exits, or the subagent's round settles, inside the poll's window — the poll's own
 * result carries the outcome, and no completion report follows it.
 *
 * - Given a background command that exits while input_command waits on it, the call returns
 *   the exit status, a clean one spelled out too, and no report arrives. Given one that somebody
 *   stops meanwhile, the call says what the report would have: stopped on purpose, not to be
 *   restarted. The model's own Ctrl-C reads as the signal it is, when that is what ended it.
 * - Given a background command still running when the poll's window closes, the report
 *   arrives when it exits later.
 * - Given a background subagent whose round settles while input_subagent waits on it, the
 *   call returns the answer and no report arrives.
 * - Given a background subagent still running when the poll's window closes, the report
 *   arrives when the round settles later.
 * - Given two polls of the same work at once, one with a short window and one that waits until
 *   the end, the longer call returns the outcome and no report arrives. Given two that both see
 *   a clean exit, both name it.
 * - Given a caller that stops waiting after the end happened inside its wait (an interrupted
 *   poll), the report is delivered once, when the caller lets go. Given several such callers,
 *   it is delivered when the last one lets go, and not at all if one of them saw the end.
 * - Given work that ended just before the poll, with its report still waiting to be delivered,
 *   the call returns the outcome, a command's output included, and the report is withdrawn;
 *   a subagent's earlier round keeps its report when a later round is what the poll returns.
 * - Given a report that was delivered already, a poll withdraws nothing.
 * - Given a subagent's round that ended and a next one that starts and ends while the poll hands
 *   over the first one's answer, the poll returns the first round and the second is reported.
 * - Given a next round that starts the moment the round a poll waits on has ended, the poll
 *   returns the round it waited on, and the next one is reported.
 * - Given work still running when the window closes, which ends while the call hands over what
 *   there was so far, a subagent's round is reported, and a command's last output and exit are
 *   in the call's result.
 * - Given a round that ends without an answer, its report carries none of an earlier round's, and
 *   a poll that shows the earlier answer says so.
 * - Given a round that ends while the message that started it, or steered it, hands over its
 *   acknowledgement, it is reported once, under its own prompt.
 * - Given a round the user starts the moment a foreground launch's round ends, the launch
 *   returns its own round and nothing the next one says, and the user's goes on unreported. To a
 *   poll that returns the round before it, the child is idle: no report of the user's is owed.
 * - Given a round the user starts just before the model's message steers it, the message names it.
 * - Given an abort moved to the background before the round has stopped, no report is promised.
 */
describe("a poll that sees the end is the only delivery", () => {
  it("a background command that exits during an input_command poll is not reported again", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const res = await runTool(env, "exec_command", {
      cmd: "sleep 0.3; printf finished",
      run_in_background: true,
    });
    const id = extractProcessId(res.output);
    const polled = await runTool(env, "input_command", {
      process_id: id,
      yield_time_ms: 5000,
    });
    expect(polled.status).toBe("completed");
    // Said outright: a clean exit has no note of its own, and the promised message will not come.
    expect(polled.output).toBe(`finished\n[process ${id} exited (exit code 0)]`);
    // Nothing was promised for a command that merely outlived its window: a clean exit adds no note.
    const outlived = await runTool(env, "exec_command", {
      cmd: "sleep 0.5; printf finished",
      yield_time_ms: 250,
    });
    const last = await runTool(env, "input_command", {
      process_id: extractProcessId(outlived.output),
      yield_time_ms: 5000,
    });
    expect(last.output).toBe("finished");
    await new Promise((r) => setTimeout(r, 300));
    expect(events).toHaveLength(0);
  });

  it("a poll of a background command that somebody stops says it was on purpose", async () => {
    const { env, dir } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const launch = async (cmd = "sleep 30") =>
      extractProcessId(
        (await runTool(env, "exec_command", { cmd, run_in_background: true })).output,
      );
    const id = await launch();
    const polling = runTool(env, "input_command", { process_id: id, yield_time_ms: 5000 });
    await new Promise((r) => setTimeout(r, 50));
    env.killBackgroundCommand(id);
    expect((await polling).output).toBe(
      `[process ${id} was stopped on purpose (stopped by SIGTERM); do not restart it unless you are asked to]`,
    );
    const interrupt = (process_id: string) =>
      runTool(env, "input_command", { process_id, chars: "\u0003", yield_time_ms: 5000 });
    expect((await interrupt(await launch())).output).toBe("[terminated by signal SIGINT]");
    // An interrupt that the command ignores is not what stopped it.
    const deaf = await launch("trap '' INT; touch deaf; while :; do sleep 0.02; done");
    await waitFor(() => existsSync(path.join(dir, "deaf")));
    const interrupting = interrupt(deaf);
    await new Promise((r) => setTimeout(r, 50));
    env.killBackgroundCommand(deaf);
    expect((await interrupting).output).toContain("was stopped on purpose");
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toEqual([]);
  });

  it("a background command still running after a poll reports when it exits", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const res = await runTool(env, "exec_command", {
      cmd: "sleep 0.6; printf late",
      run_in_background: true,
    });
    const id = extractProcessId(res.output);
    const polled = await runTool(env, "input_command", { process_id: id, yield_time_ms: 50 });
    expect(polled.output).toContain(`still running with process_id ${id}`);
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "command", id, status: "completed" });
    expect(events[0]!.output).toContain("late");
  });

  function backgroundSubagent(sink?: Partial<ReturnType<typeof reportQueue>>) {
    const manager = new SubagentSessionManager();
    cleanups.push(() => manager.dispose());
    const gates = new Map<string, () => void>();
    const runner = runnerOf(async function* ({ prompt }) {
      if (prompt.startsWith("talkative")) {
        yield withHop(partialText("delta", `working on ${prompt}`));
        yield withHop(assistantText(`working on ${prompt}`));
      }
      await new Promise<void>((r) => gates.set(prompt, r));
      if (!prompt.startsWith("silent")) yield withHop(assistantText(`answer to: ${prompt}`));
    });
    const events: BackgroundTaskDoneEvent[] = [];
    const services = {
      subagentRunner: runner,
      subagentSessions: manager,
      backgroundDone: (e: BackgroundTaskDoneEvent) => void events.push(e),
      ...sink,
    };
    return {
      events,
      gates,
      manager,
      run: createSubagentTool(SUB_DEF, services),
      input: createInputSubagentTool(SUB_INPUT_DEF, services),
    };
  }

  it("a background subagent whose round settles during an input_subagent poll is not reported again", async () => {
    const { events, gates, run, input } = backgroundSubagent();
    const launched = await drive(run, { prompt: "evaluate", run_in_background: true });
    const id = extractSubagentId(launched.note);
    await waitFor(() => gates.has("evaluate"));
    const polling = drive(input, { subagent_id: id, prompt: "", yield_time_ms: 5000 });
    gates.get("evaluate")!();
    const polled = await polling;
    expect(polled.output).toContain("answer to: evaluate");
    expect(polled.note).toContain(`subagent idle with subagent_id ${id}`);
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(0);
  });

  it("a background subagent still running after a poll reports when its round settles", async () => {
    const { events, gates, run, input } = backgroundSubagent();
    const launched = await drive(run, { prompt: "evaluate", run_in_background: true });
    const id = extractSubagentId(launched.note);
    const polled = await drive(input, { subagent_id: id, prompt: "", yield_time_ms: 50 });
    expect(polled.note).toContain(`still running with subagent_id ${id}`);
    await waitFor(() => gates.has("evaluate"));
    gates.get("evaluate")!();
    await waitFor(() => events.length === 1);
    expect(events[0]).toMatchObject({ kind: "subagent", id, status: "completed" });
  });
  it("a background command two polls wait on at once is not reported again", async () => {
    const { env } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    env.setBackgroundTaskListener((e) => events.push(e));
    const res = await runTool(env, "exec_command", {
      cmd: "sleep 0.5; printf finished",
      run_in_background: true,
    });
    const id = extractProcessId(res.output);
    const [short, long] = await Promise.all([
      runTool(env, "input_command", { process_id: id, yield_time_ms: 250 }),
      runTool(env, "input_command", { process_id: id, yield_time_ms: 5000 }),
    ]);
    expect(short.output).toContain(`still running with process_id ${id}`);
    expect(long.output).toContain("finished");
    const next = extractProcessId(
      (await runTool(env, "exec_command", { cmd: "sleep 0.3", run_in_background: true })).output,
    );
    const poll = () => runTool(env, "input_command", { process_id: next, yield_time_ms: 5000 });
    for (const { output } of await Promise.all([poll(), poll()]))
      expect(output).toBe(`[process ${next} exited (exit code 0)]`);
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(0);
  });

  it("a background subagent two polls wait on at once is not reported again", async () => {
    const { events, gates, run, input } = backgroundSubagent();
    const launched = await drive(run, { prompt: "evaluate", run_in_background: true });
    const id = extractSubagentId(launched.note);
    await waitFor(() => gates.has("evaluate"));
    const long = drive(input, { subagent_id: id, prompt: "", yield_time_ms: 5000 });
    const short = await drive(input, { subagent_id: id, prompt: "", yield_time_ms: 50 });
    expect(short.note).toContain(`still running with subagent_id ${id}`);
    gates.get("evaluate")!();
    expect((await long).output).toContain("answer to: evaluate");
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(0);
  });

  it("a caller that gives up after the end it was waiting on lets the report through once", async () => {
    const { dir } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    const command = new ManagedSession({ cmd: "printf done", cwd: dir, env: process.env });
    cleanups.push(() => command.killHard());
    armCommandDoneReport(command, "proc-given-up", { backgroundDone: (e) => events.push(e) });
    const releaseCommand = command.holdExitWatchers();
    await waitFor(() => !command.running);
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(0);
    releaseCommand(false);
    expect(events).toMatchObject([{ kind: "command", id: "proc-given-up", status: "completed" }]);

    const gates = new Map<string, () => void>();
    const child = new ManagedSubagentSession({
      sessionId: HOP,
      async *run({ messages }) {
        await new Promise<void>((r) => gates.set(promptOf(messages), r));
        yield withHop(assistantText("child answer"));
        return null;
      },
      dispose() {},
    });
    cleanups.push(() => child.kill());
    armSubagentDoneReport(child, "abcd1234", {
      backgroundDone: (e) => events.push(e),
    });
    child.startRun([userText("evaluate", "parent_agent")]);
    const releaseChild = child.round!.hold();
    await waitFor(() => gates.has("evaluate"));
    gates.get("evaluate")!();
    await waitFor(() => !child.running);
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toHaveLength(1);
    releaseChild(false);
    expect(events[1]).toMatchObject({ kind: "subagent", id: "abcd1234", status: "completed" });
    releaseChild(false);
    child.round!.hold()(false);
    expect(events).toHaveLength(2);
  });

  it.each([
    ["nobody saw the end: once, when the last lets go", [false, false], [0, 1]],
    ["the first saw it: never", [true, false], [0, 0]],
    ["the last saw it: never", [false, true], [0, 0]],
  ])("two callers waiting past the end, %s", async (_case, [first, second], reported) => {
    const { dir } = await makeEnv();
    const events: BackgroundTaskDoneEvent[] = [];
    const sink = { backgroundDone: (e: BackgroundTaskDoneEvent) => events.push(e) };
    const command = new ManagedSession({ cmd: "printf done", cwd: dir, env: process.env });
    cleanups.push(() => command.killHard());
    armCommandDoneReport(command, "proc-two", sink);
    const child = new ManagedSubagentSession({
      sessionId: HOP,
      async *run() {
        yield withHop(assistantText("child answer"));
        return null;
      },
      dispose() {},
    });
    cleanups.push(() => child.kill());
    armSubagentDoneReport(child, "abcd1234", sink);
    child.startRun([userText("evaluate", "parent_agent")]);
    const holds = [
      [command.holdExitWatchers(), command.holdExitWatchers()],
      [child.round!.hold(), child.round!.hold()],
    ];
    await waitFor(() => !command.running && !child.running);
    await new Promise((r) => setTimeout(r, 20));
    for (const releases of holds) {
      const before = events.length;
      const seen = [first, second].map((sawEnd, i) => {
        releases[i]!(sawEnd!);
        return events.length - before;
      });
      expect(seen).toEqual(reported);
    }
  });

  /** The Session's side of the reports: a queue the test delivers from, which a call can withdraw from. */
  function reportQueue() {
    const queue: BackgroundTaskDoneEvent[] = [];
    return {
      queue,
      backgroundDone: (e: BackgroundTaskDoneEvent) => void queue.push(e),
      withdrawReport: (e: BackgroundTaskDoneEvent) =>
        queue.includes(e) && queue.splice(queue.indexOf(e), 1).length > 0,
    };
  }

  it("a poll of a command that has just ended returns its output and withdraws the waiting report", async () => {
    const { env, dir } = await makeEnv();
    const { queue, backgroundDone, withdrawReport } = reportQueue();
    env.setBackgroundTaskListener(backgroundDone, withdrawReport);
    const poll = async (deliver: boolean, code: number) => {
      const [go, late] = [`go${code}`, `late${code}`];
      const launched = await runTool(env, "exec_command", {
        cmd:
          `(until [ -e ${go} ]; do sleep 0.02; done; printf ', then this'; touch ${late}) & ` +
          `printf finished; exit ${code}`,
        run_in_background: true,
      });
      await waitFor(() => queue.length === 1);
      // The child it left behind prints after the report has gone out.
      await writeFile(path.join(dir, go), "");
      await waitFor(() => existsSync(path.join(dir, late)));
      await new Promise((r) => setTimeout(r, 50));
      if (deliver) queue.splice(0);
      return runTool(env, "input_command", { process_id: extractProcessId(launched.output) });
    };
    const polled = await poll(false, 0);
    expect(polled.output).toContain("finished, then this");
    expect(polled.output).toContain("exited (exit code 0)]");
    expect(queue).toEqual([]);
    // Delivered already: the poll says how it ended, and nothing is repeated.
    const later = await poll(true, 3);
    expect(later.output).not.toContain("finished");
    expect(later.output).toContain("[exit code: 3]");
    // Two polls of one that has ended: the first has the output, and both name the exit.
    const { output } = await runTool(env, "exec_command", {
      cmd: "printf finished",
      run_in_background: true,
    });
    await waitFor(() => queue.length === 1);
    const both = () => runTool(env, "input_command", { process_id: extractProcessId(output) });
    const said = (await Promise.all([both(), both()])).map((r) => r.output);
    expect(said[0]).toMatch(/^finished\n\[process .* exited \(exit code 0\)\]$/);
    expect(said[1]).toMatch(/^\[process .* exited \(exit code 0\)\]$/);
  });

  it("a poll of a subagent that has just ended withdraws the report of the round it returns, and no other", async () => {
    const { queue, ...sink } = reportQueue();
    const { gates, run, input } = backgroundSubagent(sink);
    const launched = await drive(run, { prompt: "first", run_in_background: true });
    const id = extractSubagentId(launched.note);
    await waitFor(() => gates.has("first"));
    gates.get("first")!();
    await waitFor(() => queue.length === 1);
    await drive(input, { subagent_id: id, prompt: "second" });
    await waitFor(() => gates.has("second"));
    gates.get("second")!();
    await waitFor(() => queue.length === 2);
    const polled = await drive(input, { subagent_id: id, prompt: "" });
    expect(polled.output).toContain("answer to: second");
    expect(queue.map((e) => e.output)).toEqual(["answer to: first"]);
  });

  /** A background subagent whose rounds end when the test says so, and the queue its reports wait in. */
  async function launchedSubagent(prompt = "first") {
    const { queue, ...sink } = reportQueue();
    const { gates, manager, run, input } = backgroundSubagent(sink);
    const id = extractSubagentId((await drive(run, { prompt, run_in_background: true })).note);
    const child = manager.get(id)!;
    const end = async (round: string) => {
      await waitFor(() => gates.has(round));
      gates.get(round)!();
      await child.whenSettled();
    };
    await waitFor(() => gates.has(prompt));
    return { queue, input, id, child, end };
  }

  /** Starts a call and stops at its first line, where a host takes the time to write it away; `finish` runs the rest. */
  async function heldAtFirstLine(
    tool: ReturnType<typeof createInputSubagentTool>,
    args: Record<string, unknown>,
  ) {
    const gen = tool.execute(args, CTX);
    for (;;) {
      const p = ((await gen.next()).value as AmspRecord).payload as {
        type?: string;
        output?: string;
      };
      if (p.type !== "partial_tool_call_output") continue;
      return { line: p.output, finish: () => drive({ ...tool, execute: () => gen }, args) };
    }
  }

  it("a poll that hands over one round's answer leaves the report of the next round alone", async () => {
    const { queue, input, id, end } = await launchedSubagent();
    await end("first");
    expect(queue.map((e) => e.label)).toEqual(["first"]);
    const poll = await heldAtFirstLine(input, { subagent_id: id, prompt: "" });
    expect(poll.line).toBe("answer to: first");
    await drive(input, { subagent_id: id, prompt: "second" });
    await end("second");
    const { note } = await poll.finish();
    // Not idle to the parent: the second round is still to be heard of.
    expect(note).toContain(`still running with subagent_id ${id}`);
    expect(queue).toMatchObject([{ label: "second", output: "answer to: second" }]);
  });

  it("a poll returns the round it waited on when the next one starts the moment that round ends", async () => {
    const { queue, input, id, child, end } = await launchedSubagent();
    const polling = drive(input, { subagent_id: id, prompt: "", yield_time_ms: 5000 });
    await new Promise((r) => setTimeout(r, 20));
    await end("first");
    // It speaks at once, before the poll has woken up.
    child.startRun([userText("talkative second", "parent_agent")]);
    const polled = await polling;
    expect(polled.output).toBe("answer to: first");
    expect(polled.note).toContain(`still running with subagent_id ${id}`);
    await end("talkative second");
    expect(queue).toMatchObject([
      { label: "talkative second", output: "answer to: talkative second" },
    ]);
  });

  it("a round that ends while a poll hands over what the subagent said so far is still reported", async () => {
    const { queue, input, id, end } = await launchedSubagent("talkative job");
    const poll = await heldAtFirstLine(input, { subagent_id: id, prompt: "", yield_time_ms: 50 });
    expect(poll.line).toBe("working on talkative job");
    await end("talkative job");
    expect((await poll.finish()).note).toContain(`still running with subagent_id ${id}`);
    expect(queue).toMatchObject([{ label: "talkative job", output: "answer to: talkative job" }]);
  });

  it("a round without an answer is reported without the answer of the one before it", async () => {
    const { queue, input, id, end } = await launchedSubagent();
    await end("first");
    queue.splice(0);
    await drive(input, { subagent_id: id, prompt: "silent work" });
    // A poll still shows what the subagent said last.
    const poll = await drive(input, { subagent_id: id, prompt: "", yield_time_ms: 50 });
    expect(poll.output).toBe("answer to: first");
    expect(poll.note).toContain(`still running with subagent_id ${id}`);
    await end("silent work");
    const without = "[subagent finished without a text answer]";
    expect(queue).toMatchObject([{ label: "silent work", detail: without, output: "" }]);
    const last = await drive(input, { subagent_id: id, prompt: "" });
    expect(last.output).toBe("answer to: first");
    expect(last.note).toContain(
      `${without} [the reply above is from an earlier round] [subagent idle with subagent_id ${id};`,
    );
    expect(queue).toEqual([]);
  });

  it("a round that ends before the message to it has returned is reported once, under its own prompt", async () => {
    const { queue, input, id, child, end } = await launchedSubagent();
    await end("first");
    queue.splice(0);
    const message = await heldAtFirstLine(input, { subagent_id: id, prompt: "second" });
    expect(message.line).toContain(`follow-up run started on subagent ${id}`);
    await end("second");
    await message.finish();
    await new Promise((r) => setTimeout(r, 20));
    expect(queue).toMatchObject([{ label: "second", output: "answer to: second" }]);
    queue.splice(0);
    // The user's own round is reported from the moment the model steers it.
    child.startRun([userText("the user's own")], { suppressDoneReport: true });
    vi.spyOn(child, "steer").mockReturnValue(true);
    const steering = await heldAtFirstLine(input, { subagent_id: id, prompt: "and the docs" });
    expect(steering.line).toContain(`steering message queued for subagent ${id}`);
    await end("the user's own");
    await steering.finish();
    expect(queue).toMatchObject([{ label: "the user's own" }]);
  });

  it("a launch returns its own round when the user starts another the moment that one ends", async () => {
    const { queue, ...sink } = reportQueue();
    const { gates, manager, run } = backgroundSubagent(sink);
    const launching = drive(run, { prompt: "first", yield_time_ms: 5000 });
    await waitFor(() => gates.has("first"));
    const child = manager.bySessionId(HOP)!;
    gates.get("first")!();
    await child.whenSettled();
    const own = child.startRun([userText("the user's own")], { suppressDoneReport: true });
    expect((await launching).note).toContain("subagent idle with subagent_id");
    expect(child.disposed).toBe(false);
    await waitFor(() => gates.has("the user's own"));
    gates.get("the user's own")!();
    await child.whenSettled();
    expect(own.exit).toEqual({ status: "completed" });
    expect(queue).toEqual([]);
  });

  it("a launch or a poll that returns one round says nothing of the user's next one", async () => {
    const { queue, ...sink } = reportQueue();
    const { gates, manager, run, input } = backgroundSubagent(sink);
    const own = "talkative, the user's own";
    // The user's round starts, and speaks, while the call hands over something of the first one.
    const overtaken = async (call: { finish: () => ReturnType<typeof drive> }, round: string) => {
      const child = manager.bySessionId(HOP)!;
      gates.get(round)!();
      await child.whenSettled();
      child.startRun([userText(own)], { suppressDoneReport: true });
      await waitFor(() => gates.has(own));
      const rest = await call.finish();
      expect(rest.note).toMatch(/^\[subagent idle with subagent_id /);
      gates.get(own)!();
      gates.delete(own);
      await child.whenSettled();
      return { output: rest.output, id: extractSubagentId(rest.note) };
    };
    // The launch is held at the child's first message: what it says has not been read yet.
    const args = { prompt: "talkative first", yield_time_ms: 5000 };
    const gen = run.execute(args, CTX);
    await gen.next();
    await waitFor(() => gates.has("talkative first"));
    const launch = { finish: () => drive({ ...run, execute: () => gen }, args) };
    const { output, id } = await overtaken(launch, "talkative first");
    expect(output).toBe("working on talkative first");

    await drive(input, { subagent_id: id, prompt: "second" });
    await waitFor(() => gates.has("second"));
    // The first line of this poll is the answer: the round has ended by then.
    const polling = heldAtFirstLine(input, { subagent_id: id, prompt: "", yield_time_ms: 5000 });
    gates.get("second")!();
    expect((await polling).line).toBe("answer to: second");
    expect((await overtaken(await polling, "second")).output).toBe("");
    expect(queue).toEqual([]);
  });

  it("a message that steers a round the user has just started gives that round its name", async () => {
    const { queue, input, id, child, end } = await launchedSubagent();
    await end("first");
    queue.splice(0);
    const call = { subagent_id: id, abort: true, prompt: "look at the picture" };
    const message = await heldAtFirstLine(input, call);
    expect(message.line).toContain("already idle; nothing to abort");
    child.startRun([imageUrlMessage("data:image/png;base64,aGk=")], { suppressDoneReport: true });
    vi.spyOn(child, "steer").mockReturnValue(true);
    await message.finish();
    await end("");
    expect(queue).toMatchObject([{ label: "look at the picture" }]);
  });

  it("an abort moved to the background promises no report of the round it stops", async () => {
    const { queue, input, id, end } = await launchedSubagent();
    const detachSignal = AbortSignal.abort();
    const call = { subagent_id: id, abort: true, prompt: "" };
    const { note } = await drive(input, call, { ...CTX, detachSignal });
    expect(note).toBe(`[abort issued; the current run of subagent_id ${id} is still stopping]`);
    await end("first");
    expect(queue).toEqual([]);
  });

  it("a command that ends while a poll hands over its last chunk still gives the poll everything it printed", async () => {
    const { env, dir } = await makeEnv();
    const { queue, backgroundDone, withdrawReport } = reportQueue();
    env.setBackgroundTaskListener(backgroundDone, withdrawReport);
    const [file, once] = [(name: string) => path.join(dir, name), "do sleep 0.02; done"];
    const launched = await runTool(env, "exec_command", {
      cmd:
        `echo one; touch one; until [ -e go2 ]; ${once}; echo two; touch two; ` +
        `until [ -e go3 ]; ${once}; echo verdict; exit 3`,
      run_in_background: true,
    });
    const id = extractProcessId(launched.output);
    await waitFor(() => existsSync(file("one")));
    const began = Date.now();
    let output = "";
    for await (const msg of env.executeTool({
      toolCall: toolCall({
        name: "input_command",
        arguments: JSON.stringify({ process_id: id, yield_time_ms: 250 }),
        toolCallId: "call_held",
      }),
    })) {
      const p = msg.payload as { type?: string; output?: string };
      if (p.type === "tool_call_output") output = p.output ?? "";
      else if (p.output?.endsWith("one\n")) {
        // Held past the end of the window, with more printed meanwhile: that is the last chunk.
        await writeFile(file("go2"), "");
        await waitFor(() => existsSync(file("two")) && Date.now() - began > 300);
      } else if (p.output === "two\n") {
        // The command ends while that one is handed over.
        await writeFile(file("go3"), "");
        await waitFor(() => env.listBackgroundCommands().every((c) => !c.running));
      }
    }
    expect(output).toContain("one\ntwo\nverdict\n");
    expect(output).toContain("[exit code: 3]");
    expect(queue).toEqual([]);
  });
});
