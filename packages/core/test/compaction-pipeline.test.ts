/**
 * Redesigned PRFC-0046 4-stage compaction pipeline, deterministic pruning, retain_tokens,
 * summarize_model, restore_state confinement, hooks, post_turn_ratio, circuit breaker,
 * durable closing-span rotation, and dry-run preview tests.
 */
import { link, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  imageUrlMessage,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionUpdate,
  tokenUsage,
  thinkingMessage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  CompactionBeginPayload,
  CompactionEndPayload,
  HookPayload,
  RequestBeginPayload,
  TextPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  EnvironmentInterface,
  GenerativeModelParameters,
  LLMInterface,
  LLMOutcome,
} from "../src/interfaces/index.js";
import { ContextEngine } from "../src/engine/context-engine.js";
import type { CompactionSettings } from "../src/engine/context-engine.js";
import {
  collectRestoreState,
  computeHeadroomLimits,
  estimateFirstRequestTotalTokens,
  evaluateCompactionPreview,
  evaluateToolOutputPruning,
  findSuppressedCarriedRecordIndices,
  foldCircuitBreakerEvents,
  formatSafeConfigSyntaxWarning,
  projectTurnsForModel,
  resolveCompactionPolicy,
  resolveEffectiveBuiltinToolPermission,
  runCompactionHooks,
  runHookScript,
  runIterativeHeadroomTrim,
} from "../src/index.js";
import type { CanonicalTurn, RestorationPolicy } from "../src/engine/compaction/index.js";
import type { CompactionHook } from "../src/hooks/compaction-hook.js";
import { localFsPort } from "../src/environment/tools/fs-port.js";
import { Writer, readTrace, resumeTrace } from "../src/trace/index.js";

const usageRec = (requestTotal: number, sessionTotal: number): AmspRecord =>
  tokenUsage(
    { cache_read: 0, cache_write: 0, output: 0, total: sessionTotal },
    { cache_read: 0, cache_write: 0, output: 0, total: requestTotal },
  );

interface ScriptedTurn {
  messages: AmspRecord[];
  outcome?: LLMOutcome;
  requestTotal?: number;
}

class StatefulScriptedLLM implements LLMInterface {
  calls: AmspRecord[][] = [];
  seededHistories: AmspRecord[][] = [];
  private history: AmspRecord[] = [];
  private cursor = 0;
  private cumulative = 0;

  constructor(
    private readonly responses: ScriptedTurn[],
    readonly label = "llm",
    supportsSetHistory = true,
  ) {
    if (!supportsSetHistory) {
      this.setHistory = undefined;
    }
  }

  getHistory(): AmspRecord[] {
    return [...this.history];
  }

  setHistory?: (messages: AmspRecord[]) => void = (messages: AmspRecord[]) => {
    this.history = [...messages];
    this.seededHistories.push([...messages]);
  };

  async *streamGenerate(params: GenerativeModelParameters): AsyncGenerator<AmspRecord, LLMOutcome> {
    const input = params.newMessages;
    this.calls.push([...input]);
    const turn = this.responses[this.cursor++] ?? {
      messages: [assistantText("[summary]fallback summary[/summary]")],
      requestTotal: 200,
    };
    const total = turn.requestTotal ?? 200;
    this.cumulative += total;
    this.history.push(...input, ...turn.messages);
    for (const msg of turn.messages) yield msg;
    if ((turn.outcome?.status ?? "completed") === "completed") {
      yield usageRec(total, this.cumulative);
    }
    return turn.outcome ?? { status: "completed" };
  }
}

function makeEnv(
  cwd: string,
  tools: Record<string, (args: Record<string, unknown>) => Promise<string>> = {},
): EnvironmentInterface {
  const defs = Object.keys(tools).map((name) => ({
    name,
    description: `tool ${name}`,
    parameters: { type: "object", properties: {} },
  }));
  return {
    tools: defs,
    listTools: async () => defs,
    cwd,
    async *executeTool({ toolCall: tc }: { toolCall: AmspRecord<ToolCallPayload> }) {
      const fn = tools[tc.payload.name];
      const output = fn
        ? await fn(JSON.parse(tc.payload.arguments || "{}"))
        : `unknown tool: ${tc.payload.name}`;
      yield toolCallOutput({
        toolCallId: tc.payload.tool_call_id,
        output,
        status: "completed",
      });
    },
    toolPermission: () => "r",
    fileSystem: () => localFsPort,
    listBackgroundCommands: () => [
      {
        processId: "bg_1",
        cmd: "pnpm test",
        cwd,
        startedAt: new Date().toISOString(),
        running: true,
      },
    ],
  } as unknown as EnvironmentInterface;
}

function makeMeta(
  sessionId: string,
  cwd: string,
  extra: Partial<Parameters<typeof sessionMeta>[0]> = {},
) {
  return sessionMeta({
    session_id: sessionId,
    provider: "test",
    model_id: "m1",
    model_context_window: 128_000,
    system_prompt: "sys",
    agent_state: join(cwd, "state"),
    workspace: cwd,
    source: "user",
    ...extra,
  });
}

const allowAll: ApproveFn = async () => "allow";

let tempDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), "penguin-prfc0046-pipeline-"));
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

async function drain(gen: AsyncGenerator<AmspRecord, unknown>): Promise<AmspRecord[]> {
  const out: AmspRecord[] = [];
  for await (const rec of gen) out.push(rec);
  return out;
}

describe("Stage 1: deterministic prune_tool_outputs + read_file dedupe + zero-LLM skip", () => {
  it("prunes older oversized tool outputs and identical superseded read_file outputs while protecting recent tokens", () => {
    const bigBody = "A".repeat(4000);
    const sameFile = "export const version = 1;\n".repeat(120);
    const turns: CanonicalTurn[] = [
      {
        shardFilename: "sess_1_001.jsonl",
        ordinal: 0,
        startsNewReadEpoch: true,
        userInputs: [userText("read file and inspect logs")],
        assistant: [
          toolCall({
            toolCallId: "c1",
            name: "exec_command",
            arguments: JSON.stringify({ cmd: "cat build.log" }),
          }),
          toolCall({
            toolCallId: "c2",
            name: "read_file",
            arguments: JSON.stringify({ path: "src/app.ts" }),
          }),
          assistantText("First pass done."),
        ],
        toolOutputs: [
          toolCallOutput({ toolCallId: "c1", output: bigBody, status: "completed" }),
          toolCallOutput({ toolCallId: "c2", output: sameFile, status: "completed" }),
        ],
      },
      {
        shardFilename: "sess_1_001.jsonl",
        ordinal: 1,
        startsNewReadEpoch: false,
        userInputs: [],
        assistant: [
          toolCall({
            toolCallId: "c3",
            name: "read_file",
            arguments: JSON.stringify({ path: "src/app.ts" }),
          }),
          assistantText("Re-read confirmed."),
        ],
        toolOutputs: [toolCallOutput({ toolCallId: "c3", output: sameFile, status: "completed" })],
      },
    ];

    const res = evaluateToolOutputPruning(
      turns,
      {
        enabled: true,
        protectRecentTokens: 200,
        stripOldImages: false,
      },
      {
        workspaceDir: tempDir,
        retainedTailTokens: 0,
      },
    );

    expect(res.prunedToolCount).toBeGreaterThanOrEqual(2);
    expect(res.savedTokens).toBeGreaterThan(500);
    for (const out of res.turns[0]!.toolOutputs) {
      const content = String((out.payload as { output?: string }).output ?? "");
      expect(content.length).toBeLessThan(400);
    }
    const t1Output = res.turns[1]!.toolOutputs[0]!;
    expect((t1Output.payload as { output?: string }).output).toBe(sameFile);
  });

  it("skips Stage 2 LLM summarization on automatic context pressure when Stage 1 pruning drops projected context <= floor(0.75 * active_trigger)", async () => {
    const hugeToolOutput = "L".repeat(24_000); // ~6,000 tokens
    const llm1 = new StatefulScriptedLLM([
      {
        messages: [
          toolCall({
            toolCallId: "tc_1",
            name: "exec_command",
            arguments: JSON.stringify({ cmd: "cat big.log" }),
          }),
        ],
        requestTotal: 2_000,
      },
      {
        messages: [assistantText("Analyzed the huge log.")],
        // Report 8,000 tokens -> exceeds maxContextLength 7,500
        requestTotal: 8_000,
      },
      // Must NOT be called because Stage 1 pruning drops projected tokens <= floor(0.75 * 7500) = 5625!
      {
        messages: [assistantText("[summary]SHOULD NOT BE CALLED[/summary]")],
        requestTotal: 1_000,
      },
    ]);
    const llm2 = new StatefulScriptedLLM([
      { messages: [assistantText("Continuing in pruned context.")], requestTotal: 1_500 },
    ]);

    const env = makeEnv(tempDir, { exec_command: async () => hugeToolOutput });
    const tracesDir = join(tempDir, "traces_prune");
    await mkdir(tracesDir, { recursive: true });
    const trace = new Writer({ tracesDir, sessionId: "sess_prune_skip" });

    const policy = resolveCompactionPolicy({
      project: {
        mode: "summarize",
        max_context_length: 7_500,
        prune_tool_outputs: {
          enabled: true,
          protect_recent_tokens: 0,
          strip_old_images: false,
        },
        restore_state: false,
      },
      contextWindow: 128_000,
    });

    const compaction: CompactionSettings = {
      maxContextLength: policy.maxContextLength,
      maxSessionTurns: -1,
      mode: "summarize",
      prompt: policy.prompt,
      maxRounds: 2,
      reminder: policy.reminder,
      handoffNote: policy.handoffNote,
      policy,
    };

    const engine = new ContextEngine({
      llm: llm1,
      environment: env,
      trace,
      sessionMeta: makeMeta("sess_prune_skip", tempDir),
      compaction,
      openNextContext: () => ({ llm: llm2 }),
    });

    const events = await drain(engine.run([userText("inspect big log")], { approve: allowAll }));
    const compEnd = events.find(
      (e) => e.type === "event_msg" && (e.payload as { type?: string }).type === "compaction_end",
    );
    expect(compEnd).toBeDefined();
    expect((compEnd!.payload as CompactionEndPayload).status).toBe("completed");
    // Stage 2 LLM summary was NOT called on llm1 (only 2 calls: tool call + assistant answer)!
    expect(llm1.calls).toHaveLength(2);

    const nextEvents = await drain(engine.run([userText("what next?")], { approve: allowAll }));
    expect(
      nextEvents.some((e) => (e.payload as TextPayload).text === "Continuing in pruned context."),
    ).toBe(true);
    expect(llm2.seededHistories).toHaveLength(1);
    const seededOpening = llm2.seededHistories[0]![0]!;
    expect((seededOpening.payload as TextPayload).text).not.toContain("SHOULD NOT BE CALLED");
  });
});

describe("Stage 1 retain_tokens + Stage 4 durable closing-span commit & resume", () => {
  it("commits opening + carried turns inside _001.jsonl before compaction_end and resumes with sessionTurns === 0", async () => {
    const llm1 = new StatefulScriptedLLM([
      { messages: [assistantText("Answer one.")], requestTotal: 500 },
      { messages: [assistantText("Answer two.")], requestTotal: 2_500 },
      {
        messages: [assistantText("[summary]Compact summary of turn 1[/summary]")],
        requestTotal: 300,
      },
    ]);
    const llm2 = new StatefulScriptedLLM([
      { messages: [assistantText("After restart.")], requestTotal: 400 },
    ]);

    const env = makeEnv(tempDir);
    const tracesDir = join(tempDir, "traces_retain");
    await mkdir(tracesDir, { recursive: true });
    const trace = new Writer({ tracesDir, sessionId: "sess_retain" });

    const policy = resolveCompactionPolicy({
      project: {
        mode: "summarize",
        max_context_length: 2_000,
        prune_tool_outputs: false,
        retain_tokens: 4_000,
        restore_state: false,
      },
      contextWindow: 128_000,
    });

    const compaction: CompactionSettings = {
      maxContextLength: policy.maxContextLength,
      maxSessionTurns: -1,
      mode: "summarize",
      prompt: policy.prompt,
      maxRounds: 2,
      reminder: policy.reminder,
      handoffNote: policy.handoffNote,
      policy,
    };

    const engine = new ContextEngine({
      llm: llm1,
      environment: env,
      trace,
      sessionMeta: makeMeta("sess_retain", tempDir),
      compaction,
      openNextContext: () => ({ llm: llm2 }),
    });

    const shard1Path = trace.currentPath();
    await drain(engine.run([userText("first question")], { approve: allowAll }));
    await drain(engine.run([userText("second question")], { approve: allowAll }));

    // Inspect _001.jsonl on disk BEFORE running anything in shard _002!
    const shard1Records = await readTrace(shard1Path);
    const compBeginIdx = shard1Records.findIndex(
      (r) => r.type === "event_msg" && (r.payload as { type?: string }).type === "compaction_begin",
    );
    const compEndIdx = shard1Records.findIndex(
      (r) => r.type === "event_msg" && (r.payload as { type?: string }).type === "compaction_end",
    );
    expect(compBeginIdx).toBeGreaterThan(-1);
    expect(compEndIdx).toBeGreaterThan(compBeginIdx);

    const spanRecords = shard1Records.slice(compBeginIdx + 1, compEndIdx);
    const committedOpening = spanRecords.find(
      (r) =>
        r.type === "model_msg" &&
        (r.payload as TextPayload).type === "text" &&
        (r.payload as TextPayload).sender === "harness" &&
        String((r.payload as TextPayload).text).includes("[context_summary]"),
    );
    expect(committedOpening).toBeDefined();

    const resumed = resumeTrace(shard1Records, { sessionId: "sess_retain" });
    expect(resumed.contextClosed).toBe(true);
    // Opening is already placed at `history[0]` with carried turns, so `pendingSummary` is
    // omitted to avoid duplicating the opening in the first request after restart.
    expect(resumed.openingSummary).toBeDefined();
    expect(resumed.priorOpening).toBeDefined();
    expect(resumed.pendingSummary).toBeUndefined();
    expect(resumed.history.length).toBeGreaterThan(0);
    expect(resumed.retainedTurns && resumed.retainedTurns.length).toBeGreaterThan(0);

    // Running next turn opens _002.jsonl cleanly, seeds retained turns into llm2, and does NOT duplicate opening in first request
    await drain(engine.run([userText("third question")], { approve: allowAll }));
    const shard2Records = await readTrace(trace.currentPath());
    expect(shard2Records.length).toBeGreaterThan(0);
    expect(llm2.seededHistories[0]!.length).toBeGreaterThan(1);
    const firstTurnTexts = llm2.calls[0]!.filter(
      (m) => (m.payload as { type?: string }).type === "text",
    ).map((m) => String((m.payload as TextPayload).text));
    expect(firstTurnTexts.some((t) => t.includes("[context_summary]"))).toBe(false);
    expect(firstTurnTexts.some((t) => t.includes("third question"))).toBe(true);
  });
});

describe("Stage 2: summarize_model single-shot + fallback & model-switch warm-prefix under discard", () => {
  it("runs summarize_model single-shot with isolated: true and falls back to active model when auxiliary model fails", async () => {
    const auxFailingLlm = new StatefulScriptedLLM([
      {
        messages: [],
        outcome: { status: "fatal", errorCode: "network", errorMessage: "aux unavailable" },
      },
    ]);
    const mainLlm = new StatefulScriptedLLM([
      { messages: [assistantText("First reply.")], requestTotal: 3_000 },
      {
        messages: [assistantText("[summary]Active model fallback summary[/summary]")],
        requestTotal: 500,
      },
    ]);
    const nextLlm = new StatefulScriptedLLM([
      { messages: [assistantText("Next shard reply.")], requestTotal: 300 },
    ]);

    const env = makeEnv(tempDir);
    const tracesDir = join(tempDir, "traces_aux");
    await mkdir(tracesDir, { recursive: true });
    const trace = new Writer({ tracesDir, sessionId: "sess_aux" });

    const policy = resolveCompactionPolicy({
      project: {
        mode: "summarize",
        max_context_length: 2_000,
        prune_tool_outputs: false,
        summarize_model: { provider: "aux", model_id: "fast-mini" },
        restore_state: false,
      },
      contextWindow: 128_000,
    });

    const compaction: CompactionSettings = {
      maxContextLength: policy.maxContextLength,
      maxSessionTurns: -1,
      mode: "summarize",
      prompt: policy.prompt,
      maxRounds: 2,
      reminder: policy.reminder,
      handoffNote: policy.handoffNote,
      policy,
    };

    const engine = new ContextEngine({
      llm: mainLlm,
      environment: env,
      trace,
      sessionMeta: makeMeta("sess_aux", tempDir),
      compaction,
      openNextContext: () => ({ llm: nextLlm }),
      createIsolatedCompactionClient: async () => ({
        llm: auxFailingLlm,
        provider: "aux",
        modelId: "fast-mini",
        contextWindow: 128_000,
      }),
    });

    const events = await drain(engine.run([userText("hello aux")], { approve: allowAll }));
    const auxReq = events.find(
      (e) =>
        e.type === "event_msg" &&
        (e.payload as RequestBeginPayload).type === "request_begin" &&
        (e.payload as RequestBeginPayload).isolated === true &&
        (e.payload as RequestBeginPayload).provider === "aux",
    );
    expect(auxReq).toBeDefined();
    expect(auxFailingLlm.calls).toHaveLength(1);
    expect(mainLlm.calls).toHaveLength(2);
    const compEnd = events.find(
      (e) => e.type === "event_msg" && (e.payload as { type?: string }).type === "compaction_end",
    );
    expect((compEnd!.payload as CompactionEndPayload).status).toBe("completed");
    expect((compEnd!.payload as CompactionEndPayload).error_code).toBeUndefined();
    expect((compEnd!.payload as CompactionEndPayload).summarize_model_failure).toEqual({
      provider: "aux",
      model_id: "fast-mini",
      error_message: "aux unavailable",
    });
  });

  it("preserves outgoing warm-prefix summarization on explicit model switch even under mode: 'discard'", async () => {
    const llm1 = new StatefulScriptedLLM([
      { messages: [assistantText("Work on model A.")], requestTotal: 500 },
      {
        messages: [assistantText("[summary]Handoff from model A to B[/summary]")],
        requestTotal: 600,
      },
    ]);
    const llm2 = new StatefulScriptedLLM([
      { messages: [assistantText("Work on model B.")], requestTotal: 400 },
    ]);

    const env = makeEnv(tempDir);
    const tracesDir = join(tempDir, "traces_switch");
    await mkdir(tracesDir, { recursive: true });
    const trace = new Writer({ tracesDir, sessionId: "sess_switch" });

    const policy = resolveCompactionPolicy({
      project: { mode: "discard", max_context_length: 100_000, restore_state: false },
      contextWindow: 128_000,
    });
    const compaction: CompactionSettings = {
      maxContextLength: policy.maxContextLength,
      maxSessionTurns: -1,
      mode: "discard",
      prompt: policy.prompt,
      maxRounds: 2,
      reminder: policy.reminder,
      handoffNote: policy.handoffNote,
      policy,
    };

    const engine = new ContextEngine({
      llm: llm1,
      environment: env,
      trace,
      sessionMeta: makeMeta("sess_switch", tempDir, { provider: "provA", model_id: "modA" }),
      compaction,
      openNextContext: () => ({ llm: llm2 }),
    });

    await drain(engine.run([userText("start on A")], { approve: allowAll }));
    const switchEvents = await drain(
      engine.switchContext(
        undefined,
        userText("[model_switch_from]fallback[/model_switch_from]", "harness"),
      ),
    );
    expect(llm1.calls).toHaveLength(2);
    expect(
      switchEvents.some(
        (e) =>
          e.type === "model_msg" &&
          String((e.payload as TextPayload).text ?? "").includes("Handoff from model A to B"),
      ),
    ).toBe(true);
  });

  it("a model switch carries no verbatim turns: retain_tokens is folded into the outgoing model's summary", async () => {
    const llm1 = new StatefulScriptedLLM([
      { messages: [assistantText("Work on model A.")], requestTotal: 500 },
      { messages: [assistantText("More work on model A.")], requestTotal: 700 },
      { messages: [assistantText("[summary]Everything done on A[/summary]")], requestTotal: 600 },
    ]);
    const llm2 = new StatefulScriptedLLM([
      { messages: [assistantText("Work on model B.")], requestTotal: 400 },
    ]);

    const env = makeEnv(tempDir);
    const tracesDir = join(tempDir, "traces_switch_retain");
    await mkdir(tracesDir, { recursive: true });
    const trace = new Writer({ tracesDir, sessionId: "sess_switch_retain" });
    const policy = resolveCompactionPolicy({
      project: {
        mode: "summarize",
        max_context_length: 100_000,
        retain_tokens: 50_000,
        prune_tool_outputs: false,
        restore_state: false,
      },
      contextWindow: 128_000,
    });
    const compaction: CompactionSettings = {
      maxContextLength: policy.maxContextLength,
      maxSessionTurns: -1,
      mode: "summarize",
      prompt: policy.prompt,
      maxRounds: 2,
      reminder: policy.reminder,
      handoffNote: policy.handoffNote,
      policy,
    };
    const engine = new ContextEngine({
      llm: llm1,
      environment: env,
      trace,
      sessionMeta: makeMeta("sess_switch_retain", tempDir, { provider: "provA", model_id: "modA" }),
      compaction,
      openNextContext: () => ({
        llm: llm2,
        sessionMeta: makeMeta("sess_switch_retain", tempDir, {
          provider: "provB",
          model_id: "modB",
        }),
      }),
    });

    await drain(engine.run([userText("start on A")], { approve: allowAll }));
    await drain(engine.run([userText("keep going on A")], { approve: allowAll }));
    await drain(
      engine.switchContext(
        undefined,
        userText("[model_switch_from]fallback[/model_switch_from]", "harness"),
      ),
    );
    await drain(engine.run([userText("continue on B")], { approve: allowAll }));

    // The summary request went to A; B never sees A's turns verbatim, only the summary.
    expect(llm1.calls).toHaveLength(3);
    const sentToB = [...llm2.seededHistories.flat(), ...llm2.calls.flat()].map((m) =>
      String((m.payload as TextPayload).text ?? ""),
    );
    expect(sentToB.some((t) => t.includes("Everything done on A"))).toBe(true);
    expect(sentToB.some((t) => t.includes("work on model A."))).toBe(false);
    expect(sentToB.some((t) => t.includes("Work on model A."))).toBe(false);
  });

  it("turns a compaction kept verbatim ride over a later switch without the old model's fidelity, in memory and in the next file", async () => {
    const llm1 = new StatefulScriptedLLM([
      { messages: [assistantText("Answer one.", { signature: "sig-A1" })], requestTotal: 500 },
      { messages: [assistantText("Answer two.", { signature: "sig-A2" })], requestTotal: 2_500 },
      { messages: [assistantText("[summary]Summary of A[/summary]")], requestTotal: 300 },
    ]);
    const llm2 = new StatefulScriptedLLM([]);
    const llm3 = new StatefulScriptedLLM([
      { messages: [assistantText("Answer on B.")], requestTotal: 400 },
    ]);

    const env = makeEnv(tempDir);
    const tracesDir = join(tempDir, "traces_held_switch");
    await mkdir(tracesDir, { recursive: true });
    const trace = new Writer({ tracesDir, sessionId: "sess_held_switch" });
    const policy = resolveCompactionPolicy({
      project: {
        mode: "summarize",
        max_context_length: 2_000,
        retain_tokens: 4_000,
        prune_tool_outputs: false,
        restore_state: false,
      },
      contextWindow: 128_000,
    });
    const compaction: CompactionSettings = {
      maxContextLength: policy.maxContextLength,
      maxSessionTurns: -1,
      mode: "summarize",
      prompt: policy.prompt,
      maxRounds: 2,
      reminder: policy.reminder,
      handoffNote: policy.handoffNote,
      policy,
    };
    const opened = [
      { llm: llm2, model: { provider: "provA", model_id: "modA" } },
      { llm: llm3, model: { provider: "provB", model_id: "modB" } },
    ];
    const engine = new ContextEngine({
      llm: llm1,
      environment: env,
      trace,
      sessionMeta: makeMeta("sess_held_switch", tempDir, { provider: "provA", model_id: "modA" }),
      compaction,
      openNextContext: () => {
        const next = opened.shift()!;
        return { llm: next.llm, sessionMeta: makeMeta("sess_held_switch", tempDir, next.model) };
      },
    });

    await drain(engine.run([userText("first question")], { approve: allowAll }));
    await drain(engine.run([userText("second question")], { approve: allowAll }));
    // The automatic compaction kept turns verbatim and has not answered yet: the switch holds
    // them over to B instead of summarizing again.
    await drain(
      engine.switchContext(
        undefined,
        userText("[model_switch_from]fallback[/model_switch_from]", "harness"),
      ),
    );
    await drain(engine.run([userText("third question")], { approve: allowAll }));

    const seeded = llm3.seededHistories.at(-1)!;
    const heldAnswers = seeded.filter((m) =>
      String((m.payload as TextPayload).text ?? "").startsWith("Answer "),
    );
    expect(heldAnswers.length).toBeGreaterThan(0);
    expect(heldAnswers.every((m) => (m.payload as TextPayload).fidelity === undefined)).toBe(true);

    const nextFile = await readTrace(trace.currentPath());
    const heldInFile = nextFile.filter(
      (m) =>
        m.type === "model_msg" &&
        (m.payload as TextPayload).role === "assistant" &&
        String((m.payload as TextPayload).text ?? "").startsWith("Answer "),
    );
    expect(heldInFile.length).toBeGreaterThan(0);
    expect(
      heldInFile
        .filter((m) => (m.payload as TextPayload).text !== "Answer on B.")
        .every((m) => (m.payload as TextPayload).fidelity === undefined),
    ).toBe(true);
    expect(modelOfMeta(nextFile[0]!)).toEqual({ provider: "provB", model_id: "modB" });
  });
});

const modelOfMeta = (m: AmspRecord): { provider: string; model_id: string } => {
  const p = m.payload as { provider: string; model_id: string };
  return { provider: p.provider, model_id: p.model_id };
};

describe("Stage 3: restore_state authorization & secret exclusions", () => {
  it("skips disk reads under denyAll or interactiveApproval (always-ask) and excludes sensitive config/secret paths", async () => {
    const ws = join(tempDir, "ws");
    const scratch = join(tempDir, "scratch");
    await mkdir(join(ws, "agent_state"), { recursive: true });
    await mkdir(scratch, { recursive: true });
    await writeFile(join(ws, "src.ts"), "export const ok = 1;\n", "utf8");
    await writeFile(join(ws, ".project_config.toml"), 'api_key = "secret"\n', "utf8");
    await writeFile(join(ws, ".vault.toml"), 'TOKEN = "secret"\n', "utf8");
    await writeFile(join(ws, ".ENV.local"), "SECRET=1\n", "utf8");
    await writeFile(join(ws, "agent_state", "notes.txt"), "private\n", "utf8");
    await writeFile(join(scratch, "PLAN.md"), "# Plan\n- Step 1\n", "utf8");

    const env = makeEnv(ws);
    const turns: CanonicalTurn[] = [
      {
        shardFilename: "sess_rs_001.jsonl",
        ordinal: 0,
        startsNewReadEpoch: true,
        userInputs: [userText("read files")],
        assistant: [
          toolCall({
            toolCallId: "r1",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "src.ts" }),
          }),
          toolCall({
            toolCallId: "r2",
            name: "read_file",
            arguments: JSON.stringify({ file_path: ".project_config.toml" }),
          }),
          toolCall({
            toolCallId: "r3",
            name: "read_file",
            arguments: JSON.stringify({ file_path: ".vault.toml" }),
          }),
          toolCall({
            toolCallId: "r4",
            name: "read_file",
            arguments: JSON.stringify({ file_path: ".ENV.local" }),
          }),
          toolCall({
            toolCallId: "r5",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "agent_state/notes.txt" }),
          }),
          assistantText("done"),
        ],
        toolOutputs: [
          toolCallOutput({ toolCallId: "r1", output: "export const ok = 1;", status: "completed" }),
          toolCallOutput({ toolCallId: "r2", output: "blocked", status: "completed" }),
          toolCallOutput({ toolCallId: "r3", output: "blocked", status: "completed" }),
          toolCallOutput({ toolCallId: "r4", output: "blocked", status: "completed" }),
          toolCallOutput({ toolCallId: "r5", output: "blocked", status: "completed" }),
        ],
      },
    ];

    const allowedPolicy: RestorationPolicy = {
      denyAll: false,
      interactiveApproval: false,
      readDisabled: false,
      unattendedReadAllowed: true,
      maskPaths: [],
    };
    const allowedRes = await collectRestoreState({
      config: { recentFiles: true, scratchpadPlan: true, backgroundTasks: true },
      evictedPrefix: turns,
      allTurns: turns,
      workspaceDir: ws,
      sessionScratchpadDir: scratch,
      env,
      restorationPolicy: allowedPolicy,
    });
    expect(
      allowedRes.fileCandidates.some((f) => f.sliceText.includes("export const ok = 1;")),
    ).toBe(true);
    expect(allowedRes.scratchpad?.planContent).toContain("# Plan");
    expect(allowedRes.backgroundTasksSection).toContain("pnpm test");
    const restoredPaths = allowedRes.fileCandidates.map((f) => f.displayPath);
    expect(restoredPaths.some((p) => p.includes(".project_config.toml"))).toBe(false);
    expect(restoredPaths.some((p) => p.includes(".vault.toml"))).toBe(false);
    expect(restoredPaths.some((p) => p.includes(".ENV.local"))).toBe(false);
    expect(restoredPaths.some((p) => p.includes("agent_state"))).toBe(false);

    // interactiveApproval (always-ask) -> skips disk reads, keeps background tasks
    const askRes = await collectRestoreState({
      config: { recentFiles: true, scratchpadPlan: true, backgroundTasks: true },
      evictedPrefix: turns,
      allTurns: turns,
      workspaceDir: ws,
      sessionScratchpadDir: scratch,
      env,
      restorationPolicy: { ...allowedPolicy, interactiveApproval: true },
    });
    expect(askRes.fileCandidates).toHaveLength(0);
    expect(askRes.scratchpad).toBeUndefined();
    expect(askRes.backgroundTasksSection).toContain("pnpm test");

    // denyAll -> skips disk reads
    const denyRes = await collectRestoreState({
      config: { recentFiles: true, scratchpadPlan: true, backgroundTasks: true },
      evictedPrefix: turns,
      allTurns: turns,
      workspaceDir: ws,
      sessionScratchpadDir: scratch,
      env,
      restorationPolicy: { ...allowedPolicy, denyAll: true },
    });
    expect(denyRes.fileCandidates).toHaveLength(0);
    expect(denyRes.scratchpad).toBeUndefined();
  });
});

describe("Compaction trigger hooks, subagent exclusion, and preview", () => {
  it("runs compaction hooks in order, stops at first compact decision, and normalizes focus", async () => {
    const calls: string[] = [];
    const hooks: CompactionHook[] = [
      {
        name: "h1",
        async run() {
          calls.push("h1");
          return { decision: "skip" };
        },
      },
      {
        name: "h2",
        async run() {
          calls.push("h2");
          return { decision: "compact", focus: "  keep migration state  ", reason: "topic shift" };
        },
      },
      {
        name: "h3",
        async run() {
          calls.push("h3");
          return { decision: "compact" };
        },
      },
    ];

    const out = await runCompactionHooks(hooks, {
      sessionId: "s1",
      phase: "task_end",
      contextTokens: 50_000,
      compactionThreshold: 160_000,
      contextWindow: 200_000,
      sessionTurns: 3,
    });

    expect(calls).toEqual(["h1", "h2"]);
    expect(out.compact).toBe(true);
    expect(out.focus).toBe("keep migration state");
    expect(out.events).toHaveLength(1);
    const payload = out.events[0]!.payload as HookPayload;
    expect(payload.hook).toBe("compaction");
    expect(payload.decision).toBe("compact");
  });

  it("triggers compaction from compaction hook on main session with reason: 'hook', and skips hooks on subagents", async () => {
    let hookCalls = 0;
    const hook: CompactionHook = {
      name: "topic-shift",
      async run() {
        hookCalls++;
        return { decision: "compact", focus: "retain schema", reason: "topic shift" };
      },
    };

    const runWithDepth = async (subagentDepth: number) => {
      const llm1 = new StatefulScriptedLLM([
        { messages: [assistantText("Main answer.")], requestTotal: 500 },
        {
          messages: [assistantText("[summary]Hook triggered summary[/summary]")],
          requestTotal: 300,
        },
      ]);
      const llm2 = new StatefulScriptedLLM([
        { messages: [assistantText("next")], requestTotal: 200 },
      ]);
      const env = makeEnv(tempDir);
      const tracesDir = join(tempDir, `traces_hook_${subagentDepth}`);
      await mkdir(tracesDir, { recursive: true });
      const trace = new Writer({ tracesDir, sessionId: `sess_hook_${subagentDepth}` });
      const policy = resolveCompactionPolicy({
        project: { mode: "summarize", max_context_length: 100_000, restore_state: false },
        contextWindow: 128_000,
      });
      const compaction: CompactionSettings = {
        maxContextLength: policy.maxContextLength,
        maxSessionTurns: -1,
        mode: "summarize",
        prompt: policy.prompt,
        maxRounds: 2,
        reminder: policy.reminder,
        handoffNote: policy.handoffNote,
        policy,
      };
      const engine = new ContextEngine({
        llm: llm1,
        environment: env,
        trace,
        sessionMeta: makeMeta(`sess_hook_${subagentDepth}`, tempDir, {
          ...(subagentDepth > 0 ? { source: "subagent" as const } : {}),
        }),
        compaction,
        openNextContext: () => ({ llm: llm2 }),
      });
      return drain(
        engine.run([userText("do work")], { approve: allowAll, compactionHooks: () => [hook] }),
      );
    };

    const mainEvents = await runWithDepth(0);
    expect(hookCalls).toBe(1);
    const compBegin = mainEvents.find(
      (e) => e.type === "event_msg" && (e.payload as { type?: string }).type === "compaction_begin",
    );
    expect((compBegin!.payload as CompactionBeginPayload).reason).toBe("hook");

    // Subagent (depth 1) NEVER consults compaction hooks!
    const subEvents = await runWithDepth(1);
    expect(hookCalls).toBe(1);
    expect(
      subEvents.some(
        (e) =>
          e.type === "event_msg" && (e.payload as { type?: string }).type === "compaction_begin",
      ),
    ).toBe(false);
  });

  it("asks the hooks in force at each checkpoint, and finishes a checkpoint with those it began with", async () => {
    const asked: string[] = [];
    const hook = (name: string, run: () => void = () => {}): CompactionHook => ({
      name,
      async run() {
        asked.push(name);
        await Promise.resolve();
        run();
      },
    });
    // The first hook replaces the whole list while it runs.
    const next = [hook("next")];
    let inForce: CompactionHook[] = [
      hook("first", () => {
        inForce = next;
      }),
      hook("second"),
    ];
    const policy = resolveCompactionPolicy({
      project: { mode: "summarize", max_context_length: 100_000, restore_state: false },
      contextWindow: 128_000,
    });
    const engine = new ContextEngine({
      llm: new StatefulScriptedLLM([
        { messages: [toolCall({ name: "look", arguments: "{}", toolCallId: "t1" })] },
        { messages: [assistantText("Done.")] },
      ]),
      environment: makeEnv(tempDir, { look: async () => "seen" }),
      sessionMeta: makeMeta("sess_hooks_in_force", tempDir),
      compaction: {
        maxContextLength: policy.maxContextLength,
        maxSessionTurns: -1,
        mode: "summarize",
        prompt: policy.prompt,
        maxRounds: 2,
        reminder: policy.reminder,
        handoffNote: policy.handoffNote,
        policy,
      },
      openNextContext: () => ({ llm: new StatefulScriptedLLM([]) }),
    });
    await drain(
      engine.run([userText("look")], { approve: allowAll, compactionHooks: () => inForce }),
    );
    expect(asked).toEqual(["first", "second", "next"]);
  });

  it("evaluates compaction preview read-only with zero disk writes, static stop hooks, and not_executed compaction hooks without strict confiner", async () => {
    const policy = resolveCompactionPolicy({
      project: {
        mode: "summarize",
        max_context_length: 20_000,
        post_turn_ratio: 0.8,
        prune_tool_outputs: true,
        restore_state: true,
      },
      contextWindow: 128_000,
    });

    const records: AmspRecord[] = [
      makeMeta("sess_prev", tempDir),
      requestBegin(),
      userText("analyze logs"),
      toolCall({
        toolCallId: "c1",
        name: "exec_command",
        arguments: JSON.stringify({ cmd: "cat log" }),
      }),
      toolCallOutput({ toolCallId: "c1", output: "X".repeat(8000), status: "completed" }),
      assistantText("done"),
      usageRec(17_000, 17_000),
      requestEnd("completed"),
    ];

    const preview = await evaluateCompactionPreview({
      sessionId: "sess_prev",
      sessionStatus: "idle",
      workspaceDir: tempDir,
      activeModel: { provider: "test", model_id: "m1" },
      tracePath: join(tempDir, "sess_prev_001.jsonl"),
      traceRecords: records,
      approvalMode: "allow-all",
      policy,
      hooksEnabled: true,
      installedHooks: [
        {
          dir: tempDir,
          manifest: {
            name: "demo-hook",
            description: "demo",
            version: "1.0.0",
            pre_tool_use: [],
            user_prompt: [],
            compaction: [{ command: 'echo \'{"decision":"compact"}\'' }],
            stop: [{ command: "echo '{}'" }],
          },
        },
      ],
      readOnlyConfiner: null,
      focus: "keep errors",
    });

    expect(preview.occupancy.contextTokens).toBe(17_000);
    expect(preview.occupancy.compactionThreshold).toBe(20_000);
    expect(preview.automatic_checkpoint.post_turn.status).toBe("would_fire");
    expect(preview.automatic_checkpoint.compaction_hooks.status).toBe("skipped_by_priority");
    expect(preview.automatic_checkpoint.stop_hooks).toHaveLength(1);
    expect(preview.manual_compact_plan.available).toBe(true);
    expect(preview.manual_compact_plan.focus).toBe("keep errors");

    // Below built-in triggers with readOnlyConfiner: null, compaction hooks report not_executed.
    const quietRecords = records.map((r) =>
      r.type === "event_msg" && (r.payload as { type?: string }).type === "token_usage"
        ? usageRec(10_000, 10_000)
        : r,
    );
    const previewQuiet = await evaluateCompactionPreview({
      sessionId: "sess_prev",
      sessionStatus: "idle",
      workspaceDir: tempDir,
      activeModel: { provider: "test", model_id: "m1" },
      tracePath: join(tempDir, "sess_prev_001.jsonl"),
      traceRecords: quietRecords,
      approvalMode: "allow-all",
      policy,
      hooksEnabled: true,
      installedHooks: [
        {
          dir: tempDir,
          manifest: {
            name: "demo-hook",
            description: "demo",
            version: "1.0.0",
            pre_tool_use: [],
            user_prompt: [],
            compaction: [{ command: 'echo \'{"decision":"compact"}\'' }],
            stop: [{ command: "echo '{}'" }],
          },
        },
      ],
      readOnlyConfiner: null,
    });
    expect(previewQuiet.automatic_checkpoint.compaction_hooks.status).toBe("not_executed");
  });

  it("evaluates post_turn_ratio ONLY at natural Task end (not mid-Task with pending tool calls)", async () => {
    const llm1 = new StatefulScriptedLLM([
      // Turn 1: reports 8,500 tokens (>= 8,000 post_turn_threshold, < 10,000 hard threshold) WITH a tool call -> MUST NOT fire mid-Task!
      {
        messages: [
          toolCall({
            toolCallId: "t_mid",
            name: "echo",
            arguments: JSON.stringify({}),
          }),
        ],
        requestTotal: 8_500,
      },
      // Turn 2: natural Task end (zero tool calls), reports 8,600 tokens -> MUST fire now!
      {
        messages: [assistantText("Finished naturally.")],
        requestTotal: 8_600,
      },
      {
        messages: [assistantText("[summary]Post-turn summary[/summary]")],
        requestTotal: 400,
      },
    ]);
    const llm2 = new StatefulScriptedLLM([
      { messages: [assistantText("after")], requestTotal: 300 },
    ]);
    const env = makeEnv(tempDir, { echo: async () => "ok" });
    const tracesDir = join(tempDir, "traces_post_turn");
    await mkdir(tracesDir, { recursive: true });
    const trace = new Writer({ tracesDir, sessionId: "sess_post_turn" });

    const policy = resolveCompactionPolicy({
      project: {
        mode: "summarize",
        max_context_length: 10_000,
        post_turn_ratio: 0.8,
        prune_tool_outputs: false,
        restore_state: false,
      },
      contextWindow: 128_000,
    });
    const compaction: CompactionSettings = {
      maxContextLength: policy.maxContextLength,
      maxSessionTurns: -1,
      mode: "summarize",
      prompt: policy.prompt,
      maxRounds: 2,
      reminder: policy.reminder,
      handoffNote: policy.handoffNote,
      postTurnRatio: 0.8,
      policy,
    };

    const engine = new ContextEngine({
      llm: llm1,
      environment: env,
      trace,
      sessionMeta: makeMeta("sess_post_turn", tempDir),
      compaction,
      openNextContext: () => ({ llm: llm2 }),
    });

    const events = await drain(
      engine.run([userText("run tool then finish")], { approve: allowAll }),
    );
    const compBeginIdx = events.findIndex(
      (e) => e.type === "event_msg" && (e.payload as { type?: string }).type === "compaction_begin",
    );
    const finalAssistantIdx = events.findIndex(
      (e) => e.type === "model_msg" && (e.payload as TextPayload).text === "Finished naturally.",
    );
    // Compaction fired ONLY AFTER the natural Task-end assistant reply, never after Turn 1's tool call!
    expect(finalAssistantIdx).toBeGreaterThan(-1);
    expect(compBeginIdx).toBeGreaterThan(finalAssistantIdx);
  });

  it("trips summarize circuit breaker after max_consecutive_failures and resets on accepted manual /compact", async () => {
    // Configure max_consecutive_failures = 1: first automatic failure trips the breaker so the
    // second automatic trigger skips LLM summarization directly to handoff_note, while manual
    // /compact resets the counter and runs summarization again!
    const llm1 = new StatefulScriptedLLM([
      { messages: [assistantText("turn 1")], requestTotal: 3_000 },
      {
        messages: [],
        outcome: { status: "fatal", errorCode: "rejected", errorMessage: "summary fail 1" },
      },
    ]);
    const llm2 = new StatefulScriptedLLM([
      { messages: [assistantText("turn 2")], requestTotal: 3_000 },
      // Would only be called if breaker did NOT trip!
      { messages: [assistantText("[summary]SHOULD NOT RUN[/summary]")], requestTotal: 200 },
    ]);
    const llm3 = new StatefulScriptedLLM([
      { messages: [assistantText("turn 3")], requestTotal: 500 },
      // Manual /compact resets breaker -> MUST run this summary!
      { messages: [assistantText("[summary]Manual reset summary[/summary]")], requestTotal: 200 },
    ]);
    const llm4 = new StatefulScriptedLLM([
      { messages: [assistantText("turn 4")], requestTotal: 200 },
    ]);

    const env = makeEnv(tempDir);
    const tracesDir = join(tempDir, "traces_breaker");
    await mkdir(tracesDir, { recursive: true });
    const trace = new Writer({ tracesDir, sessionId: "sess_breaker" });

    const policy = resolveCompactionPolicy({
      project: {
        mode: "summarize",
        max_context_length: 2_000,
        max_consecutive_failures: 1,
        prune_tool_outputs: false,
        restore_state: false,
      },
      contextWindow: 128_000,
    });
    const compaction: CompactionSettings = {
      maxContextLength: policy.maxContextLength,
      maxSessionTurns: -1,
      mode: "summarize",
      prompt: policy.prompt,
      maxRounds: 0,
      reminder: policy.reminder,
      handoffNote: policy.handoffNote,
      maxConsecutiveFailures: 1,
      policy,
    };

    const nextLlms = [llm2, llm3, llm4];
    let nIdx = 0;
    const engine = new ContextEngine({
      llm: llm1,
      environment: env,
      trace,
      sessionMeta: makeMeta("sess_breaker", tempDir),
      compaction,
      openNextContext: () => ({ llm: nextLlms[nIdx++]! }),
    });

    // Run 1: summary fails -> consecutiveSummarizeFailures becomes 1 (tripped!)
    await drain(engine.run([userText("msg 1")], { approve: allowAll }));
    expect(llm1.calls).toHaveLength(2);

    // Run 2: automatic compaction MUST skip LLM summary because breaker is tripped!
    await drain(engine.run([userText("msg 2")], { approve: allowAll }));
    expect(llm2.calls).toHaveLength(1);

    // Run 3: normal turn below threshold, then manual /compact resets breaker and runs summary!
    await drain(engine.run([userText("msg 3")], { approve: allowAll }));
    const manualEvents = await drain(engine.compact());
    expect(llm3.calls).toHaveLength(2);
    expect(
      manualEvents.some(
        (e) =>
          e.type === "model_msg" &&
          String((e.payload as TextPayload).text ?? "").includes("Manual reset summary"),
      ),
    ).toBe(true);
  });
});

describe("Security, capacity, and replay hardening regressions (PRFC-0046)", () => {
  it("fails closed without env authorization, blocks rw read_file under readOnlyApproval, never calls env.fileSystem when denied, and rejects hard links", async () => {
    const ws = join(tempDir, "ws_sec");
    const scratch = join(tempDir, "scratch_sec");
    const outsideSecret = join(tempDir, "outside-secret.txt");
    await mkdir(ws, { recursive: true });
    await mkdir(scratch, { recursive: true });
    await writeFile(join(ws, "plain.ts"), "export const plain = 1;\n", "utf8");
    await writeFile(outsideSecret, "TOP_SECRET_MARKER", "utf8");
    await link(outsideSecret, join(ws, "alias.ts"));

    const turns: CanonicalTurn[] = [
      {
        shardFilename: "s_001.jsonl",
        ordinal: 0,
        startsNewReadEpoch: true,
        userInputs: [userText("read both")],
        assistant: [
          toolCall({
            toolCallId: "c1",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "plain.ts" }),
          }),
          toolCall({
            toolCallId: "c2",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "alias.ts" }),
          }),
        ],
        toolOutputs: [
          toolCallOutput({ toolCallId: "c1", output: "ok", status: "completed" }),
          toolCallOutput({ toolCallId: "c2", output: "ok", status: "completed" }),
        ],
      },
    ];

    // 1. Cold call without env and without explicit unattendedReadAllowed fails closed
    const coldDenied = await collectRestoreState({
      config: { recentFiles: true, scratchpadPlan: true, backgroundTasks: false },
      evictedPrefix: turns,
      allTurns: turns,
      workspaceDir: ws,
      sessionScratchpadDir: scratch,
    });
    expect(coldDenied.fileCandidates).toHaveLength(0);

    // 2. readOnlyApproval rejects read_file marked "rw"
    let fsCalled = false;
    const rwEnv = {
      ...makeEnv(ws),
      toolPermission: () => "rw" as const,
      fileSystem: () => {
        fsCalled = true;
        return localFsPort;
      },
    } as unknown as EnvironmentInterface;
    const roDenied = await collectRestoreState({
      config: { recentFiles: true, scratchpadPlan: true, backgroundTasks: false },
      evictedPrefix: turns,
      allTurns: turns,
      workspaceDir: ws,
      sessionScratchpadDir: scratch,
      env: rwEnv,
      restorationPolicy: { readOnlyApproval: true },
    });
    expect(roDenied.fileCandidates).toHaveLength(0);
    expect(fsCalled).toBe(false);

    // 3. Authorized read loads plain.ts (nlink === 1) but rejects hard-linked alias.ts (nlink === 2)
    const allowed = await collectRestoreState({
      config: { recentFiles: true, scratchpadPlan: true, backgroundTasks: false },
      evictedPrefix: turns,
      allTurns: turns,
      workspaceDir: ws,
      sessionScratchpadDir: scratch,
      restorationPolicy: { unattendedReadAllowed: true },
    });
    expect(allowed.fileCandidates).toHaveLength(1);
    expect(allowed.fileCandidates[0]!.displayPath.endsWith("plain.ts")).toBe(true);
    expect(allowed.fileCandidates.some((f) => f.sliceText.includes("TOP_SECRET_MARKER"))).toBe(
      false,
    );
  });

  it("spawns dry-run hook scripts with a sanitized environment excluding server credentials", async () => {
    const hookDir = join(tempDir, "hook_env");
    await mkdir(hookDir, { recursive: true });
    const scriptPath = join(hookDir, "check-env.mjs");
    await writeFile(
      scriptPath,
      [
        "let raw = '';",
        "process.stdin.on('data', (c) => (raw += c));",
        "process.stdin.on('end', () => {",
        "  process.stdout.write(JSON.stringify({ decision: 'skip', reason: process.env.PENGUIN_API_TOKEN ?? 'clean' }));",
        "});",
      ].join("\n"),
      "utf8",
    );
    const prev = process.env.PENGUIN_API_TOKEN;
    process.env.PENGUIN_API_TOKEN = "SECRET_SERVER_TOKEN_XYZ";
    try {
      const out = (await runHookScript(
        scriptPath,
        { hook: "compaction", dry_run: true },
        { cwd: hookDir, sanitizedEnv: true },
      )) as { reason?: string };
      expect(out.reason).toBe("clean");
    } finally {
      if (prev === undefined) delete process.env.PENGUIN_API_TOKEN;
      else process.env.PENGUIN_API_TOKEN = prev;
    }
  });

  it("prevents 64-char prefix collisions, hashes image_url distinctly, and consumes each source once", () => {
    const ts = "2026-12-02T00:00:00.000Z";
    const prefix = "A".repeat(70);
    const imgOne = imageUrlMessage("data:image/png;base64,AAA");
    imgOne.timestamp = ts;
    const imgTwo = imageUrlMessage("data:image/png;base64,BBB");
    imgTwo.timestamp = ts;
    const earlier: AmspRecord[] = [
      makeMeta("sess_dedup", tempDir),
      {
        timestamp: ts,
        type: "model_msg",
        payload: { type: "text", role: "user", text: `${prefix}_ONE` },
      } as AmspRecord,
      imgOne,
    ];
    const carriedImgOne = imageUrlMessage("data:image/png;base64,AAA");
    carriedImgOne.timestamp = ts;
    const current: AmspRecord[] = [
      makeMeta("sess_dedup", tempDir),
      userText("[context_summary]\nsummary\n[/context_summary]", "harness"),
      // Exact duplicate of _ONE (index 2 -> MUST suppress)
      {
        timestamp: ts,
        type: "model_msg",
        payload: { type: "text", role: "user", text: `${prefix}_ONE` },
      } as AmspRecord,
      // Distinct text sharing first 70 chars at same timestamp (index 3 -> MUST NOT suppress)
      {
        timestamp: ts,
        type: "model_msg",
        payload: { type: "text", role: "user", text: `${prefix}_TWO` },
      } as AmspRecord,
      // Exact duplicate of imgOne (index 4 -> MUST suppress, consuming imgOne's single occurrence)
      carriedImgOne,
      // Distinct image at same timestamp (index 5 -> MUST NOT suppress)
      imgTwo,
      // Stripped image placeholder at same timestamp after imgOne was already consumed (index 6 -> MUST NOT suppress)
      {
        timestamp: ts,
        type: "model_msg",
        payload: {
          type: "text",
          role: "user",
          text: "[image stripped during compaction; inspect original trace if needed]",
        },
      } as AmspRecord,
      // Carried assistant closing the pre-open carried turn (index 7)
      {
        timestamp: ts,
        type: "model_msg",
        payload: { type: "text", role: "assistant", text: "ack" },
      } as AmspRecord,
      requestBegin(),
    ];
    const suppressed = findSuppressedCarriedRecordIndices(current, [earlier]);
    expect(suppressed.has(2)).toBe(true);
    expect(suppressed.has(3)).toBe(false);
    expect(suppressed.has(4)).toBe(true);
    expect(suppressed.has(5)).toBe(false);
    expect(suppressed.has(6)).toBe(false);

    // Text-only projection preserves source timestamp so placeholder matches its source image once.
    const projected = projectTurnsForModel(
      [
        {
          shardFilename: "s_001.jsonl",
          ordinal: 0,
          startsNewReadEpoch: true,
          userInputs: [imgOne],
          assistant: [assistantText("saw it")],
          toolOutputs: [],
        },
      ],
      [],
      { targetModel: { provider: "openai", modelId: "text-only" }, targetVision: false },
    );
    expect(projected.turns[0]!.userInputs[0]!.timestamp).toBe(ts);
  });

  it("reports closed shards as already_compacted in evaluateCompactionPreview matching /compact", async () => {
    const policy = resolveCompactionPolicy({ contextWindow: 128_000 });
    const closedRecords: AmspRecord[] = [
      makeMeta("sess_closed_preview", tempDir),
      requestBegin(),
      userText("hello"),
      assistantText("hi"),
      usageRec(1000, 1000),
      requestEnd("completed"),
      {
        timestamp: new Date().toISOString(),
        type: "event_msg",
        payload: {
          type: "compaction_begin",
          reason: "manual",
          mode: "summarize",
          context: 1000,
          turns: 1,
        },
      } as AmspRecord,
      userText("[context_summary]\nCompacted summary.\n[/context_summary]", "harness"),
      {
        timestamp: new Date().toISOString(),
        type: "event_msg",
        payload: {
          type: "compaction_end",
          reason: "manual",
          mode: "summarize",
          status: "completed",
          attempt: 1,
        },
      } as AmspRecord,
    ];
    const preview = await evaluateCompactionPreview({
      sessionId: "sess_closed_preview",
      sessionStatus: "idle",
      approvalMode: "allow-all",
      traceRecords: closedRecords,
      workspaceDir: tempDir,
      activeModel: { provider: "openai", model_id: "gpt-5" },
      policy,
    });
    expect(preview.session.completedTurns).toBe(0);
    expect(preview.manual_compact_plan.available).toBe(false);
    expect(preview.manual_compact_plan.refusalReason).toBe("already_compacted");
  });

  it("requires affirmative unattendedReadAllowed even with live env, handles throwing env.fileSystem(), and resolves builtin tool permissions", async () => {
    const ws = join(tempDir, "ws_h1_m7");
    await mkdir(ws, { recursive: true });
    await writeFile(join(ws, "a.ts"), "export const v = 42;\n");

    const turns: CanonicalTurn[] = [
      {
        shardFilename: "s_001.jsonl",
        ordinal: 0,
        startsNewReadEpoch: true,
        userInputs: [userText("read a.ts")],
        assistant: [
          toolCall({
            toolCallId: "t1",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "a.ts" }),
          }),
          assistantText("done"),
        ],
        toolOutputs: [
          toolCallOutput({ toolCallId: "t1", output: "export const v = 42;", status: "completed" }),
        ],
      },
    ];

    // Live env WITHOUT affirmative unattendedReadAllowed must fail closed.
    const deniedNoGrant = await collectRestoreState({
      config: { recentFiles: true, scratchpadPlan: true, backgroundTasks: false },
      evictedPrefix: turns,
      allTurns: turns,
      workspaceDir: ws,
      env: makeEnv(ws),
      restorationPolicy: {},
    });
    expect(deniedNoGrant.fileCandidates).toHaveLength(0);

    // Throwing env.fileSystem() must omit disk restoration without throwing or dropping background tasks.
    const throwingEnv = {
      ...makeEnv(ws),
      fileSystem: () => {
        throw new Error("confiner unavailable");
      },
      listBackgroundCommands: () => [
        {
          processId: "proc_9",
          cmd: "pnpm test",
          running: true,
          startedAt: new Date().toISOString(),
        },
      ],
    } as unknown as EnvironmentInterface;
    const degraded = await collectRestoreState({
      config: { recentFiles: true, scratchpadPlan: true, backgroundTasks: true },
      evictedPrefix: turns,
      allTurns: turns,
      workspaceDir: ws,
      env: throwingEnv,
      restorationPolicy: { unattendedReadAllowed: true },
    });
    expect(degraded.fileCandidates).toHaveLength(0);
    expect(degraded.backgroundTasksSection).toContain("proc_9");

    // Effective builtin tool permission resolver honors tools.builtin removal and model filtering.
    expect(
      resolveEffectiveBuiltinToolPermission(
        { builtin: [{ name: "exec_command", permission: "rw" }] },
        "read_file",
        true,
      ),
    ).toBeUndefined();
    expect(
      resolveEffectiveBuiltinToolPermission(
        { builtin: [{ name: "read_file", permission: "r", forModel: "text-only" }] },
        "read_file",
        true,
      ),
    ).toBeUndefined();
    expect(
      resolveEffectiveBuiltinToolPermission(
        { builtin: [{ name: "read_file", permission: "r", forModel: "text-only" }] },
        "read_file",
        false,
      ),
    ).toBe("r");
  });

  it("sizes CJK openings with approximateMessagesTokens and protects retainedTail ahead of oversized summary prose", () => {
    const cjk = "中".repeat(3900);
    const total = estimateFirstRequestTotalTokens({
      targetBaseTokens: 0,
      openingMessage: userText(`[context_summary]\n${cjk}\n[/context_summary]`, "harness"),
      retainedTail: [],
      extraPendingInputs: [],
    });
    // CJK characters count ~1 token each in approximateMessagesTokens (must NOT use length/3 ≈ 1304).
    expect(total).toBeGreaterThan(3800);

    const limits = computeHeadroomLimits({ contextWindow: 16_000, effectiveThreshold: 12_000 });
    const retainedTurn: CanonicalTurn = {
      shardFilename: "s_001.jsonl",
      ordinal: 1,
      startsNewReadEpoch: true,
      userInputs: [userText("keep this recent edit")],
      assistant: [assistantText("edited line 42")],
      toolOutputs: [],
    };
    const res = runIterativeHeadroomTrim({
      limits,
      targetBaseTokens: 500,
      assembly: {
        outcome: "summary",
        summaryBody: "S".repeat(32_000), // ~8,000 tokens exceeding softLimit (7,200)
        evictedPrefix: [],
        retainedTail: [retainedTurn],
        restoredState: null,
        workspaceDir: tempDir,
      },
      summarizeRanOnEvicted: true,
      protectRetainedTail: true,
    });
    // Oversized summary prose must trim BEFORE touching the protected retainedTail suffix.
    expect(res.retainedTail).toHaveLength(1);
    expect(res.totalTokens).toBeLessThanOrEqual(limits.hardLimit);
  });

  it("does not count zero-attempt refusal handoffs as summarize failures in circuit breaker replay", () => {
    const shard: AmspRecord[] = [
      makeMeta("sess_refusal_cb", tempDir),
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 1 }),
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        errorCode: "rejected",
      }),
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 1 }),
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        errorCode: "rejected",
      }),
      compactionBegin({ reason: "context", mode: "summarize", context: 1000, turns: 1 }),
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        errorCode: "rejected",
      }),
    ];
    const folded = foldCircuitBreakerEvents([shard]);
    expect(folded.consecutiveSummarizeFailures).toBe(0);
    expect(folded.consecutiveFatalRotations).toBe(0);
  });

  it("aligns cold preview with resumeTrace after a model-switch handoff and honors queued manual triggers", async () => {
    const policy = resolveCompactionPolicy({ contextWindow: 128_000 });
    const switchedRecords: AmspRecord[] = [
      makeMeta("sess_switch_preview", tempDir),
      requestBegin(),
      userText("hello"),
      assistantText("hi"),
      usageRec(1000, 1000),
      requestEnd("completed"),
      sessionUpdate({ provider: "anthropic", model_id: "claude-sonnet-4-6" }),
    ];
    const resumed = resumeTrace(switchedRecords);
    expect(resumed.contextClosed).toBe(true);
    expect(resumed.sessionTurns).toBe(0);
    expect((resumed.pendingSummary?.payload as TextPayload | undefined)?.sender).toBe("harness");

    const previewClosed = await evaluateCompactionPreview({
      sessionId: "sess_switch_preview",
      sessionStatus: "idle",
      approvalMode: "allow-all",
      traceRecords: switchedRecords,
      workspaceDir: tempDir,
      activeModel: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
      policy,
    });
    expect(previewClosed.session.completedTurns).toBe(0);
    expect(previewClosed.manual_compact_plan.available).toBe(false);
    expect(previewClosed.manual_compact_plan.refusalReason).toBe("already_compacted");

    // Queued manual compaction on an open shard reports willFire: true with triggerReason: "manual".
    const openRecords = switchedRecords.slice(0, -1);
    const previewQueued = await evaluateCompactionPreview({
      sessionId: "sess_switch_preview",
      sessionStatus: "running",
      approvalMode: "allow-all",
      traceRecords: openRecords,
      workspaceDir: tempDir,
      activeModel: { provider: "openai", model_id: "gpt-5" },
      policy,
      liveCheckpoint: {
        taskRunning: true,
        hasQueuedCompact: true,
        hasSteering: false,
        hasPendingNotices: false,
      },
    });
    expect(previewQueued.automatic_checkpoint.auto_outcome.willFire).toBe(true);
    expect(previewQueued.automatic_checkpoint.auto_outcome.triggerReason).toBe("manual");
  });

  it("sanitizes YAML syntax warnings without leaking source lines or secrets", () => {
    const err = Object.assign(new Error("Bad indent near api_key: sk-secret-12345"), {
      linePos: [{ line: 12, col: 4 }],
    });
    const msg = formatSafeConfigSyntaxWarning("system_config.yaml", err);
    expect(msg).toBe("Failed to parse system_config.yaml: syntax error at line 12, column 4.");
    expect(msg).not.toContain("sk-secret-12345");
  });

  it("rejects unrecognized forModel values in resolveEffectiveBuiltinToolPermission and preserves retained tail against dense CJK summaries", () => {
    // H1: unrecognized `forModel` must fail closed just like `selectBuiltinToolsForModel`.
    expect(
      resolveEffectiveBuiltinToolPermission(
        { builtin: [{ name: "read_file", permission: "r", forModel: "bogus" }] },
        "read_file",
        true,
      ),
    ).toBeUndefined();

    // H5: 3,900-char Chinese summary under a 2,000-token threshold trims prose instead of evicting
    // the protected retained tail turn.
    const limits = computeHeadroomLimits({ contextWindow: 8_192, effectiveThreshold: 2_000 });
    const retainedTurn: CanonicalTurn = {
      shardFilename: "s_001.jsonl",
      ordinal: 1,
      startsNewReadEpoch: true,
      userInputs: [userText("keep this newest turn intact")],
      assistant: [assistantText("newest turn answer")],
      toolOutputs: [],
    };
    const trimmed = runIterativeHeadroomTrim({
      limits,
      targetBaseTokens: 100,
      assembly: {
        outcome: "summary",
        summaryBody: "中".repeat(3900),
        evictedPrefix: [],
        retainedTail: [retainedTurn],
        restoredState: null,
        workspaceDir: tempDir,
      },
      summarizeRanOnEvicted: true,
      protectRetainedTail: true,
    });
    expect(trimmed.retainedTail).toHaveLength(1);
    expect(trimmed.totalTokens).toBeLessThanOrEqual(limits.hardLimit);
  });

  it("labels deferred hook accurately, rejects focused discard in preview, and preserves retained turns on 0-turn model-switch replay", async () => {
    const discardPolicy = resolveCompactionPolicy({
      agent: { mode: "discard" },
      contextWindow: 128_000,
    });
    const baseRecords: AmspRecord[] = [
      makeMeta("sess_m6_check", tempDir),
      requestBegin(),
      userText("turn one"),
      assistantText("reply one"),
      usageRec(1000, 1000),
      requestEnd("completed"),
    ];
    // M6: deferred hook must NOT be labeled "manual", and focused discard must report available: false.
    const preview = await evaluateCompactionPreview({
      sessionId: "sess_m6_check",
      sessionStatus: "idle",
      approvalMode: "allow-all",
      traceRecords: baseRecords,
      workspaceDir: tempDir,
      activeModel: { provider: "openai", model_id: "gpt-5" },
      policy: discardPolicy,
      focus: "keep only tests",
      liveCheckpoint: {
        taskRunning: false,
        hasQueuedCompact: true,
        queuedCompactReason: "hook",
        hasSteering: false,
        hasPendingNotices: false,
      },
    });
    expect(preview.automatic_checkpoint.auto_outcome.willFire).toBe(true);
    expect(preview.automatic_checkpoint.auto_outcome.triggerReason).toBe("hook");
    expect(preview.manual_compact_plan.available).toBe(false);
    expect(preview.manual_compact_plan.refusalReason).toBe("focus_unsupported_in_discard");

    // Additional B: switching on a 0-new-turn shard with retained turns preserves retained turns on replay.
    const carriedShard: AmspRecord[] = [
      makeMeta("sess_second_switch", tempDir),
      userText("[context_summary]\nPrior summary\n[/context_summary]", "harness"),
      userText("retained question"),
      assistantText("retained answer"),
      sessionUpdate({ provider: "anthropic", model_id: "claude-sonnet-4-6" }),
    ];
    const resumedSecond = resumeTrace(carriedShard);
    expect(resumedSecond.contextClosed).toBe(true);
    expect(resumedSecond.retainedTurns).toHaveLength(1);
    expect(resumedSecond.history.length).toBeGreaterThan(0);
  });
});

/** The engine's settings for a policy, as the Agent hands them over. */
function settingsFor(
  project: Record<string, unknown>,
  contextWindow = 128_000,
): CompactionSettings {
  const policy = resolveCompactionPolicy({
    project: { restore_state: false, ...project },
    contextWindow,
  });
  return {
    maxContextLength: policy.maxContextLength,
    maxSessionTurns: policy.maxSessionTurns,
    mode: policy.mode,
    prompt: policy.prompt,
    maxRounds: 2,
    reminder: policy.reminder,
    handoffNote: policy.handoffNote,
    policy,
  };
}

const eventOf = (records: AmspRecord[], type: string): Record<string, unknown> | undefined =>
  records.findLast((r) => r.type === "event_msg" && (r.payload as { type: string }).type === type)
    ?.payload as Record<string, unknown> | undefined;

/** How often `word` stands in user messages; notes that quote the conversation are left out. */
const timesSaid = (records: readonly AmspRecord[], word: string): number =>
  records
    .map((r) => r.payload as Partial<TextPayload>)
    .filter(
      (p) => p.type === "text" && p.role === "user" && !p.text!.startsWith("[context_summary]"),
    )
    .reduce((n, p) => n + p.text!.split(word).length - 1, 0);

const FATAL_AUTH: LLMOutcome = { status: "fatal", errorCode: "auth", errorMessage: "401" };
const TOO_LONG: LLMOutcome = {
  status: "fatal",
  errorCode: "rejected",
  errorMessage: "prompt is too long: maximum context length",
};
const ASK = "UNANSWERED: never touch billing.ts";

describe("input nobody answered survives every compaction and restart, once", () => {
  let engine: ContextEngine;
  let trace: Writer;
  let next: StatefulScriptedLLM;

  async function start(
    first: ScriptedTurn[],
    policy: Record<string, unknown>,
    extra: Partial<ConstructorParameters<typeof ContextEngine>[0]> = {},
    output = "ok",
  ): Promise<StatefulScriptedLLM> {
    const llm = new StatefulScriptedLLM(first);
    const meta = makeMeta("s1", tempDir);
    trace = new Writer({ tracesDir: join(tempDir, "traces"), sessionId: "s1" });
    await trace.write(meta);
    next = new StatefulScriptedLLM([
      { messages: [], outcome: FATAL_AUTH },
      { messages: [assistantText("done")], requestTotal: 1500 },
    ]);
    engine = new ContextEngine({
      llm,
      environment: makeEnv(tempDir, { exec_command: async () => output }),
      trace,
      sessionMeta: meta,
      compaction: settingsFor(policy),
      openNextContext: () => ({ llm: next, sessionMeta: meta }),
      ...extra,
    });
    return llm;
  }

  const run = (text?: string) =>
    drain(engine.run(text === undefined ? [] : [userText(text)], { approve: allowAll }));

  const afterRestart = async (): Promise<AmspRecord[]> => {
    const resumed = resumeTrace(await readTrace(trace.currentPath()));
    return [...resumed.history, ...resumed.carryOver];
  };

  /** From the compaction on: a restart, the next context's failed request, a restart, its answer, a restart. */
  async function expectAskedOnce(): Promise<void> {
    expect(timesSaid(await afterRestart(), ASK)).toBe(1);
    await run("go on");
    const asked = [...(next.seededHistories.at(-1) ?? []), ...next.calls[0]!];
    expect(timesSaid(asked, ASK)).toBe(1);
    expect(timesSaid(await afterRestart(), ASK)).toBe(1);
    await run();
    expect(timesSaid(next.getHistory().slice(-20), ASK)).toBeGreaterThanOrEqual(1);
    expect(timesSaid(await afterRestart(), ASK)).toBe(1);
  }

  it("a failed request's words, then a turn, then a compaction that skips the summary", async () => {
    await start(
      [
        { messages: [], outcome: FATAL_AUTH },
        {
          messages: [toolCall({ toolCallId: "t1", name: "exec_command", arguments: "{}" })],
          requestTotal: 2000,
        },
        { messages: [assistantText("read it")], requestTotal: 8000 },
      ],
      { max_context_length: 7500, prune_tool_outputs: { protect_recent_tokens: 0 } },
      {},
      "L".repeat(24_000),
    );
    await run(ASK);
    const second = await run("carry on");
    expect(eventOf(second, "compaction_end")).toMatchObject({ status: "completed" });
    expect(eventOf(second, "compaction_end")).not.toHaveProperty("attempt");
    await expectAskedOnce();
  });

  it("a failed request's words, then a turn that retain_tokens keeps", async () => {
    await start(
      [
        { messages: [assistantText("one")], requestTotal: 100 },
        { messages: [], outcome: FATAL_AUTH },
        { messages: [assistantText("two")], requestTotal: 8000 },
        { messages: [assistantText("[summary]sum[/summary]")] },
      ],
      { max_context_length: 7500, retain_tokens: 200 },
    );
    await run("hello ".repeat(200));
    await run(ASK);
    await run("carry on");
    await expectAskedOnce();
  });

  it("a failed request's words, then a turn that summarize_model summarizes", async () => {
    const aux = new StatefulScriptedLLM([{ messages: [assistantText("[summary]s[/summary]")] }]);
    await start(
      [
        { messages: [], outcome: FATAL_AUTH },
        { messages: [assistantText("ok")], requestTotal: 8000 },
      ],
      { max_context_length: 7500, summarize_model: { provider: "a", model_id: "b" } },
      {
        createIsolatedCompactionClient: async () => ({ llm: aux, provider: "a", modelId: "b" }),
      },
    );
    await run(ASK);
    await run("carry on");
    expect(timesSaid([...aux.seededHistories[0]!, ...aux.calls[0]!], ASK)).toBe(1);
  });

  it("a summarize_model that is not configured is named on the end, and the running model asked", async () => {
    await start(
      [
        { messages: [assistantText("one")], requestTotal: 8000 },
        { messages: [assistantText("[summary]sum[/summary]")] },
      ],
      { max_context_length: 7500, summarize_model: { provider: "a", model_id: "b" } },
      { createIsolatedCompactionClient: async () => null },
    );
    const end = eventOf(await run("q1"), "compaction_end");
    const failure = { provider: "a", model_id: "b", error_message: expect.any(String) };
    expect(end).toMatchObject({ status: "completed", summarize_model_failure: failure });
    expect(end).not.toHaveProperty("error_code");
    const file = await readTrace(trace.currentPath());
    expect(eventOf(file, "compaction_end")).toMatchObject({ summarize_model_failure: failure });
  });

  it.each([
    ["ends in the hand-off note", {}, [{ messages: [], outcome: FATAL_AUTH }]],
    ["discards", { mode: "discard" }, []],
    [
      "keeps the turns before them",
      { retain_tokens: 500 },
      [{ messages: [assistantText("[summary]sum[/summary]")] }],
    ],
  ])("/compact that %s", async (_name, policy, compaction) => {
    const llm = await start(
      [
        { messages: [assistantText("one")], requestTotal: 100 },
        { messages: [assistantText("two")], requestTotal: 200 },
        { messages: [], outcome: FATAL_AUTH },
        ...compaction,
      ],
      policy,
    );
    await run("hello ".repeat(400));
    await run("q2");
    await run(ASK);
    const events = await drain(engine.compact({ approve: allowAll }));
    expect(eventOf(events, "compaction_end")).toMatchObject({ status: "completed" });
    expect(llm.calls).toHaveLength(3 + compaction.length);
    await expectAskedOnce();
  });

  it.each([true, false])(
    "/compact whose summary request is too long: the retry sends the model its own thinking, unless it is bound to what stood before it",
    async (bound) => {
      const retry = new StatefulScriptedLLM([
        { messages: [assistantText("[summary]s[/summary]")] },
      ]);
      const llm = Object.assign(retry, { thinkingBoundToPrefix: bound });
      const signed = { signature: "bound to the conversation it was written in" };
      const turn = (id: string): ScriptedTurn => ({
        messages: [
          thinkingMessage("hm", signed),
          toolCall({ toolCallId: id, name: "exec_command", arguments: "{}", fidelity: signed }),
        ],
        requestTotal: 3000,
      });
      await start(
        [
          turn("t1"),
          turn("t2"),
          { messages: [assistantText("done")], requestTotal: 4000 },
          { messages: [], outcome: TOO_LONG },
        ],
        {},
        {
          createIsolatedCompactionClient: async () => ({
            llm,
            provider: "test",
            modelId: "m1",
          }),
        },
      );
      await run("q1");
      await drain(engine.compact({ approve: allowAll }));
      const sent = JSON.stringify(retry.seededHistories[0]);
      expect(sent).toContain("tool_call_output");
      expect(sent.includes('"type":"thinking"')).toBe(!bound);
    },
  );

  it("/compact whose summary request is too long: the retry is sent them too", async () => {
    const retry = new StatefulScriptedLLM([{ messages: [assistantText("[summary]s[/summary]")] }]);
    await start(
      [
        { messages: [assistantText("one")], requestTotal: 3000 },
        { messages: [assistantText("two")], requestTotal: 4000 },
        { messages: [], outcome: TOO_LONG },
      ],
      {},
      {
        createIsolatedCompactionClient: async () => ({
          llm: retry,
          provider: "test",
          modelId: "m1",
        }),
      },
    );
    await run("q1");
    await run("q2");
    const stopped = new AbortController();
    stopped.abort();
    await drain(engine.run([userText(ASK)], { signal: stopped.signal }));
    await drain(engine.compact({ approve: allowAll }));
    expect(timesSaid([...retry.seededHistories[0]!, ...retry.calls[0]!], ASK)).toBe(1);
  });

  it("/compact that is stopped: the context is owed them still, after a restart too", async () => {
    const stop = new AbortController();
    const llm = await start([{ messages: [assistantText("one")], requestTotal: 3000 }], {});
    await run("q1");
    const aborted = new AbortController();
    aborted.abort();
    await drain(engine.run([userText(ASK)], { signal: aborted.signal }));
    llm.streamGenerate = async function* () {
      stop.abort();
      return { status: "aborted" };
    };
    await drain(engine.compact({ approve: allowAll, signal: stop.signal }));
    expect(timesSaid(await afterRestart(), ASK)).toBe(1);
  });

  it("a refused request handed off, and a switch away from an unreachable model", async () => {
    await start(
      [
        { messages: [assistantText("one")], requestTotal: 3000 },
        { messages: [], outcome: FATAL_AUTH },
        { messages: [], outcome: TOO_LONG },
      ],
      {},
    );
    await run("q1");
    await run(ASK);
    await run("carry on");
    expect(timesSaid(next.calls[0]!, ASK)).toBe(1);
    expect(timesSaid(await afterRestart(), ASK)).toBe(1);

    await start(
      [
        { messages: [assistantText("one")], requestTotal: 3000 },
        { messages: [], outcome: FATAL_AUTH },
      ],
      {},
    );
    await run("q1");
    await run(ASK);
    const note = userText("[context_summary]\nread the Trace file\n[/context_summary]", "harness");
    await drain(engine.handOverContext(note));
    expect(engine.opensWith(note)).toBe(true);
    await run("go on");
    expect(timesSaid(next.calls[0]!, ASK)).toBe(1);
    expect(timesSaid(await afterRestart(), ASK)).toBe(1);
  });
});

describe("what may compact a context by itself", () => {
  const WINDOW = 20_000;

  function engineWith(
    llm: StatefulScriptedLLM,
    next: StatefulScriptedLLM[],
    policy: Record<string, unknown>,
    tools: Parameters<typeof makeEnv>[1] = {},
  ): ContextEngine {
    return new ContextEngine({
      llm,
      environment: makeEnv(tempDir, tools),
      sessionMeta: makeMeta("s1", tempDir, { model_context_window: WINDOW }),
      compaction: settingsFor(policy, WINDOW),
      openNextContext: () => ({ llm: next.shift()! }),
    });
  }
  const say = (engine: ContextEngine, text: string) =>
    drain(engine.run([userText(text)], { approve: allowAll }));

  it("an estimate never refuses an input: it is sent, and the provider's answer counts", async () => {
    const llm = new StatefulScriptedLLM([{ messages: [assistantText("read")], requestTotal: 900 }]);
    const events = await say(engineWith(llm, [], {}), "文".repeat(WINDOW * 2));
    expect(llm.calls).toHaveLength(1);
    expect(eventOf(events, "request_end")).toMatchObject({ status: "completed" });
  });

  it("an input too large behind the history compacts once, and is sent even if it looks too large then", async () => {
    const llm = new StatefulScriptedLLM([
      { messages: [assistantText("one")], requestTotal: 3000 },
      { messages: [assistantText("[summary]sum[/summary]")] },
    ]);
    const next = new StatefulScriptedLLM([
      { messages: [assistantText("read")], requestTotal: 900 },
    ]);
    const engine = engineWith(llm, [next], {});
    await say(engine, "q1");
    const text = "文".repeat(WINDOW * 2);
    const events = await say(engine, text);
    expect(next.calls.map((call) => timesSaid(call, text))).toEqual([1]);
    expect(eventOf(events, "request_end")).toMatchObject({ status: "completed" });
  });

  it("the history counts as the provider counted it, not as its characters", async () => {
    const llm = new StatefulScriptedLLM([
      { messages: [assistantText("文".repeat(WINDOW * 2))], requestTotal: 5000 },
      { messages: [assistantText("two")], requestTotal: 5100 },
    ]);
    const engine = engineWith(llm, [], {});
    await say(engine, "q1");
    expect(eventOf(await say(engine, "q2"), "compaction_begin")).toBeUndefined();
    expect(llm.calls).toHaveLength(2);
  });

  it("max_context_length -1: no size compacts, /compact still does", async () => {
    const llm = new StatefulScriptedLLM([
      { messages: [assistantText("one")], requestTotal: WINDOW - 100 },
      { messages: [assistantText("two")], requestTotal: WINDOW },
      { messages: [assistantText("[summary]sum[/summary]")] },
    ]);
    const next = new StatefulScriptedLLM([]);
    const engine = engineWith(llm, [next], { max_context_length: -1 });
    await say(engine, "q1");
    const events = await say(engine, "x".repeat(WINDOW * 8));
    expect(eventOf(events, "compaction_begin")).toBeUndefined();
    expect(llm.calls).toHaveLength(2);
    const manual = await drain(engine.compact({ approve: allowAll }));
    expect(eventOf(manual, "compaction_end")).toMatchObject({ status: "completed" });
  });

  it("contexts that open without a summary name the running tasks once, and no failed summary", async () => {
    const turnsOf = (k: number) =>
      new StatefulScriptedLLM([
        {
          messages: [toolCall({ toolCallId: `t${k}`, name: "exec_command", arguments: "{}" })],
          requestTotal: 2000,
        },
        {
          messages: [toolCall({ toolCallId: `u${k}`, name: "exec_command", arguments: "{}" })],
          requestTotal: 18_000,
        },
      ]);
    const last = new StatefulScriptedLLM([
      { messages: [assistantText("done")], requestTotal: 900 },
    ]);
    const contexts = [...[0, 1, 2, 3].map(turnsOf), last];
    const policy = {
      max_context_length: 15_000,
      prune_tool_outputs: { protect_recent_tokens: 0 },
      restore_state: { background_tasks: true },
      handoff_note: "Summary failed: {{ERROR}}",
    };
    const engine = engineWith(contexts[0]!, contexts.slice(1), policy, {
      exec_command: async () => "L".repeat(24_000),
    });
    await drain(engine.run([userText("go")], { approve: allowAll }));
    const opening = [...(last.seededHistories.at(-1) ?? []), ...last.calls[0]!]
      .map((r) => (r.payload as Partial<TextPayload>).text ?? "")
      .find((t) => t.startsWith("[context_summary]"))!;
    expect(opening.split("## Running background tasks")).toHaveLength(2);
    expect(opening).toContain("pruned to reclaim context budget without calling");
    expect(opening).not.toMatch(/Summary failed|could be written|LLM summarization/);
  });
});
