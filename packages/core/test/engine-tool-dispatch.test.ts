/**
 * How a reply's tool calls are decided and run while the reply goes on streaming.
 *
 * - Given a call that waits for a person, or for a slow hook, then the rest of the reply — text,
 *   further calls, usage, the request's end — is streamed and written meanwhile.
 * - Given several calls, then they are asked about one at a time, in the order the model made
 *   them, and an allowed one runs while the next is asked about.
 * - Given an answer that comes after the reply ended, then the decision and the output follow
 *   the `request_end`, and the next request goes out once every call has its output, answered
 *   in call order.
 * - Given a request that fails while a call waits, then the question is taken back, the call
 *   neither runs nor leaves a decision, and the retry does not mention it; a call already
 *   allowed runs to its end and its output rides in the retry.
 * - Given a stop while calls wait, then none of them is decided or run, and each gets an output
 *   that says so, written behind the request's end. The next run reads that very output, in this
 *   process or resumed from the Trace; of a reply that was cut off, it is told both.
 * - Given a stop after the request failed, then the calls it withdrew still get no output.
 * - Given steering that arrives while a call waits, then it is sent behind that turn's outputs.
 * - Given an allowed call, then the call and its decision are on disk before the tool starts.
 *
 * Every wait here is a gate the test opens; nothing depends on elapsed time.
 */
import { describe, expect, it } from "vitest";
import {
  assistantText,
  emptyTokenCounts,
  partialText,
  sessionMeta,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  ApprovalDecision,
  TextPayload,
  ToolCallOutputPayload,
} from "@prismshadow/amsp/records";
import type {
  ApprovalContext,
  ApproveFn,
  EnvironmentInterface,
  LLMInterface,
  LLMOutcome,
  PreToolUseFn,
} from "../src/interfaces/index.js";
import { ContextEngine } from "../src/engine/context-engine.js";
import type { TraceSink } from "../src/engine/context-engine.js";
import { resumeTrace } from "../src/trace/resume.js";

type Turn = () => AsyncGenerator<AmspRecord, LLMOutcome>;

interface Gate {
  opened: Promise<void>;
  open: () => void;
}

function gate(): Gate {
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

function scriptedLLM(turns: Turn[]): LLMInterface & { inputs: AmspRecord[][] } {
  const inputs: AmspRecord[][] = [];
  return {
    inputs,
    streamGenerate({ newMessages }) {
      inputs.push(newMessages);
      const turn = turns.shift();
      if (!turn) throw new Error("no scripted turn left");
      return turn();
    },
  };
}

const usage = (): AmspRecord =>
  tokenUsage(emptyTokenCounts(), { cache_read: 0, cache_write: 0, output: 1, total: 1 });

const call = (id: string): AmspRecord =>
  toolCall({ name: "exec_command", arguments: `{"cmd":"${id}"}`, toolCallId: id });

const answer: Turn = async function* () {
  yield assistantText("done");
  yield usage();
  return { status: "completed" };
};

/** A reply that calls `ids` and completes. */
const calling = (...ids: string[]): Turn =>
  async function* () {
    for (const id of ids) yield call(id);
    yield usage();
    return { status: "completed" };
  };

/** An Environment that notes each start, and ends a call listed in `gates` when its gate opens. */
function environment(gates: Record<string, Gate> = {}): EnvironmentInterface & { ran: string[] } {
  const ran: string[] = [];
  return {
    ran,
    listTools: async () => [],
    executeTool: async function* ({ toolCall: tc }) {
      const id = tc.payload.tool_call_id;
      ran.push(id);
      await gates[id]?.opened;
      yield toolCallOutput({ output: `output of ${id}`, toolCallId: id, status: "completed" });
    },
    toolPermission: () => undefined,
  };
}

/** A host that leaves every question open until the test answers it. */
function askingHost(): {
  approve: ApproveFn;
  asked: string[];
  /** Settles once the host has been asked about `id`. */
  question: (id: string) => Promise<void>;
  answer: (id: string, decision: ApprovalDecision) => void;
  signalOf: (id: string) => AbortSignal | undefined;
} {
  const asked: string[] = [];
  const open = new Map<string, (decision: ApprovalDecision) => void>();
  const contexts = new Map<string, ApprovalContext | undefined>();
  const questions = new Map<string, Gate>();
  const questionOf = (id: string): Gate => {
    const known = questions.get(id) ?? gate();
    questions.set(id, known);
    return known;
  };
  return {
    asked,
    question: (id) => questionOf(id).opened,
    approve: (tc, context) => {
      const id = tc.payload.tool_call_id;
      asked.push(id);
      contexts.set(id, context);
      questionOf(id).open();
      return new Promise((resolve) => open.set(id, resolve));
    },
    answer: (id, decision) => open.get(id)!(decision),
    signalOf: (id) => contexts.get(id)?.signal,
  };
}

/** Keeps what the Writer would put on disk: complete records, no partial ones. */
function recordingTrace(): TraceSink & { written: AmspRecord[] } {
  const written: AmspRecord[] = [];
  return {
    written,
    write: async (record) => {
      if (!typeOf(record).startsWith("partial_")) written.push(record);
    },
  };
}

const typeOf = (record: AmspRecord): string => (record.payload as { type?: string }).type ?? "";
const idOf = (record: AmspRecord): string | undefined =>
  (record.payload as { tool_call_id?: string }).tool_call_id;
const textOf = (record: AmspRecord): string => (record.payload as TextPayload).text;
/** A record as the assertions name it: `tool_call a`, `request_end`. */
const nameOf = (record: AmspRecord): string =>
  idOf(record) === undefined ? typeOf(record) : `${typeOf(record)} ${idOf(record)}`;

/** Lets everything that is ready run: the engine is idle, waiting on the host, when it returns. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** Drives a run, telling `on` about each record as it reaches the host. */
async function drain(
  run: AsyncGenerator<AmspRecord, unknown>,
  on?: (name: string, record: AmspRecord) => void,
): Promise<string[]> {
  const names: string[] = [];
  for await (const record of run) {
    names.push(nameOf(record));
    on?.(nameOf(record), record);
  }
  return names;
}

const between = (names: string[], from: string, to: string): string[] =>
  names.slice(names.indexOf(from) + 1, names.indexOf(to));

describe("a call that waits for its decision", () => {
  it("lets the rest of the reply through, onto the stream and into the Trace", async () => {
    const host = askingHost();
    const trace = recordingTrace();
    const llm = scriptedLLM([
      async function* () {
        yield call("a");
        yield partialText("delta", "Meanwhile, ");
        yield assistantText("Meanwhile, more text.");
        yield usage();
        return { status: "completed" };
      },
      answer,
    ]);
    const engine = new ContextEngine({ llm, environment: environment(), trace });
    let writtenAtEnd: string[] = [];

    const names = await drain(engine.run([userText("go")], { approve: host.approve }), (name) => {
      // The person answers only once the reply is over: a stream that waited would never get here.
      if (name !== "request_end" || host.asked.length === 0 || writtenAtEnd.length > 0) return;
      void settle().then(() => {
        writtenAtEnd = trace.written.map(nameOf);
        host.answer("a", "allow");
      });
    });

    expect(between(names, "tool_call a", "approval_decision a")).toEqual([
      "partial_text",
      "text",
      "token_usage",
      "request_end",
    ]);
    expect(writtenAtEnd.slice(-4)).toEqual(["tool_call a", "text", "token_usage", "request_end"]);
  });

  it("does not hold up the reply while a hook thinks, and the hook's event still precedes the decision", async () => {
    const hook = gate();
    const llm = scriptedLLM([calling("a"), answer]);
    const engine = new ContextEngine({ llm, environment: environment() });

    const names = await drain(
      engine.run([userText("go")], {
        approve: async () => "allow",
        preToolUse: async () => {
          await hook.opened;
          return { events: [assistantText("the hook's record")], decision: null };
        },
      }),
      (name) => {
        if (name === "request_end") hook.open();
      },
    );

    expect(between(names, "tool_call a", "tool_call_output a")).toEqual([
      "token_usage",
      "request_end",
      "text",
      "approval_decision a",
    ]);
  });

  it("is asked about alone and in the order of the calls, while the call allowed before it runs", async () => {
    const host = askingHost();
    const running = gate();
    const env = environment({ a: running });
    const engine = new ContextEngine({
      llm: scriptedLLM([calling("a", "b", "c"), answer]),
      environment: env,
    });
    const run = drain(engine.run([userText("go")], { approve: host.approve }));

    await settle();
    expect(host.asked).toEqual(["a"]);
    host.answer("a", "allow");
    await settle();
    expect(env.ran).toEqual(["a"]);
    expect(host.asked).toEqual(["a", "b"]);
    host.answer("b", "deny");
    await settle();
    expect(host.asked).toEqual(["a", "b", "c"]);
    host.answer("c", "allow");
    running.open();
    await run;

    expect(env.ran).toEqual(["a", "c"]);
  });

  it("keeps the next request back until every call has its output, answered in call order", async () => {
    const host = askingHost();
    const slow = gate();
    const llm = scriptedLLM([calling("a", "b"), answer]);
    const engine = new ContextEngine({ llm, environment: environment({ a: slow }) });
    const run = drain(engine.run([userText("go")], { approve: host.approve }));

    await settle();
    host.answer("a", "allow");
    await settle();
    host.answer("b", "allow");
    await settle();
    expect(llm.inputs).toHaveLength(1);
    slow.open();
    const names = await run;

    expect(names.indexOf("tool_call_output b")).toBeLessThan(names.indexOf("tool_call_output a"));
    expect(llm.inputs[1]!.map(nameOf)).toEqual(["tool_call_output a", "tool_call_output b"]);
  });

  it("gets steering that arrives meanwhile sent behind the turn's outputs", async () => {
    const host = askingHost();
    const llm = scriptedLLM([calling("a"), answer]);
    const engine = new ContextEngine({ llm, environment: environment() });
    const run = drain(engine.run([userText("go")], { approve: host.approve }));

    await settle();
    engine.steer([userText("use the other file")]);
    await settle();
    expect(llm.inputs).toHaveLength(1);
    host.answer("a", "allow");
    await run;

    expect(llm.inputs[1]!.map(nameOf)).toEqual(["tool_call_output a", "text"]);
    expect(textOf(llm.inputs[1]![1]!)).toContain("use the other file");
  });

  it("is not asked about once the consumer of the run has left", async () => {
    const host = askingHost();
    const env = environment();
    const engine = new ContextEngine({ llm: scriptedLLM([calling("a", "b")]), environment: env });
    const run = engine.run([userText("go")], { approve: host.approve });
    for (let step = await run.next(); !step.done; step = await run.next()) {
      if (nameOf(step.value) === "request_end") break;
    }

    await run.return(null);
    host.answer("a", "allow");
    await settle();

    expect(host.asked).toEqual(["a"]);
    expect(env.ran).toEqual([]);
  });
});

describe("a request that fails while its calls are being decided", () => {
  it("takes the open question back: the call never runs, leaves no decision, and the retry asks again", async () => {
    const host = askingHost();
    const env = environment();
    const trace = recordingTrace();
    const drop = gate();
    const llm = scriptedLLM([
      async function* () {
        yield assistantText("I will run it.");
        yield call("a");
        await drop.opened;
        return { status: "retryable", errorCode: "network", errorMessage: "socket hang up" };
      },
      calling("a2"),
      answer,
    ]);
    const engine = new ContextEngine({ llm, environment: env, trace, reconnectBackoffMs: 0 });
    const run = drain(engine.run([userText("go")], { approve: host.approve }));

    await settle();
    expect(host.asked).toEqual(["a"]);
    expect(host.signalOf("a")!.aborted).toBe(false);
    drop.open();
    await host.question("a2");
    // The dead request's question is gone before anybody answered it, and the retry is out.
    expect(host.signalOf("a")!.aborted).toBe(true);
    expect(host.asked).toEqual(["a", "a2"]);
    host.answer("a", "allow");
    host.answer("a2", "allow");
    const names = await run;

    expect(env.ran).toEqual(["a2"]);
    expect(names).not.toContain("approval_decision a");
    expect(trace.written.map(nameOf)).not.toContain("approval_decision a");
    const retry = llm.inputs[1]!.map(textOf).join("\n");
    expect(retry).toContain("I will run it.");
    expect(retry).toContain("socket hang up");
    expect(retry).not.toContain("tool_call");
  });

  it("lets a call already allowed finish, with its output in the retry, and drops the one still waiting", async () => {
    const host = askingHost();
    const slow = gate();
    const drop = gate();
    const env = environment({ a: slow });
    const llm = scriptedLLM([
      async function* () {
        yield call("a");
        yield call("b");
        await drop.opened;
        return { status: "retryable", errorCode: "network" };
      },
      answer,
    ]);
    const engine = new ContextEngine({ llm, environment: env, reconnectBackoffMs: 0 });
    const run = drain(engine.run([userText("go")], { approve: host.approve }));

    await settle();
    host.answer("a", "allow");
    await settle();
    drop.open();
    await settle();
    // Resending now would leave the running tool's output without a place.
    expect(llm.inputs).toHaveLength(1);
    slow.open();
    const names = await run;

    expect(env.ran).toEqual(["a"]);
    expect(names.indexOf("tool_call_output a")).toBeGreaterThan(names.indexOf("request_end"));
    const retry = llm.inputs[1]!.map(textOf).join("\n");
    expect(retry).toContain("output of a");
    expect(retry).not.toContain('"cmd":"b"');
  });
});

describe("a stop while calls wait", () => {
  const meta = sessionMeta({
    session_id: "s",
    provider: "custom",
    model_id: "m",
    model_context_window: 1000,
    system_prompt: "",
    agent_state: "/a",
    workspace: "/w",
    source: "user",
  });
  const outputs = (records: readonly AmspRecord[]): ToolCallOutputPayload[] =>
    records
      .filter((r) => typeOf(r) === "tool_call_output")
      .map((r) => r.payload as ToolCallOutputPayload);

  it.each<
    [string, (host: { approve: ApproveFn }) => { approve: ApproveFn; preToolUse?: PreToolUseFn }]
  >([
    ["a person", ({ approve }) => ({ approve })],
    [
      "a hook, in a Session that asks nobody",
      ({ approve }) => ({
        approve: async () => "allow",
        preToolUse: async (tc) => {
          await approve(tc);
          return null;
        },
      }),
    ],
  ])(
    "for %s: decides and runs none of them, and puts on record that each never ran, which the next run reads, live and resumed alike",
    async (_whom, waitingFor) => {
      const host = askingHost();
      const env = environment();
      const trace = recordingTrace();
      const stop = new AbortController();
      const llm = scriptedLLM([calling("a", "b"), answer]);
      const engine = new ContextEngine({ llm, environment: env, trace });
      const run = drain(
        engine.run([userText("go")], { ...waitingFor(host), signal: stop.signal }),
        (name) => {
          if (name === "request_end") void settle().then(() => stop.abort());
        },
      );

      const names = await run;
      host.answer("a", "allow");
      await settle();

      expect(host.asked).toEqual(["a"]);
      expect(env.ran).toEqual([]);
      expect(names.slice(names.indexOf("request_end") + 1)).toEqual([
        "tool_call_output a",
        "tool_call_output b",
        "abort",
      ]);
      const written = outputs(trace.written);
      expect(written.map((p) => p.tool_call_id)).toEqual(["a", "b"]);
      for (const { status, output } of written)
        expect([status, output]).toEqual(["aborted", expect.stringContaining("not run")]);

      const resumed = resumeTrace([meta, ...trace.written]);
      await drain(engine.run([], { approve: host.approve }));
      expect(llm.inputs[1]!.map((r) => r.payload)).toEqual(written);
      expect(resumed.carryOver.map((r) => r.payload)).toEqual(written);
    },
  );

  it("answers the ones of a reply it cut off as well: the next run is told, and a resume pairs nothing with a call the model never made", async () => {
    const host = askingHost();
    const slow = gate();
    const trace = recordingTrace();
    const stop = new AbortController();
    const llm = scriptedLLM([
      async function* () {
        yield call("a");
        yield call("b");
        await new Promise((resolve) => stop.signal.addEventListener("abort", resolve));
        return { status: "aborted" };
      },
      answer,
    ]);
    const engine = new ContextEngine({ llm, environment: environment({ a: slow }), trace });
    const run = drain(
      engine.run([userText("go")], { approve: host.approve, signal: stop.signal }),
      (name) => {
        if (name === "request_end") slow.open();
      },
    );
    await settle();
    host.answer("a", "allow");
    await settle();
    stop.abort();
    const names = await run;

    expect(names.slice(names.indexOf("request_end") + 1)).toEqual([
      "tool_call_output a",
      "tool_call_output b",
      "abort",
    ]);
    const resumed = resumeTrace([meta, ...trace.written]);
    expect([resumed.history, resumed.carryOver.map(nameOf)]).toEqual([[], ["text"]]);
    await drain(engine.run([], { approve: host.approve }));
    const told = llm.inputs[1]!.map(textOf).join("\n");
    expect(told).toContain("output of a");
    expect(told).toContain(outputs(trace.written)[1]!.output);
  });

  it("writes nothing for a call its failed request had already withdrawn", async () => {
    const host = askingHost();
    const drop = gate();
    const trace = recordingTrace();
    const stop = new AbortController();
    const llm = scriptedLLM([
      async function* () {
        yield call("a");
        yield call("b");
        await drop.opened;
        return { status: "retryable", errorCode: "network" };
      },
    ]);
    const running = gate();
    const engine = new ContextEngine({
      llm,
      environment: environment({ a: running }),
      trace,
      reconnectBackoffMs: 60_000,
    });
    const run = drain(engine.run([userText("go")], { approve: host.approve, signal: stop.signal }));
    await settle();
    host.answer("a", "allow");
    await settle();
    drop.open();
    await settle();
    stop.abort();
    running.open();

    expect((await run).at(-1)).toBe("abort");
    expect(outputs(trace.written).map((p) => p.tool_call_id)).toEqual(["a"]);
  });
});

describe("a tool's start", () => {
  it("comes only after its call and its decision are on disk", async () => {
    const onDisk: string[] = [];
    let holdNext: Gate | null = null;
    const trace: TraceSink = {
      write: async (record) => {
        if (holdNext) await holdNext.opened;
        onDisk.push(nameOf(record));
      },
    };
    const disk = gate();
    const env = environment();
    let atStart: string[] = [];
    const watched: EnvironmentInterface = {
      ...env,
      executeTool: (request) => {
        atStart = [...onDisk];
        return env.executeTool(request);
      },
    };
    const engine = new ContextEngine({
      llm: scriptedLLM([calling("a"), answer]),
      environment: watched,
      trace,
    });
    const run = drain(
      engine.run([userText("go")], {
        approve: async () => {
          holdNext = disk; // from here on the disk is slow
          return "allow";
        },
      }),
    );

    await settle();
    expect(env.ran).toEqual([]);
    disk.open();
    await run;

    expect(atStart).toContain("tool_call a");
    expect(atStart).toContain("approval_decision a");
  });
});
