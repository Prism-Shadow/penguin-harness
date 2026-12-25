/**
 * The harness's half of the prompt cache: every request is assembled as an extension of the last.
 *
 * A provider serves a cached prefix only when the request repeats the previous one byte for byte
 * from the front — tools, then the system prompt, then the messages. Everything the harness does
 * between two requests — running a turn, delivering a steering message, moving the thinking
 * level, compacting, reconnecting, resuming from a Trace — therefore has to leave the request an
 * extension of the one before it. Each case here drives a real `ContextEngine` over a real
 * `GenerativeModel` whose provider stream is scripted, and diagnoses each consecutive pair of
 * requests on the wire shape the client would have sent.
 *
 * Restoring the same thinking and tool calls with UI timing must preserve both the provider
 * messages and the output budget on the first request.
 *
 * These are assertions about bytes. Whether a prefix that could hit actually did — cache
 * lifetime, breakpoint lookback, minimum cacheable size — is `prompt-cache-lifecycle.test.ts`,
 * which puts the same kind of recording through the simulator.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  imageUrlMessage,
  sessionMeta,
  thinkingMessage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import type { ApproveFn } from "../src/interfaces/index.js";
import { ContextEngine } from "../src/engine/context-engine.js";
import { Writer, readTrace, resumeTrace } from "../src/trace/index.js";
import {
  COMPACTION_PROMPT,
  META,
  NON_PREFIX_CONFIG_KEYS,
  SESSION_ID,
  allowAll,
  blockTypes,
  collect,
  compactionSettings,
  diagnoseCacheMiss,
  diagnoseSeries,
  fakeEnvironment,
  formatDiagnostics,
  modelConfig,
  recordingModel,
  toolTurn,
  wireHistoryOf,
  wireMessage,
} from "./helpers/prompt-cache/index.js";
import type {
  CacheMissReason,
  RecordedRequest,
  ScriptedReply,
} from "./helpers/prompt-cache/index.js";

// ---------------------------------------------------------------------------
// Fixtures of this suite's own
// ---------------------------------------------------------------------------

const metaMessage = sessionMeta(META);

/** What a model switch opens the next context with when it cannot summarize (opaque to the engine). */
const HANDOFF = userText("[model_switch_from]\nread the trace file\n[/model_switch_from]");

/** Everything in a request's config that takes part in the cached prefix. */
function configFingerprint(request: RecordedRequest): string {
  const copy: Record<string, unknown> = { ...request.wireConfig };
  for (const key of NON_PREFIX_CONFIG_KEYS) delete copy[key];
  return JSON.stringify(copy);
}

const effortOf = (request: RecordedRequest): string | undefined =>
  (request.wireConfig.output_config as { effort?: string } | undefined)?.effort;

/** Drains a generator and gives back what it returned. */
async function finish<R>(gen: AsyncGenerator<unknown, R>): Promise<R> {
  for (;;) {
    const res = await gen.next();
    if (res.done) return res.value;
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("prompt-cache invariants of request assembly", () => {
  let traces: string;

  beforeEach(async () => {
    traces = await mkdtemp(join(tmpdir(), "penguin-prompt-cache-"));
  });

  afterEach(async () => {
    await rm(traces, { recursive: true, force: true });
  });

  it("restores identical provider input and output budget with or without work timestamps", async () => {
    const timestamp = "2026-11-24T17:42:30.123Z";
    const args = JSON.stringify({ started_at: "keep this argument" });
    const work = [
      ...Array.from({ length: 200 }, () => thinkingMessage("reasoning")),
      toolCall({ name: "read_file", arguments: args, toolCallId: "read" }),
    ];
    async function resume(timed: boolean) {
      const history = [
        userText("Read the file"),
        ...work.map((record) => ({
          ...record,
          payload: { ...record.payload, ...(timed ? { started_at: timestamp } : {}) },
        })),
        toolCallOutput({ toolCallId: "read", output: "the contents", status: "completed" }),
      ];
      const original = structuredClone(history);
      const { model, requests } = recordingModel(
        {
          modelId: "claude-sonnet-4-6",
          apiKey: "test",
          tools: [],
          contextWindow: 16_000,
          maxTokens: 16_000,
        },
        [{ text: "Done" }],
      );
      model.setHistory(history);
      await collect(model.streamGenerate({ newMessages: [userText("continue")] }));
      expect(history).toEqual(original);
      return requests[0]!;
    }
    const plain = await resume(false);
    const timed = await resume(true);
    expect(JSON.stringify(timed.wire)).toContain("keep this argument");
    expect(timed.wire).toEqual(plain.wire);
    expect(timed.wireConfig.max_tokens).toBe(plain.wireConfig.max_tokens);
  });

  it("sends a stable cache routing key across tool results, retry and resume", async () => {
    const config = () =>
      modelConfig({
        modelId: "gpt-6.2-sol",
        clientType: "openai-responses",
        apiKey: "test",
        sessionId: SESSION_ID,
      });
    const first = recordingModel(config(), [
      toolTurn(),
      { text: "Working", outcome: "retryable-after-text" },
      { text: "Done" },
      { text: "Next" },
    ]);
    const engine = new ContextEngine({ llm: first.model, environment: fakeEnvironment });
    await collect(engine.run([userText("read this")], { approve: allowAll }));
    await collect(engine.run([userText("again")], { approve: allowAll }));
    const resumed = recordingModel(config(), [{ text: "Resumed" }]);
    resumed.model.setHistory([userText("again")]);
    const next = new ContextEngine({ llm: resumed.model, environment: fakeEnvironment });
    await collect(next.run([userText("continue")], { approve: allowAll }));
    const sent = [...first.requests, ...resumed.requests];
    expect(sent).toHaveLength(5);
    for (const request of sent) {
      expect(request.config.session_id).toBe(SESSION_ID);
      expect(request.wireConfig.prompt_cache_key).toBe(SESSION_ID);
      expect(request.config).not.toHaveProperty("trace_id");
      expect(JSON.stringify(request.wire)).not.toContain(SESSION_ID);
    }
    const different = recordingModel({ ...config(), sessionId: "another-session" }, [
      { text: "Hello" },
    ]);
    await collect(different.model.streamGenerate({ newMessages: [userText("hello")] }));
    expect(different.requests[0]?.wireConfig.prompt_cache_key).toBe("another-session");
    const oneShot = recordingModel({ ...config(), sessionId: undefined }, [{ text: "Title" }]);
    await collect(oneShot.model.streamGenerate({ newMessages: [userText("title")] }));
    expect(oneShot.requests[0]?.wireConfig).not.toHaveProperty("prompt_cache_key");
  });

  it("every request of a session extends the previous one on the wire", async () => {
    const { model, requests } = recordingModel(modelConfig(), [
      toolTurn(),
      { text: "The entry point re-exports the public API." },
      { text: "Nothing else changed since." },
    ]);
    const engine = new ContextEngine({ llm: model, environment: fakeEnvironment });

    await collect(engine.run([userText("what does the entry point do?")], { approve: allowAll }));
    await collect(engine.run([userText("anything else worth knowing?")], { approve: allowAll }));

    expect(requests).toHaveLength(3);
    const reasons = diagnoseSeries(requests);
    expect(reasons, formatDiagnostics(requests, reasons)).toEqual([
      { type: "none" },
      { type: "none" },
    ]);
    // The prefix grows, it never rewrites: each request carries the previous one plus a turn.
    expect(requests.map((r) => r.wire.length)).toEqual([1, 3, 5]);
    // Tools, system prompt and every other prompt-affecting parameter are one fixed prefix.
    expect(new Set(requests.map(configFingerprint)).size).toBe(1);
  });

  it("steering delivered mid-task rides the same user turn as the tool result", async () => {
    let engine: ContextEngine | null = null;
    const { model, requests } = recordingModel(modelConfig(), [
      toolTurn(),
      { text: "Read both, here is the summary." },
    ]);
    // Steering from the approval callback lands deterministically: the tool_call has streamed,
    // the tool has not run yet, so the steer is queued before the next request is assembled.
    const approve: ApproveFn = async () => {
      expect(engine!.steer([userText("also check the tests directory")])).toBe(true);
      return "allow";
    };
    engine = new ContextEngine({ llm: model, environment: fakeEnvironment });

    await collect(engine.run([userText("read the entry point")], { approve }));

    expect(requests).toHaveLength(2);
    const reasons = diagnoseSeries(requests);
    expect(reasons, formatDiagnostics(requests, reasons)).toEqual([{ type: "none" }]);
    // One appended user turn holding the tool result and the steering text, not two.
    const appended = wireMessage(requests[1]!, -1);
    expect(appended.role).toBe("user");
    expect(blockTypes(appended)).toEqual(["tool_result", "text"]);
    expect(appended.content[1]!.text).toContain("[user_steering]");
  });

  it("moving the thinking level invalidates the prompt cache once and then holds", async () => {
    const first = recordingModel(modelConfig(), [
      { text: "First answer.", promptTokens: 20 },
      // Over the compaction threshold at the task's wrap-up round.
      { text: "Second answer.", promptTokens: 150 },
      { text: "[summary]the distilled summary[/summary]", promptTokens: 160 },
    ]);
    const second = recordingModel(modelConfig(), [{ text: "Third answer.", promptTokens: 20 }]);
    const engine = new ContextEngine({
      llm: first.model,
      environment: fakeEnvironment,
      compaction: compactionSettings(),
      openNextContext: () => ({ llm: second.model }),
    });

    await collect(engine.run([userText("task one")], { approve: allowAll }));
    engine.setThinkingLevel("high");
    await collect(engine.run([userText("task two")], { approve: allowAll }));
    await collect(engine.run([userText("task three")], { approve: allowAll }));

    expect(first.requests).toHaveLength(3);
    expect(second.requests).toHaveLength(1);
    const reasons = diagnoseSeries(first.requests);
    const report = formatDiagnostics(first.requests, reasons);
    // Exactly one invalidation, at the first request after the move, and nothing after it.
    expect(
      reasons.map((reason) => reason.type),
      report,
    ).toEqual(["parameters_changed", "none"]);
    const moved = reasons[0] as Extract<CacheMissReason, { type: "parameters_changed" }>;
    const offLevel = moved.keys.filter((key) => key !== "thinking" && key !== "output_config");
    expect(offLevel, report).toEqual([]);
    // The compaction request runs on the moved level too, not the level the context opened at.
    expect(configFingerprint(first.requests[2]!)).toBe(configFingerprint(first.requests[1]!));
    // The pin is a per-request parameter, so the context compaction opens carries it as well.
    const efforts = [...first.requests, ...second.requests].map(effortOf);
    expect(efforts, report).toEqual([undefined, "high", "high", "high"]);
  });

  // A dropped attempt is never committed to history, and the reconnect ladder re-sends the
  // turn with a `[turn_retried]` user text carrying what the attempt already produced, so the
  // model continues from it instead of re-running tools. Seen from the provider, every message
  // before that turn's input is byte-identical — tools, system prompt and the whole history
  // still hit — and only the retried turn's own input is read afresh, which is the same tail a
  // normal turn re-reads anyway (a cache entry is written at each request's end; the next
  // request's new blocks are never cached yet). The invariant is therefore not "identical
  // resend" but "the divergence never moves earlier than the retried turn's input".
  it("a reconnect changes nothing before the retried turn's input, and that input only grows", async () => {
    const { model, requests } = recordingModel(modelConfig(), [
      { text: "Starting on it", outcome: "retryable-after-text" },
      { text: "Recovered and finished." },
    ]);
    const engine = new ContextEngine({
      llm: model,
      environment: fakeEnvironment,
      reconnectBackoffMs: 1,
    });

    await collect(engine.run([userText("answer the question")], { approve: allowAll }));

    expect(requests).toHaveLength(2);
    const [first, retry] = requests as [RecordedRequest, RecordedRequest];
    const reason = diagnoseCacheMiss(first, retry);
    const report = formatDiagnostics(requests, [reason]);
    expect(reason.type, report).toBe("messages_changed");
    if (reason.type !== "messages_changed") return;
    // The divergence is the retried turn's input itself — the last message of the first
    // request — never anything before it.
    expect(reason.index, report).toBe(first.wire.length - 1);
    expect(retry.wire.slice(0, reason.index)).toEqual(first.wire.slice(0, reason.index));
    // And that input only grows: the original user text still leads it, the retry note follows.
    const before = first.wire[reason.index] as { content: unknown[] };
    const after = retry.wire[reason.index] as { content: unknown[] };
    expect(after.content.length).toBeGreaterThan(before.content.length);
    expect(after.content.slice(0, before.content.length)).toEqual(before.content);
  });

  it("a resumed session replays the live history byte for byte", async () => {
    const script: ScriptedReply[] = [
      toolTurn({
        thinking: { text: "Read the README first.", signature: "sig-resume-1" },
        toolCalls: [{ id: "call_1", name: "read_file", args: { path: "README.md" } }],
      }),
      { text: "The README explains the layout." },
    ];
    const live = recordingModel(modelConfig(), script);
    const trace = new Writer({ tracesDir: traces, sessionId: SESSION_ID });
    const engine = new ContextEngine({
      llm: live.model,
      environment: fakeEnvironment,
      trace,
      sessionMeta: metaMessage,
    });
    await collect(engine.run([userText("read the README")], { approve: allowAll }));

    const resumed = resumeTrace(await readTrace(trace.currentPath()));
    const next = recordingModel(modelConfig(), [{ text: "Here are the packages." }]);
    next.model.setHistory(resumed.history);
    const resumedEngine = new ContextEngine({ llm: next.model, environment: fakeEnvironment });
    await collect(resumedEngine.run([userText("now list the packages")], { approve: allowAll }));

    const liveHistory = await wireHistoryOf(live.model);
    expect(liveHistory).toHaveLength(4);
    const first = next.requests[0]!;
    expect(first.wire).toHaveLength(liveHistory.length + 1);
    expect(first.wire.slice(0, liveHistory.length)).toEqual(liveHistory);
    // Stated as the diagnosis: the replayed history is a cache-clean prefix of the first
    // request the resumed session sends, under the same tools, system prompt and parameters.
    const replayed: RecordedRequest = {
      index: -1,
      messages: [],
      config: live.requests[1]!.config,
      wire: liveHistory,
      wireConfig: live.requests[1]!.wireConfig,
    };
    expect(diagnoseCacheMiss(replayed, first)).toEqual({ type: "none" });
    // The blocks a replay is most likely to lose: the thinking signature and the tool pairing.
    const assistant = wireMessage(first, 1);
    expect(blockTypes(assistant)).toEqual(["thinking", "tool_use"]);
    expect(assistant.content[0]!.signature).toBe("sig-resume-1");
    expect(blockTypes(wireMessage(first, 2))).toEqual(["tool_result"]);
  });

  it("an image recorded by reference goes out as the same bytes on the turn that sends it, every later turn and after a resume", async () => {
    // The Session records an input image as `penguin-file:<name>`; GenerativeModel encodes
    // the file when it assembles the request. A provider caches a prefix only while it repeats
    // byte for byte, so the turn that sends the picture, the turns after it and a resumed
    // Session's rebuilt history must all carry identical bytes.
    const scratchpad = join(traces, "scratchpad");
    await mkdir(scratchpad);
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await writeFile(join(scratchpad, "upload-0a1b2c3d.png"), png);
    const input = [
      userText(`what is this?\n\n[attached image: ${join(scratchpad, "upload-0a1b2c3d.png")}]`),
      imageUrlMessage("penguin-file:upload-0a1b2c3d.png"),
    ];
    const live = recordingModel(modelConfig({ scratchpadDir: scratchpad }), [
      { text: "A single pixel." },
      { text: "Still a single pixel." },
    ]);
    const trace = new Writer({ tracesDir: traces, sessionId: SESSION_ID });
    const engine = new ContextEngine({
      llm: live.model,
      environment: fakeEnvironment,
      trace,
      sessionMeta: metaMessage,
    });
    await collect(engine.run(input, { approve: allowAll }));
    await collect(engine.run([userText("and now?")], { approve: allowAll }));

    const reasons = diagnoseSeries(live.requests);
    expect(reasons, formatDiagnostics(live.requests, reasons)).toEqual([{ type: "none" }]);
    const imageBlock = (request: RecordedRequest) => {
      const block = wireMessage(request, 0).content.find((b) => b.type === "image");
      if (block === undefined) throw new Error("the first message carries no image");
      return block;
    };
    expect(JSON.stringify(imageBlock(live.requests[0]!))).toContain(png.toString("base64"));
    expect(imageBlock(live.requests[1]!)).toEqual(imageBlock(live.requests[0]!));
    // The Trace carries the reference, never the bytes.
    const recorded = await readFile(trace.currentPath(), "utf8");
    expect(recorded).toContain("penguin-file:upload-0a1b2c3d.png");
    expect(recorded).not.toContain("data:image/");

    // A resumed Session re-encodes from the file and lands on the same bytes.
    const resumed = resumeTrace(await readTrace(trace.currentPath()));
    const next = recordingModel(modelConfig({ scratchpadDir: scratchpad }), [{ text: "Yes." }]);
    next.model.setHistory(resumed.history);
    const resumedEngine = new ContextEngine({ llm: next.model, environment: fakeEnvironment });
    await collect(resumedEngine.run([userText("sure?")], { approve: allowAll }));
    const liveHistory = await wireHistoryOf(live.model);
    const first = next.requests[0]!;
    expect(first.wire.slice(0, liveHistory.length)).toEqual(liveHistory);
    expect(imageBlock(first)).toEqual(imageBlock(live.requests[0]!));
  });

  it("the compaction request extends the turn it follows", async () => {
    const first = recordingModel(modelConfig(), [
      // Mid-task: the tool round's usage is already over the threshold.
      toolTurn({
        toolCalls: [{ id: "call_1", name: "exec_command", args: { cmd: "pnpm -r build" } }],
        promptTokens: 150,
      }),
      { text: "[summary]the distilled summary[/summary]", promptTokens: 160 },
    ]);
    const second = recordingModel(modelConfig(), [{ text: "Carried on from the summary." }]);
    const engine = new ContextEngine({
      llm: first.model,
      environment: fakeEnvironment,
      compaction: compactionSettings(),
      openNextContext: () => ({ llm: second.model }),
    });

    await collect(engine.run([userText("build everything")], { approve: allowAll }));

    expect(first.requests).toHaveLength(2);
    const reasons = diagnoseSeries(first.requests);
    expect(reasons, formatDiagnostics(first.requests, reasons)).toEqual([{ type: "none" }]);
    // One appended user turn: the pending tool outputs, then the compaction prompt.
    const appended = wireMessage(first.requests[1]!, -1);
    expect(appended.role).toBe("user");
    expect(blockTypes(appended)).toEqual(["tool_result", "text"]);
    expect(appended.content[1]!.text).toBe(COMPACTION_PROMPT);
    expect(configFingerprint(first.requests[1]!)).toBe(configFingerprint(first.requests[0]!));
  });

  it("a compaction tool round extends the turn it follows, and the summary request extends the round", async () => {
    const first = recordingModel(modelConfig(), [
      // Over the compaction threshold at the task's wrap-up round.
      { text: "First answer.", promptTokens: 150 },
      // The compaction request answers with a tool round (a hand-off file read back)...
      {
        toolCalls: [
          { id: "call_h1", name: "read_file", args: { path: "/scratch/handoff/plan.md" } },
        ],
        promptTokens: 160,
      },
      // ...and the request the round's outputs make writes the summary.
      { text: "[summary]the distilled summary[/summary]", promptTokens: 170 },
    ]);
    const second = recordingModel(modelConfig(), [{ text: "Carried on from the summary." }]);
    const engine = new ContextEngine({
      llm: first.model,
      environment: fakeEnvironment,
      compaction: compactionSettings({ maxRounds: 3, reminder: "Round done." }),
      compactionToolGate: () => ({ allow: true }),
      openNextContext: () => ({ llm: second.model }),
    });

    await collect(engine.run([userText("task one")], { approve: allowAll }));

    expect(first.requests).toHaveLength(3);
    const reasons = diagnoseSeries(first.requests);
    expect(reasons, formatDiagnostics(first.requests, reasons)).toEqual([
      { type: "none" },
      { type: "none" },
    ]);
    // The round's request appends one user turn: the tool results and the round line, no
    // prompt again.
    const appended = wireMessage(first.requests[2]!, -1);
    expect(appended.role).toBe("user");
    expect(blockTypes(appended)).toEqual(["tool_result", "text"]);
    expect(new Set(first.requests.map(configFingerprint)).size).toBe(1);
  });

  it("a reminder after refused tool calls extends the request it follows, with no prompt again", async () => {
    const first = recordingModel(modelConfig(), [
      { text: "First answer.", promptTokens: 150 },
      // No gate: the call is refused, and the model is reminded.
      {
        toolCalls: [{ id: "call_x", name: "read_file", args: { path: "/ws/a.ts" } }],
        promptTokens: 160,
      },
      { text: "[summary]the distilled summary[/summary]", promptTokens: 170 },
    ]);
    const second = recordingModel(modelConfig(), [{ text: "Carried on from the summary." }]);
    const engine = new ContextEngine({
      llm: first.model,
      environment: fakeEnvironment,
      compaction: compactionSettings({ maxRounds: 1, reminder: "Round done." }),
      openNextContext: () => ({ llm: second.model }),
    });

    await collect(engine.run([userText("task one")], { approve: allowAll }));

    expect(first.requests).toHaveLength(3);
    const reasons = diagnoseSeries(first.requests);
    expect(reasons, formatDiagnostics(first.requests, reasons)).toEqual([
      { type: "none" },
      { type: "none" },
    ]);
    // One appended user turn: the refusal answering the call, then the reminder.
    const appended = wireMessage(first.requests[2]!, -1);
    expect(appended.role).toBe("user");
    expect(blockTypes(appended)).toEqual(["tool_result", "text"]);
    expect(JSON.stringify(appended)).not.toContain(COMPACTION_PROMPT);
    expect(new Set(first.requests.map(configFingerprint)).size).toBe(1);
  });

  it("a summary with writes makes exactly one request on the old model", async () => {
    const first = recordingModel(modelConfig(), [
      { text: "First answer.", promptTokens: 150 },
      {
        text: "[summary]the distilled summary[/summary]",
        toolCalls: [
          {
            id: "call_w1",
            name: "write_file",
            args: { file_path: "/scratch/handoff/plan.md", content: "the plan" },
          },
        ],
        promptTokens: 160,
      },
    ]);
    const second = recordingModel(modelConfig(), [{ text: "Carried on from the summary." }]);
    const engine = new ContextEngine({
      llm: first.model,
      environment: fakeEnvironment,
      compaction: compactionSettings({ maxRounds: 3 }),
      compactionToolGate: () => ({ allow: true }),
      openNextContext: () => ({ llm: second.model }),
    });

    await collect(engine.run([userText("task one")], { approve: allowAll }));
    await collect(engine.run([userText("task two")], { approve: allowAll }));

    expect(first.requests).toHaveLength(2);
    const reasons = diagnoseSeries(first.requests);
    expect(reasons, formatDiagnostics(first.requests, reasons)).toEqual([{ type: "none" }]);
    expect(second.requests).toHaveLength(1);
  });

  it("a model switch's compaction request extends the turn it follows on the old model; the new model's first request is a new line carrying its id", async () => {
    const target = "claude-opus-4-7";
    const first = recordingModel(modelConfig(), [
      { text: "First answer.", promptTokens: 20 },
      { text: "[summary]the distilled summary[/summary]", promptTokens: 30 },
    ]);
    const second = recordingModel(modelConfig({ modelId: target }), [
      { text: "Carried on from the summary." },
    ]);
    // The opener decides which model the next context runs on; the engine only closes the
    // running context and opens the next.
    const engine = new ContextEngine({
      llm: first.model,
      environment: fakeEnvironment,
      compaction: compactionSettings(),
      openNextContext: () => ({ llm: second.model }),
    });

    await collect(engine.run([userText("task one")], { approve: allowAll }));
    await collect(engine.switchContext());
    await collect(engine.run([userText("task two")], { approve: allowAll }));

    // The switch's compaction request is an ordinary compaction request to the OLD model: same
    // model id, tools, system prompt and parameters, one appended user turn (the prompt alone —
    // a Task-boundary switch has nothing pending to fold in).
    expect(first.requests).toHaveLength(2);
    const reasons = diagnoseSeries(first.requests);
    expect(reasons, formatDiagnostics(first.requests, reasons)).toEqual([{ type: "none" }]);
    expect(configFingerprint(first.requests[1]!)).toBe(configFingerprint(first.requests[0]!));
    expect(first.requests[1]!.wireConfig.model).toBe("claude-sonnet-4-6");
    const appended = wireMessage(first.requests[1]!, -1);
    expect(appended.role).toBe("user");
    expect(blockTypes(appended)).toEqual(["text"]);
    expect(appended.content[0]!.text).toBe(COMPACTION_PROMPT);
    // The new model's first request is a new cache line by definition — a prompt cache is
    // scoped to one model — and it opens with the summary the old model wrote.
    expect(second.requests).toHaveLength(1);
    expect(second.requests[0]!.wireConfig.model).toBe(target);
    const opening = wireMessage(second.requests[0]!, 0);
    expect(opening.role).toBe("user");
    expect(blockTypes(opening)).toEqual(["text", "text"]);
    expect(opening.content[0]!.text).toContain("[context_summary]");
    expect(opening.content[1]!.text).toBe("task two");
  });

  it("a model switch that does not complete leaves the old model's line intact: every later request still extends the one before it", async () => {
    const first = recordingModel(modelConfig(), [
      { text: "First answer.", promptTokens: 20 },
      // The first switch's compaction request is cut by the user: nothing is committed.
      { text: "[summary]half a summ", promptTokens: 30, outcome: "abort-after-text" },
      // The second switch's summary is complete, and the target's context cannot be opened.
      { text: "[summary]the distilled summary[/summary]", promptTokens: 30 },
      { text: "Second answer.", promptTokens: 40 },
    ]);
    const engine = new ContextEngine({
      llm: first.model,
      environment: fakeEnvironment,
      compaction: compactionSettings(),
      openNextContext: () => {
        throw new Error("the target's context could not be assembled");
      },
    });

    await collect(engine.run([userText("task one")], { approve: allowAll }));
    const controller = new AbortController();
    const switching = engine.switchContext(controller.signal);
    let aborted: string | undefined;
    for (;;) {
      const res = await switching.next();
      if (res.done) {
        aborted = res.value;
        break;
      }
      const payload = res.value.payload as { type?: string; event_type?: string };
      if (payload.type === "partial_text" && payload.event_type === "delta") controller.abort();
    }
    expect(await finish(engine.switchContext())).toBe("fatal");
    await collect(engine.run([userText("task two")], { approve: allowAll }));

    expect(aborted).toBe("aborted");
    // Four requests, all to the OLD model with one config: the aborted compaction request, the
    // same request again (nothing was committed, so nothing moved), and the next turn on top of
    // the committed compaction exchange. Nothing about either target reached the wire.
    expect(first.requests).toHaveLength(4);
    const reasons = diagnoseSeries(first.requests);
    expect(reasons, formatDiagnostics(first.requests, reasons)).toEqual([
      { type: "none" },
      { type: "none" },
      { type: "none" },
    ]);
    expect(new Set(first.requests.map(configFingerprint)).size).toBe(1);
    expect(first.requests.map((r) => r.wireConfig.model)).toEqual(
      Array(4).fill("claude-sonnet-4-6"),
    );
    const last = wireMessage(first.requests[3]!, -1);
    expect(last.role).toBe("user");
    expect(last.content.at(-1)!.text).toBe("task two");
  });

  it("a model switch that cannot summarize hands over by Trace path: an unreachable old model is sent nothing, a failed summary only extends its line, and the target's first request opens with the handoff", async () => {
    const target = "claude-opus-4-7";
    const run = async (
      script: ScriptedReply[],
      summarize: boolean,
    ): Promise<{ first: RecordedRequest[]; second: RecordedRequest[] }> => {
      const first = recordingModel(modelConfig(), script);
      const second = recordingModel(modelConfig({ modelId: target }), [{ text: "Read it." }]);
      const engine = new ContextEngine({
        llm: first.model,
        environment: fakeEnvironment,
        compaction: compactionSettings(),
        // One summary attempt: its transport drop ends the compaction at once.
        compactionMaxReconnects: 0,
        openNextContext: () => ({ llm: second.model }),
      });
      await collect(engine.run([userText("task one")], { approve: allowAll }));
      await collect(
        summarize ? engine.switchContext(undefined, HANDOFF) : engine.handOverContext(HANDOFF),
      );
      await collect(engine.run([userText("task two")], { approve: allowAll }));
      return { first: first.requests, second: second.requests };
    };

    // The old model is known unreachable: the switch sends it nothing at all.
    const unreachable = await run([{ text: "First answer.", promptTokens: 20 }], false);
    // The summary request fails on the old model: one ordinary compaction request, extending
    // the turn it follows, and nothing about the target in it.
    const failed = await run(
      [
        { text: "First answer.", promptTokens: 20 },
        { text: "[summary]half", promptTokens: 30, outcome: "retryable-after-text" },
      ],
      true,
    );

    expect(unreachable.first).toHaveLength(1);
    expect(failed.first).toHaveLength(2);
    const reasons = diagnoseSeries(failed.first);
    expect(reasons, formatDiagnostics(failed.first, reasons)).toEqual([{ type: "none" }]);
    expect(configFingerprint(failed.first[1]!)).toBe(configFingerprint(failed.first[0]!));
    expect(wireMessage(failed.first[1]!, -1).content[0]!.text).toBe(COMPACTION_PROMPT);
    for (const { second } of [unreachable, failed]) {
      // A new cache line on the target, opening with the handoff where a summary would be.
      expect(second).toHaveLength(1);
      expect(second[0]!.wireConfig.model).toBe(target);
      const opening = wireMessage(second[0]!, 0);
      expect(opening.role).toBe("user");
      expect(opening.content.map((b) => b.text)).toEqual([
        (HANDOFF.payload as { text: string }).text,
        "task two",
      ]);
    }
  });

  it("a summary that fails and then a target that cannot be opened leave the old model's line intact: the next request still extends the last one", async () => {
    const first = recordingModel(modelConfig(), [
      { text: "First answer.", promptTokens: 20 },
      { text: "[summary]half", promptTokens: 30, outcome: "retryable-after-text" },
      { text: "Second answer.", promptTokens: 40 },
    ]);
    const engine = new ContextEngine({
      llm: first.model,
      environment: fakeEnvironment,
      compaction: compactionSettings(),
      compactionMaxReconnects: 0,
      openNextContext: () => {
        throw new Error("the target's context could not be assembled");
      },
    });

    await collect(engine.run([userText("task one")], { approve: allowAll }));
    expect(await finish(engine.switchContext(undefined, HANDOFF))).toBe("fatal");
    await collect(engine.run([userText("task two")], { approve: allowAll }));

    // The turn, the failed summary request, the next turn — all on the old model. The summary
    // request extended the turn; nothing of it was committed, so the next turn extends the turn
    // too. Neither the handoff nor anything of the target reached the wire.
    expect(first.requests).toHaveLength(3);
    const [turn, summary, next] = first.requests as [
      RecordedRequest,
      RecordedRequest,
      RecordedRequest,
    ];
    expect(diagnoseCacheMiss(turn, summary)).toEqual({ type: "none" });
    expect(diagnoseCacheMiss(turn, next)).toEqual({ type: "none" });
    expect(JSON.stringify(first.requests.map((r) => r.wire))).not.toContain("model_switch_from");
  });
});
