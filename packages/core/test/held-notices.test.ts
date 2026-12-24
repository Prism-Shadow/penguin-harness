/**
 * Completion notices a stop hook keeps back: they come together, in a Task of their own, and
 * that hook has its word on them before the model.
 */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assistantText, Session, tokenUsage, userText } from "../src/index.js";
import type {
  AmspRecord,
  BackgroundTaskDoneEvent,
  EnvironmentInterface,
  LLMInterface,
  SessionMetaPayload,
  StopHook,
  StopHookInput,
  StopHookResult,
} from "../src/index.js";

const usage = (total: number) => ({ cache_read: 0, cache_write: 0, output: 0, total });

/** The texts of the conversation, in order. */
const read = (records: AmspRecord[]) =>
  records.flatMap((r) => {
    const p = r.payload as unknown as Record<string, string>;
    if (r.type !== "model_msg") return [];
    if (p.type === "text") return [`${p.role}: ${firstLine(p.text!)}`];
    return [];
  });
/** A notice by the task it is about; any other text by its first line. */
const firstLine = (text: string) => /^id: (.+)$/m.exec(text)?.[1] ?? text.split("\n")[0]!;

interface Stage {
  session: Session;
  /** What the model was asked, one entry per request. */
  asked: string[][];
  trace: AmspRecord[];
  consults: StopHookInput[];
  settle: (id: string) => void;
  /** Subagents at work, by their id; each one's Session id is `session-<id>`. */
  working: Set<string>;
  /** Runs a Task as a host does and returns what it streamed. */
  run: (input: AmspRecord[]) => Promise<AmspRecord[]>;
  /** The Task a host starts for the notices that are due. */
  deliver: () => Promise<AmspRecord[]>;
}

/** A Session with one stop hook, `answer`, beside `others`. */
async function stage(
  answer: (input: StopHookInput) => StopHookResult | void,
  others: StopHook[] = [],
): Promise<Stage> {
  const asked: string[][] = [];
  const trace: AmspRecord[] = [];
  const consults: StopHookInput[] = [];
  const llm: LLMInterface = {
    async *streamGenerate({ newMessages }) {
      asked.push(read(newMessages));
      yield assistantText(`model ${asked.length}`);
      yield tokenUsage(usage(10), usage(10));
      return { status: "completed" };
    },
  };
  const working = new Set<string>();
  let listener: (event: BackgroundTaskDoneEvent) => void = () => {};
  const environment: EnvironmentInterface = {
    listTools: async () => [],
    toolPermission: () => undefined,
    setBackgroundTaskListener: (cb) => (listener = cb),
    hasReportingBackgroundWork: () => true,
    listBackgroundSubagents: () =>
      [...working].map((id) => ({ subagentId: id, sessionId: `session-${id}`, running: true })),
    abortBackgroundSubagentRun: (sessionId) => working.delete(sessionId.slice("session-".length)),
    async *executeTool() {},
  };
  const dir = await mkdtemp(path.join(tmpdir(), "penguin-notices-"));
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
        ...others,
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
  const run = async (input: AmspRecord[]) => {
    const streamed: AmspRecord[] = [];
    for await (const record of session.run(input)) streamed.push(record);
    return streamed;
  };
  return {
    session,
    asked,
    trace,
    consults,
    working,
    run,
    settle: (id) =>
      listener({ kind: "subagent", id, status: "completed", detail: "", label: id, output: "" }),
    deliver: () => run(session.takeBackgroundNotices()),
  };
}

const hold = (...ids: string[]) => ({ notices: ids, until: ids });

describe("notices a stop hook kept back", () => {
  it("go to the model with the hook's word behind them, or as they are", async () => {
    let word: StopHookResult | undefined = { decision: "continue", input: "Tell the user." };
    const flow = await stage((input) => (input.notices ? word : { holds: [hold("a")] }));
    await flow.run([userText("go")]);
    flow.settle("a");
    await flow.deliver();
    word = undefined;
    flow.settle("a");
    await flow.deliver();
    expect(flow.asked.slice(1)).toEqual([["user: a", "user: Tell the user."], ["user: a"]]);
    // The hook reads what came in off the Trace, so it has to be there by then.
    expect(read(flow.trace).slice(2, 4)).toEqual(["user: a", "user: Tell the user."]);
  });

  it("join neither a Task that runs meanwhile nor the notice of another task", async () => {
    const flow = await stage((input) => (input.notices ? undefined : { holds: [hold("a")] }));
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

  it("come group by group, each when what it waits for has settled", async () => {
    const holds = [hold("first"), { notices: ["b", "c"], until: ["b"] }];
    const flow = await stage((input) => (input.notices ? undefined : { holds }));
    await flow.run([userText("go")]);
    flow.settle("c");
    expect(flow.session.takeBackgroundNotices()).toEqual([]);
    flow.settle("first");
    expect(read(flow.session.takeBackgroundNotices())).toEqual(["user: first"]);
    flow.settle("b");
    expect(read(flow.session.takeBackgroundNotices())).toEqual(["user: c", "user: b"]);
  });

  it("come at once when a subagent the hook waits for is stopped by hand, however many are", async () => {
    const flow = await stage((input) =>
      input.notices
        ? { decision: "continue", input: "It was stopped." }
        : { holds: [{ notices: ["a", "b", "c"], until: ["a", "b", "c"] }] },
    );
    for (const id of ["a", "b", "c", "d"]) flow.working.add(id);
    await flow.run([userText("go")]);
    flow.settle("a");
    expect(flow.session.abortBackgroundSubagentRun("session-b")).toBe(true);
    flow.session.abortBackgroundSubagentRun("session-c");
    await flow.deliver();
    expect(flow.asked[1]).toEqual(["user: a", "user: b", "user: It was stopped."]);
    expect(flow.session.takeBackgroundNotices()).toEqual([]);
  });

  it("stay away when the subagent stopped by hand is in no hold, or goes on with a new message", async () => {
    const flow = await stage((input) => (input.notices ? undefined : { holds: [hold("a")] }));
    flow.working.add("a").add("b");
    await flow.run([userText("go")]);
    flow.session.abortBackgroundSubagentRun("session-b");
    flow.session.abortBackgroundSubagentRun("session-a", { goesOn: true });
    expect(flow.session.hasPendingBackgroundNotices()).toBe(false);
  });

  it("are no matter for a hook that did not keep them", async () => {
    const others: string[] = [];
    const flow = await stage(
      (input) =>
        input.notices ? { decision: "continue", input: "Go on." } : { holds: [hold("a")] },
      [{ name: "goal", run: async (i) => void others.push(i.notices ? "before" : "after") }],
    );
    await flow.run([userText("go")]);
    flow.settle("a");
    await flow.deliver();
    expect(others).not.toContain("before");
  });
});
