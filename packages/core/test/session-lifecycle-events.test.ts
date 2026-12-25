import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import {
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  Session,
  assistantText,
  createAgent,
  isCompleteModelMessage,
  isEventMessage,
  sessionMeta,
  tokenUsage,
  userText,
} from "../src/index.js";
import type {
  AmspRecord,
  BackgroundTaskDoneEvent,
  EnvironmentConfig,
  EnvironmentInterface,
  EnvironmentServices,
  HookPayload,
  LLMInterface,
  LLMOutcome,
  SessionEventConfig,
  SessionEventName,
  SessionEventOptions,
  SessionEventResult,
  SessionEventRunner,
  SessionMetaPayload,
  StopHook,
  SubagentRunner,
  SystemConfig,
  TokenCounts,
  TraceSink,
} from "../src/index.js";
import { hooksDir, systemConfigPath } from "../src/state/paths.js";
import { stubProviderKeys } from "./provider-keys.js";
import { rmEventually } from "./rm-eventually.js";
import { seedProject } from "./seeded-project.js";

const capturedEnvServices = vi.hoisted(() => ({
  list: [] as (EnvironmentServices | undefined)[],
  /** Each Environment's completion listener, in construction order: a test reports a finished command through it. */
  done: [] as ((event: BackgroundTaskDoneEvent) => void)[],
}));
vi.mock("../src/environment/index.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/environment/index.js")>();
  class CapturingEnvironment extends mod.Environment {
    constructor(config: EnvironmentConfig) {
      super(config);
      capturedEnvServices.list.push(config.services);
    }
    override setBackgroundTaskListener(listener: (event: BackgroundTaskDoneEvent) => void): void {
      capturedEnvServices.done.push(listener);
      super.setBackgroundTaskListener(listener);
    }
  }
  return { ...mod, Environment: CapturingEnvironment };
});

const capturedLLM = vi.hoisted(() => {
  const state = {
    configs: [] as { systemPrompt?: string; modelId?: string }[],
    replies: null as string[] | null,
    requests: [] as unknown[],
  };
  const install = (model: unknown): void => {
    const client = (model as { client: { _client: { _streamingResponseInternal: unknown } } })
      .client._client;
    client._streamingResponseInternal = async function* (options: { messages: unknown[] }) {
      state.requests.push(JSON.parse(JSON.stringify(options.messages)) as unknown);
      const text = state.replies?.shift() ?? "(unexpected request)";
      const bucket = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });
      const usage = (prompt: number | null, response: number | null) => ({
        cached_tokens: prompt === null ? null : bucket(0),
        prompt_tokens: prompt === null ? null : bucket(prompt),
        thoughts_tokens: null,
        response_tokens: response === null ? null : bucket(response),
      });
      yield {
        role: "assistant",
        event_type: "stop",
        content_items: [],
        usage_metadata: usage(10, null),
        finish_reason: null,
      };
      yield {
        role: "assistant",
        event_type: "delta",
        content_items: [{ type: "text.delta", text }],
        usage_metadata: null,
        finish_reason: null,
      };
      yield {
        role: "assistant",
        event_type: "stop",
        content_items: [],
        usage_metadata: usage(null, 1),
        finish_reason: "stop",
      };
    };
  };
  return { state, install };
});

vi.mock("../src/llm/index.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/llm/index.js")>();
  class CapturingGenerativeModel extends mod.GenerativeModel {
    constructor(config: ConstructorParameters<typeof mod.GenerativeModel>[0]) {
      super(config);
      capturedLLM.state.configs.push({
        ...(config.systemPrompt !== undefined ? { systemPrompt: config.systemPrompt } : {}),
        modelId: config.modelId,
      });
      if (capturedLLM.state.replies !== null) capturedLLM.install(this);
    }
  }
  return { ...mod, GenerativeModel: CapturingGenerativeModel };
});

const sessionEventFactory = vi.hoisted(() => ({
  calls: [] as SessionEventOptions[],
  impl: null as ((options: SessionEventOptions) => Promise<SessionEventRunner | undefined>) | null,
}));

vi.mock("../src/hooks/session-events.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/hooks/session-events.js")>();
  return {
    ...mod,
    createSessionEvents: async (
      options: SessionEventOptions,
    ): Promise<SessionEventRunner | undefined> => {
      sessionEventFactory.calls.push(options);
      if (sessionEventFactory.impl) return sessionEventFactory.impl(options);
      return mod.createSessionEvents(options);
    },
  };
});

interface RecordedEvent {
  name: SessionEventName;
  data: Record<string, unknown> | undefined;
  signalAborted: boolean | undefined;
}

function counts(total: number): TokenCounts {
  return { cache_read: 0, cache_write: 0, output: 1, total };
}

function makeMeta(over: Partial<SessionMetaPayload> = {}): SessionMetaPayload {
  return {
    session_id: "sess-1",
    provider: "deepseek",
    model_id: "deepseek-flash",
    model_context_window: 100_000,
    system_prompt: "BASE PROMPT",
    agent_state: "/agent",
    workspace: "/ws",
    source: "user",
    ...over,
  };
}

interface FakeLLM extends LLMInterface {
  inputs: string[][];
}

function makeFakeLLM(
  replies: (string | ((input: AmspRecord[], signal?: AbortSignal) => Promise<string>))[],
): FakeLLM {
  let idx = 0;
  const inputs: string[][] = [];
  return {
    inputs,
    async *streamGenerate({ newMessages, signal }): AsyncGenerator<AmspRecord, LLMOutcome> {
      const texts: string[] = [];
      for (const m of newMessages) {
        if (isCompleteModelMessage(m) && m.payload.type === "text" && m.payload.role === "user") {
          texts.push(m.payload.text);
        }
      }
      inputs.push(texts);
      const step = replies[idx++] ?? `reply-${idx}`;
      const text = typeof step === "function" ? await step(newMessages, signal) : step;
      if (signal?.aborted) return { status: "aborted" };
      yield assistantText(text);
      yield tokenUsage(counts(10 * idx), counts(10));
      return { status: "completed" };
    },
  };
}

interface FakeEnv extends EnvironmentInterface {
  disposed: boolean;
  emitBackgroundDone(event: BackgroundTaskDoneEvent): void;
}

function makeFakeEnv(onDispose?: () => void): FakeEnv {
  let bgListener: ((event: BackgroundTaskDoneEvent) => void) | undefined;
  const env: FakeEnv = {
    disposed: false,
    async listTools() {
      return [];
    },
    async *executeTool() {
      // unused
    },
    toolPermission() {
      return undefined;
    },
    setBackgroundTaskListener(listener) {
      bgListener = listener;
    },
    emitBackgroundDone(event) {
      bgListener?.(event);
    },
    dispose() {
      env.disposed = true;
      onDispose?.();
    },
  };
  return env;
}

async function drain<T>(gen: AsyncGenerator<AmspRecord, T>): Promise<{
  records: AmspRecord[];
  result: T;
}> {
  const records: AmspRecord[] = [];
  for (;;) {
    const step = await gen.next();
    if (step.done) return { records, result: step.value };
    records.push(step.value);
  }
}

describe("Session lifecycle events (SDK SessionHooks.events)", () => {
  it("fires ContextPrepare, SessionStart, UserPromptSubmit, Stop, AgentSettled, and SessionEnd in order", async () => {
    const events: RecordedEvent[] = [];
    const order: string[] = [];
    const runner: SessionEventRunner = async (name, data, signal) => {
      events.push({ name, data, signalAborted: signal?.aborted });
      order.push(name);
      if (name === "ContextPrepare") {
        return { additionalContext: "prepared rules", source: "sha256:abc" };
      }
      if (name === "SessionStart") {
        return { additionalContext: "start note" };
      }
      if (name === "UserPromptSubmit") {
        return { additionalContext: "prompt note" };
      }
      return {};
    };
    const llm = makeFakeLLM(["all done"]);
    const env = makeFakeEnv(() => order.push("env.dispose"));
    const writes: AmspRecord[] = [];
    const trace: TraceSink = {
      write: async (m) => {
        writes.push(m);
      },
      currentPath: () => "/traces/sess-1_001.jsonl",
    };

    const session = new Session({
      meta: makeMeta(),
      bootstrap: async () => ({ llm }),
      environment: env,
      trace,
      imagesDir: "/tmp/img",
      modelHasVision: false,
      agentId: "agent-a",
      hooks: { events: runner },
    });

    await drain(session.run([userText("hello")]));
    await session.dispose("user_exit");
    // Idempotent second dispose does not re-fire SessionEnd.
    await session.dispose("duplicate");

    expect(order).toEqual([
      "ContextPrepare",
      "SessionStart",
      "UserPromptSubmit",
      "PreModelRequest",
      "PostModelRequest",
      "Stop",
      "AgentSettled",
      "SessionEnd",
      "env.dispose",
    ]);

    const preparedPrompt = (session.metaMessage.payload as SessionMetaPayload).system_prompt;
    expect(preparedPrompt).toContain("BASE PROMPT");
    expect(preparedPrompt).toContain("# Context Prepare (sha256:abc)");
    expect(preparedPrompt).toContain("prepared rules");

    expect(llm.inputs).toEqual([["hello", "start note", "prompt note"]]);

    const byName = (n: SessionEventName) => events.find((e) => e.name === n)?.data;
    expect(byName("SessionStart")).toMatchObject({
      session_id: "sess-1",
      cwd: "/ws",
      model: "deepseek-flash",
      source: "startup",
      transcript_path: "/traces/sess-1_001.jsonl",
    });
    expect(byName("UserPromptSubmit")).toMatchObject({
      prompt: "hello",
      agent_id: "agent-a",
      agent_type: "user",
      transcript_path: "/traces/sess-1_001.jsonl",
    });
    expect(typeof byName("UserPromptSubmit")?.turn_id).toBe("string");
    expect(byName("Stop")).toMatchObject({
      last_assistant_message: "all done",
      stop_hook_active: false,
    });
    expect(byName("AgentSettled")).toMatchObject({
      last_assistant_message: "all done",
      agent_id: "agent-a",
    });
    expect(byName("SessionEnd")).toEqual({
      session_id: "sess-1",
      cwd: "/ws",
      reason: "user_exit",
      transcript_path: "/traces/sess-1_001.jsonl",
    });
    expect(env.disposed).toBe(true);
    expect(writes.length).toBeGreaterThan(0);
  });

  it("skips ContextPrepare on open Trace replay (metaAlreadyWritten) and preserves recorded prompt", async () => {
    const seen: SessionEventName[] = [];
    const runner: SessionEventRunner = async (name) => {
      seen.push(name);
      if (name === "ContextPrepare") return { additionalContext: "MUST NOT APPEND" };
      return {};
    };
    const llm = makeFakeLLM(["ok"]);
    const session = new Session({
      meta: makeMeta({ system_prompt: "RECORDED PROMPT" }),
      metaAlreadyWritten: true,
      bootstrap: async () => ({ llm }),
      environment: makeFakeEnv(),
      imagesDir: "/tmp/img",
      modelHasVision: false,
      hooks: { events: runner },
    });

    await drain(session.run([userText("continue")]));

    expect(seen).not.toContain("ContextPrepare");
    expect(seen).toContain("SessionStart");
    expect((session.metaMessage.payload as SessionMetaPayload).system_prompt).toBe(
      "RECORDED PROMPT",
    );
  });

  it("blocks UserPromptSubmit deny before calling LLM without firing Stop or AgentSettled", async () => {
    const seen: SessionEventName[] = [];
    const runner: SessionEventRunner = async (name) => {
      seen.push(name);
      if (name === "UserPromptSubmit") return { decision: "deny", reason: "policy violation" };
      return {};
    };
    const llm = makeFakeLLM(["should not run"]);
    const session = new Session({
      meta: makeMeta(),
      bootstrap: async () => ({ llm }),
      environment: makeFakeEnv(),
      imagesDir: "/tmp/img",
      modelHasVision: false,
      hooks: { events: runner },
    });

    const { records } = await drain(session.run([userText("forbidden")]));
    expect(llm.inputs).toEqual([]);
    expect(seen).not.toContain("Stop");
    expect(seen).not.toContain("AgentSettled");
    const hookRec = records.find((r) => isEventMessage(r) && r.payload.type === "hook");
    expect(hookRec).toBeDefined();
    expect(hookRec!.payload as HookPayload).toMatchObject({
      hook: "user_prompt",
      name: "UserPromptSubmit",
      decision: "deny",
      reason: "policy violation",
    });

    // The refused Task closes as a Task that ended: no abort, one task_end.
    const types = records.map((r) => (r.payload as { type?: string }).type);
    expect(types.slice(types.indexOf("task_begin"))).toEqual(["task_begin", "hook", "task_end"]);

    // Harness-authored input does not trigger UserPromptSubmit.
    seen.length = 0;
    await drain(session.run([userText("internal note", "harness")]));
    expect(seen).not.toContain("UserPromptSubmit");
    expect(llm.inputs).toHaveLength(1);
  });

  it("drives bounded Stop continuation with stop_hook_active and fires AgentSettled only once idle", async () => {
    const events: RecordedEvent[] = [];
    const runner: SessionEventRunner = async (name, data) => {
      events.push({ name, data, signalAborted: undefined });
      if (name === "Stop") {
        return { decision: "deny", reason: "keep checking" };
      }
      return {};
    };
    const llm = makeFakeLLM(["pass-1", "pass-2", "pass-3"]);
    const session = new Session({
      meta: makeMeta(),
      bootstrap: async () => ({ llm }),
      environment: makeFakeEnv(),
      imagesDir: "/tmp/img",
      modelHasVision: false,
      maxStopContinuations: 2,
      hooks: { events: runner },
    });

    await drain(session.run([userText("go")]));

    // Initial task + 2 continuations = 3 LLM calls, bounded at maxStopContinuations=2.
    expect(llm.inputs).toEqual([["go"], ["keep checking"], ["keep checking"]]);
    const stops = events.filter((e) => e.name === "Stop");
    expect(stops.map((s) => s.data?.stop_hook_active)).toEqual([false, true, true]);
    expect(stops.map((s) => s.data?.last_assistant_message)).toEqual([
      "pass-1",
      "pass-2",
      "pass-3",
    ]);
    const settled = events.filter((e) => e.name === "AgentSettled");
    expect(settled).toHaveLength(1);
    expect(settled[0]!.data?.last_assistant_message).toBe("pass-3");
  });

  it("halts on Stop continue:false even when a legacy stop hook asks to continue", async () => {
    const seen: SessionEventName[] = [];
    const legacyStop: StopHook = {
      name: "legacy-loop",
      run: async () => ({ decision: "continue", input: "legacy-next" }),
    };
    const runner: SessionEventRunner = async (name) => {
      seen.push(name);
      if (name === "Stop") return { continue: false, reason: "halt now" };
      return {};
    };
    const llm = makeFakeLLM(["first", "should-not-run"]);
    const session = new Session({
      meta: makeMeta(),
      bootstrap: async () => ({ llm }),
      environment: makeFakeEnv(),
      imagesDir: "/tmp/img",
      modelHasVision: false,
      hooks: { stop: [legacyStop], events: runner },
    });

    await drain(session.run([userText("start")]));
    expect(llm.inputs).toEqual([["start"]]);
    expect(seen).toContain("Stop");
    expect(seen).not.toContain("AgentSettled");
  });

  it("defers AgentSettled while background notices remain pending until they drain", async () => {
    const settledMessages: string[] = [];
    const env = makeFakeEnv();
    let stopCount = 0;
    const runner: SessionEventRunner = async (name, data) => {
      if (name === "Stop") {
        stopCount += 1;
        if (stopCount === 1) {
          env.emitBackgroundDone({
            kind: "command",
            id: "proc-1",
            label: "build",
            detail: "",
            status: "completed",
            output: "ok",
          });
        }
      } else if (name === "AgentSettled") {
        settledMessages.push(String(data?.last_assistant_message ?? ""));
      }
      return {};
    };
    const llm = makeFakeLLM(["first reply", "after notice"]);
    const session = new Session({
      meta: makeMeta(),
      bootstrap: async () => ({ llm }),
      environment: env,
      imagesDir: "/tmp/img",
      modelHasVision: false,
      hooks: { events: runner },
    });

    await drain(session.run([userText("kick off")]));
    expect(settledMessages).toEqual([]);
    expect(session.hasPendingBackgroundNotices()).toBe(true);

    // Draining notices via follow-up run settles once idle.
    await drain(session.run([]));
    expect(session.hasPendingBackgroundNotices()).toBe(false);
    expect(settledMessages).toEqual(["after notice"]);
  });

  it("holds AgentSettled while a one-shot call still waits for background work, and never fires it after an abort", async () => {
    const stop = new AbortController();
    const cases: { end: (settle: () => void) => void; signal?: AbortSignal; settled: string[] }[] =
      [
        // The work ends without a report of its own: the call is over with the answer it has.
        { end: (settle) => settle(), settled: ["still running"] },
        { end: () => stop.abort(), signal: stop.signal, settled: [] },
      ];
    for (const { end, signal, settled } of cases) {
      const settledMessages: string[] = [];
      let working = true;
      let ping = (): void => {};
      const env: FakeEnv = {
        ...makeFakeEnv(),
        hasReportingBackgroundWork: () => working,
        setBackgroundStateListener: (listener) => void (ping = listener),
      };
      const session = new Session({
        meta: makeMeta(),
        bootstrap: async () => ({ llm: makeFakeLLM(["still running"]) }),
        environment: env,
        imagesDir: "/tmp/img",
        modelHasVision: false,
        hooks: {
          events: async (name, data) => {
            if (name === "AgentSettled") {
              expect(typeof data?.turn_id).toBe("string");
              settledMessages.push(String(data?.last_assistant_message));
            }
            return {};
          },
        },
      });

      const run = drain(
        session.runUntilQuiescent([userText("build")], signal ? { signal } : undefined),
      );
      // Long enough for the Task to end and the wait to begin.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(settledMessages).toEqual([]);
      end(() => {
        working = false;
        ping();
      });
      await run;
      expect(settledMessages).toEqual(settled);
    }
  });

  it("fires Interrupt observationally on abort without passing aborted signal or restarting work", async () => {
    const events: RecordedEvent[] = [];
    const controller = new AbortController();
    const runner: SessionEventRunner = async (name, data, signal) => {
      events.push({ name, data, signalAborted: signal?.aborted });
      if (name === "Interrupt") {
        return { decision: "deny", continue: true, reason: "must be ignored" };
      }
      return {};
    };
    const llm = makeFakeLLM([
      async () => {
        controller.abort();
        return "partial";
      },
      "must not run",
    ]);
    const session = new Session({
      meta: makeMeta(),
      bootstrap: async () => ({ llm }),
      environment: makeFakeEnv(),
      imagesDir: "/tmp/img",
      modelHasVision: false,
      hooks: { events: runner },
    });

    const { result } = await drain(
      session.run([userText("cancel me")], { signal: controller.signal }),
    );
    expect(result?.kind).toBe("abort");
    expect(llm.inputs).toHaveLength(1);
    const interrupts = events.filter((e) => e.name === "Interrupt");
    expect(interrupts).toHaveLength(1);
    expect(interrupts[0]!.signalAborted).toBeUndefined();
    expect(typeof interrupts[0]!.data?.turn_id).toBe("string");
    expect(events.some((e) => e.name === "Stop")).toBe(false);
    expect(events.some((e) => e.name === "AgentSettled")).toBe(false);
  });

  it("late-binds ContextEngineDeps.sessionEvents on rotation and omits it when no hooks exist", async () => {
    const firstCalls: SessionEventName[] = [];
    const secondCalls: SessionEventName[] = [];
    const runner1: SessionEventRunner = async (name) => {
      firstCalls.push(name);
      return {};
    };
    const runner2: SessionEventRunner = async (name) => {
      secondCalls.push(name);
      if (name === "ContextPrepare") return { additionalContext: "rotated context", source: "v2" };
      return {};
    };

    const llm1 = makeFakeLLM(["turn-1", "summary-1"]);
    const llm2 = makeFakeLLM(["turn-2", "summary-2"]);
    const llm3 = makeFakeLLM(["turn-3"]);
    let rotation = 0;

    const session = new Session({
      meta: makeMeta(),
      bootstrap: async () => ({ llm: llm1 }),
      environment: makeFakeEnv(),
      imagesDir: "/tmp/img",
      modelHasVision: false,
      compaction: {
        maxContextLength: -1,
        maxSessionTurns: -1,
        mode: "summarize",
        prompt: "summarize",
      },
      openNextContext: async () => {
        rotation += 1;
        if (rotation === 1) {
          return {
            llm: llm2,
            sessionMeta: sessionMeta(makeMeta({ system_prompt: "ROTATED PROMPT" })),
            hooks: { events: runner2 },
          };
        }
        return {
          llm: llm3,
          sessionMeta: sessionMeta(makeMeta({ system_prompt: "NO-HOOK PROMPT" })),
          hooks: {},
        };
      },
      hooks: { events: runner1 },
    });

    await drain(session.run([userText("one")]));
    expect(firstCalls).toContain("PreModelRequest");
    expect(secondCalls).toEqual([]);

    // Rotate to runner2: ContextPrepare fires on fresh rotated context and engine switches to runner2.
    await drain(session.compact());
    expect(secondCalls).toContain("ContextPrepare");
    expect((session.metaMessage.payload as SessionMetaPayload).system_prompt).toContain(
      "rotated context",
    );

    const firstBefore = firstCalls.length;
    await drain(session.run([userText("two")]));
    expect(firstCalls.length).toBe(firstBefore);
    expect(secondCalls).toContain("PreModelRequest");
    expect(secondCalls).toContain("AgentSettled");

    // Rotate to no hooks: engine sees no sessionEvents and runner2 is never invoked again.
    await drain(session.compact());
    const secondBefore = secondCalls.length;
    await drain(session.run([userText("three")]));
    expect(secondCalls.length).toBe(secondBefore);
    expect(llm3.inputs).toHaveLength(1);
    expect(llm3.inputs[0]!.at(-1)).toBe("three");
  });

  it("keeps no-hook Session execution unchanged and legacy hooks working", async () => {
    const legacyHits: string[] = [];
    const llm = makeFakeLLM(["plain"]);
    const session = new Session({
      meta: makeMeta(),
      bootstrap: async () => ({ llm }),
      environment: makeFakeEnv(),
      imagesDir: "/tmp/img",
      modelHasVision: false,
      hooks: {
        userPrompt: [
          {
            name: "legacy-prompt",
            trigger: "prompt",
            run: async ({ prompt }) => {
              legacyHits.push(prompt);
              return { context: "legacy expansion" };
            },
          },
        ],
      },
    });
    expect(session.hasSessionEvents).toBe(false);
    await drain(session.run([userText("hi")]));
    expect(legacyHits).toEqual(["hi"]);
    expect(llm.inputs).toEqual([["hi", "legacy expansion"]]);
  });
});

describe("Agent sessionEvents assembly, rotation, resume, and subagents", () => {
  let tmpRoot: string;
  let prevHome: string | undefined;
  let restoreKeys: () => void;

  beforeEach(async () => {
    prevHome = process.env.PENGUIN_HOME;
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-lifecycle-"));
    process.env.PENGUIN_HOME = tmpRoot;
    restoreKeys = stubProviderKeys();
    await seedProject(tmpRoot);
    capturedEnvServices.list = [];
    capturedEnvServices.done = [];
    capturedLLM.state.configs = [];
    capturedLLM.state.replies = null;
    capturedLLM.state.requests = [];
    sessionEventFactory.calls = [];
    sessionEventFactory.impl = null;
  });

  afterEach(async () => {
    if (prevHome === undefined) delete process.env.PENGUIN_HOME;
    else process.env.PENGUIN_HOME = prevHome;
    restoreKeys();
    sessionEventFactory.impl = null;
    await rmEventually(tmpRoot);
  });

  async function patchSystemConfig(
    patch: (cfg: SystemConfig) => void,
    agentId = DEFAULT_AGENT_ID,
  ): Promise<void> {
    const file = systemConfigPath(tmpRoot, DEFAULT_PROJECT_ID, agentId);
    const cfg = parseYaml(await fs.readFile(file, "utf8")) as SystemConfig;
    patch(cfg);
    await fs.writeFile(file, stringifyYaml(cfg), "utf8");
  }

  function makeEventConfig(): SessionEventConfig {
    return {
      identity: "user-1",
      authorize: () => true,
    };
  }

  it("only discovers sessionEvents when explicitly configured and hooks.enabled is not false", async () => {
    const plainAgent = await createAgent();
    const plainSession = await plainAgent.createSession();
    expect(sessionEventFactory.calls).toHaveLength(0);
    expect(plainSession.hasSessionEvents).toBe(false);
    await plainSession.dispose();

    // Install one hook package directory so installedDirs is populated.
    const pkgDir = path.join(hooksDir(tmpRoot, DEFAULT_PROJECT_ID, DEFAULT_AGENT_ID), "sample");
    await fs.mkdir(pkgDir, { recursive: true });
    await fs.writeFile(path.join(pkgDir, "hooks.json"), JSON.stringify({ name: "sample" }), "utf8");

    const seen: SessionEventName[] = [];
    sessionEventFactory.impl = async () => async (name) => {
      seen.push(name);
      if (name === "ContextPrepare") return { additionalContext: "agent prepared", source: "d1" };
      return {};
    };

    const agent = await createAgent({ sessionEvents: makeEventConfig() });
    const session = await agent.createSession();
    expect(sessionEventFactory.calls).toHaveLength(1);
    const opts = sessionEventFactory.calls[0]!;
    expect(opts.sessionId).toBe(session.sessionId);
    expect(opts.agentId).toBe(DEFAULT_AGENT_ID);
    expect(opts.projectId).toBe(DEFAULT_PROJECT_ID);
    expect(opts.installedDirs).toEqual([pkgDir]);
    expect(opts.script.scope?.workspaceDir).toBe(session.workspaceDir);
    expect(typeof opts.commandPolicy).toBe("function");
    expect(typeof opts.config.runMcpTool).toBe("function");

    expect(seen).toEqual(["ContextPrepare", "SessionStart"]);
    expect((session.metaMessage.payload as SessionMetaPayload).system_prompt).toContain(
      "agent prepared",
    );
    await session.dispose();

    // Disabling hooks.enabled in system_config.yaml gates discovery.
    await patchSystemConfig((cfg) => {
      cfg.hooks = { enabled: false };
    });
    sessionEventFactory.calls = [];
    const disabledSession = await agent.createSession();
    expect(sessionEventFactory.calls).toHaveLength(0);
    expect(disabledSession.hasSessionEvents).toBe(false);
    await disabledSession.dispose();
  });

  it("runs ContextPrepare on startup, compaction rotation, and closed-Trace resume, but NOT open Trace replay", async () => {
    const eventsByCall: Array<{ name: SessionEventName; source?: unknown }> = [];
    let factoryCount = 0;
    sessionEventFactory.impl = async () => {
      const id = ++factoryCount;
      return async (name, data) => {
        eventsByCall.push({ name, source: data?.source });
        if (name === "ContextPrepare") {
          return { additionalContext: `prepared-v${id}`, source: `digest-${id}` };
        }
        return {};
      };
    };

    capturedLLM.state.replies = ["first answer", "compacted summary"];
    const agent = await createAgent({ sessionEvents: makeEventConfig() });
    const session = await agent.createSession();
    const initialPrompt = (session.metaMessage.payload as SessionMetaPayload).system_prompt;
    expect(initialPrompt).toContain("prepared-v1");

    await drain(session.run([userText("hello")]));
    // Built LLM received the prepared system prompt.
    expect(capturedLLM.state.configs.at(-1)?.systemPrompt).toContain("prepared-v1");

    // 1. Open Trace resume: preserves recorded prompt verbatim and does NOT run ContextPrepare.
    eventsByCall.length = 0;
    const openResumed = await agent.resumeSession({ sessionId: session.sessionId });
    expect(eventsByCall.map((e) => e.name)).toEqual(["SessionStart"]);
    expect(eventsByCall[0]!.source).toBe("resume");
    expect((openResumed.metaMessage.payload as SessionMetaPayload).system_prompt).toBe(
      initialPrompt,
    );
    await openResumed.dispose();

    // 2. Compaction rotation: re-runs createSessionEvents + ContextPrepare ("compact") on fresh context.
    eventsByCall.length = 0;
    await drain(session.compact());
    expect(eventsByCall.some((e) => e.name === "ContextPrepare" && e.source === "compact")).toBe(
      true,
    );
    expect((session.metaMessage.payload as SessionMetaPayload).system_prompt).toContain(
      "prepared-v3",
    );

    // 3. Closed Trace resume (Trace ends in completed compaction_end): DOES run ContextPrepare ("resume").
    eventsByCall.length = 0;
    const closedResumed = await agent.resumeSession({ sessionId: session.sessionId });
    expect(eventsByCall.map((e) => e.name)).toEqual(["ContextPrepare", "SessionStart"]);
    expect(eventsByCall[0]!.source).toBe("resume");
    expect((closedResumed.metaMessage.payload as SessionMetaPayload).system_prompt).toContain(
      "prepared-v4",
    );
    await closedResumed.dispose();
    await session.dispose();
  });

  it("propagates sessionEvents to child subagents and fires SubagentStart/SubagentStop with deny and continuation", async () => {
    // Seed a second agent so we also verify cross-agent propagation.
    await createAgent({ agentId: "helper" });

    // Install a legacy stop hook on the helper agent; child Sessions must NOT run legacy hooks.
    const legacyDir = path.join(hooksDir(tmpRoot, DEFAULT_PROJECT_ID, "helper"), "legacy");
    await fs.mkdir(legacyDir, { recursive: true });
    await fs.writeFile(
      path.join(legacyDir, "hooks.json"),
      JSON.stringify({ name: "legacy", stop: [{ command: "stop.mjs" }] }),
      "utf8",
    );
    await fs.writeFile(
      path.join(legacyDir, "stop.mjs"),
      'process.stdout.write(JSON.stringify({ decision: "continue", input: "legacy" }));\n',
      "utf8",
    );

    const parentEvents: RecordedEvent[] = [];
    const childEvents: RecordedEvent[] = [];
    let parentSessionId = "";
    let subagentStopCount = 0;
    let denyNextSpawn = false;

    sessionEventFactory.impl = async (options) => {
      if (parentSessionId === "") parentSessionId = options.sessionId;
      const isParent = options.sessionId === parentSessionId;
      return async (name, data, signal): Promise<SessionEventResult> => {
        const entry: RecordedEvent = { name, data, signalAborted: signal?.aborted };
        if (isParent) parentEvents.push(entry);
        else childEvents.push(entry);

        if (isParent && name === "SubagentStart") {
          if (denyNextSpawn) return { decision: "deny", reason: "subagent forbidden" };
          return { additionalContext: "child start hint" };
        }
        if (isParent && name === "SubagentStop") {
          subagentStopCount += 1;
          if (subagentStopCount === 1) {
            return { decision: "deny", reason: "verify child work" };
          }
        }
        return {};
      };
    };

    capturedLLM.state.replies = ["child pass 1", "child pass 2"];
    const agent = await createAgent({ sessionEvents: makeEventConfig() });
    const parent = await agent.createSession();
    const runner = capturedEnvServices.list[0]?.subagentRunner as SubagentRunner | undefined;
    expect(runner).toBeDefined();

    // Denied SubagentStart throws before creating child Session.
    denyNextSpawn = true;
    await expect(runner!.spawn({ agentId: "helper" })).rejects.toThrow(/subagent forbidden/);
    expect(sessionEventFactory.calls).toHaveLength(1);
    denyNextSpawn = false;

    // Allowed cross-agent spawn propagates sessionEvents to helper child and runs SubagentStart/Stop.
    const handle = await runner!.spawn({ agentId: "helper" });
    expect(sessionEventFactory.calls).toHaveLength(2);
    expect(sessionEventFactory.calls[1]!.agentId).toBe("helper");
    expect(sessionEventFactory.calls[1]!.sessionId).toBe(handle.sessionId);

    await drain(handle.run({ messages: [userText("analyze", "parent_agent")] }));
    await handle.dispose();
    await parent.dispose();

    const starts = parentEvents.filter((e) => e.name === "SubagentStart");
    expect(starts).toHaveLength(2);
    expect(starts[1]!.data).toMatchObject({
      agent_id: handle.sessionId,
      agent_type: "helper",
    });

    const stops = parentEvents.filter((e) => e.name === "SubagentStop");
    expect(stops).toHaveLength(2);
    expect(stops[0]!.data).toMatchObject({
      agent_id: handle.sessionId,
      agent_type: "helper",
      last_assistant_message: "child pass 1",
      stop_hook_active: false,
    });
    expect(typeof stops[0]!.data?.agent_transcript_path).toBe("string");
    expect(stops[1]!.data).toMatchObject({
      agent_id: handle.sessionId,
      agent_type: "helper",
      last_assistant_message: "child pass 2",
      stop_hook_active: true,
    });

    // Child received SubagentStart's additionalContext and ran its own lifecycle events,
    // without running the legacy stop hook installed on helper.
    expect(capturedLLM.state.requests).toHaveLength(2);
    expect(JSON.stringify(capturedLLM.state.requests[0])).toContain("child start hint");
    expect(JSON.stringify(capturedLLM.state.requests[1])).toContain("verify child work");
    expect(childEvents.map((e) => e.name)).toContain("SessionStart");
    expect(childEvents.map((e) => e.name)).toContain("AgentSettled");
    expect(childEvents.map((e) => e.name)).toContain("SessionEnd");
  });

  it("asks SubagentStop about the answer the child gives once its background work reported", async () => {
    const stops: unknown[] = [];
    const settled: unknown[] = [];
    let parentSessionId = "";
    sessionEventFactory.impl = async (options) => {
      if (parentSessionId === "") parentSessionId = options.sessionId;
      const isParent = options.sessionId === parentSessionId;
      let childStops = 0;
      return async (name, data): Promise<SessionEventResult> => {
        if (isParent && name === "SubagentStop") stops.push(data?.last_assistant_message);
        if (!isParent && name === "AgentSettled") settled.push(data?.last_assistant_message);
        if (!isParent && name === "Stop" && ++childStops === 1) {
          // The child's own command finishes right as its first Task ends.
          capturedEnvServices.done[1]!({
            kind: "command",
            id: "proc-1",
            label: "build",
            detail: "",
            status: "completed",
            output: "built-ok",
          });
        }
        return {};
      };
    };

    capturedLLM.state.replies = ["the build is running", "the build is done"];
    const agent = await createAgent({ sessionEvents: makeEventConfig() });
    const parent = await agent.createSession();
    const runner = capturedEnvServices.list[0]!.subagentRunner as SubagentRunner;
    const handle = await runner.spawn({});
    await drain(handle.run({ messages: [userText("build it", "parent_agent")] }));

    expect(JSON.stringify(capturedLLM.state.requests[1])).toContain("built-ok");
    expect(stops).toEqual(["the build is done"]);
    expect(settled).toEqual(["the build is done"]);
    await handle.dispose();
    await parent.dispose();
  });
});
