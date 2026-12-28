/**
 * Race-condition and lifecycle regression tests for the PenguinHarness full-screen TUI (`runTui`):
 * approval settlement without duplicate/detach POSTs, explicit deny preservation, async Alt+Up
 * recall draft merging and cross-session guarding, `/goal` interruptibility, serialized initial
 * resume subscription, and SSE cleanup after delayed session creation or attach on exit.
 *
 * Scenarios:
 * - Given an open approval prompt, when the user explicitly presses `n`, then `POST /approvals/:id`
 *   is sent with `{ decision: "deny" }`.
 * - Given an open approval prompt, when another surface decides it first (emitting `approval_decision`),
 *   then the TUI clears the prompt without sending any duplicate `POST /approvals/:id`.
 * - Given two queued approval requests where the second is decided externally while the first is
 *   open, when the user approves the first, then only the first posts and the second never prompts
 *   or posts.
 * - Given an open approval prompt when the run ends directly (`task_state: idle` without
 *   `approval_decision`), then the TUI settles the prompt without deadlocking or posting `"deny"`.
 * - Given an approval prompt that arrives while an `/agent` switch is completing, when the switch
 *   detaches from the old Session, then the approval closes without posting `"deny"` to the old
 *   Session and advertises a `penguin tui --resume` hint for it.
 * - Given a delayed `Alt+Up` queue recall, when the user keeps typing while `DELETE /follow-ups/:id`
 *   is in flight, then the recalled text merges ahead of the current draft without losing newly
 *   typed characters.
 * - Given a delayed `Alt+Up` queue recall when the user switches Agents before it completes, then
 *   the stale recalled text is discarded and never enters the new Agent's draft.
 * - Given a running `/goal` turn, once the server reports busy the connecting state clears, goal
 *   round activity renders, and pressing `Esc` aborts the goal once (`POST /abort`).
 * - Given `--resume` with a delayed `GET /messages?live=run`, when the user submits a message
 *   before resume finishes, then the initial resume subscription completes first (one SSE stream)
 *   and the submission steers the resumed running Session cleanly.
 * - Given a delayed `POST /sessions` or delayed initial resume `GET /messages?live=run`, when the
 *   user leaves before the request resolves and it completes afterwards, then no SSE stream stays
 *   open (every opened stream signal is aborted).
 */
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import {
  approvalDecision,
  assistantText,
  partialText,
  taskBegin,
  taskEnd,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import { FakeServer, type FakeSessionState } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");
const SESSION_ID = "session-2026-12-14-03-30-00-abcd1234";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 100, rows = 30) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void): void {
    this.started = true;
    this.onInput = onInput;
  }

  stop(): void {
    this.started = false;
    this.onInput = undefined;
  }

  async drainInput(): Promise<void> {}

  write(data: string): void {
    this.writes.push(data);
  }

  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }

  type(text: string): void {
    for (const ch of text) this.send(ch);
  }

  pasteAndSubmit(text: string): void {
    this.send(`\x1b[200~${text}\x1b[201~`);
    this.send("\r");
  }

  plainOutput(): string {
    return stripTerminalSequences(this.writes.join(""));
  }

  outputSince(offset: number): string {
    return stripTerminalSequences(this.writes.slice(offset).join(""));
  }

  mark(): number {
    return this.writes.length;
  }
}

function launchTui(
  opts: Partial<InteractiveLaunchOptions> = {},
  runtime: Omit<TuiRuntimeOptions, "terminal" | "out"> = {},
  lang: "en" | "zh" = "en",
) {
  const term = new FakeTerminal();
  let stdoutText = "";
  const done = runTui(
    {
      approvalMode: "allow-all",
      verbose: false,
      ...opts,
    },
    getMessages(lang),
    {
      terminal: term,
      out: {
        write(chunk: string) {
          stdoutText += chunk;
          return true;
        },
      },
      color: false,
      spinnerIntervalMs: 0,
      approvalGuardMs: 0,
      processHooks: false,
      ...runtime,
    },
  );
  return { term, out: () => stdoutText, done };
}

function createGate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

const approvalPosts = (srv: FakeServer) =>
  srv.requests.filter((r) => r.method === "POST" && r.path.includes("/approvals/"));

const steerTexts = (s: FakeSessionState): string[] => s.steers.map((b) => String(b.text));

let server: FakeServer;
let uninstall: () => void;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
});

describe("runTui: approval settlement without duplicate or detach POSTs", () => {
  it("preserves explicit user deny via POST /approvals/:id", async () => {
    server.hangTasks = true;
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"rm -rf tmp"}',
      toolCallId: "appr-deny",
    });
    server.onTask = () => [taskBegin(), userText("delete tmp"), call];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("delete tmp");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("rm -rf tmp"));

    const beforeApproval = tui.term.mark();
    server.emitServerEvent(session!.sessionId, { type: "approval_request", toolCall: call });
    await vi.waitFor(() =>
      expect(tui.term.outputSince(beforeApproval)).toContain("Run this command?"),
    );

    tui.term.send("n");
    await vi.waitFor(() =>
      expect(
        approvalPosts(server).find((r) => r.path.endsWith("/approvals/appr-deny"))?.body,
      ).toEqual({ decision: "deny" }),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("sends zero POST /approvals requests when decided externally or when the second queued approval is pre-decided", async () => {
    server.hangTasks = true;
    const call1 = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo one"}',
      toolCallId: "appr-1",
    });
    const call2 = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo two"}',
      toolCallId: "appr-2",
    });
    const call3 = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo three"}',
      toolCallId: "appr-3",
    });
    server.onTask = () => [taskBegin(), userText("run commands"), call1, call2, call3];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("run commands");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("echo three"));

    // 1. Open approval decided externally by Web App: clears without posting.
    const mark1 = tui.term.mark();
    server.emitServerEvent(session!.sessionId, { type: "approval_request", toolCall: call1 });
    await vi.waitFor(() => {
      const out = tui.term.outputSince(mark1);
      expect(out).toContain("Run this command?");
      expect(out).toContain("echo one");
    });
    const afterExternal1 = tui.term.mark();
    server.emit(session!.sessionId, approvalDecision("allow", "appr-1"));
    server.emit(
      session!.sessionId,
      toolCallOutput({ toolCallId: "appr-1", output: "one", status: "completed" }),
    );
    await vi.waitFor(() => expect(tui.term.writes.length).toBeGreaterThan(afterExternal1));
    expect(approvalPosts(server)).toEqual([]);

    // 2. Two queued approvals: decide call3 externally while call2 is open; approve call2 locally.
    const mark2 = tui.term.mark();
    server.emitServerEvent(session!.sessionId, { type: "approval_request", toolCall: call2 });
    server.emitServerEvent(session!.sessionId, { type: "approval_request", toolCall: call3 });
    await vi.waitFor(() => {
      const out = tui.term.outputSince(mark2);
      expect(out).toContain("Run this command?");
      expect(out).toContain("echo two");
    });

    server.emit(session!.sessionId, approvalDecision("allow", "appr-3"));
    tui.term.send("y");

    await vi.waitFor(() => expect(approvalPosts(server)).toHaveLength(1));
    expect(approvalPosts(server)[0]).toMatchObject({
      path: `/api/sessions/${session!.sessionId}/approvals/appr-2`,
      body: { decision: "allow" },
    });

    server.finishRun(session!.sessionId, [assistantText("All done."), taskEnd()]);
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("All done."));
    // Still only call2 posted; neither externally decided approval posted.
    expect(approvalPosts(server)).toHaveLength(1);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("clears an open approval without deadlocking or posting deny when the run returns to idle directly", async () => {
    server.hangTasks = true;
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"sleep 5"}',
      toolCallId: "appr-idle",
    });
    server.onTask = () => [taskBegin(), userText("wait"), call];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("wait");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("sleep 5"));

    const beforeApproval = tui.term.mark();
    server.emitServerEvent(session!.sessionId, { type: "approval_request", toolCall: call });
    await vi.waitFor(() =>
      expect(tui.term.outputSince(beforeApproval)).toContain("Run this command?"),
    );

    // Server ends the run directly without emitting approval_decision.
    const beforeIdle = tui.term.mark();
    session!.status = "idle";
    server.emitServerEvent(session!.sessionId, { type: "task_state", state: "idle" });

    // TUI must settle cleanly back to idle (no deadlock) and send zero POST /approvals.
    await vi.waitFor(() => expect(tui.term.writes.length).toBeGreaterThan(beforeIdle));
    expect(approvalPosts(server)).toEqual([]);

    // Editor regains focus and idle commands run cleanly without posting any approval decision.
    tui.term.pasteAndSubmit("/compact");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(t.compactNothing()));
    expect(approvalPosts(server)).toEqual([]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(approvalPosts(server)).toEqual([]);
  });

  it("detaches without posting deny when an /agent switch finishes while an approval is open", async () => {
    server.agents = [
      { agentId: "default_agent", name: "Default Agent", description: "" },
      { agentId: "coder", name: "Coder", description: "" },
    ];
    server.hangTasks = true;
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"deploy"}',
      toolCallId: "appr-switch",
    });
    server.onTask = () => [taskBegin(), userText("deploy app"), call];

    // Delay GET /models triggered during bootstrap for the new Agent so approval arrives mid-switch.
    const baseFetch = globalThis.fetch;
    const switchGate = createGate();
    let modelsCalls = 0;
    let switchBootstrapStarted = false;
    globalThis.fetch = (async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if ((init?.method ?? "GET").toUpperCase() === "GET" && url.endsWith("/models")) {
        modelsCalls += 1;
        if (modelsCalls === 2) {
          switchBootstrapStarted = true;
          await switchGate.promise;
        }
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("deploy app");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [firstSession] = [...server.sessions.values()];
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("deploy"));

    // Start `/agent coder`; while its bootstrap awaits /models, an approval arrives on the old session.
    tui.term.pasteAndSubmit("/agent coder");
    await vi.waitFor(() => expect(switchBootstrapStarted).toBe(true));

    const beforeApproval = tui.term.mark();
    server.emitServerEvent(firstSession!.sessionId, { type: "approval_request", toolCall: call });
    await vi.waitFor(() =>
      expect(tui.term.outputSince(beforeApproval)).toContain("Run this command?"),
    );

    // Complete the Agent switch: old session detaches without posting deny, and prints `penguin tui` hint.
    switchGate.release();
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Switched to Agent coder"));
    expect(tui.term.plainOutput()).toContain(`penguin tui --resume ${firstSession!.sessionId}`);
    expect(approvalPosts(server)).toEqual([]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui: async Alt+Up recall draft merge and session-change guard", () => {
  it("merges delayed Alt+Up recall with text typed while DELETE is in flight", async () => {
    server.hangTasks = true;
    server.onTask = () => [taskBegin(), userText("busy")];

    const baseFetch = globalThis.fetch;
    const recallGate = createGate();
    let deleteInFlight = false;
    let nextFollowUp = 1;

    globalThis.fetch = (async (input, init) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      const method = (init?.method ?? "GET").toUpperCase();
      const taskMatch = /^\/api\/sessions\/([^/]+)\/tasks$/.exec(url.pathname);
      if (taskMatch && method === "POST" && typeof init?.body === "string") {
        const sessionId = decodeURIComponent(taskMatch[1]!);
        const session = server.sessions.get(sessionId);
        const body = JSON.parse(init.body) as Record<string, unknown>;
        if (session && session.status !== "idle" && body.queueIfBusy === true) {
          const id = `fu-${nextFollowUp++}`;
          session.followUps.push({ ...body, id });
          server.emitServerEvent(sessionId, {
            type: "task_state",
            state: session.status,
            pendingFollowUps: session.followUps.map((f) => ({
              id: String(f.id),
              text: (f.input as Array<{ text?: string }>)[0]?.text ?? "",
            })),
          });
          return new Response(JSON.stringify({ sessionId, queued: true }), {
            status: 202,
            headers: { "content-type": "application/json" },
          });
        }
      }
      if (method === "DELETE" && url.pathname.includes("/follow-ups/")) {
        deleteInFlight = true;
        await recallGate.promise;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("busy");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("busy"));

    // Queue a follow-up via Alt+Enter.
    tui.term.send("\x1b[200~queued item\x1b[201~");
    tui.term.send("\x1b\r");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Queued (1)"));

    // Type initial draft, trigger Alt+Up (DELETE pauses at gate), then type more while DELETE is in flight.
    tui.term.type("before ");
    tui.term.send("\x1b\x1b[A");
    await vi.waitFor(() => expect(deleteInFlight).toBe(true));

    tui.term.type("after");
    recallGate.release();

    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Recalled queued message"));

    // Submit the merged draft as steering and verify BOTH newly typed text and recalled text survived.
    tui.term.send("\r");
    await vi.waitFor(() => expect(steerTexts(session!)).toEqual(["queued item\nbefore after"]));

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("discards a delayed Alt+Up recall if the user switches Agents before DELETE resolves", async () => {
    server.agents = [
      { agentId: "default_agent", name: "Default Agent", description: "" },
      { agentId: "coder", name: "Coder", description: "" },
    ];
    server.hangTasks = true;
    server.onTask = () => [taskBegin(), userText("busy")];

    const baseFetch = globalThis.fetch;
    const recallGate = createGate();
    let deleteInFlight = false;
    let nextFollowUp = 1;

    globalThis.fetch = (async (input, init) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      const method = (init?.method ?? "GET").toUpperCase();
      const taskMatch = /^\/api\/sessions\/([^/]+)\/tasks$/.exec(url.pathname);
      if (taskMatch && method === "POST" && typeof init?.body === "string") {
        const sessionId = decodeURIComponent(taskMatch[1]!);
        const session = server.sessions.get(sessionId);
        const body = JSON.parse(init.body) as Record<string, unknown>;
        if (session && session.status !== "idle" && body.queueIfBusy === true) {
          const id = `fu-${nextFollowUp++}`;
          session.followUps.push({ ...body, id });
          server.emitServerEvent(sessionId, {
            type: "task_state",
            state: session.status,
            pendingFollowUps: session.followUps.map((f) => ({
              id: String(f.id),
              text: (f.input as Array<{ text?: string }>)[0]?.text ?? "",
            })),
          });
          return new Response(JSON.stringify({ sessionId, queued: true }), {
            status: 202,
            headers: { "content-type": "application/json" },
          });
        }
      }
      if (method === "DELETE" && url.pathname.includes("/follow-ups/")) {
        deleteInFlight = true;
        await recallGate.promise;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("busy");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("busy"));

    tui.term.send("\x1b[200~stale recalled draft\x1b[201~");
    tui.term.send("\x1b\r");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Queued (1)"));

    tui.term.send("\x1b\x1b[A");
    await vi.waitFor(() => expect(deleteInFlight).toBe(true));

    // Switch Agents while recall is in flight, then release the old DELETE.
    tui.term.pasteAndSubmit("/agent coder");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Switched to Agent coder"));

    const afterSwitch = tui.term.mark();
    recallGate.release();
    for (let i = 0; i < 10; i += 1) await Promise.resolve();

    // New Agent starts with a clean draft; pressing Enter submits nothing, and no recall notice appears.
    expect(tui.term.outputSince(afterSwitch)).not.toContain("Recalled queued message");
    tui.term.type("fresh coder prompt\r");
    await vi.waitFor(() => expect(server.sessions.size).toBe(2));
    const sessions = [...server.sessions.values()];
    expect((sessions[1]!.tasks[0]!.input as Array<{ text: string }>)[0]!.text).toBe(
      "fresh coder prompt",
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui: /goal busy transition, initial resume ordering, and SSE cleanup on exit", () => {
  it("clears the connecting state on busy for /goal, shows goal round activity, and allows Esc abort", async () => {
    server.hangTasks = true;
    server.onTask = () => [taskBegin(), userText("reach 100% green")];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("/goal:50k reach 100% green");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("reach 100% green"));

    const beforeGoalRound = tui.term.mark();
    server.emitServerEvent(session!.sessionId, {
      type: "goal_started",
      objective: "reach 100% green",
      budget: 50_000,
    });
    server.emitServerEvent(session!.sessionId, {
      type: "goal_round",
      round: 2,
      used: 2400,
      budget: 50_000,
    });
    await vi.waitFor(() =>
      expect(tui.term.outputSince(beforeGoalRound)).toContain("goal round 2 2.4k/50k"),
    );
    expect(tui.term.outputSince(beforeGoalRound)).not.toContain("Connecting to Session");

    // Esc must interrupt the active /goal run (not stay stuck non-interruptible).
    tui.term.send("\x1b");
    await vi.waitFor(() => expect(session!.aborts).toBe(1));

    // Streaming delta + usage tokens render accurately after incremental screen sync.
    server.emit(session!.sessionId, partialText("start", "Part A "));
    server.emit(session!.sessionId, partialText("delta", "Part B"));
    server.emit(session!.sessionId, partialText("stop"));
    server.emit(
      session!.sessionId,
      tokenUsage(
        { cache_read: 0, cache_write: 200, output: 50, total: 250 },
        { cache_read: 0, cache_write: 200, output: 50, total: 250 },
      ),
    );
    server.finishRun(session!.sessionId, [assistantText("Part A Part B"), taskEnd()]);
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Part A Part B"));

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(tui.term.plainOutput()).not.toContain("[stats]");
  });

  it("serializes initial --resume subscription ahead of early user submissions", async () => {
    server.history = [taskBegin(), userText("earlier"), assistantText("earlier answer"), taskEnd()];
    server.liveRun = [taskBegin(), userText("still running"), partialText("start", "working")];
    const session = server.addSession({ sessionId: SESSION_ID, status: "running" });

    const baseFetch = globalThis.fetch;
    const historyGate = createGate();
    let historyRequested = false;
    let streamCount = 0;
    globalThis.fetch = (async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if ((init?.method ?? "GET").toUpperCase() === "GET") {
        if (url.includes(`/sessions/${SESSION_ID}/stream`)) {
          streamCount += 1;
        }
        if (url.includes(`/sessions/${SESSION_ID}/messages`)) {
          historyRequested = true;
          await historyGate.promise;
        }
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const tui = launchTui({ resume: SESSION_ID });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));
    await vi.waitFor(() => expect(historyRequested).toBe(true));

    // User submits a message before initial resume finishes reading history.
    tui.term.pasteAndSubmit("early steer");
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    // Must wait behind initial attach: no second SSE stream and no premature POST yet.
    expect(streamCount).toBe(1);
    expect(session.steers).toEqual([]);

    historyGate.release();
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("earlier answer"));
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["early steer"]));
    expect(streamCount).toBe(1);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("aborts any SSE stream opened by delayed session creation or delayed resume attach after leaving", async () => {
    server.hangTasks = true;
    server.onTask = () => [taskBegin(), userText("late create")];

    // 1. Delayed POST /sessions: leave via Ctrl+D before it returns, then release it.
    const baseFetch = globalThis.fetch;
    const sessionCreateGate = createGate();
    let createInFlight = false;
    const streamSignals: AbortSignal[] = [];

    globalThis.fetch = (async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "GET" && url.includes("/stream") && init?.signal) {
        streamSignals.push(init.signal);
      }
      if (method === "POST" && url.endsWith("/sessions")) {
        createInFlight = true;
        await sessionCreateGate.promise;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const freshTui = launchTui();
    await vi.waitFor(() => expect(freshTui.term.started).toBe(true));
    freshTui.term.pasteAndSubmit("late create");
    await vi.waitFor(() => expect(createInFlight).toBe(true));

    freshTui.term.send("\x04"); // Ctrl+D leave
    await freshTui.done;

    sessionCreateGate.release();
    await vi.waitFor(() => expect(streamSignals.length).toBeGreaterThanOrEqual(1));
    await vi.waitFor(() => expect(streamSignals.every((s) => s.aborted)).toBe(true));

    // 2. Delayed initial resume GET /messages?live=run: leave before it returns, then release it.
    server.addSession({ sessionId: SESSION_ID, status: "running" });
    const resumeGate = createGate();
    let resumeHistoryInFlight = false;
    const resumeStreamSignals: AbortSignal[] = [];

    globalThis.fetch = (async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "GET" && url.includes(`/sessions/${SESSION_ID}/stream`) && init?.signal) {
        resumeStreamSignals.push(init.signal);
      }
      if (method === "GET" && url.includes(`/sessions/${SESSION_ID}/messages`)) {
        resumeHistoryInFlight = true;
        await resumeGate.promise;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const resumeTui = launchTui({ resume: SESSION_ID });
    await vi.waitFor(() => expect(resumeTui.term.started).toBe(true));
    await vi.waitFor(() => expect(resumeHistoryInFlight).toBe(true));

    resumeTui.term.send("\x04"); // Ctrl+D leave
    await resumeTui.done;

    resumeGate.release();
    await vi.waitFor(() => expect(resumeStreamSignals.length).toBe(1));
    await vi.waitFor(() => expect(resumeStreamSignals[0]!.aborted).toBe(true));
  });
});
