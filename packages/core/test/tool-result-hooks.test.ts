/**
 * The `tool_result` hook point: what a hook may change of a result, and what the engine, a
 * resume and a compaction's hand-off note make of it. The script side runs end to end in the
 * server's tool-result-hook.test.ts.
 */
import { describe, expect, it } from "vitest";
import {
  assistantText,
  hookEvent,
  recordsAsModelReads,
  requestBegin,
  requestEnd,
  sessionMeta,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import type { AmspRecord, HookPayload, ToolCallOutputPayload } from "@prismshadow/amsp/records";
import { buildCompactionHandoff } from "../src/engine/compaction-carry.js";
import { ContextEngine } from "../src/engine/context-engine.js";
import { runToolResultHooks } from "../src/hooks/index.js";
import type { ToolResultHook } from "../src/hooks/index.js";
import type { EnvironmentInterface, LLMInterface, ToolResultFn } from "../src/index.js";
import { resumeTrace } from "../src/trace/resume.js";

const usage = { cache_read: 0, cache_write: 0, output: 0, total: 1 };
const call = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "c1" });
const changedBy = (name: string, result: string): AmspRecord =>
  hookEvent({ hook: "tool_result", name, output: { tool_call_id: "c1", result } });

describe("runToolResultHooks", () => {
  const input = {
    sessionId: "s1",
    toolName: "exec_command",
    toolCallId: "c1",
    argumentsJson: "{}",
    result: "noise\nerror",
    status: "completed" as const,
  };
  const answering = (name: string, result?: string): ToolResultHook => ({
    name,
    run: async () => (result === undefined ? undefined : { result }),
  });

  it("hands each hook the text the one before it left, and passes over those that say nothing or fail", async () => {
    const events = await runToolResultHooks(
      [
        answering("quiet"),
        answering("blank", " \n"),
        { name: "trim", run: async (i) => ({ result: i.result.replace("noise\n", "") }) },
        { name: "broken", run: async () => Promise.reject(new Error("timed out after 5s")) },
        { name: "note", run: async (i) => ({ result: `${i.result}\n(trimmed)` }) },
      ],
      input,
    );
    expect(events.map((e) => e.payload)).toEqual([
      changedBy("trim", "error").payload,
      {
        type: "hook",
        hook: "tool_result",
        name: "broken",
        reason: "hook failed: timed out after 5s",
      },
      changedBy("note", "error\n(trimmed)").payload,
    ]);
  });

  it("refuses an answer that would flood the context", async () => {
    const [event] = await runToolResultHooks([answering("flood", "x".repeat(20_000))], input);
    expect(event!.payload).toMatchObject({ name: "flood", reason: expect.stringMatching(/16000/) });
    expect((event!.payload as HookPayload).output).toBeUndefined();
  });
});

describe("a changed result in the engine", () => {
  const image = "data:image/png;base64,AAAA";

  /** One run that calls a tool once; returns what was streamed and what each request was sent. */
  async function run(toolResult: ToolResultFn, signal?: AbortSignal) {
    const inputs: AmspRecord[][] = [];
    const llm: LLMInterface = {
      async *streamGenerate({ newMessages }) {
        inputs.push(newMessages);
        yield inputs.length === 1 ? call : assistantText("done");
        yield tokenUsage(usage, usage);
        return { status: "completed" };
      },
    };
    const environment: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => undefined,
      async *executeTool() {
        yield toolCallOutput({
          output: "noise\nerror",
          toolCallId: "c1",
          status: "fatal",
          images: [image],
        });
      },
    };
    const engine = new ContextEngine({ llm, environment });
    const stream: AmspRecord[] = [];
    const go = async (prompt: AmspRecord[], stop?: AbortSignal) => {
      const opts = { approve: async () => "allow" as const, toolResult };
      for await (const r of engine.run(prompt, stop ? { ...opts, signal: stop } : opts))
        stream.push(r);
    };
    await go([userText("go")], signal);
    if (signal) await go([]);
    return { stream, inputs };
  }

  it("changes the text alone: a failed result stays failed and keeps its images", async () => {
    const { stream, inputs } = await run(async () => [changedBy("trim", "error")]);
    expect(inputs[1]![0]!.payload).toEqual({
      type: "tool_call_output",
      role: "user",
      output: "error",
      images: [image],
      tool_call_id: "c1",
      status: "fatal",
    });
    const recorded = stream.find(
      (r) => (r.payload as ToolCallOutputPayload).tool_call_id && "output" in r.payload,
    );
    expect((recorded!.payload as ToolCallOutputPayload).output).toBe("noise\nerror");
  });

  it("a stop does not wait for a hook, and the model is owed the original", async () => {
    const stop = new AbortController();
    const { inputs } = await run(() => {
      setImmediate(() => stop.abort());
      return new Promise(() => {});
    }, stop.signal);
    expect((inputs[1]![0]!.payload as ToolCallOutputPayload).output).toBe("noise\nerror");
  });
});

describe("a changed result read back from the Trace", () => {
  const file = [
    sessionMeta({
      session_id: "session-2026-12-30-10-00-00-deadbeef",
      provider: "custom",
      model_id: "m",
      model_context_window: 1000,
      system_prompt: "",
      agent_state: "/agent",
      workspace: "/ws",
      source: "user",
    }),
    userText("go"),
    requestBegin(),
    call,
    tokenUsage(usage, usage),
    requestEnd("completed"),
    toolCallOutput({ output: "noise\nerror", toolCallId: "c1", status: "completed" }),
    changedBy("trim", "noise"),
    changedBy("note", "error only"),
  ];

  it("is owed to the model as the last hook left it, while the conversation shown keeps the original", () => {
    const { carryOver, renderMessages } = resumeTrace(file);
    expect((carryOver[0]!.payload as ToolCallOutputPayload).output).toBe("error only");
    expect(renderMessages).toContain(file[6]);
  });

  it("is quoted in the compaction's hand-off note as the model read it", () => {
    const note = buildCompactionHandoff(file, { template: "{{LAST_TURN}}" });
    expect(note).toContain("error only");
    expect(note).not.toContain("noise");
  });

  it("leaves another call's result alone", () => {
    const other = toolCallOutput({ output: "untouched", toolCallId: "c2", status: "completed" });
    expect(recordsAsModelReads([other, changedBy("trim", "x")])[0]).toBe(other);
  });
});
