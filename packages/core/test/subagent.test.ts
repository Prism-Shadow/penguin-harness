/**
 * Behavior tests for run_subagent / input_subagent: foreground delegation, backgrounding,
 * polling, resuming with an appended Prompt, the approval queue, and lifecycle finalization.
 *
 * - Given a child session is tracked live or remembered under its eight-character suffix or an
 *   explicit alias, when addressed with or without the legacy `subagent-` prefix, then
 *   `releasedInfo` and `localTarget` resolve the child, an exact legacy alias wins over a shared
 *   suffix, and ambiguous eight-character suffixes are rejected under both forms.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Environment } from "../src/environment/index.js";
import { createSubagentTool } from "../src/environment/tools/run-subagent.js";
import { createInputSubagentTool } from "../src/environment/tools/input-subagent.js";
import {
  ManagedSubagentSession,
  SubagentSessionManager,
} from "../src/environment/tools/subagent/index.js";
import {
  abortEvent,
  assistantText,
  imageUrlMessage,
  partialText,
  sessionMeta,
  toolCall,
  userText,
  withOrigin,
} from "@prismshadow/amsp/records";
import { collectWindow } from "../src/environment/tools/subagent/collect.js";
import type { MessageOrigin, AmspRecord } from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  BackgroundTaskDoneEvent,
  RunCutoff,
  EnvironmentServices,
  SubagentHandle,
  SubagentRunner,
  ToolDefinitionConfig,
} from "../src/interfaces/index.js";
import type { ToolExecutionContext, ToolResult } from "../src/environment/tools/types.js";

const DEF: ToolDefinitionConfig = {
  name: "run_subagent",
  description: "delegate a subtask",
  permission: "rw",
};

const INPUT_DEF: ToolDefinitionConfig = {
  name: "input_subagent",
  description: "drive a background subagent",
  permission: "rw",
};

const CTX: ToolExecutionContext = {
  workspaceDir: "/tmp/ws",
  toolCallId: "call_1",
};

/** The origin tag the simulated runner stamps on (contract: every message handle.run yields
 *  already carries the child Session id). */
const HOP: MessageOrigin = "session-child-12ab34cd";

interface LoosePayload {
  type?: string;
  event_type?: string;
  output?: string;
  status?: string;
  tool_call_id?: string;
}
const pl = (m: AmspRecord): LoosePayload => m.payload as LoosePayload;

type RunInput = { prompt: string; signal?: AbortSignal; approve?: ApproveFn };

/**
 * Test fakes still talk in prompt strings; the contract now takes the AmspRecord list a
 * Session's `run` takes, so the adapters below unwrap it once (see SubagentHandle.run).
 */
const promptOf = (messages: AmspRecord[]): string =>
  messages.map((m) => (m.payload as { text?: string }).text ?? "").join("");

/** Adapts a prompt-string fake to SubagentHandle.run's AmspRecord input. */
const asHandleRun =
  <T extends RunInput>(run: (input: T) => AsyncGenerator<AmspRecord>): SubagentHandle["run"] =>
  ({ messages, ...rest }) =>
    run({ prompt: promptOf(messages), ...rest } as unknown as T);

/** Builds a SubagentRunner from a run implementation (spawn arguments observed via a spy). */
function runnerOf(
  run: (input: RunInput) => AsyncGenerator<AmspRecord>,
  spawnSpy?: (input: {
    agentId?: string;
    modelId?: string;
    provider?: string;
    thinkingLevel?: string;
  }) => void,
): SubagentRunner {
  return {
    async spawn(input) {
      spawnSpy?.(input);
      const handle: SubagentHandle = {
        sessionId: HOP,
        run: ({ messages, ...rest }) => run({ prompt: promptOf(messages), ...rest }),
        dispose() {},
      };
      return handle;
    },
  };
}

/** A promise that resolves when the signal aborts (never resolves if there is no signal). */
function aborted(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (!signal) return;
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
}

/** Polls until a condition holds (test helper). */
async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** Collects yielded messages and captures the generator's return value (the tool reports its
 *  finish reason via the return value). */
async function collectWithReturn(
  gen: AsyncGenerator<AmspRecord, ToolResult | void>,
): Promise<{ out: AmspRecord[]; result: ToolResult | void }> {
  const out: AmspRecord[] = [];
  for (;;) {
    const res = await gen.next();
    if (res.done) return { out, result: res.value };
    out.push(res.value);
  }
}

/** Concatenates the tool's own (origin-free) output deltas. */
const ownDeltas = (out: AmspRecord[]): string =>
  out
    .filter(
      (m) =>
        !m.origin?.length &&
        pl(m).type === "partial_tool_call_output" &&
        pl(m).event_type === "delta",
    )
    .map((m) => pl(m).output ?? "")
    .join("");

/** Extracts the subagent_id from run_subagent's finishing note. */
function extractSubagentId(result: ToolResult | void): string {
  const m = (result?.note ?? "").match(/subagent_id ([0-9a-f]{8})/);
  expect(m, `expected a subagent_id in: ${JSON.stringify(result?.note)}`).toBeTruthy();
  return m![1]!;
}

const managers: SubagentSessionManager[] = [];
function makeServices(runner?: SubagentRunner): {
  services: EnvironmentServices;
  manager: SubagentSessionManager;
} {
  const manager = new SubagentSessionManager();
  managers.push(manager);
  return {
    services: { ...(runner ? { subagentRunner: runner } : {}), subagentSessions: manager },
    manager,
  };
}

afterEach(() => {
  for (const m of managers.splice(0)) m.dispose();
});

describe("run_subagent tool (foreground)", () => {
  it.each([
    ["spawn", "abort"],
    ["spawn", "dispose"],
    ["metadata", "abort"],
    ["metadata", "dispose"],
    ["live", "none"],
  ] as const)("launch at %s handles %s before the first child run", async (when, cause) => {
    const controller = new AbortController();
    let releaseSpawn!: () => void;
    const spawning = new Promise<void>((resolve) => {
      releaseSpawn = resolve;
    });
    let runs = 0,
      disposals = 0;
    const { services, manager } = makeServices({
      spawn: async () => {
        await spawning;
        return {
          sessionId: HOP,
          takeMeta: () =>
            withOrigin(
              sessionMeta({
                session_id: HOP,
                provider: "custom",
                model_id: "test",
                model_context_window: 1000,
                system_prompt: "test",
                agent_state: "/tmp/state",
                workspace: "/tmp/ws",
                source: "subagent",
              }),
              HOP,
            ),
          async *run() {
            runs++;
            return null;
          },
          dispose() {
            disposals++;
          },
        };
      },
    });
    const tool = createSubagentTool(DEF, services);
    const iterator = tool.execute(
      { prompt: "work", run_in_background: true },
      { ...CTX, signal: controller.signal },
    );
    const first = iterator.next();
    const cancel = () => {
      if (cause === "abort") controller.abort();
      else void manager.dispose();
    };
    if (when === "spawn") cancel();
    releaseSpawn();
    await first;
    if (when === "metadata") cancel();
    const { result } = await collectWithReturn(iterator);
    expect(runs).toBe(when === "live" ? 1 : 0);
    if (when === "metadata") expect(result?.status).toBe("aborted");
    await manager.dispose();
    expect(disposals).toBe(1);
  });

  it("forwards stamped child messages and mirrors child text as its own output deltas", async () => {
    const seen: Array<{
      prompt?: string;
      agentId?: string;
      modelId?: string;
      provider?: string;
      thinkingLevel?: string;
    }> = [];
    const runner = runnerOf(
      async function* (input) {
        seen[0] = { ...seen[0], prompt: input.prompt };
        yield withOrigin(partialText("delta", "Hello "), HOP);
        yield withOrigin(partialText("delta", input.prompt), HOP);
      },
      (input) => {
        seen[0] = { ...input };
      },
    );
    const { services } = makeServices(runner);
    const tool = createSubagentTool(DEF, services);
    const { out, result } = await collectWithReturn(
      tool.execute(
        {
          prompt: "world",
          agent_id: "researcher",
          model_id: "m1",
          provider: "p1",
          thinking_level: "high",
        },
        CTX,
      ),
    );

    // Child session messages pass through verbatim (with origin).
    const forwarded = out.filter((m) => m.origin?.length);
    expect(forwarded).toHaveLength(2);
    expect(forwarded[0]!.origin![0]).toEqual(HOP);
    // The child's text deltas are mirrored as this tool's own output (Environment derives the
    // complete tool_call_output from this).
    expect(ownDeltas(out)).toBe("Hello world");
    expect(result?.status).toBe("completed");
    // A completed child is pointed at for reuse, by the handle the model can address it with.
    const id = extractSubagentId(result);
    expect(result?.note).toContain(`Session ID: ${HOP}]`);
    expect(result?.note).toContain(
      `reuse this session with input_subagent(subagent_id="${id}", prompt=...)`,
    );
    // The model is free to choose the agent, model, and thinking level (spawn arguments); the
    // prompt is handed to run.
    expect(seen[0]).toEqual({
      prompt: "world",
      agentId: "researcher",
      modelId: "m1",
      provider: "p1",
      thinkingLevel: "high",
    });
  });

  it("rejects half a model reference in either direction, and never spawns", async () => {
    // A model is referenced by the (provider, model_id) pair; the tool refuses half of one
    // rather than letting the session layer guess a group for a bare upstream id.
    for (const args of [
      { prompt: "x", model_id: "m1" },
      { prompt: "x", provider: "p1" },
    ]) {
      const spawned: unknown[] = [];
      const runner = runnerOf(
        async function* () {},
        (input) => spawned.push(input),
      );
      const { services } = makeServices(runner);
      const tool = createSubagentTool(DEF, services);
      const { out, result } = await collectWithReturn(tool.execute(args, CTX));
      expect(result?.status).toBe("fatal");
      expect(ownDeltas(out)).toContain("must be given together");
      expect(spawned).toHaveLength(0);
    }
  });

  it("leaves an omitted model reference to the runner, which inherits the parent session's model", async () => {
    // With neither half given, the tool forwards NO pair — it never invents one; the real
    // runner (the spawn closure in agent.ts) then fills in the PARENT session's model, not
    // the Project default (that inheritance is locked in agent.test.ts).
    const seen: Array<{ modelId?: string; provider?: string }> = [];
    const runner = runnerOf(
      async function* () {
        yield withOrigin(partialText("delta", "ok"), HOP);
      },
      (input) => seen.push(input),
    );
    const { services } = makeServices(runner);
    const tool = createSubagentTool(DEF, services);
    const { result } = await collectWithReturn(tool.execute({ prompt: "x" }, CTX));
    expect(result?.status).toBe("completed");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.modelId).toBeUndefined();
    expect(seen[0]?.provider).toBeUndefined();
  });

  it("rejects a thinking_level outside the selectable tiers, and never spawns", async () => {
    // A typo must fail loudly: silently inheriting a level the caller did not ask for would
    // defeat the override. "none" is deliberately not offered (mirroring the pickers — many
    // models cannot disable thinking), so it is rejected like any other unknown value.
    for (const thinking_level of ["hgih", "none", "", 3]) {
      const spawned: unknown[] = [];
      const runner = runnerOf(
        async function* () {},
        (input) => spawned.push(input),
      );
      const { services } = makeServices(runner);
      const tool = createSubagentTool(DEF, services);
      const { out, result } = await collectWithReturn(
        tool.execute({ prompt: "x", thinking_level }, CTX),
      );
      expect(result?.status).toBe("fatal");
      expect(ownDeltas(out)).toContain("invalid `thinking_level`");
      expect(ownDeltas(out)).toContain("low / medium / high / xhigh / max");
      expect(spawned).toHaveLength(0);
    }
  });

  it("forwards NO thinking level when the argument is omitted or null (the runner inherits)", async () => {
    // Omission means "inherit the parent session's effective level" — the tool forwards
    // nothing and the real runner (the spawn closure in agent.ts) resolves the inheritance
    // (locked in agent.test.ts). A JSON null counts as omitted, like a missing key.
    for (const args of [{ prompt: "x" }, { prompt: "x", thinking_level: null }]) {
      const seen: Array<{ thinkingLevel?: string }> = [];
      const runner = runnerOf(
        async function* () {
          yield withOrigin(partialText("delta", "ok"), HOP);
        },
        (input) => seen.push(input),
      );
      const { services } = makeServices(runner);
      const tool = createSubagentTool(DEF, services);
      const { result } = await collectWithReturn(tool.execute(args, CTX));
      expect(result?.status).toBe("completed");
      expect(seen).toHaveLength(1);
      expect("thinkingLevel" in seen[0]!).toBe(false);
    }
  });

  it("does not mirror deeper-nested (origin.length > 1) text into its own output", async () => {
    const grandHop: MessageOrigin = "sess_grandchild";
    const runner = runnerOf(async function* () {
      // Grandchild-level text (two hops): only forwarded, not counted as the child Agent's reply.
      yield withOrigin(withOrigin(partialText("delta", "deep"), grandHop), HOP);
      yield withOrigin(partialText("delta", "answer"), HOP);
    });
    const { services } = makeServices(runner);
    const tool = createSubagentTool(DEF, services);
    const { out } = await collectWithReturn(tool.execute({ prompt: "x" }, CTX));
    expect(ownDeltas(out)).toBe("answer");
    // Grandchild-level messages are still forwarded (origin two hops).
    expect(out.some((m) => (m.origin?.length ?? 0) === 2)).toBe(true);
  });

  it("fails gracefully when no runner is injected", async () => {
    const { services } = makeServices();
    const tool = createSubagentTool(DEF, services);
    const { out, result } = await collectWithReturn(tool.execute({ prompt: "x" }, CTX));
    expect(result?.status).toBe("fatal");
    expect(ownDeltas(out)).toContain("no subagent runner");
  });

  it("fails when the required prompt is missing", async () => {
    const runner = runnerOf(
      // eslint-disable-next-line require-yield
      async function* () {
        /* never invoked */
      },
    );
    const { services } = makeServices(runner);
    const tool = createSubagentTool(DEF, services);
    const { out, result } = await collectWithReturn(tool.execute({}, CTX));
    expect(result?.status).toBe("fatal");
    expect(ownDeltas(out)).toContain("prompt");
  });

  it("notes when the subagent produces no text", async () => {
    const runner = runnerOf(
      // eslint-disable-next-line require-yield
      async function* () {
        /* yields no assistant text */
      },
    );
    const { services } = makeServices(runner);
    const tool = createSubagentTool(DEF, services);
    const { result } = await collectWithReturn(tool.execute({ prompt: "x" }, CTX));
    expect(result?.status).toBe("completed");
    expect(result?.note).toContain("without a text answer");
  });

  it("reports a failed delegation when the child session aborts", async () => {
    const runner = runnerOf(async function* () {
      yield withOrigin(partialText("delta", "partial"), HOP);
      yield withOrigin(abortEvent(), HOP);
      return { kind: "abort" as const, errorCode: "user_abort" as const };
    });
    const { services } = makeServices(runner);
    const tool = createSubagentTool(DEF, services);
    const { result } = await collectWithReturn(tool.execute({ prompt: "x" }, CTX));
    expect(result?.status).toBe("fatal");
    expect(result?.note).toContain("subagent aborted: user_abort");
  });

  it("surfaces child approval requests through the parent approve callback", async () => {
    const askedFor: string[] = [];
    const approve: ApproveFn = async (tc) => {
      askedFor.push(tc.payload.name);
      expect(tc.origin?.length).toBe(1); // The approval request carries origin, so the approval UI can identify its source
      return "allow";
    };
    const runner = runnerOf(async function* ({ approve: childApprove }) {
      const decision = childApprove
        ? await childApprove(
            withOrigin(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" }), HOP),
          )
        : "deny";
      yield withOrigin(partialText("delta", `decision:${decision}`), HOP);
    });
    const { services } = makeServices(runner);
    const tool = createSubagentTool(DEF, services);
    const { out, result } = await collectWithReturn(
      tool.execute({ prompt: "x" }, { ...CTX, approve }),
    );
    expect(result?.status).toBe("completed");
    expect(ownDeltas(out)).toContain("decision:allow");
    expect(askedFor).toEqual(["exec_command"]);
  });

  it("kills the child and reports aborted when interrupted during the start window", async () => {
    let sawAbort = false;
    const runner = runnerOf(async function* ({ signal }) {
      yield withOrigin(partialText("delta", "working"), HOP);
      await aborted(signal);
      sawAbort = true;
    });
    const { services } = makeServices(runner);
    const tool = createSubagentTool(DEF, services);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    const { result } = await collectWithReturn(
      tool.execute({ prompt: "x", yield_time_ms: 10_000 }, { ...CTX, signal: controller.signal }),
    );
    expect(result?.status).toBe("aborted");
    await until(() => sawAbort);
  });
});

describe("run_subagent backgrounding + input_subagent", () => {
  /** A child Agent whose first-turn task is stuck on a gate: after backgrounding, the test
   *  controls when it finishes. */
  function gatedChild(): {
    run: (input: RunInput) => AsyncGenerator<AmspRecord>;
    release: () => void;
    prompts: string[];
  } {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const prompts: string[] = [];
    const run = async function* ({ prompt, signal }: RunInput): AsyncGenerator<AmspRecord> {
      prompts.push(prompt);
      if (prompts.length === 1) {
        yield withOrigin(partialText("delta", `start:${prompt} `), HOP);
        await Promise.race([gate, aborted(signal)]);
        if (signal?.aborted) return;
        yield withOrigin(partialText("delta", `end:${prompt}`), HOP);
        yield withOrigin(assistantText(`start:${prompt} end:${prompt}`), HOP);
        return;
      }
      yield withOrigin(partialText("delta", `ran:${prompt}`), HOP);
      yield withOrigin(assistantText(`ran:${prompt}`), HOP);
    };
    return { run, release, prompts };
  }

  it("yields a subagent_id when the subagent is still working past yield_time_ms", async () => {
    const child = gatedChild();
    const { services, manager } = makeServices(runnerOf(child.run));
    const tool = createSubagentTool(DEF, services);
    const { out, result } = await collectWithReturn(
      tool.execute({ prompt: "task", yield_time_ms: 250 }, CTX),
    );
    expect(result?.status).toBe("completed");
    expect(ownDeltas(out)).toBe("start:task ");
    const id = extractSubagentId(result);
    // subagent_id is derived from the tail of the child Session id: it can be correlated with
    // the message origin / frontend nesting tag.
    expect(id).toBe(HOP.slice(-8));
    expect(manager.get(id)).toBeDefined();
    child.release();
  });

  it("polls a background subagent and reports the final status when it finishes", async () => {
    const child = gatedChild();
    const { services } = makeServices(runnerOf(child.run));
    const runTool = createSubagentTool(DEF, services);
    const { result: started } = await collectWithReturn(
      runTool.execute({ prompt: "task", yield_time_ms: 250 }, CTX),
    );
    const id = extractSubagentId(started);

    child.release();
    const writeTool = createInputSubagentTool(INPUT_DEF, services);
    const { out, result } = await collectWithReturn(
      writeTool.execute({ subagent_id: id, yield_time_ms: 3000 }, CTX),
    );
    // Output buffered while backgrounded is delivered on the tail via polling; after a turn
    // ends, the session is kept (resumable).
    expect(ownDeltas(out)).toContain("end:task");
    expect(result?.status).toBe("completed");
    expect(result?.note).toContain(`subagent idle with subagent_id ${id}`);
    // The poll saw the run complete: it carries the same reuse hint.
    expect(result?.note).toContain(`input_subagent(subagent_id="${id}", prompt=...)`);
  });

  it("continues the same subagent session with a follow-up prompt", async () => {
    const child = gatedChild();
    const { services } = makeServices(runnerOf(child.run));
    const runTool = createSubagentTool(DEF, services);
    const { result: started } = await collectWithReturn(
      runTool.execute({ prompt: "one", yield_time_ms: 250 }, CTX),
    );
    const id = extractSubagentId(started);
    child.release();
    const writeTool = createInputSubagentTool(INPUT_DEF, services);
    await collectWithReturn(writeTool.execute({ subagent_id: id, yield_time_ms: 3000 }, CTX));

    // Appends a Prompt: starts a second turn on the same child Session and returns at once,
    // without waiting for that turn's answer.
    const { out, result } = await collectWithReturn(
      writeTool.execute({ subagent_id: id, prompt: "two" }, CTX),
    );
    expect(ownDeltas(out)).toContain(`follow-up run started on subagent ${id}`);
    expect(ownDeltas(out)).not.toContain("ran:two");
    expect(result?.status).toBe("completed");
    await until(() => child.prompts.length === 2);
    expect(child.prompts).toEqual(["one", "two"]);
    // The answer is there for the next poll.
    const polled = await collectWithReturn(
      writeTool.execute({ subagent_id: id, yield_time_ms: 3000 }, CTX),
    );
    expect(ownDeltas(polled.out)).toContain("ran:two");
  });

  it("rejects a mid-run prompt when the handle predates steering", async () => {
    const child = gatedChild();
    const { services } = makeServices(runnerOf(child.run));
    const runTool = createSubagentTool(DEF, services);
    const { result: started } = await collectWithReturn(
      runTool.execute({ prompt: "task", yield_time_ms: 250 }, CTX),
    );
    const id = extractSubagentId(started);

    const writeTool = createInputSubagentTool(INPUT_DEF, services);
    const { out, result } = await collectWithReturn(
      writeTool.execute({ subagent_id: id, prompt: "more" }, CTX),
    );
    expect(result?.status).toBe("fatal");
    expect(ownDeltas(out)).toContain("still running");
    child.release();
  });

  it("reports an unknown subagent_id without throwing", async () => {
    const { services } = makeServices();
    const writeTool = createInputSubagentTool(INPUT_DEF, services);
    const { out, result } = await collectWithReturn(
      writeTool.execute({ subagent_id: "subagent-deadbeef" }, CTX),
    );
    expect(result?.status).toBe("fatal");
    expect(ownDeltas(out)).toContain("unknown subagent_id subagent-deadbeef");
  });

  it("queues child approvals while backgrounded and surfaces them on the next poll", async () => {
    const runner = runnerOf(async function* ({ approve }: RunInput) {
      yield withOrigin(partialText("delta", "working "), HOP);
      const decision = approve
        ? await approve(
            withOrigin(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" }), HOP),
          )
        : "deny";
      yield withOrigin(partialText("delta", `approved:${decision}`), HOP);
      yield withOrigin(assistantText(`approved:${decision}`), HOP);
    });
    const { services } = makeServices(runner);
    // The start call has no approve: once the window ends and it backgrounds, the child
    // session's approval request queues up waiting.
    const runTool = createSubagentTool(DEF, services);
    const { result: started } = await collectWithReturn(
      runTool.execute({ prompt: "task", yield_time_ms: 250 }, CTX),
    );
    const id = extractSubagentId(started);
    expect(started?.note).toContain("waiting for approval of 1 tool call(s)");

    // Polling hooks up the approval outlet: the queued request is put to ctx.approve, and the
    // decision is sent back to the child session.
    const approve: ApproveFn = async () => "allow";
    const writeTool = createInputSubagentTool(INPUT_DEF, services);
    const { out, result } = await collectWithReturn(
      writeTool.execute({ subagent_id: id, yield_time_ms: 3000 }, { ...CTX, approve }),
    );
    expect(ownDeltas(out)).toContain("approved:allow");
    expect(result?.status).toBe("completed");
  });

  it("refuses to spawn beyond the background subagent capacity", async () => {
    const { services, manager } = makeServices(
      runnerOf(async function* ({ signal }) {
        yield withOrigin(partialText("delta", "x"), HOP);
        await aborted(signal);
      }),
    );
    // Fills the concurrency limit: 8 running background sessions (running ones cannot be evicted).
    for (let i = 0; i < 8; i += 1) {
      const session = new ManagedSubagentSession({
        sessionId: `session-occupy-0000000${i}`,
        // eslint-disable-next-line require-yield
        run: async function* ({ signal }): AsyncGenerator<AmspRecord> {
          await aborted(signal);
        },
        dispose() {},
      });
      session.startRun([userText("occupy")]);
      manager.register(session);
    }
    const tool = createSubagentTool(DEF, services);
    const { out, result } = await collectWithReturn(tool.execute({ prompt: "x" }, CTX));
    expect(result?.status).toBe("fatal");
    expect(ownDeltas(out)).toContain("too many background subagents");
  });

  describe("a message that comes when the child's Task is over and its round is not", () => {
    /** A child whose Task takes no steering any more, while its round still waits to end. */
    async function endingRound() {
      const rounds: string[][] = [];
      let end!: () => void;
      const session = new ManagedSubagentSession({
        sessionId: HOP,
        steer: () => false,
        // eslint-disable-next-line require-yield
        async *run({ messages }) {
          rounds.push(messages.map((m) => (m.payload as { text: string }).text));
          if (rounds.length === 1) await new Promise<void>((resolve) => (end = resolve));
          return null;
        },
        dispose() {},
      });
      let reports = 0;
      session.startRun([userText("work")]);
      session.onSettled(() => (reports += 1));
      await until(() => rounds.length === 1);
      return { session, rounds, end, reports: () => reports };
    }

    it("is run next, in the same round, which reports once", async () => {
      const { session, rounds, end, reports } = await endingRound();
      expect(session.steer([userText("one more thing")])).toBe(true);
      expect(session.steer([userText("and another")])).toBe(true);
      end();
      await session.whenSettled();
      expect(rounds).toEqual([["work"], ["one more thing", "and another"]]);
      expect(reports()).toBe(1);
      expect(session.steer([userText("too late")])).toBe(false);
    });

    it("is dropped with the round when that is stopped", async () => {
      const { session, rounds, end, reports } = await endingRound();
      session.steer([userText("one more thing")]);
      session.abortRun();
      end();
      await session.whenSettled();
      expect(rounds).toEqual([["work"]]);
      expect(reports()).toBe(0);
      session.startRun([userText("a new round")]);
      await session.whenSettled();
      expect(rounds.slice(1)).toEqual([["a new round"]]);
    });
  });

  describe("a message for a child that fails while it is still starting", () => {
    /** A child that takes no message yet: each of its rounds opens, or fails to, when the test says so. */
    function startingChild() {
      const rounds: string[][] = [];
      let open!: () => void;
      let fail!: (err: Error) => void;
      const handle: SubagentHandle = {
        sessionId: HOP,
        steer: () => false,
        // eslint-disable-next-line require-yield
        async *run({ messages }) {
          rounds.push(messages.map((m) => (m.payload as { text: string }).text));
          await new Promise<void>((resolve, reject) => {
            open = resolve;
            fail = reject;
          });
          return null;
        },
        dispose() {},
      };
      return {
        handle,
        rounds,
        open: () => open(),
        fail: () => fail(new Error("the toolset is gone")),
      };
    }

    it("is named in the round's report and to whoever polls it", async () => {
      const child = startingChild();
      const { services, manager } = makeServices({ spawn: async () => child.handle });
      const reports: BackgroundTaskDoneEvent[] = [];
      services.backgroundDone = (event) => void reports.push(event);
      const { result: started } = await collectWithReturn(
        createSubagentTool(DEF, services).execute({ prompt: "work", run_in_background: true }, CTX),
      );
      const input = createInputSubagentTool(INPUT_DEF, services);
      const subagent_id = extractSubagentId(started);
      await collectWithReturn(input.execute({ subagent_id, prompt: "go left" }, CTX));
      expect(manager.bySessionId(HOP)!.steer([userText("\n\na person's line")])).toBe(true);
      expect(manager.bySessionId(HOP)!.steer([imageUrlMessage("file:///tmp/shot.png")])).toBe(true);

      child.fail();
      await until(() => reports.length === 1);
      const { result: polled } = await collectWithReturn(input.execute({ subagent_id }, CTX));
      expect(reports[0]!.status).toBe("failed");
      for (const told of [reports[0]!.detail, polled?.note]) {
        expect(told).toContain("the toolset is gone");
        expect(told).toContain("go left");
        expect(told).toContain("a person's line");
        expect(told).toContain("a message without text");
      }
      expect(child.rounds).toEqual([["work"]]);
    });

    it("opens the next round when a person started this one, which reports to nobody", async () => {
      const child = startingChild();
      const reports: BackgroundTaskDoneEvent[] = [];
      const env = new Environment({
        workspaceDir: "/tmp/ws",
        toolConfig: { customTools: [DEF], mcpServers: [] },
        services: { subagentRunner: { spawn: async () => child.handle } },
      });
      env.setBackgroundTaskListener((event) => void reports.push(event));
      const idle = () => until(() => env.listBackgroundSubagents()[0]?.running === false);
      try {
        for await (const _ of env.executeTool({
          toolCall: toolCall({
            name: "run_subagent",
            arguments: JSON.stringify({ prompt: "work", run_in_background: true }),
            toolCallId: "c_env",
          }),
        }));
        child.open();
        await until(() => reports.length === 1);

        expect(await env.sendToBackgroundSubagent(HOP, [userText("first")])).toBe("started");
        expect(await env.sendToBackgroundSubagent(HOP, [userText("second")])).toBe("steered");
        child.fail();
        await until(() => child.rounds.length === 3);
        expect(child.rounds).toEqual([["work"], ["first"], ["second"]]);
        child.fail();
        await idle();
        expect(child.rounds).toHaveLength(3);
        expect(reports).toHaveLength(1);
      } finally {
        env.dispose();
      }
    });

    it.each([
      ["the model", false],
      ["a person", true],
    ])("is dropped when a round %s started is stopped", async (_who, suppressDoneReport) => {
      const child = startingChild();
      const session = new ManagedSubagentSession(child.handle);
      session.startRun([userText("work")], { suppressDoneReport });
      session.steer([userText("go left")]);
      session.abortRun();
      child.fail();
      await session.whenSettled();
      expect(session.running).toBe(false);
      expect(child.rounds).toEqual([["work"]]);
      expect(session.exit?.note).not.toContain("go left");
    });
  });

  it("a new subagent takes the slot of the idle one unused for longest, not of the one just messaged", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      let spawned = 0;
      const { services, manager } = makeServices({
        async spawn() {
          spawned += 1;
          return {
            sessionId: `session-child-0000000${spawned}`,
            run: asHandleRun(async function* () {}),
            dispose() {},
          };
        },
      });
      const run = createSubagentTool(DEF, services);
      const input = createInputSubagentTool(INPUT_DEF, services);
      const launch = async () => {
        vi.advanceTimersByTime(1000);
        await collectWithReturn(run.execute({ prompt: "x", run_in_background: true }, CTX));
        await until(() => manager.listLive().every((child) => !child.running));
      };
      for (let i = 0; i < 8; i += 1) await launch();

      vi.advanceTimersByTime(1000);
      await collectWithReturn(input.execute({ subagent_id: "00000001", prompt: "go on" }, CTX));
      await until(() => manager.listLive().every((child) => !child.running));
      await launch();
      const live = manager.listLive().map((child) => child.subagentId);
      expect(live).toHaveLength(8);
      expect(live).toContain("00000001");
      expect(live).not.toContain("00000002");

      // Reading a child is use too.
      vi.advanceTimersByTime(1000);
      await collectWithReturn(input.execute({ subagent_id: "00000003" }, CTX));
      await launch();
      const after = manager.listLive().map((child) => child.subagentId);
      expect(after).toContain("00000003");
      expect(after).not.toContain("00000004");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a child whose release fails still ends: its stop and its parent's disposal both resolve", async () => {
    const { manager } = makeServices(runnerOf(async function* () {}));
    const child = (
      sessionId: string,
      run: Parameters<typeof asHandleRun>[0],
    ): ManagedSubagentSession => {
      const session = new ManagedSubagentSession({
        sessionId,
        run: asHandleRun(run),
        dispose: () => Promise.reject(new Error("the child's files are gone")),
      });
      manager.track(session);
      return session;
    };
    const idle = child("session-idle-00000001", async function* () {});
    const running = child("session-running-00000002", async function* ({ signal }) {
      await aborted(signal);
    });
    running.startRun([userText("work")]);

    idle.kill();
    await expect(idle.whenSettled()).resolves.toBeUndefined();
    await manager.dispose();
    await expect(running.whenSettled()).resolves.toBeUndefined();
    expect(running.running).toBe(false);
  });

  it("aborts background subagents and denies pending approvals on dispose", async () => {
    let sawAbort = false;
    let decision: unknown = null;
    const runner = runnerOf(async function* ({ approve, signal }: RunInput) {
      yield withOrigin(partialText("delta", "working"), HOP);
      if (approve) {
        decision = await approve(
          withOrigin(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" }), HOP),
        );
      }
      await aborted(signal);
      sawAbort = true;
    });
    const { services, manager } = makeServices(runner);
    const tool = createSubagentTool(DEF, services);
    const { result } = await collectWithReturn(
      tool.execute({ prompt: "task", yield_time_ms: 250 }, CTX),
    );
    extractSubagentId(result);

    manager.dispose();
    await until(() => sawAbort);
    expect(decision).toBe("deny");
  });

  it("disposal resolves once every child has finished its cancellation writes, a cancelled one the live list hides included", async () => {
    // The host deletes a Session's files once its disposal resolves: a child still writing its
    // abort records then would bring them back. The foreground child was already cancelled by
    // its parent's stop, and listing the live children no longer shows it.
    let finishCleanup!: () => void;
    const cleanup = new Promise<void>((resolve) => (finishCleanup = resolve));
    const released: string[] = [];
    const child = (sessionId: string) =>
      new ManagedSubagentSession({
        sessionId,
        // eslint-disable-next-line require-yield
        async *run({ signal }) {
          await aborted(signal);
          await cleanup;
          return null;
        },
        dispose() {
          released.push(sessionId);
        },
      });
    const { manager } = makeServices();
    const background = child("session-background");
    const foreground = child("session-foreground");
    for (const session of [background, foreground]) {
      manager.track(session);
      session.startRun([userText("work")]);
    }
    manager.register(background);
    foreground.kill();
    expect(manager.listLive().map((info) => info.sessionId)).toEqual(["session-background"]);

    let settled = false;
    const disposal = manager.dispose().then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(settled).toBe(false);
    expect(released).toEqual([]);
    finishCleanup();
    await disposal;
    expect(released.sort()).toEqual(["session-background", "session-foreground"]);
  });

  it("delivers output arriving while the consumer is suspended without waiting out the window", async () => {
    // Wake-race regression: when output arrives while suspended at `yield`, its wakeup happens
    // before the next wait begins (so it would be missed). collectWindow must re-check the
    // buffer right before sleeping, otherwise this batch of output would not be delivered
    // until the window ends (here, 5s).
    let emitSecond: (() => void) | null = null;
    const session = new ManagedSubagentSession({
      sessionId: HOP,
      run: async function* ({ signal }): AsyncGenerator<AmspRecord> {
        yield withOrigin(partialText("delta", "first"), HOP);
        await new Promise<void>((resolve) => {
          emitSecond = resolve;
        });
        yield withOrigin(partialText("delta", "second"), HOP);
        await aborted(signal);
      },
      dispose() {},
    });
    try {
      session.startRun([userText("go")]);
      const gen = collectWindow(session, { yieldMs: 5000, toolCallId: "call_race" });
      const first = await gen.next(); // First: the forwarded "first" child session message
      expect(first.done).toBe(false);
      // The generator is still suspended at the yield above: releasing "second" now means both
      // buffering and the wakeup have already happened.
      await until(() => emitSecond !== null);
      emitSecond!();
      await until(() => session.hasPending);
      const startedAt = Date.now();
      let out = "";
      for (;;) {
        const res = await gen.next();
        expect(res.done).toBe(false);
        const p = pl(res.value as AmspRecord);
        if (p.type === "partial_text" || p.type === "partial_tool_call_output") {
          out += (res.value.payload as { text?: string; output?: string }).text ?? p.output ?? "";
        }
        if (out.includes("second")) break;
      }
      expect(Date.now() - startedAt).toBeLessThan(1500);
      await gen.return(undefined);
    } finally {
      session.kill();
    }
  });
});

describe("subagent steering and per-run abort", () => {
  /**
   * A steer-capable child: round 1 pends until released or aborted (an abort emits the
   * child's abort event, as a real interrupted child session does); later rounds finish
   * immediately. Records every prompt and steering delivery.
   */
  function steerableChild(): {
    runner: SubagentRunner;
    prompts: string[];
    /** Each round's raw input messages (the contract's own shape — sender included). */
    inputs: AmspRecord[][];
    steers: AmspRecord[][];
    /** Levels pinned on the child through the handle, in order. */
    pins: string[];
    release: () => void;
  } {
    const prompts: string[] = [];
    const inputs: AmspRecord[][] = [];
    const steers: AmspRecord[][] = [];
    const pins: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const runner: SubagentRunner = {
      async spawn() {
        const handle: SubagentHandle = {
          sessionId: HOP,
          async *run({ messages, signal }): AsyncGenerator<AmspRecord, RunCutoff | null> {
            const prompt = promptOf(messages);
            inputs.push(messages);
            prompts.push(prompt);
            if (prompts.length === 1) {
              yield withOrigin(partialText("delta", `start:${prompt} `), HOP);
              await Promise.race([gate, aborted(signal)]);
              if (signal?.aborted) {
                yield withOrigin(abortEvent(), HOP);
                return { kind: "abort", errorCode: "user_abort" };
              }
              yield withOrigin(partialText("delta", `end:${prompt}`), HOP);
              yield withOrigin(assistantText(`end:${prompt}`), HOP);
              return null;
            }
            yield withOrigin(partialText("delta", `ran:${prompt}`), HOP);
            yield withOrigin(assistantText(`ran:${prompt}`), HOP);
            return null;
          },
          steer(messages) {
            steers.push(messages);
            return true;
          },
          setThinkingLevel(level) {
            pins.push(level);
          },
          dispose() {},
        };
        return handle;
      },
    };
    return { runner, prompts, inputs, steers, pins, release: () => release() };
  }

  it("queues a mid-run prompt as a steering message with the parent_agent sender", async () => {
    const child = steerableChild();
    const { services } = makeServices(child.runner);
    const runTool = createSubagentTool(DEF, services);
    const { result: started } = await collectWithReturn(
      runTool.execute({ prompt: "task", yield_time_ms: 250 }, CTX),
    );
    const id = extractSubagentId(started);

    const writeTool = createInputSubagentTool(INPUT_DEF, services);
    const { out, result } = await collectWithReturn(
      writeTool.execute({ subagent_id: id, prompt: "go left" }, CTX),
    );
    expect(ownDeltas(out)).toContain(`steering message queued for subagent ${id}`);
    expect(result?.status).toBe("completed");
    expect(result?.note).toContain("still running");
    expect(child.steers).toHaveLength(1);
    const payload = child.steers[0]![0]!.payload as { text?: string; sender?: string };
    expect(payload.text).toBe("go left");
    expect(payload.sender).toBe("parent_agent");
    // No new round was started: the prompt rode the running one.
    expect(child.prompts).toEqual(["task"]);
    child.release();
  });

  it("abort ends only the current run; the session survives for a follow-up", async () => {
    const child = steerableChild();
    const { services, manager } = makeServices(child.runner);
    const runTool = createSubagentTool(DEF, services);
    const { result: started } = await collectWithReturn(
      runTool.execute({ prompt: "task", yield_time_ms: 250 }, CTX),
    );
    const id = extractSubagentId(started);

    const writeTool = createInputSubagentTool(INPUT_DEF, services);
    const { out, result } = await collectWithReturn(
      writeTool.execute({ subagent_id: id, abort: true, yield_time_ms: 3000 }, CTX),
    );
    expect(ownDeltas(out)).toContain(`aborting subagent ${id}'s current run`);
    // The aborted round settles as failed with the child's abort reason; the session is kept.
    expect(result?.status).toBe("fatal");
    expect(result?.note).toContain("subagent aborted");
    expect(result?.note).toContain(`subagent idle with subagent_id ${id}`);
    // An aborted run keeps its id visible but is not pushed for reuse.
    expect(result?.note).not.toContain("reuse this session");
    expect(manager.get(id)).toBeDefined();

    const followUp = await collectWithReturn(
      writeTool.execute({ subagent_id: id, prompt: "again" }, CTX),
    );
    expect(ownDeltas(followUp.out)).toContain(`follow-up run started on subagent ${id}`);
    expect(followUp.result?.status).toBe("completed");
    await until(() => child.prompts.length === 2);
    expect(child.prompts).toEqual(["task", "again"]);
  });

  it("abort with a prompt interrupts and redirects in one call", async () => {
    const child = steerableChild();
    const { services } = makeServices(child.runner);
    const runTool = createSubagentTool(DEF, services);
    const { result: started } = await collectWithReturn(
      runTool.execute({ prompt: "task", yield_time_ms: 250 }, CTX),
    );
    const id = extractSubagentId(started);

    const writeTool = createInputSubagentTool(INPUT_DEF, services);
    const { out, result } = await collectWithReturn(
      writeTool.execute({ subagent_id: id, abort: true, prompt: "redirect" }, CTX),
    );
    expect(ownDeltas(out)).toContain(`subagent ${id} interrupted and redirected`);
    expect(result?.status).toBe("completed");
    await until(() => child.prompts.length === 2);
    expect(child.prompts).toEqual(["task", "redirect"]);
    // The redirect ran fresh — nothing was delivered as steering.
    expect(child.steers).toHaveLength(0);
  });

  it("abort on an idle subagent is a harmless no-op", async () => {
    const child = steerableChild();
    const { services } = makeServices(child.runner);
    const runTool = createSubagentTool(DEF, services);
    const { result: started } = await collectWithReturn(
      runTool.execute({ prompt: "task", yield_time_ms: 250 }, CTX),
    );
    const id = extractSubagentId(started);
    child.release();
    const writeTool = createInputSubagentTool(INPUT_DEF, services);
    await collectWithReturn(writeTool.execute({ subagent_id: id, yield_time_ms: 3000 }, CTX));

    const { out, result } = await collectWithReturn(
      writeTool.execute({ subagent_id: id, abort: true, yield_time_ms: 250 }, CTX),
    );
    expect(ownDeltas(out)).toContain("already idle; nothing to abort");
    expect(result?.status).toBe("completed");
  });

  it("exposes list/steer/abort to the host via Environment, converging on the same channel", async () => {
    const child = steerableChild();
    const env = new Environment({
      workspaceDir: "/tmp/ws",
      toolConfig: { customTools: [DEF], mcpServers: [] },
      services: { subagentRunner: child.runner },
    });
    try {
      let pings = 0;
      env.setSubagentStateListener(() => {
        pings += 1;
      });
      const forwarded: AmspRecord[] = [];
      env.setBackgroundMessageListener((msg) => forwarded.push(msg));

      // Spawn through the real tool path; the window expires with the child still running.
      const gen = env.executeTool({
        toolCall: toolCall({
          name: "run_subagent",
          arguments: JSON.stringify({ prompt: "task", yield_time_ms: 250 }),
          toolCallId: "c_env",
        }),
      });
      for (;;) {
        const res = await gen.next();
        if (res.done) break;
      }

      expect(env.listBackgroundSubagents()).toEqual([
        { sessionId: HOP, subagentId: HOP.slice(-8), running: true },
      ]);

      // Host steering while running: human sender (field absent), same handle channel.
      expect(await env.sendToBackgroundSubagent(HOP, [userText("from the panel")])).toBe("steered");
      expect(child.steers).toHaveLength(1);
      const payload = child.steers[0]![0]!.payload as { text?: string; sender?: string };
      expect(payload.text).toBe("from the panel");
      expect(payload.sender).toBeUndefined();

      // A host pin (the subagent panel's picker) reaches the live child through its handle.
      expect(env.setBackgroundSubagentThinkingLevel(HOP, "high")).toBe(true);
      expect(child.pins).toEqual(["high"]);

      // Host abort ends the round; the settle pings the state listener and the listing flips.
      expect(env.abortBackgroundSubagentRun(HOP)).toBe(true);
      await until(() => env.listBackgroundSubagents()[0]?.running === false);
      expect(pings).toBeGreaterThan(0);

      // Host message on the idle child starts a follow-up round; its messages reach the
      // frontend live through the tap the first host touch attached.
      expect(await env.sendToBackgroundSubagent(HOP, [userText("round two")])).toBe("started");
      await until(() => env.listBackgroundSubagents()[0]?.running === false);
      expect(child.prompts).toEqual(["task", "round two"]);
      // The caller's own message reaches the child unchanged: a human's panel round records
      // no sender, exactly like the steering above — only the model's dispatch is
      // "parent_agent" (round one, through run_subagent).
      const [dispatched, panelRound] = child.inputs as [AmspRecord[], AmspRecord[]];
      expect((dispatched[0]!.payload as { sender?: string }).sender).toBe("parent_agent");
      expect((panelRound[0]!.payload as { sender?: string }).sender).toBeUndefined();
      await until(() =>
        forwarded.some((m) => {
          const p = m.payload as { type?: string; text?: string };
          return p.type === "partial_text" && (p.text ?? "").includes("ran:round two");
        }),
      );

      expect(await env.sendToBackgroundSubagent("session-unknown", [userText("x")])).toBe("gone");
      expect(env.abortBackgroundSubagentRun("session-unknown")).toBe(false);
      expect(env.setBackgroundSubagentThinkingLevel("session-unknown", "low")).toBe(false);
    } finally {
      env.dispose();
    }
  });

  it("escalates a windowless child approval through the host fallback sink", async () => {
    const runner = runnerOf(async function* ({ approve }: RunInput) {
      yield withOrigin(partialText("delta", "working "), HOP);
      const decision = approve
        ? await approve(
            withOrigin(toolCall({ name: "exec_command", arguments: "{}", toolCallId: "t1" }), HOP),
          )
        : "deny";
      yield withOrigin(partialText("delta", `approved:${decision}`), HOP);
      yield withOrigin(assistantText(`approved:${decision}`), HOP);
    });
    const env = new Environment({
      workspaceDir: "/tmp/ws",
      toolConfig: { customTools: [DEF], mcpServers: [] },
      services: { subagentRunner: runner },
    });
    try {
      const consulted: string[] = [];
      env.setSubagentApprovalFallback(async (tc) => {
        consulted.push(tc.payload.tool_call_id);
        return "allow";
      });
      // The spawning call carries NO approve: no window sink, no background-launch standing
      // sink — previously this approval parked until the model's next poll. With the host
      // fallback it resolves inside the window and the child finishes normally.
      const gen = env.executeTool({
        toolCall: toolCall({
          name: "run_subagent",
          arguments: JSON.stringify({ prompt: "task", yield_time_ms: 3000 }),
          toolCallId: "c_fallback",
        }),
      });
      const out: AmspRecord[] = [];
      for (;;) {
        const res = await gen.next();
        if (res.done) break;
        out.push(res.value);
      }
      const complete = out[out.length - 1]!.payload as { output?: string };
      expect(complete.output).toContain("approved:allow");
      expect(consulted).toEqual(["t1"]);
    } finally {
      env.dispose();
    }
  });

  it("revives a released child through the runner's resume and starts its next round", async () => {
    const prompts: string[] = [];
    const resumes: { agentId?: string; sessionId: string }[] = [];
    const run = async function* ({ prompt }: RunInput): AsyncGenerator<AmspRecord> {
      prompts.push(prompt);
      yield withOrigin(partialText("delta", `ran:${prompt}`), HOP);
    };
    const runner: SubagentRunner = {
      async spawn() {
        return { sessionId: HOP, run: asHandleRun(run), dispose() {} };
      },
      async resume(input) {
        resumes.push(input);
        return { sessionId: HOP, run: asHandleRun(run), dispose() {} };
      },
    };
    const env = new Environment({
      workspaceDir: "/tmp/ws",
      toolConfig: { customTools: [DEF], mcpServers: [] },
      services: { subagentRunner: runner },
    });
    try {
      // The child finishes inside the foreground window: never registered, killed at the end
      // of the call — released, exactly the state the panel later messages into.
      const gen = env.executeTool({
        toolCall: toolCall({
          name: "run_subagent",
          arguments: JSON.stringify({ prompt: "task" }),
          toolCallId: "c_resume",
        }),
      });
      for (;;) {
        const res = await gen.next();
        if (res.done) break;
      }
      expect(env.listBackgroundSubagents()).toEqual([]);

      // Without the resume option the child is simply gone; with it, the session revives,
      // re-registers (the model can address it again), and runs the message as a new round.
      expect(await env.sendToBackgroundSubagent(HOP, [userText("wake up")])).toBe("gone");
      expect(
        await env.sendToBackgroundSubagent(HOP, [userText("wake up")], {
          resume: { agentId: "owner_agent" },
        }),
      ).toBe("resumed");
      expect(resumes).toEqual([{ agentId: "owner_agent", sessionId: HOP }]);
      await until(() => env.listBackgroundSubagents()[0]?.running === false);
      expect(env.listBackgroundSubagents()[0]!.subagentId).toBe(HOP.slice(-8));
      expect(prompts).toEqual(["task", "wake up"]);
    } finally {
      env.dispose();
    }
  });

  it("requires a longer real address when two child Session IDs have the same final eight characters", () => {
    const { manager } = makeServices();
    const child = (sessionId: string) =>
      new ManagedSubagentSession({
        sessionId,
        async *run() {
          yield assistantText("ready");
          return null;
        },
        dispose() {},
      });
    const first = child("session-a-12ab34cd");
    const second = child("session-b-12ab34cd");
    expect(manager.remember(first)).toBe("12ab34cd");
    expect(manager.remember(second)).toBe(second.sessionId);
    expect(() => manager.localTarget("12ab34cd")).toThrow(/ambiguous/i);
    expect(manager.localTarget("a-12ab34cd")?.sessionId).toBe(first.sessionId);
    expect(manager.localTarget(second.sessionId)?.sessionId).toBe(second.sessionId);
  });

  it("a panel and a restored model handle share one revival and keep the originally issued alias", async () => {
    const manager = new SubagentSessionManager();
    let resumeCalls = 0;
    let release!: () => void;
    const wait = new Promise<void>((ok) => {
      release = ok;
    });
    const runner: SubagentRunner = {
      async spawn() {
        throw new Error("this fixture only resumes");
      },
      async resume({ sessionId }) {
        resumeCalls++;
        await wait;
        return {
          sessionId,
          async *run() {
            yield withOrigin(assistantText("ready"), sessionId);
            return null;
          },
          dispose() {},
        };
      },
    };
    try {
      const clue = { sessionId: HOP, agentId: "owner_agent" };
      const control = new AbortController();
      const one = manager.restore(clue, runner, "subagent-ffff0123", control.signal);
      const two = manager.restore(clue, runner, "subagent-ffff0123");
      control.abort();
      release();
      const [panel, model] = await Promise.all([one, two]);
      expect(resumeCalls).toBe(1);
      expect(panel).toBe(model);
      expect(manager.listLive()).toEqual([
        { sessionId: HOP, subagentId: "subagent-ffff0123", running: false },
      ]);
    } finally {
      await manager.dispose();
    }
  });

  it("input_subagent revives a released id through the runner (a subagent is never destroyed)", async () => {
    const prompts: string[] = [];
    const resumes: { agentId?: string; sessionId: string }[] = [];
    const run = async function* ({ prompt }: RunInput): AsyncGenerator<AmspRecord> {
      prompts.push(prompt);
      yield withOrigin(assistantText(`ran:${prompt}`), HOP);
    };
    const runner: SubagentRunner = {
      async spawn() {
        return { sessionId: HOP, run: asHandleRun(run), dispose() {} };
      },
      async resume(input) {
        resumes.push(input);
        return { sessionId: HOP, run: asHandleRun(run), dispose() {} };
      },
    };
    const { services, manager } = makeServices(runner);

    // Register the target, let its round settle, then fill the registry so capacity
    // eviction RELEASES it (frees the slot — nothing is destroyed).
    const target = new ManagedSubagentSession({
      sessionId: HOP,
      run: asHandleRun(run),
      dispose() {},
    });
    target.startRun([userText("first")]);
    await until(() => !target.running);
    manager.track(target);
    const id = manager.register(target);
    for (let i = 0; i < 8; i += 1) {
      const filler = new ManagedSubagentSession({
        sessionId: `session-filler-0000000${i}`,
        run: asHandleRun(run),
        dispose() {},
      });
      filler.startRun([userText("filler")]);
      await until(() => !filler.running);
      manager.register(filler);
    }
    expect(manager.get(id)).toBeUndefined();

    // The model messages the released id: the tombstone resumes the child (self-spawn — no
    // agentId recorded) and the prompt runs as its next round on the same handle.
    const input = createInputSubagentTool(INPUT_DEF, services);
    const { out, result } = await collectWithReturn(
      input.execute({ subagent_id: id, prompt: "again" }, CTX),
    );
    expect(ownDeltas(out)).toContain(`[subagent ${id} resumed]`);
    expect(ownDeltas(out)).toContain(`follow-up run started on subagent ${id}`);
    expect(result?.status).toBe("completed");
    expect(resumes).toEqual([{ sessionId: HOP }]);
    await until(() => prompts.includes("again"));
    expect(manager.get(id)).toBeDefined();
  });

  it("tracks live sessions by child session id from spawn to kill", () => {
    const manager = new SubagentSessionManager();
    managers.push(manager);
    const session = new ManagedSubagentSession({
      sessionId: HOP,
      // eslint-disable-next-line require-yield
      async *run({ signal }): AsyncGenerator<AmspRecord> {
        await aborted(signal);
      },
      dispose() {},
    });
    manager.track(session);
    // Reachable by session id before any background registration (no subagent_id yet).
    expect(manager.bySessionId(HOP)).toBe(session);
    expect(manager.listLive()).toEqual([{ sessionId: HOP, subagentId: null, running: false }]);

    session.startRun([userText("occupy")]);
    const id = manager.register(session);
    expect(manager.listLive()).toEqual([{ sessionId: HOP, subagentId: id, running: true }]);

    session.kill();
    expect(manager.bySessionId(HOP)).toBeUndefined();
    expect(manager.listLive()).toEqual([]);
  });

  it("resolves a subagent-prefixed handle against a suffix-registered or live child session", () => {
    const manager = new SubagentSessionManager();
    managers.push(manager);
    const session = new ManagedSubagentSession({
      sessionId: HOP,
      // eslint-disable-next-line require-yield
      async *run(): AsyncGenerator<AmspRecord> {},
      dispose() {},
    });
    manager.track(session);
    const short = HOP.slice(-8);
    // Live before registration: reachable by both bare suffix and legacy subagent- prefix.
    expect(manager.localTarget(short)).toEqual({ sessionId: HOP });
    expect(manager.localTarget(`subagent-${short}`)).toEqual({ sessionId: HOP });

    // Registered under bare suffix: releasedInfo and localTarget both accept the subagent- prefix.
    const id = manager.remember(session);
    expect(id).toBe(short);
    session.kill();
    expect(manager.releasedInfo(`subagent-${short}`)).toEqual({ sessionId: HOP });
    expect(manager.localTarget(`subagent-${short}`)).toEqual({ sessionId: HOP });

    // A short explicit alias (< 8 chars after stripping `subagent-`) resolves through the fallback.
    const aliasChild = new ManagedSubagentSession({
      sessionId: "session-child-alias-00000001",
      // eslint-disable-next-line require-yield
      async *run(): AsyncGenerator<AmspRecord> {},
      dispose() {},
    });
    manager.remember(aliasChild, "subagent-1");
    expect(manager.localTarget("subagent-1")).toEqual({
      sessionId: "session-child-alias-00000001",
    });

    // An exact legacy alias resolves its own child even when a sibling shares the suffix.
    const legacy = new ManagedSubagentSession({
      sessionId: "session-legacy-5555eeee",
      // eslint-disable-next-line require-yield
      async *run(): AsyncGenerator<AmspRecord> {},
      dispose() {},
    });
    const sibling = new ManagedSubagentSession({
      sessionId: "session-sibling-5555eeee",
      // eslint-disable-next-line require-yield
      async *run(): AsyncGenerator<AmspRecord> {},
      dispose() {},
    });
    manager.remember(legacy, "subagent-5555eeee");
    manager.remember(sibling);
    expect(manager.localTarget("subagent-5555eeee")).toEqual({
      sessionId: "session-legacy-5555eeee",
    });

    // Colliding 8-char suffixes reject both bare and `subagent-`-prefixed lookups.
    const twin = new ManagedSubagentSession({
      sessionId: `session-twin-${short}`,
      // eslint-disable-next-line require-yield
      async *run(): AsyncGenerator<AmspRecord> {},
      dispose() {},
    });
    manager.remember(twin);
    expect(() => manager.localTarget(short)).toThrow("Ambiguous Session suffix");
    expect(() => manager.localTarget(`subagent-${short}`)).toThrow("Ambiguous Session suffix");
  });
});
