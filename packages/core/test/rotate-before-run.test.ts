/**
 * A resumed Session asked to replace its open context before its next run
 * (`SessionConfig.rotateContextBeforeRun`): what the Agent asks for when the data root's
 * relocation record moved the paths the open context was assembled under (agent.test.ts covers
 * that trigger, and the compaction path, through `agent.resumeSession`).
 *
 * - With no compaction configured, the next context opens with the hand-off note naming the
 *   running Trace file, ahead of the run's message: nothing is sent for it and no compaction
 *   pair is written. The note heads the next context's file, after its `session_meta`.
 * - A resume of that file before any turn completed on it finds the note again as the context's
 *   opening and sends it first; a resume after a turn completed finds it in the history, once.
 * - With compaction configured, the open context is summarized first, as a manual compaction,
 *   and the summary opens the next context.
 * - The rotation is asked once: the Session's next run goes on in the context it opened.
 *
 * Fakes stand in for the model (scripted replies, recording what each request carried) and the
 * Environment; the Trace is written to disk by the real writer and read back by `resumeTrace`,
 * as the Agent reads it.
 */
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assistantText,
  sessionMeta,
  tokenUsage,
  toolListReady,
  userText,
} from "@prismshadow/amsp/records";
import type { AmspRecord, SessionMetaPayload, TextPayload } from "@prismshadow/amsp/records";
import type {
  ApproveFn,
  EnvironmentInterface,
  GenerativeModelParameters,
  LLMInterface,
  LLMOutcome,
} from "../src/interfaces/index.js";
import type { CompactionSettings } from "../src/engine/context-engine.js";
import { Session } from "../src/session.js";
import { Writer, readTrace, resumeTrace } from "../src/trace/index.js";

interface ScriptedResponse {
  messages: AmspRecord[];
  outcome?: LLMOutcome;
}

/** A model that answers from a script, recording the new input each request carried. */
class ScriptedLLM implements LLMInterface {
  calls: AmspRecord[][] = [];
  constructor(private readonly responses: ScriptedResponse[]) {}

  async *streamGenerate(params: GenerativeModelParameters): AsyncGenerator<AmspRecord, LLMOutcome> {
    this.calls.push(params.newMessages);
    const next = this.responses.shift();
    if (!next) return { status: "fatal", errorMessage: "no scripted response" };
    for (const msg of next.messages) yield msg;
    return next.outcome ?? { status: "completed" };
  }
}

const fakeEnvironment: EnvironmentInterface = {
  async listTools() {
    return [];
  },
  async *executeTool() {
    throw new Error("no tool runs in these scenarios");
  },
  toolPermission() {
    return "rw";
  },
};

const allowAll: ApproveFn = async () => "allow";

const usage = (requestTotal: number, sessionTotal: number): AmspRecord =>
  tokenUsage(
    { cache_read: 0, cache_write: 0, output: 0, total: sessionTotal },
    { cache_read: 0, cache_write: 0, output: 0, total: requestTotal },
  );

const answer = (text: string, total: number): ScriptedResponse => ({
  messages: [assistantText(text), usage(total, total)],
});

const SESSION_ID = "sess_rotate";
const DAY = "2026-12-01";
/** Where the old context was assembled, and where things are now. */
const OLD = {
  agent_state: "/old-computer/alice/agent_state",
  workspace: "/old-computer/alice/site",
};
const NOW = { agent_state: "/here/bob/agent_state", workspace: "/here/bob/site" };

const metaUnder = (paths: typeof OLD): SessionMetaPayload => ({
  session_id: SESSION_ID,
  provider: "custom",
  model_id: "model-a",
  model_context_window: 200000,
  system_prompt: `# Environment\n- App Data Dir: ${paths.agent_state}\n- CWD: ${paths.workspace}`,
  agent_state: paths.agent_state,
  workspace: paths.workspace,
  source: "user",
});

const compaction: CompactionSettings = {
  maxContextLength: 1000,
  maxSessionTurns: -1,
  mode: "summarize",
  prompt: "COMPACT NOW",
};

const textOf = (m: AmspRecord): string => (m.payload as TextPayload).text;
const typeOf = (m: AmspRecord): string | undefined =>
  m.type === "session_meta" ? "session_meta" : (m.payload as { type?: string }).type;
const isCompactionEvent = (m: AmspRecord): boolean =>
  typeOf(m) === "compaction_begin" || typeOf(m) === "compaction_end";
const userTexts = (msgs: AmspRecord[]): string[] =>
  msgs
    .filter((m) => {
      const p = m.payload as { type?: string; role?: string };
      return p.type === "text" && p.role === "user";
    })
    .map(textOf);

async function drain(gen: AsyncGenerator<AmspRecord, unknown>): Promise<AmspRecord[]> {
  const all: AmspRecord[] = [];
  for (;;) {
    const res = await gen.next();
    if (res.done) return all;
    all.push(res.value);
  }
}

describe("a resumed Session that replaces its open context before its next run", () => {
  let traces: string;
  const sessions: Session[] = [];

  beforeEach(async () => {
    traces = await mkdtemp(join(tmpdir(), "penguin-rotate-before-run-"));
  });
  afterEach(async () => {
    for (const s of sessions.splice(0)) s.dispose();
    await rm(traces, { recursive: true, force: true });
  });

  const writer = (index = 1) =>
    new Writer({ tracesDir: traces, sessionId: SESSION_ID, dateDir: DAY, startIndex: index });
  const sinkOf = (w: Writer) => ({
    write: (msg: AmspRecord) => w.write(msg),
    rotate: () => w.rotate(),
    currentPath: () => w.currentPath(),
  });
  const files = async (): Promise<string[]> =>
    (await readdir(join(traces, DAY))).filter((f) => f.endsWith(".jsonl")).sort();

  /** The conversation as the old computer left it: one context, one answered turn. */
  async function oldConversation(): Promise<string> {
    const w = writer();
    const session = new Session({
      meta: metaUnder(OLD),
      bootstrap: async () => ({ llm: new ScriptedLLM([answer("answer one", 50)]) }),
      environment: fakeEnvironment,
      trace: sinkOf(w),
      imagesDir: join(traces, "scratch"),
      modelHasVision: true,
    });
    await drain(session.run([userText("task one")], { approve: allowAll }));
    session.dispose();
    return w.currentPath();
  }

  /**
   * The Session as the Agent rebuilds it from the Session's latest file: its replayed state, and
   * an opener that assembles each next context where things are now.
   */
  async function resume(opts: {
    llm: LLMInterface;
    next?: LLMInterface[];
    compaction?: CompactionSettings;
    rotate?: boolean;
  }): Promise<{ session: Session; file: string; opens: () => number }> {
    const index = (await files()).length;
    const w = writer(index);
    const file = w.currentPath();
    const resumed = resumeTrace(await readTrace(file), { tracePath: file });
    const next = [...(opts.next ?? [])];
    let opens = 0;
    const session = new Session({
      meta: resumed.meta!.payload,
      bootstrap: async ({ emit }) => {
        emit(toolListReady([]));
        return { llm: opts.llm };
      },
      environment: fakeEnvironment,
      trace: sinkOf(w),
      ...(opts.compaction ? { compaction: opts.compaction } : {}),
      openNextContext: ({ emit }) => {
        opens += 1;
        const llm = next.shift();
        if (!llm) throw new Error("no LLM prepared for the next context");
        emit(toolListReady([]));
        return { llm, sessionMeta: sessionMeta(metaUnder(NOW)) };
      },
      metaAlreadyWritten: true,
      initialEngineState: {
        carryOver: resumed.carryOver,
        ...(resumed.pendingSummary ? { pendingSummary: resumed.pendingSummary } : {}),
        ...(resumed.openingSummary ? { openingSummary: resumed.openingSummary } : {}),
        sessionTurns: resumed.sessionTurns,
        sessionTokens: resumed.sessionTokens,
        lastRequestTotal: resumed.lastRequestTotal,
        pendingTraceRotation: resumed.contextClosed,
        fromCompaction: resumed.contextClosed || (index > 1 && resumed.sessionTurns === 0),
      },
      resumedHistory: resumed.renderMessages,
      imagesDir: join(traces, "scratch"),
      modelHasVision: true,
      ...(opts.rotate ? { rotateContextBeforeRun: true } : {}),
    });
    sessions.push(session);
    return { session, file, opens: () => opens };
  }

  it("with no compaction configured, opens the next context with the hand-off note, which every later resume finds again", async () => {
    const oldFile = await oldConversation();

    // Resumed once: the context is replaced before the Task, and the new context's first
    // request fails, so no turn completes on it.
    const old = new ScriptedLLM([]);
    const failing = new ScriptedLLM([
      { messages: [], outcome: { status: "fatal", errorMessage: "the provider refused" } },
    ]);
    const first = await resume({ llm: old, next: [failing], rotate: true });
    const streamed = await drain(first.session.run([userText("task two")], { approve: allowAll }));
    first.session.dispose();

    expect(streamed.filter(isCompactionEvent)).toEqual([]);
    expect(old.calls).toEqual([]);
    const [note, ...rest] = failing.calls[0]!;
    expect(textOf(note!)).toContain(oldFile);
    expect(rest.map(textOf)).toEqual(["task two"]);

    // The note heads the next context's file, behind the context's own records; the file the
    // old context wrote gains no compaction pair.
    expect(await files()).toHaveLength(2);
    expect((await readTrace(oldFile)).filter(isCompactionEvent)).toEqual([]);
    const opened = await readTrace(writer(2).currentPath());
    expect(opened[0]!.payload).toMatchObject({ workspace: NOW.workspace });
    expect(opened.slice(0, 4).map(typeOf)).toEqual([
      "session_meta",
      "tool_list_ready",
      "text",
      "text",
    ]);
    expect(textOf(opened[2]!)).toBe(textOf(note!));

    // Resumed again: the note is the context's opening, sent first, ahead of what is still
    // unanswered; the context it heads is not replaced again.
    const answering = new ScriptedLLM([answer("answer two", 30)]);
    const second = await resume({ llm: answering });
    await drain(second.session.run([userText("task three")], { approve: allowAll }));
    second.session.dispose();
    expect(answering.calls[0]!.map(textOf)).toEqual([textOf(note!), "task two", "task three"]);
    expect(second.opens()).toBe(0);

    // Resumed a third time, after a turn completed: the note is in the history, once.
    const third = await resume({ llm: new ScriptedLLM([]) });
    expect(third.file).toBe(writer(2).currentPath());
    const history = resumeTrace(await readTrace(third.file)).history;
    expect(userTexts(history).filter((t) => t === textOf(note!))).toHaveLength(1);
    expect(userTexts(history)).toEqual([textOf(note!), "task two", "task three"]);
  });

  it("with compaction configured, summarizes the open context first and opens the next with the summary", async () => {
    await oldConversation();
    const old = new ScriptedLLM([answer("[summary]the distilled summary[/summary]", 60)]);
    const next = new ScriptedLLM([answer("answer two", 20)]);
    const { session } = await resume({ llm: old, next: [next], compaction, rotate: true });

    const streamed = await drain(session.run([userText("task two")], { approve: allowAll }));

    const kinds = streamed.map(typeOf);
    expect(kinds.indexOf("compaction_end")).toBeLessThan(kinds.indexOf("task_begin"));
    expect(streamed.filter(isCompactionEvent).map((m) => m.payload)).toEqual([
      expect.objectContaining({ type: "compaction_begin", reason: "manual", mode: "summarize" }),
      expect.objectContaining({ type: "compaction_end", reason: "manual", status: "completed" }),
    ]);
    const sent = next.calls[0]!.map(textOf);
    expect(sent[0]).toContain("the distilled summary");
    expect(sent.slice(1)).toEqual(["task two"]);
  });

  it("replaces the context once: the next run goes on in the context it opened", async () => {
    await oldConversation();
    const next = new ScriptedLLM([answer("answer two", 20), answer("answer three", 40)]);
    const { session, opens } = await resume({
      llm: new ScriptedLLM([]),
      next: [next],
      rotate: true,
    });

    await drain(session.run([userText("task two")], { approve: allowAll }));
    await drain(session.run([userText("task three")], { approve: allowAll }));

    expect(opens()).toBe(1);
    expect(next.calls).toHaveLength(2);
    expect(next.calls[1]!.map(textOf)).toEqual(["task three"]);
    expect(await files()).toHaveLength(2);
  });
});
