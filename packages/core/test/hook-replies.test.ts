/**
 * A stop hook that answers in the model's place: the conversation, the Trace and the model's
 * history have to look as if the assistant had said and done it, and no request goes out.
 */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assistantText,
  GenerativeModel,
  resumeTrace,
  Session,
  tokenUsage,
  toolCallOutput,
  userText,
} from "../src/index.js";
import type {
  AmspRecord,
  ApproveFn,
  BackgroundTaskDoneEvent,
  EnvironmentInterface,
  LLMInterface,
  SessionMetaPayload,
  StopHook,
  StopHookInput,
  StopHookResult,
} from "../src/index.js";

const usage = (total: number) => ({ cache_read: 0, cache_write: 0, output: 0, total });

/** What a reader of the records sees: the texts and tool calls, in order. */
const read = (records: AmspRecord[]) =>
  records.flatMap((r) => {
    const p = r.payload as unknown as Record<string, string>;
    if (r.type !== "model_msg") return [];
    if (p.type === "text") return [`${p.role}: ${firstLine(p.text!)}`];
    if (p.type === "tool_call") return [`call: ${p.name} ${p.arguments}`];
    if (p.type === "tool_call_output") return [`output: ${p.output}`];
    return [];
  });
/** A notice by the task it is about; any other text by its first line. */
const firstLine = (text: string) => /^id: (.+)$/m.exec(text)?.[1] ?? text.split("\n")[0]!;

interface Stage {
  session: Session;
  /** What the model was asked, one entry per request. */
  asked: string[][];
  /** What the model's history was given besides. */
  appended: string[][];
  trace: AmspRecord[];
  consults: StopHookInput[];
  settle: (id: string) => void;
  /** Runs a Task as a host does and returns what it streamed. */
  run: (input: AmspRecord[], signal?: AbortSignal) => Promise<AmspRecord[]>;
  /** The Task a host starts for the notices that are due. */
  deliver: () => Promise<AmspRecord[]>;
}

/** A Session with one stop hook, `answer`, and a tool `start` that names what it was given. */
async function stage(
  answer: (input: StopHookInput) => StopHookResult | void,
  over: { approve?: ApproveFn; onTool?: () => void; others?: StopHook[] } = {},
): Promise<Stage> {
  const asked: string[][] = [];
  const appended: string[][] = [];
  const trace: AmspRecord[] = [];
  const consults: StopHookInput[] = [];
  const llm: LLMInterface = {
    async *streamGenerate({ newMessages }) {
      asked.push(read(newMessages));
      yield assistantText(`model ${asked.length}`);
      yield tokenUsage(usage(10), usage(10));
      return { status: "completed" };
    },
    appendTurn: (input, reply) => void appended.push(read([...input, ...reply])),
  };
  let listener: (event: BackgroundTaskDoneEvent) => void = () => {};
  const environment: EnvironmentInterface = {
    listTools: async () => [],
    toolPermission: () => undefined,
    setBackgroundTaskListener: (cb) => (listener = cb),
    hasReportingBackgroundWork: () => true,
    async *executeTool({ toolCall }) {
      over.onTool?.();
      yield toolCallOutput({
        output: `started ${JSON.parse(toolCall.payload.arguments).name}`,
        toolCallId: toolCall.payload.tool_call_id,
        status: "completed",
      });
    },
  };
  const dir = await mkdtemp(path.join(tmpdir(), "penguin-replies-"));
  const meta: SessionMetaPayload = {
    session_id: "s1",
    provider: "custom",
    model_id: "m1",
    model_context_window: 1000,
    system_prompt: "sp",
    agent_state: dir,
    workspace: dir,
    source: "user",
  };
  const session = new Session({
    meta,
    bootstrap: async () => ({ llm }),
    environment,
    imagesDir: path.join(dir, "scratchpad"),
    modelHasVision: true,
    trace: { write: async (record) => void trace.push(record) },
    hooks: {
      stop: [
        ...(over.others ?? []),
        {
          name: "flow",
          run: async (input) => {
            consults.push(input);
            return answer(input);
          },
        },
      ],
    },
  });
  session.onBackgroundNotice(() => {});
  const run = async (input: AmspRecord[], signal?: AbortSignal) => {
    const streamed: AmspRecord[] = [];
    const opts = { approve: over.approve ?? (async () => "allow" as const), signal };
    for await (const record of session.run(input, opts)) streamed.push(record);
    return streamed;
  };
  return {
    session,
    asked,
    appended,
    trace,
    consults,
    run,
    settle: (id) =>
      listener({ kind: "subagent", id, status: "completed", detail: "", label: id, output: "" }),
    deliver: () => run(session.takeBackgroundNotices()),
  };
}

const start = (name: string) => ({ name: "start", arguments: { name } });
const hold = (...ids: string[]) => ({ notices: ids, until: ids });

describe("a stop hook's reply", () => {
  /** Replies once after the first Task, then lets go. */
  const once = (reply: NonNullable<StopHookResult["reply"]>) => {
    let given = false;
    return () => (given ? undefined : ((given = true), { reply, reason: "the next step" }));
  };

  it("is played in the same Task, calls first, without asking the model", async () => {
    const flow = await stage(once({ calls: [start("a"), start("b")], text: "Both are on." }));
    const streamed = read(await flow.run([userText("go")]));
    expect(streamed[0]).toBe("assistant: model 1");
    // The first call may be over before the second one is made.
    expect(streamed.slice(1, -1).sort()).toEqual([
      'call: start {"name":"a"}',
      'call: start {"name":"b"}',
      "output: started a",
      "output: started b",
    ]);
    expect(streamed.at(-1)).toBe("assistant: Both are on.");
    expect(flow.asked).toEqual([["user: go"]]);
    const events = flow.trace.map((r) => (r.payload as { type?: string }).type);
    expect(events.filter((t) => t === "task_begin" || t === "task_end")).toHaveLength(2);
    expect(events.at(-1)).toBe("task_end");
    // The record says who wrote it, before it.
    expect(events.indexOf("hook")).toBeLessThan(events.indexOf("tool_call"));
    // The hooks have the last word on what they started themselves.
    expect(flow.consults).toHaveLength(2);
  });

  it("streams as the model's own words do, for readers of the stream alone", async () => {
    const flow = await stage(once({ text: "Both are on." }));
    const partial = (await flow.run([userText("go")]))
      .map((r) => r.payload as { type?: string; text?: string })
      .filter((p) => p.type === "partial_text");
    expect(partial.map((p) => p.text).join("")).toBe("Both are on.");
  });

  it("is in the history the model goes on from, live and after a resume alike", async () => {
    const flow = await stage(once({ calls: [start("a")], text: "It is on." }));
    await flow.run([userText("go")]);
    expect(flow.appended).toEqual([
      ['call: start {"name":"a"}'],
      ["output: started a", "assistant: It is on."],
    ]);
    const { history, carryOver } = resumeTrace(flow.trace);
    expect(read(history)).toEqual([
      "user: go",
      "assistant: model 1",
      'call: start {"name":"a"}',
      "output: started a",
      "assistant: It is on.",
    ]);
    expect(carryOver).toEqual([]);
  });

  it("asks for approval of its calls like any other, and still says its text", async () => {
    const flow = await stage(once({ calls: [start("a")], text: "It is on." }), {
      approve: async () => "deny",
    });
    const streamed = read(await flow.run([userText("go")]));
    expect(streamed.join()).not.toContain("started a");
    expect(streamed.at(-1)).toBe("assistant: It is on.");
  });

  it("stops where the user stops it, and the next message is answered as usual", async () => {
    const stop = new AbortController();
    const flow = await stage(once({ calls: [start("a")], text: "It is on." }), {
      onTool: () => stop.abort(),
    });
    expect(read(await flow.run([userText("go")], stop.signal))).not.toContain(
      "assistant: It is on.",
    );
    await flow.run([userText("what now?")]);
    expect(flow.asked[1]).toEqual(["output: started a", "user: what now?"]);
  });

  it("leaves what the user adds meanwhile to the model", async () => {
    const flow = await stage(once({ calls: [start("a")], text: "It is on." }), {
      onTool: () => void flow.session.steer([userText("and b?")]),
    });
    const streamed = read(await flow.run([userText("go")]));
    expect(streamed.indexOf("assistant: It is on.")).toBeLessThan(
      streamed.indexOf("assistant: model 2"),
    );
    expect(flow.asked).toHaveLength(2);
  });
});

describe("notices a stop hook kept back", () => {
  it("come to that hook before the model, whose turn it then need not be", async () => {
    const flow = await stage((input) =>
      input.notices
        ? { reply: { calls: [start("c")], text: "Halfway." } }
        : { hold: hold("a", "b") },
    );
    await flow.run([userText("go")]);
    flow.settle("a");
    flow.settle("b");
    expect(read(await flow.deliver())).toEqual([
      'call: start {"name":"c"}',
      "output: started c",
      "assistant: Halfway.",
    ]);
    expect(flow.asked).toHaveLength(1);
    // The hook reads what came in off the Trace, so it has to be there by then.
    expect(read(flow.trace).slice(2, 4)).toEqual(["user: a", "user: b"]);
    expect(flow.appended[0]).toEqual(["user: a", "user: b", 'call: start {"name":"c"}']);
  });

  it("end quietly when it has nothing to say; the model sees them with the next message", async () => {
    const flow = await stage((input) => (input.notices ? { reply: {} } : { hold: hold("a") }));
    await flow.run([userText("go")]);
    flow.settle("a");
    expect(read(await flow.deliver())).toEqual([]);
    await flow.run([userText("and now?")]);
    expect(flow.asked).toEqual([["user: go"], ["user: a", "user: and now?"]]);
  });

  it("go to the model with the hook's word behind them, or as they are", async () => {
    let word: StopHookResult | undefined = { decision: "continue", input: "Tell the user." };
    const flow = await stage((input) => (input.notices ? word : { hold: hold("a") }));
    await flow.run([userText("go")]);
    flow.settle("a");
    await flow.deliver();
    word = undefined;
    flow.settle("a");
    await flow.deliver();
    expect(flow.asked.slice(1)).toEqual([["user: a", "user: Tell the user."], ["user: a"]]);
  });

  it("join neither a Task that runs meanwhile nor the notice of another task", async () => {
    const flow = await stage((input) => (input.notices ? { reply: {} } : { hold: hold("a") }));
    await flow.run([userText("go")]);
    flow.settle("other");
    flow.settle("a");
    expect(read(flow.session.takeBackgroundNotices())).toEqual(["user: a"]);
    expect(read(flow.session.takeBackgroundNotices())).toEqual(["user: other"]);
    flow.settle("a");
    await flow.run([userText("something else")]);
    expect(flow.asked[1]).toEqual(["user: something else"]);
    expect(read(flow.session.takeBackgroundNotices())).toEqual(["user: a"]);
  });

  it("are no matter for a hook that did not keep them", async () => {
    const others: string[] = [];
    const flow = await stage(
      (input) => (input.notices ? { reply: { text: "Done." } } : { hold: hold("a") }),
      {
        others: [
          { name: "goal", run: async (i) => void others.push(i.notices ? "before" : "after") },
        ],
      },
    );
    await flow.run([userText("go")]);
    flow.settle("a");
    await flow.deliver();
    expect(others).not.toContain("before");
  });
});

describe("GenerativeModel.appendTurn", () => {
  const model = () => new GenerativeModel({ modelId: "gpt-5.4", apiKey: "k", tools: [] } as never);
  const historyOf = (m: GenerativeModel) =>
    (m as unknown as { client: { getHistory(): unknown[] } }).client.getHistory();

  it("leaves the history a resume of the same records would build", () => {
    const before = [userText("go"), assistantText("On it.")];
    const added = [
      assistantText("Started."),
      userText("[done]", "harness"),
      assistantText("Ready."),
    ];
    const live = model();
    live.setHistory(before);
    live.appendTurn([], added.slice(0, 1));
    live.appendTurn(added.slice(1, 2), added.slice(2));
    const resumed = model();
    resumed.setHistory([...before, ...added]);
    expect(historyOf(live)).toEqual(historyOf(resumed));
    expect(historyOf(live)).toHaveLength(4);
  });
});
