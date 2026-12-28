/**
 * What the engine does when a collaborator breaks its contract: a Task still ends, with a
 * terminal record, and nothing is left to reject unobserved.
 *
 * - Given an LLM whose stream throws mid-reply — while a tool it called is still running —
 *   then the run ends as a failed request (`request_end` `fatal` with the thrown text) instead
 *   of throwing, the tool's output is still paired, and a run with no input sends the turn
 *   again with the error quoted.
 * - Given the user stops a Task while a tool call waits for an approval the host never
 *   answers, then the run ends on the user's abort, records no decision, and holds the
 *   interrupted turn for the next run.
 * - Given the approval rejects after the stop, then nothing is left unhandled.
 * - Given the user stops a Task while a pre-tool-use hook never answers, then the run ends on
 *   the user's abort.
 * - Given the user stops a Task while a user-prompt hook never answers, then the run ends on
 *   the user's abort before any request, and the Prompt is held for the next run.
 * - Given a consumer that stops reading as the context a mid-Task compaction opened starts its
 *   Trace file, then that context's opening is still sent by the next run.
 * - Given a pre-tool-use hook whose answer the engine cannot read, then the call does not run
 *   and is answered with a tool error, and the Task goes on.
 * - Given a background-notice source that announces input and delivers none, then the Task
 *   ends where it would have, and no empty request is sent.
 * - Given a backlog of thousands of records, the merge queue hands them out in the order they
 *   went in, whether they are taken one by one or after the producers finished.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assistantText,
  emptyTokenCounts,
  sessionMeta,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import type { AmspRecord, RequestEndPayload, TextPayload } from "@prismshadow/amsp/records";
import type { EnvironmentInterface, LLMInterface, LLMOutcome } from "../src/interfaces/index.js";
import { ContextEngine } from "../src/engine/context-engine.js";
import { MergeQueue } from "../src/internal/merge-queue.js";

type Turn = (signal: AbortSignal | undefined) => AsyncGenerator<AmspRecord, LLMOutcome>;

/** Plays one scripted turn per request and keeps the input each request was sent. */
function scriptedLLM(turns: Turn[]): LLMInterface & { inputs: AmspRecord[][] } {
  const inputs: AmspRecord[][] = [];
  return {
    inputs,
    streamGenerate({ newMessages, signal }) {
      inputs.push(newMessages);
      const turn = turns.shift();
      if (!turn) throw new Error("no scripted turn left");
      return turn(signal);
    },
  };
}

const usage = (total = 1): AmspRecord =>
  tokenUsage(emptyTokenCounts(), { cache_read: 0, cache_write: 0, output: total, total });

/** A reply that completes. */
const answer: Turn = async function* () {
  yield assistantText("done");
  yield usage();
  return { status: "completed" };
};

/** A reply that calls one tool, then waits for the user's stop and ends aborted. */
const callThenWaitForStop = (id: string): Turn =>
  async function* (signal) {
    yield toolCall({ name: "read_file", arguments: "{}", toolCallId: id });
    yield usage();
    if (!signal?.aborted) {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      );
    }
    return { status: "aborted" };
  };

/** An Environment whose every tool answers `ok`, after `gate` when one is given. */
function environmentAnswering(gate?: Promise<void>): EnvironmentInterface {
  return {
    listTools: async () => [],
    executeTool: async function* ({ toolCall: call }) {
      if (gate) await gate;
      yield toolCallOutput({
        output: "ok",
        toolCallId: call.payload.tool_call_id,
        status: "completed",
      });
    },
    toolPermission: () => undefined,
  };
}

async function drain(
  gen: AsyncGenerator<AmspRecord, unknown>,
  onRecord?: (record: AmspRecord) => void,
): Promise<{ records: AmspRecord[]; result: unknown }> {
  const records: AmspRecord[] = [];
  for (;;) {
    const step = await gen.next();
    if (step.done) return { records, result: step.value };
    records.push(step.value);
    onRecord?.(step.value);
  }
}

const typeOf = (m: AmspRecord): string | undefined => (m.payload as { type?: string }).type;
const typesOf = (records: AmspRecord[]): (string | undefined)[] => records.map(typeOf);
const textOf = (m: AmspRecord): string => (m.payload as TextPayload).text;
const never = <T>(): Promise<T> => new Promise<T>(() => {});

describe("an LLM that breaks its contract", () => {
  it("a stream that throws while a tool runs ends the run as a failed request, with the tool's output paired and the error carried to the retry", async () => {
    let finishTool = (): void => {};
    const toolGate = new Promise<void>((resolve) => {
      finishTool = resolve;
    });
    const llm = scriptedLLM([
      async function* () {
        yield assistantText("reading");
        yield toolCall({ name: "read_file", arguments: "{}", toolCallId: "c1" });
        // By then the call is allowed and running.
        await new Promise((resolve) => setImmediate(resolve));
        throw new Error("socket hung up inside the client");
      },
      answer,
    ]);
    const engine = new ContextEngine({ llm, environment: environmentAnswering(toolGate) });

    const { records, result } = await drain(
      engine.run([userText("read it")], { approve: async () => "allow" }),
      // The tool is still running when the request's end arrives: let it finish then.
      (record) => {
        if (typeOf(record) === "request_end") finishTool();
      },
    );

    expect(result).toMatchObject({
      kind: "llm_failure",
      errorMessage: "socket hung up inside the client",
    });
    const end = records.find((r) => typeOf(r) === "request_end")!.payload as RequestEndPayload;
    expect(end).toMatchObject({
      status: "fatal",
      error_message: "socket hung up inside the client",
    });
    expect(typesOf(records)).toContain("tool_call_output");
    expect(typesOf(records)).not.toContain("abort");

    await drain(engine.run([], { approve: async () => "allow" }));
    const resent = llm.inputs[1]!.map(textOf).join("\n");
    expect(resent).toContain("[turn_aborted]");
    expect(resent).toContain("read it");
    expect(resent).toContain("socket hung up inside the client");
  });
});

describe("a stop while the host does not answer", () => {
  let unhandled: unknown[];
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(reason);
  };

  beforeEach(() => {
    unhandled = [];
    process.on("unhandledRejection", onUnhandled);
  });

  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
  });

  it("an approval that is never answered does not keep a stopped Task from ending, and the interrupted turn is held for the next run", async () => {
    const llm = scriptedLLM([callThenWaitForStop("c1"), answer]);
    const engine = new ContextEngine({ llm, environment: environmentAnswering() });
    const stop = new AbortController();

    const { records, result } = await drain(
      engine.run([userText("go")], { signal: stop.signal, approve: () => never() }),
      (record) => {
        // The call is on the stream, so its approval is pending: the user stops now.
        if (typeOf(record) === "tool_call") setImmediate(() => stop.abort());
      },
    );

    expect(result).toEqual({ kind: "abort", errorCode: "user_abort" });
    expect(typesOf(records)).not.toContain("approval_decision");
    expect(typesOf(records).at(-1)).toBe("abort");
    expect(engine.hasPendingInput()).toBe(true);
  });

  it("an approval that rejects after the stop leaves nothing unhandled", async () => {
    let reject = (_reason: Error): void => {};
    const approval = new Promise<"allow">((_resolve, fail) => {
      reject = fail;
    });
    const llm = scriptedLLM([callThenWaitForStop("c1")]);
    const engine = new ContextEngine({ llm, environment: environmentAnswering() });
    const stop = new AbortController();

    const { result } = await drain(
      engine.run([userText("go")], { signal: stop.signal, approve: () => approval }),
      (record) => {
        if (typeOf(record) === "tool_call") setImmediate(() => stop.abort());
      },
    );
    reject(new Error("the approval dialog was torn down"));
    await new Promise((resolve) => setImmediate(resolve));

    expect(result).toEqual({ kind: "abort", errorCode: "user_abort" });
    expect(unhandled).toEqual([]);
  });

  it("a pre-tool-use hook that never answers does not keep a stopped Task from ending; its call does not run, and its output says so", async () => {
    const llm = scriptedLLM([callThenWaitForStop("c1")]);
    const environment = environmentAnswering();
    const executeTool = vi.spyOn(environment, "executeTool");
    const engine = new ContextEngine({ llm, environment });
    const stop = new AbortController();

    const { records, result } = await drain(
      engine.run([userText("go")], {
        signal: stop.signal,
        approve: async () => "allow",
        preToolUse: () => never(),
      }),
      (record) => {
        if (typeOf(record) === "tool_call") setImmediate(() => stop.abort());
      },
    );

    expect(result).toEqual({ kind: "abort", errorCode: "user_abort" });
    expect(typesOf(records)).not.toContain("approval_decision");
    expect(executeTool).not.toHaveBeenCalled();
    const outputs = records.filter((record) => typeOf(record) === "tool_call_output");
    expect(outputs.map((record) => record.payload)).toEqual([
      expect.objectContaining({ tool_call_id: "c1", output: expect.stringContaining("not run") }),
    ]);
  });

  it("a user-prompt hook that is never answered does not keep a stopped Task from ending, and the Prompt is held for the next run", async () => {
    const llm = scriptedLLM([answer]);
    const engine = new ContextEngine({ llm, environment: environmentAnswering() });
    const stop = new AbortController();
    setImmediate(() => stop.abort());

    const { records, result } = await drain(
      engine.run([userText("the question")], {
        signal: stop.signal,
        approve: async () => "allow",
        userPrompt: () => never(),
      }),
    );

    expect(result).toEqual({ kind: "abort", errorCode: "user_abort" });
    expect(typesOf(records)).toEqual(["abort"]);
    expect(llm.inputs).toHaveLength(0);

    await drain(engine.run([], { approve: async () => "allow" }));
    expect(llm.inputs[0]!.map(textOf)).toEqual(["the question"]);
  });
});

describe("a host that breaks its contract", () => {
  it("a pre-tool-use answer the engine cannot read fails the call, which does not run, and the Task goes on", async () => {
    const llm = scriptedLLM([
      async function* () {
        yield toolCall({ name: "read_file", arguments: "{}", toolCallId: "c1" });
        yield usage();
        return { status: "completed" };
      },
      answer,
    ]);
    let ran = false;
    const environment = environmentAnswering();
    const engine = new ContextEngine({
      llm,
      environment: {
        ...environment,
        executeTool: (request) => {
          ran = true;
          return environment.executeTool(request);
        },
      },
    });

    const { result } = await drain(
      engine.run([userText("go")], {
        approve: async () => "allow",
        // `events` must be a list of records.
        preToolUse: async () => ({ events: 5 }) as never,
      }),
    );

    expect(result).toBeNull();
    expect(ran).toBe(false);
    expect(llm.inputs[1]!.map((r) => r.payload)).toMatchObject([
      { type: "tool_call_output", tool_call_id: "c1", status: "fatal" },
    ]);
  });

  it("a notice source that announces input and delivers none ends the Task without an empty request", async () => {
    const llm = scriptedLLM([answer]);
    const engine = new ContextEngine({
      llm,
      environment: environmentAnswering(),
      backgroundNotices: { pending: () => 1, drain: () => [] },
    });

    const { result } = await drain(engine.run([userText("go")], { approve: async () => "allow" }));

    expect(result).toBeNull();
    expect(llm.inputs).toHaveLength(1);
  });
});

describe("a consumer that stops reading", () => {
  it("as a context opened mid-Task starts its Trace file, that context's opening is still sent by the next run", async () => {
    const first = scriptedLLM([
      // A turn that calls a tool and reaches the threshold, then the compaction's summary.
      async function* () {
        yield toolCall({ name: "read_file", arguments: "{}", toolCallId: "c1" });
        yield usage(150);
        return { status: "completed" };
      },
      async function* () {
        yield assistantText("[summary]half way through the file[/summary]");
        yield usage(160);
        return { status: "completed" };
      },
    ]);
    const second = scriptedLLM([answer]);
    const engine = new ContextEngine({
      llm: first,
      environment: environmentAnswering(),
      trace: { write: async () => {} },
      sessionMeta: sessionMeta({
        session_id: "s1",
        provider: "custom",
        model_id: "m",
        model_context_window: 1000,
        system_prompt: "",
        agent_state: "/agent",
        workspace: "/ws",
        source: "user",
      }),
      compaction: { maxContextLength: 100, maxSessionTurns: 0, mode: "summarize", prompt: "P" },
      openNextContext: () => ({ llm: second }),
    });

    // The host reads up to the new context's session_meta — the compaction is complete, the
    // Task about to go on — and then drops the run.
    const run = engine.run([userText("read it")], { approve: async () => "allow" });
    for (;;) {
      const step = await run.next();
      if (step.done || step.value.type === "session_meta") break;
    }
    await run.return(null);

    expect(second.inputs).toHaveLength(0);
    expect(engine.hasPendingInput()).toBe(true);
    await drain(engine.run([userText("carry on")], { approve: async () => "allow" }));
    const sent = second.inputs[0]!.map(textOf);
    expect(sent[0]).toContain("half way through the file");
    expect(sent.at(-1)).toBe("carry on");
  });
});

describe("the merge queue under a backlog", () => {
  const numbered = (n: number): AmspRecord => userText(String(n));
  const numberOf = (record: AmspRecord | null | undefined): number =>
    Number((record!.payload as TextPayload).text);

  it("hands a backlog of thousands out in the order it went in, taken while it grows and after the producers finished", async () => {
    const queue = new MergeQueue();
    queue.addProducer();
    const taken: number[] = [];
    let pushed = 0;
    // Three in, one out: the backlog keeps growing while it is being consumed.
    for (let round = 0; round < 2000; round++) {
      for (let i = 0; i < 3; i++) queue.push(numbered(pushed++));
      taken.push(numberOf(queue.poll()));
    }
    queue.removeProducer();
    for (let record = await queue.next(); record !== null; record = await queue.next()) {
      taken.push(numberOf(record));
    }

    expect(taken).toHaveLength(6000);
    expect(taken).toEqual(Array.from({ length: 6000 }, (_, i) => i));
    expect(queue.poll()).toBeUndefined();
  });

  it("a consumer waiting on an empty queue gets the next record, and null once the last producer leaves", async () => {
    const queue = new MergeQueue();
    queue.addProducer();
    const next = queue.next();
    queue.push(numbered(7));
    expect(numberOf(await next)).toBe(7);

    const end = queue.next();
    queue.removeProducer();
    expect(await end).toBeNull();
  });
});
