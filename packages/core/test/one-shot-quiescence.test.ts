/**
 * A caller that takes a single final answer — a subagent's round to its parent, an SDK program
 * through `Session.runUntilQuiescent` — gets it only once the Session is quiescent: no Task
 * running, no completion notice queued, no reporting background work still running (05
 * 「一次性调用方等到静默」). A real Session over a real Environment, with a scripted model.
 *
 * Scenarios:
 * - Given an agent that starts a background command and ends its turn with a status, the run
 *   lasts until the command reports, and its last Task is the answer that uses the output.
 * - Given an agent that starts a background subagent and ends its turn, the run lasts until the
 *   child's round reports, and the answer carries what the child found.
 * - Given no background work, the run is exactly `run`: the same records, one request.
 * - Given a command left running past its yield deadline (a dev server), the run does not wait
 *   for it: such work never reports.
 * - Given an abort while the run waits, it ends with an abort cutoff and starts no Task.
 * - Given steering sent while the run waits, the message opens the next Task, and the run
 *   still waits for the work afterwards.
 * - Given a message sent to a subagent that another Session drives, the run ends without that
 *   round — the subagent may be waiting for this Session in turn — while the Session, asked by its
 *   host, still says that a report is to come, until it has come.
 */
import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { assistantText, isTaskBegin, toolCall, userText } from "@prismshadow/amsp/records";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import { Session } from "../src/index.js";
import type {
  ApproveFn,
  GenerativeModelParameters,
  HostedRoundEnd,
  LLMInterface,
  LLMOutcome,
  RunCutoff,
  SubagentRunner,
  ToolDefinitionConfig,
} from "../src/interfaces/index.js";

const allow: ApproveFn = async () => "allow";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

/** One model request's reply, given what the request was sent. */
type Step = (input: AmspRecord[]) => AmspRecord[];

/** A model that answers request N with step N, and keeps what each request was sent. */
class ScriptedLLM implements LLMInterface {
  readonly inputs: AmspRecord[][] = [];
  constructor(private readonly steps: Step[]) {}
  async *streamGenerate(params: GenerativeModelParameters): AsyncGenerator<AmspRecord, LLMOutcome> {
    const step = this.steps[this.inputs.length];
    this.inputs.push(params.newMessages);
    for (const record of step?.(params.newMessages) ?? [assistantText("(unscripted request)")]) {
      yield record;
    }
    return { status: "completed" };
  }
}

const def = (name: string): ToolDefinitionConfig => ({
  name,
  description: `${name} test`,
  permission: "rw",
  maxOutputLength: 16000,
});

/** A Session over a real Environment in a fresh Workspace, with the tools named. */
async function sessionWith(
  llm: LLMInterface,
  tools: string[],
  runner?: SubagentRunner,
): Promise<Session> {
  const dir = await mkdtemp(path.join(tmpdir(), "penguin-oneshot-"));
  const environment = new Environment({
    workspaceDir: dir,
    toolConfig: { customTools: tools.map(def), mcpServers: [] },
    ...(runner ? { services: { subagentRunner: runner } } : {}),
  });
  const meta: SessionMetaPayload = {
    session_id: "session-oneshot-1",
    provider: "custom",
    model_id: "m1",
    model_context_window: 100000,
    system_prompt: "sp",
    agent_state: dir,
    workspace: dir,
    source: "api",
  };
  const session = new Session({
    meta,
    bootstrap: async () => ({ llm }),
    environment,
    imagesDir: path.join(dir, "scratchpad"),
    modelHasVision: false,
  });
  cleanups.push(async () => {
    await session.dispose();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  return session;
}

/** Drains a run, handing each record to `onRecord`; returns the records and the cutoff. */
async function drain(
  run: AsyncGenerator<AmspRecord, RunCutoff | null>,
  onRecord: (record: AmspRecord) => void = () => {},
): Promise<{ records: AmspRecord[]; cutoff: RunCutoff | null }> {
  const records: AmspRecord[] = [];
  for (;;) {
    const res = await run.next();
    if (res.done) return { records, cutoff: res.value };
    records.push(res.value);
    onRecord(res.value);
  }
}

const typeOf = (r: AmspRecord): string => (r.payload as { type?: string }).type ?? r.type;
const textOf = (r: AmspRecord): string => (r.payload as { text?: string }).text ?? "";
const isTaskEnd = (r: AmspRecord): boolean => typeOf(r) === "task_end";
const tasksIn = (records: AmspRecord[]): number => records.filter(isTaskBegin).length;

/** The main Session's assistant texts, in order. */
function answers(records: AmspRecord[]): string[] {
  return records
    .filter(
      (r) =>
        !r.origin?.length &&
        typeOf(r) === "text" &&
        (r.payload as { role?: string }).role === "assistant",
    )
    .map(textOf);
}

/** The text a request was sent, joined. */
const sent = (input: AmspRecord[]): string => input.map(textOf).join("\n");

const execInBackground = (cmd: string): AmspRecord =>
  toolCall({
    name: "exec_command",
    arguments: JSON.stringify({ description: "build", cmd, run_in_background: true }),
    toolCallId: "call_build",
  });

describe("A one-shot run waits for the background work it started", () => {
  it("returns the answer given once a background command reported, not the status before it", async () => {
    const llm = new ScriptedLLM([
      () => [execInBackground("sleep 0.3; printf built-ok")],
      () => [assistantText("The build is running; I will report when it finishes.")],
      (input) => [
        assistantText(sent(input).includes("built-ok") ? "The build printed built-ok." : "?"),
      ],
    ]);
    const session = await sessionWith(llm, ["exec_command", "input_command"]);

    const { records, cutoff } = await drain(
      session.runUntilQuiescent([userText("build it")], { approve: allow }),
    );

    expect(cutoff).toBeNull();
    expect(tasksIn(records)).toBe(2);
    expect(answers(records).at(-1)).toBe("The build printed built-ok.");
    // The second Task was opened by the notice, which streams right behind its task_begin.
    const second = records.findIndex((r) => r === records.filter(isTaskBegin)[1]);
    expect(textOf(records[second + 1]!)).toContain("[background_task_done]");
    expect(session.hasOutstandingBackgroundWork()).toBe(false);
  });

  it("returns what a background subagent found once its round reported", async () => {
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const runner: SubagentRunner = {
      async spawn() {
        return {
          sessionId: "session-child-1",
          async *run() {
            await gate;
            yield { ...assistantText("The answer is 42."), origin: ["session-child-1"] };
            return null;
          },
          dispose() {},
        };
      },
    };
    const llm = new ScriptedLLM([
      () => [
        toolCall({
          name: "run_subagent",
          arguments: JSON.stringify({
            description: "research",
            prompt: "find the answer",
            run_in_background: true,
          }),
          toolCallId: "call_research",
        }),
      ],
      () => [assistantText("A subagent is researching; its result will follow.")],
      (input) => [assistantText(sent(input).includes("42") ? "It is 42." : "?")],
    ]);
    const session = await sessionWith(llm, ["run_subagent", "input_subagent"], runner);

    const { records, cutoff } = await drain(
      session.runUntilQuiescent([userText("what is the answer?")], { approve: allow }),
      (record) => {
        // The child finishes only after the first Task has ended with its status line.
        if (isTaskEnd(record)) release();
      },
    );

    expect(cutoff).toBeNull();
    expect(tasksIn(records)).toBe(2);
    expect(answers(records).at(-1)).toBe("It is 42.");
  });

  it("is exactly run when no background work was started", async () => {
    const script = (): Step[] => [() => [assistantText("Hello.")]];
    const plain = new ScriptedLLM(script());
    const oneShot = new ScriptedLLM(script());
    const a = await sessionWith(plain, ["exec_command"]);
    const b = await sessionWith(oneShot, ["exec_command"]);

    const viaRun = await drain(a.run([userText("hi")], { approve: allow }));
    const viaOneShot = await drain(b.runUntilQuiescent([userText("hi")], { approve: allow }));

    expect(viaOneShot.cutoff).toBeNull();
    expect(viaOneShot.records.map(typeOf)).toEqual(viaRun.records.map(typeOf));
    expect(oneShot.inputs).toHaveLength(1);
  });

  it("does not wait for a command left running past its yield deadline, which never reports", async () => {
    const llm = new ScriptedLLM([
      () => [
        toolCall({
          name: "exec_command",
          arguments: JSON.stringify({
            description: "serve",
            cmd: "printf 'listening'; sleep 30",
            yield_time_ms: 250,
          }),
          toolCallId: "call_serve",
        }),
      ],
      () => [assistantText("The dev server is up.")],
    ]);
    const session = await sessionWith(llm, ["exec_command", "input_command"]);

    const { records, cutoff } = await drain(
      session.runUntilQuiescent([userText("start the server")], { approve: allow }),
    );

    expect(cutoff).toBeNull();
    expect(tasksIn(records)).toBe(1);
    expect(session.listBackgroundCommands().some((c) => c.running)).toBe(true);
    expect(session.hasOutstandingBackgroundWork()).toBe(false);
  });

  it("ends with an abort cutoff, starting no Task, when aborted while it waits", async () => {
    const llm = new ScriptedLLM([
      () => [execInBackground("sleep 30")],
      () => [assistantText("The build is running.")],
    ]);
    const session = await sessionWith(llm, ["exec_command", "input_command"]);
    const ctrl = new AbortController();

    const { records, cutoff } = await drain(
      session.runUntilQuiescent([userText("build it")], { approve: allow, signal: ctrl.signal }),
      (record) => {
        if (isTaskEnd(record)) setTimeout(() => ctrl.abort(), 50);
      },
    );

    expect(cutoff).toMatchObject({ kind: "abort", errorCode: "user_abort" });
    expect(tasksIn(records)).toBe(1);
    expect(llm.inputs).toHaveLength(2);
    // The work itself is not the caller's to stop: it keeps running and still owes its report.
    expect(session.hasOutstandingBackgroundWork()).toBe(true);
  });

  it("takes steering sent while it waits as the next Task's input, then still waits for the work", async () => {
    const llm = new ScriptedLLM([
      () => [execInBackground("sleep 1; printf built-ok")],
      () => [assistantText("The build is running.")],
      () => [assistantText("It is noon.")],
      (input) => [assistantText(sent(input).includes("built-ok") ? "Built." : "?")],
    ]);
    const session = await sessionWith(llm, ["exec_command", "input_command"]);
    let steered: boolean | null = null;
    let scheduled = false;

    const { records, cutoff } = await drain(
      session.runUntilQuiescent([userText("build it")], { approve: allow }),
      (record) => {
        // Sent once the first Task is over and the run is waiting: no Task runs to steer.
        if (isTaskEnd(record) && !scheduled) {
          scheduled = true;
          setTimeout(() => (steered = session.steer([userText("Also, what time is it?")])), 50);
        }
      },
    );

    expect(steered).toBe(true);
    expect(cutoff).toBeNull();
    expect(tasksIn(records)).toBe(3);
    expect(sent(llm.inputs[2]!)).toContain("Also, what time is it?");
    expect(answers(records).at(-1)).toBe("Built.");
  });

  it("does not wait for a round another Session drives, whose report the host still expects", async () => {
    const llm = new ScriptedLLM([
      () => [
        toolCall({
          name: "input_subagent",
          arguments: JSON.stringify({ description: "ask", subagent_id: "sub-9", prompt: "Look" }),
          toolCallId: "call_ask",
        }),
      ],
      () => [assistantText("I have asked it.")],
    ]);
    const session = await sessionWith(llm, ["input_subagent"], {} as SubagentRunner);
    let end!: (end: HostedRoundEnd | null) => void;
    const ended = new Promise<HostedRoundEnd | null>((resolve) => (end = resolve));
    session.setSubagentResolver(async () => ({
      sessionId: "session-driven-elsewhere",
      agentId: null,
      alias: "sub-9",
      hosted: { access: async () => ({ running: true, ended }) },
    }));

    const { records, cutoff } = await drain(
      session.runUntilQuiescent([userText("ask it")], { approve: allow }),
    );

    expect(cutoff).toBeNull();
    expect(tasksIn(records)).toBe(1);
    expect(answers(records).at(-1)).toBe("I have asked it.");
    expect(session.hasOutstandingBackgroundWork()).toBe(true);
    end({ status: "completed", detail: "completed", text: "Found it." });
    await expect.poll(() => session.takeBackgroundNotices().map(textOf).join()).toContain("Found");
    expect(session.hasOutstandingBackgroundWork()).toBe(false);
  });
});
