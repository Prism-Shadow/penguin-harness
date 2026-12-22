/**
 * An Agent API run returns the agent's final answer: a Task that ends while background work it
 * started still owes a report does not end the run (05 「一次性调用方等到静默」). The real app and
 * session manager; the runtime is a fake that stands in for core's Session, owing a report after
 * its first Task until the test delivers it.
 *
 * Scenarios:
 * - Given a first Task that ends with a status while work is owed, the stream stays open, the
 *   report's Task streams on it, and the run's result is that Task's answer.
 * - Given owed work that ends without a report, the run ends at that moment with one Task.
 * - Given a caller that disconnects while the run waits, the work goes on: its report still
 *   starts the Session's next Task.
 * - Given a first Task that was aborted with work still owed, the run ends at once.
 * - Given an abort (`POST /sessions/:id/abort`) while the run waits, the run ends at once with
 *   the answer it has — completed, the first Task's text — and the abort answers 202; the work
 *   is not stopped, and its report later starts a Task outside the run.
 *
 * The Session's web event stream (`GET /api/sessions/:id/stream`, what `penguin run` reads),
 * frame by frame as the CLI parses it:
 * - Given a Task that ends while work is owed, its idle `task_state` carries `quiescent: false`;
 *   when the work settles without a report, a fresh idle `task_state` carries `quiescent: true`.
 * - Given the report instead, the report's Task runs and its idle carries `quiescent: true`.
 * - Given a subscription opened while work is owed, its snapshot says `quiescent: false`.
 *
 * End to end, a real core Session and a loopback model:
 * - Given an agent that starts a command with `run_in_background` and ends its turn with a
 *   status, `run()`'s result is the answer the agent gave once the command reported.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  abortEvent,
  assistantText,
  requestBegin,
  requestEnd,
  taskBegin,
  taskEnd,
  userText,
} from "@prismshadow/penguin-core";
import { RunCollector, readAmsp } from "@prismshadow/amsp";
import type { AmspFrame, AmspRecord } from "@prismshadow/amsp";
import type { AgentApiKeyCreateResponse } from "../src/api/types.js";
import { apiClient, createTestApp, loginAdmin, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";
import type { MockLLM } from "./live-session.js";

const P = "default_project";
const A = "default_agent";
const PREFIX = "/api/amsp/v1";

const typeOf = (r: AmspRecord): string => (r.payload as { type?: string }).type ?? r.type;
const recordsOf = (frames: AmspFrame[]): AmspRecord[] =>
  frames.flatMap((f) => (f.kind === "record" ? [f.record] : []));

/** A run stream read frame by frame, as a client reads it. */
function stream(res: Response) {
  const body = res.body!;
  const reader = readAmsp(body);
  return {
    /** Frames up to and including the first record of `kind`. */
    async until(kind: string): Promise<AmspFrame[]> {
      const out: AmspFrame[] = [];
      for (;;) {
        const r = await reader.next();
        if (r.done || r.value.kind === "done") throw new Error(`no ${kind} before the end`);
        out.push(r.value);
        if (r.value.kind === "record" && typeOf(r.value.record) === kind) return out;
      }
    },
    /** Everything left, to the end of the body. */
    async rest(): Promise<AmspFrame[]> {
      const out: AmspFrame[] = [];
      for (let r = await reader.next(); !r.done; r = await reader.next()) out.push(r.value);
      return out;
    },
    async disconnect(): Promise<void> {
      await reader.return(undefined);
      if (!body.locked) await body.cancel();
    },
  };
}

/**
 * A runtime whose first Task leaves background work owed — `abortFirst` makes that Task an
 * aborted one — and whose later Tasks answer from their input. `report()` settles the work with
 * a completion notice, the way core queues one and signals an idle host; `endSilently()`
 * settles it without one (a deliberate stop), signalling only the background-state change.
 */
function owingRuntime(sessionId: string, opts: { abortFirst?: boolean } = {}) {
  let owed = false;
  const notices: AmspRecord[] = [];
  let onNotice: () => void = () => {};
  let onState: () => void = () => {};
  const runs: AmspRecord[][] = [];
  const session = fakeSession(sessionId, {
    async *run(input) {
      runs.push(input);
      yield taskBegin();
      yield requestBegin();
      if (runs.length === 1) {
        owed = true;
        yield assistantText("The build is running; I will report when it finishes.");
        if (opts.abortFirst) {
          yield requestEnd("aborted", { attempt: 1 });
          yield abortEvent("user_abort");
          yield taskEnd();
          return;
        }
      } else {
        yield assistantText("The build passed.");
      }
      yield requestEnd("completed");
      yield taskEnd();
    },
    onBackgroundNotice: (listener) => (onNotice = listener),
    takeBackgroundNotices: () => notices.splice(0),
    hasPendingBackgroundNotices: () => notices.length > 0,
    hasOutstandingBackgroundWork: () => owed || notices.length > 0,
    onBackgroundState: (listener) => (onState = listener),
  });
  return {
    session,
    runs,
    report(): void {
      owed = false;
      notices.push(userText("[background_task_done]\nThe build finished: exit code 0", "harness"));
      onNotice();
    },
    endSilently(): void {
      owed = false;
      onState();
    },
  };
}

/** Turns the default Agent's API on and mints a key for it. */
async function exposeAgent(t: TestApp): Promise<string> {
  const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  const base = `/api/projects/${P}/agents/${A}/api`;
  expect((await admin.put(base, { enabled: true })).status).toBe(200);
  const res = await admin.post(`${base}/keys`, { name: "quiescence suite" });
  return ((await res.json()) as AgentApiKeyCreateResponse).secret;
}

/** The `task_state` server events of a Session's web event stream, read as the CLI reads the frames. */
function taskStates(res: Response) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return {
    async next(): Promise<{ state: string; quiescent?: boolean }> {
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end >= 0) {
          const block = buffer.slice(0, end).split("\n");
          buffer = buffer.slice(end + 2);
          const event = block
            .find((l) => l.startsWith("event:"))
            ?.slice(6)
            .trim();
          const data = block
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trimStart())
            .join("\n");
          if (event !== "server_event") continue;
          const ev = JSON.parse(data) as { type: string; state: string; quiescent?: boolean };
          if (ev.type === "task_state") return ev;
          continue;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error("the stream ended");
        buffer += decoder.decode(value, { stream: true });
      }
    },
    close: () => reader.cancel(),
  };
}

describe("Agent API: a run returns the final answer", () => {
  let t: TestApp;
  let key: string;
  let admin: ReturnType<typeof apiClient>;

  beforeAll(async () => {
    t = await createTestApp();
    key = await exposeAgent(t);
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  });
  afterAll(async () => {
    await t.deps.manager.shutdown();
    await t.cleanup();
  });

  /** Starts a run on an adopted runtime and returns its stream. */
  async function runOn(runtime: ReturnType<typeof owingRuntime>) {
    adoptSession(t.deps, runtime.session, { projectId: P, agentId: A, client: "api" });
    const res = await t.app.request(`${PREFIX}/agents/${P}/${A}/runs`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ session_id: runtime.session.sessionId, input: "build it" }),
    });
    expect(res.status).toBe(200);
    return stream(res);
  }

  /** Resolves once the Session has gone back to idle after its first Task. */
  const idle = (sessionId: string) => waitFor(() => t.deps.manager.statusOf(sessionId) === "idle");

  it("streams the report's Task on the same run and returns its answer", async () => {
    const runtime = owingRuntime(uniqueSessionId());
    const events = await runOn(runtime);
    const first = await events.until("task_end");
    await idle(runtime.session.sessionId);
    runtime.report();
    const frames = [...first, ...(await events.rest())];

    expect(frames.at(-1)).toEqual({ kind: "done" });
    expect(recordsOf(frames).filter((r) => typeOf(r) === "task_begin")).toHaveLength(2);
    // The report's Task took the notice as its input.
    expect((runtime.runs[1]![0]!.payload as { text: string }).text).toContain(
      "[background_task_done]",
    );
    const collector = new RunCollector({ sessionId: runtime.session.sessionId });
    for (const r of recordsOf(frames)) collector.add(r);
    expect(collector.result()).toMatchObject({ status: "completed", text: "The build passed." });
  });

  it("ends with its one Task when the owed work settles without a report", async () => {
    const runtime = owingRuntime(uniqueSessionId());
    const events = await runOn(runtime);
    const first = await events.until("task_end");
    await idle(runtime.session.sessionId);
    runtime.endSilently();
    const frames = [...first, ...(await events.rest())];

    expect(frames.at(-1)).toEqual({ kind: "done" });
    expect(recordsOf(frames).filter((r) => typeOf(r) === "task_begin")).toHaveLength(1);
    expect(runtime.runs).toHaveLength(1);
  });

  it("leaves the work going when the caller disconnects while waiting", async () => {
    const runtime = owingRuntime(uniqueSessionId());
    const events = await runOn(runtime);
    await events.until("task_end");
    await idle(runtime.session.sessionId);
    await events.disconnect();
    runtime.report();

    await waitFor(() => runtime.runs.length === 2);
    await idle(runtime.session.sessionId);
  });

  it("ends at once with the answer it has when aborted while it waits, leaving the work going", async () => {
    const runtime = owingRuntime(uniqueSessionId());
    const sessionId = runtime.session.sessionId;
    const events = await runOn(runtime);
    const first = await events.until("task_end");
    await idle(sessionId);
    const abort = await t.app.request(`${PREFIX}/sessions/${sessionId}/abort`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
    });
    const frames = [...first, ...(await events.rest())];

    expect(abort.status).toBe(202);
    expect(frames.at(-1)).toEqual({ kind: "done" });
    const collector = new RunCollector({ sessionId });
    for (const r of recordsOf(frames)) collector.add(r);
    expect(collector.result()).toMatchObject({
      status: "completed",
      text: "The build is running; I will report when it finishes.",
    });
    // Nothing waits any more: a second abort stops nothing.
    const again = await t.app.request(`${PREFIX}/sessions/${sessionId}/abort`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
    });
    expect(again.status).toBe(204);
    // The work was not stopped: its report still starts a Task of the Session's.
    runtime.report();
    await waitFor(() => runtime.runs.length === 2);
    await idle(sessionId);
  });

  it("marks each idle on the Session's event stream with whether reports are owed", async () => {
    const runtime = owingRuntime(uniqueSessionId());
    const sessionId = runtime.session.sessionId;
    adoptSession(t.deps, runtime.session, { projectId: P, agentId: A, client: "api" });
    const states = taskStates(await admin.get(`/api/sessions/${sessionId}/stream`));
    try {
      expect(await states.next()).toMatchObject({ state: "idle", quiescent: true });
      await admin.post(`/api/sessions/${sessionId}/tasks`, {
        input: [{ type: "text", text: "build it" }],
      });
      expect(await states.next()).toMatchObject({ state: "running" });
      expect(await states.next()).toEqual(
        expect.objectContaining({ state: "idle", quiescent: false }),
      );

      // A subscriber that arrives while the report is owed reads it from the snapshot.
      const late = taskStates(await admin.get(`/api/sessions/${sessionId}/stream`));
      expect(await late.next()).toMatchObject({ state: "idle", quiescent: false });
      await late.close();

      runtime.endSilently();
      expect(await states.next()).toMatchObject({ state: "idle", quiescent: true });
    } finally {
      await states.close();
    }
  });

  it("marks the idle after a report's Task quiescent once nothing more is owed", async () => {
    const runtime = owingRuntime(uniqueSessionId());
    const sessionId = runtime.session.sessionId;
    adoptSession(t.deps, runtime.session, { projectId: P, agentId: A, client: "api" });
    const states = taskStates(await admin.get(`/api/sessions/${sessionId}/stream`));
    try {
      await states.next();
      await admin.post(`/api/sessions/${sessionId}/tasks`, {
        input: [{ type: "text", text: "build it" }],
      });
      expect(await states.next()).toMatchObject({ state: "running" });
      expect(await states.next()).toMatchObject({ state: "idle", quiescent: false });
      runtime.report();
      expect(await states.next()).toMatchObject({ state: "running" });
      expect(await states.next()).toMatchObject({ state: "idle", quiescent: true });
      expect(runtime.runs).toHaveLength(2);
    } finally {
      await states.close();
    }
  });

  it("ends at once when its Task was aborted, owed work or not", async () => {
    const runtime = owingRuntime(uniqueSessionId(), { abortFirst: true });
    const events = await runOn(runtime);
    const frames = await events.rest();

    expect(frames.at(-1)).toEqual({ kind: "done" });
    expect(recordsOf(frames).map(typeOf)).toContain("abort");
    expect(runtime.runs).toHaveLength(1);
    runtime.endSilently();
  });
});

describe("Agent API: a real Session's run waits for its background command", () => {
  let t: TestApp;
  let key: string;
  let mock: MockLLM;

  beforeAll(async () => {
    mock = await startMockLLM((n) =>
      n === 1
        ? {
            toolUse: {
              id: "toolu_build",
              name: "exec_command",
              input: {
                description: "Build in the background",
                cmd: "sleep 0.5; printf built-ok",
                run_in_background: true,
              },
            },
          }
        : n === 2
          ? "The build is running; I will report when it finishes."
          : "The build passed.",
    );
    // Titles stay off, so the model is asked for the run alone.
    t = await createTestApp({ titles: { maybeGenerate: () => {} } });
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const models = await admin.put(`/api/projects/${P}/models`, {
      defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
      models: [
        {
          provider: "custom",
          modelId: MOCK_MODEL_ID,
          apiKey: "sk-mock",
          baseUrl: mock.url,
          contextWindow: 200_000,
        },
      ],
    });
    expect(models.status, await models.text()).toBe(200);
    key = await exposeAgent(t);
  });
  afterAll(async () => {
    await t.deps.manager.shutdown();
    await t.cleanup();
    await mock.close();
  });

  it("returns the answer given once the command reported, not the status line", async () => {
    const res = await t.app.request(`${PREFIX}/agents/${P}/${A}/runs`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ input: "Build the project" }),
    });
    expect(res.status).toBe(200);
    const frames = await stream(res).rest();

    expect(frames.at(-1)).toEqual({ kind: "done" });
    const records = recordsOf(frames).filter((r) => !r.origin?.length);
    expect(records.filter((r) => typeOf(r) === "task_begin")).toHaveLength(2);
    const collector = new RunCollector();
    for (const r of recordsOf(frames)) collector.add(r);
    expect(collector.result()).toMatchObject({ status: "completed", text: "The build passed." });
    // The third request is the report's Task: it carried the command's output.
    expect(mock.requests).toHaveLength(3);
    expect(requestText(mock.requests[2]!)).toContain("built-ok");
  });
});
