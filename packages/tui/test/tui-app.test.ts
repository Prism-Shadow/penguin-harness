/**
 * End-to-end behavior tests for the PenguinHarness full-screen TUI (`runTui`):
 * core session lifecycle, draft recovery, serialized turn starts, streaming, approvals,
 * resume without duplicate history, Web-launched turns, Esc abort vs exit detach, and cleanup.
 *
 * Scenarios:
 * - Given a fresh TUI session, when it starts and the user leaves via `/exit`, `Ctrl+D`, or
 *   double `Ctrl+C`, then the redundant startup new-conversation notice stays off screen, zero
 *   write requests are sent to the server, no resume hint is printed, and the terminal stops cleanly.
 * - Given a fresh TUI session whose default model lacks a configured API key, when it starts, then
 *   the actionable model readiness warning is shown while lazy session creation still writes nothing
 *   on exit.
 * - Given a fresh TUI session whose `POST /sessions` is delayed, when two messages are submitted
 *   back-to-back before creation resolves, then exactly one Session is created and the second
 *   message routes to that Session instead of creating a duplicate.
 * - Given `POST /sessions` fails once with 503, when the user sends a first message, then the error
 *   is displayed, the unsent message is restored into the empty draft, and pressing Enter retries it;
 *   when the user has already started typing a replacement draft, the new draft is preserved untouched.
 * - Given the server refuses the first `/goal` turn with 409, then the newly created Session is
 *   deleted, the `/goal` command is restored to the draft, and retrying creates one Session and runs it.
 * - Given a streaming turn with thinking, assistant text, multi-line tool output, and token usage,
 *   then public thinking renders expanded by default while tool output stays compact with no
 *   `[stats]` noise after the task ends, `Ctrl+T` toggles reasoning off and back on, and `Ctrl+O`
 *   expands compact tool output (staying in sync with `/verbose`).
 * - Given a running Task with an unfinished editor draft and an open Help overlay, when an
 *   `approval_request` arrives, then the overlay closes, the approval prompt (`Run this command?`)
 *   takes focus without touching the draft, `Ctrl+L` / `F1` do not steal focus, and approving with
 *   `y` or rejecting via `Esc` posts the decision (without aborting on `Esc`) and preserves the draft.
 * - Given `--resume` on a running Session with prior history and records published between subscribe
 *   and history read, then history and live run render once with no duplicates, `Esc` aborts the run
 *   without leaving, and `/exit` detaches leaving the Task running and prints the resume hint.
 * - Given `--resume` when the Agent has no recorded Sessions, then `runTui` writes an error, sets
 *   `process.exitCode = 1`, and never starts the terminal.
 * - Given an idle resumed TUI session, when the Web App starts a run on the same Session, then the
 *   TUI follows and renders the Web-launched input and streamed output, steers on Enter, aborts on
 *   Esc, and returns to idle so a subsequent Enter starts a new turn.
 * - Given a resumed compacting Session, then the in-progress compaction summary stays off screen.
 * - Given an open approval prompt that is decided from another surface (Web App), then the TUI
 *   clears its approval prompt without hanging the turn and restores editor focus.
 * - Given a resumed Session on a legacy server with omitted records, then the TUI warns to upgrade
 *   and reports the omitted count while still following the run.
 * - Given a turn with reconnect retries, MCP connect, abort, token usage, and nested subagent tool
 *   calls, then each lifecycle record projects cleanly without `[stats]` noise after the task ends
 *   while harness-injected inputs stay hidden.
 */
import type { Terminal } from "@earendil-works/pi-tui";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  compactionBegin,
  compactionEnd,
  mcpConnectBegin,
  mcpConnectEnd,
  partialText,
  partialThinking,
  requestBegin,
  requestEnd,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userSteeringText,
  userText,
  withOrigin,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import { FakeServer, type FakeSessionState } from "@prismshadow/penguin-cli-runtime/testing";
import { fullscreenPlainText } from "./tui-frame.js";

const t = getMessages("en");
const SESSION_ID = "session-2026-11-06-13-09-04-cec67b17";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  startCount = 0;
  stopCount = 0;
  drainCount = 0;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 100, rows = 30) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize: () => void): void {
    this.started = true;
    this.startCount += 1;
    this.onInput = onInput;
    this.onResize = onResize;
  }

  stop(): void {
    this.started = false;
    this.stopCount += 1;
    this.onInput = undefined;
    this.onResize = undefined;
  }

  async drainInput(): Promise<void> {
    this.drainCount += 1;
  }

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
    return this.outputSince(0);
  }

  /** Returns the latest rendered frame slice (or full output if not yet redrawn). */
  outputSince(offset: number): string {
    return fullscreenPlainText(this.writes.slice(offset).join(""));
  }

  mark(): number {
    return this.writes.length;
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }
}

interface TuiHarness {
  readonly term: FakeTerminal;
  readonly out: () => string;
  readonly done: Promise<void>;
}

function baseLaunchOptions(
  overrides: Partial<InteractiveLaunchOptions> = {},
): InteractiveLaunchOptions {
  return {
    approvalMode: "allow-all",
    verbose: false,
    ...overrides,
  };
}

function launchTui(
  opts: Partial<InteractiveLaunchOptions> = {},
  runtime: Omit<TuiRuntimeOptions, "terminal" | "out"> = {},
  lang: "en" | "zh" = "en",
): TuiHarness {
  const term = new FakeTerminal();
  let stdoutText = "";
  const done = runTui(baseLaunchOptions(opts), getMessages(lang), {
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
  });
  return { term, out: () => stdoutText, done };
}

const taskTexts = (s: FakeSessionState): string[] =>
  s.tasks.map((b) => (b.input as Array<{ text: string }>)[0]!.text);
const steerTexts = (s: FakeSessionState): string[] => s.steers.map((b) => String(b.text));
const occurrences = (text: string, part: string): number => text.split(part).length - 1;

let server: FakeServer;
let uninstall: () => void;
let savedExitCode: string | number | null | undefined;

beforeEach(() => {
  savedExitCode = process.exitCode;
  process.exitCode = undefined;
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(() => {
  uninstall();
  process.exitCode = savedExitCode;
  vi.restoreAllMocks();
});

describe("runTui: lazy startup and clean exit", () => {
  it("writes nothing on the server and prints no resume hint when left via /exit, Ctrl+D, or double Ctrl+C", async () => {
    const writes = () => server.requests.filter((r) => r.method !== "GET");

    // 1. /exit
    const a = launchTui();
    await vi.waitFor(() => expect(a.term.started).toBe(true));
    expect(a.term.plainOutput()).not.toContain(t.chatNewConversation());
    a.term.pasteAndSubmit("/exit");
    await a.done;
    expect(a.term.started).toBe(false);
    expect(a.term.stopCount).toBeGreaterThanOrEqual(1);
    expect(a.out()).toBe("");

    // 2. Ctrl+D on empty input
    const b = launchTui();
    await vi.waitFor(() => expect(b.term.started).toBe(true));
    b.term.send("\x04");
    await b.done;
    expect(b.term.started).toBe(false);
    expect(b.out()).toBe("");

    // 3. Double Ctrl+C while idle
    const c = launchTui();
    await vi.waitFor(() => expect(c.term.started).toBe(true));
    c.term.send("\x03");
    await vi.waitFor(() => expect(c.term.plainOutput()).toContain("Press Ctrl+C again to leave"));
    c.term.send("\x03");
    await c.done;
    expect(c.term.started).toBe(false);
    expect(c.out()).toBe("");

    expect(server.sessions.size).toBe(0);
    expect(writes()).toEqual([]);
  });

  it("preserves actionable model readiness warnings on startup without the new-conversation notice or server writes", async () => {
    server.defaultModel = { provider: "deepseek", modelId: "deepseek-chat" };
    server.projectModels = [
      {
        provider: "deepseek",
        modelId: "deepseek-chat",
        effective: { apiKeySource: "none" },
        envKey: "DEEPSEEK_API_KEY",
        isDefault: true,
      },
    ];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    const startup = tui.term.plainOutput().replace(/\s+/g, " ");
    expect(startup).toContain("Model unavailable");
    expect(startup).toContain("deepseek-chat (deepseek)");
    expect(startup).toContain("Run /login");
    expect(startup).toContain("DEEPSEEK_API_KEY");
    expect(startup).not.toContain("penguin config model add");
    expect(startup).not.toContain("--api-key");
    expect(startup).not.toContain(t.chatNewConversation());

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(server.sessions.size).toBe(0);
    expect(server.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });

  it("reports no_session and never starts the terminal when --resume finds no sessions", async () => {
    const tui = launchTui({ resume: true });
    await tui.done;
    expect(tui.term.startCount).toBe(0);
    expect(tui.out()).toContain(t.resumeNoSession());
    expect(process.exitCode).toBe(1);
  });
});

describe("runTui: serialized first message and draft recovery", () => {
  it("creates only one Session when two messages are submitted before POST /sessions finishes", async () => {
    server.hangTasks = true;
    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
    ];

    // Hold the very first POST /sessions behind a gate so a second submit arrives mid-create.
    const realFetch = globalThis.fetch;
    let releaseCreate!: () => void;
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve;
    });
    let createCalls = 0;
    globalThis.fetch = (async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if ((init?.method ?? "GET").toUpperCase() === "POST" && url.endsWith("/sessions")) {
        createCalls += 1;
        await createGate;
      }
      return realFetch(input, init);
    }) as typeof globalThis.fetch;

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("first message");
    await vi.waitFor(() => expect(createCalls).toBe(1));
    tui.term.pasteAndSubmit("second message");

    releaseCreate();

    await vi.waitFor(() => {
      const [only] = [...server.sessions.values()];
      expect(only).toBeDefined();
      expect(taskTexts(only!)).toEqual(["first message"]);
      expect(steerTexts(only!)).toEqual(["second message"]);
    });

    expect(server.sessions.size).toBe(1);
    expect(createCalls).toBe(1);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("restores an unsent first message into the draft when Session create fails, without overwriting a new draft", async () => {
    server.failSessionCreates = 1;
    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
      partialText("start", "Recovered reply"),
      partialText("stop"),
      assistantText("Recovered reply"),
      taskEnd(),
    ];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("retry me");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("The server is restarting."));
    expect(server.sessions.size).toBe(0);

    // Pressing Enter submits the restored draft and succeeds on retry.
    tui.term.send("\r");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Recovered reply"));
    expect(server.sessions.size).toBe(1);
    const [session] = [...server.sessions.values()];
    expect(taskTexts(session!)).toEqual(["retry me"]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(tui.out()).toContain(`penguin tui --resume ${session!.sessionId}`);
  });

  it("does not clobber a replacement draft typed while first-message creation is failing", async () => {
    server.failSessionCreates = 1;
    const realFetch = globalThis.fetch;
    let releaseFail!: () => void;
    const failGate = new Promise<void>((resolve) => {
      releaseFail = resolve;
    });
    let intercepted = false;
    globalThis.fetch = (async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        !intercepted &&
        (init?.method ?? "GET").toUpperCase() === "POST" &&
        url.endsWith("/sessions")
      ) {
        intercepted = true;
        await failGate;
      }
      return realFetch(input, init);
    }) as typeof globalThis.fetch;

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("stale draft");
    await vi.waitFor(() => expect(intercepted).toBe(true));

    // User begins typing a fresh draft before the 503 returns.
    tui.term.type("brand new draft");
    releaseFail();
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("kept your current draft"));

    // Pressing Enter submits the user's new draft, not the failed stale one.
    tui.term.send("\r");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    expect(taskTexts(session!)).toEqual(["brand new draft"]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("rolls back a newly created Session on 4xx first-message refusal and restores /goal to the draft", async () => {
    server.refuseTasks = ["goal_plugin_not_installed"];
    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("/goal:200k fix the build");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("goal_plugin_not_installed"));
    expect(server.sessions.size).toBe(0);
    expect(server.requests.some((r) => r.method === "DELETE")).toBe(true);

    // Retry the restored `/goal:200k fix the build` draft directly via Enter.
    tui.term.send("\r");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    expect(session!.tasks).toEqual([
      { input: [{ type: "text", text: "fix the build" }], goal: { budget: 200_000 } },
    ]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui: streaming, thinking, tool collapsing, and approval focus protection", () => {
  it("streams thinking, assistant text, and compact tool output with no [stats] noise, toggled by Ctrl+T, Ctrl+O, and /verbose", async () => {
    const longOutput = Array.from({ length: 14 }, (_, i) => `tool-line-${i + 1}`).join("\n");
    server.onTask = () => [
      taskBegin(),
      userText("inspect project"),
      partialThinking("start", "checking files"),
      partialThinking("stop"),
      thinkingMessage("checking files"),
      toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "tc-1" }),
      toolCallOutput({ toolCallId: "tc-1", output: longOutput, status: "completed" }),
      partialText("start", "All checks passed."),
      partialText("stop"),
      assistantText("All checks passed."),
      tokenUsage(
        { cache_read: 0, cache_write: 300, output: 80, total: 380 },
        { cache_read: 0, cache_write: 300, output: 80, total: 380 },
      ),
      taskEnd(),
    ];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("inspect project");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("All checks passed."));
    const initial = tui.term.plainOutput();
    // Default view: public thinking is expanded while tool output stays collapsed with no [stats] noise.
    expect(initial).toContain("ls");
    expect(initial).not.toContain("tool-line-7");
    expect(initial).toContain("Thinking  Ctrl+T to hide");
    expect(initial).toContain("checking files");
    expect(initial).not.toContain("[stats]");

    // Ctrl+T hides reasoning, and pressing Ctrl+T again restores it.
    const markHideThinking = tui.term.mark();
    tui.term.send("\x14");
    await vi.waitFor(() => expect(tui.term.writes.length).toBeGreaterThan(markHideThinking));
    const hiddenFrame = tui.term.outputSince(markHideThinking);
    expect(hiddenFrame).toContain("All checks passed.");
    expect(hiddenFrame).not.toContain("checking files");

    const markShowThinking = tui.term.mark();
    tui.term.send("\x14");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markShowThinking)).toContain("checking files"),
    );

    // Ctrl+O expands compact tool output.
    const markExpand = tui.term.mark();
    tui.term.send("\x0f");
    await vi.waitFor(() => {
      const expanded = tui.term.outputSince(markExpand);
      expect(expanded).toContain("tool-line-1");
      expect(expanded).toContain("tool-line-7");
      expect(expanded).toContain("tool-line-14");
    });

    // Ctrl+O collapses tool output again, and /verbose stays in sync by expanding it back.
    const markCollapse = tui.term.mark();
    tui.term.send("\x0f");
    await vi.waitFor(() => expect(tui.term.writes.length).toBeGreaterThan(markCollapse));
    expect(tui.term.outputSince(markCollapse)).not.toContain("tool-line-7");

    const markVerbose = tui.term.mark();
    tui.term.pasteAndSubmit("/verbose");
    await vi.waitFor(() => {
      const expanded = tui.term.outputSince(markVerbose);
      expect(expanded).toContain(t.verboseOn());
      expect(expanded).toContain("tool-line-7");
    });

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(tui.term.plainOutput()).not.toContain("[stats]");
  });

  it("closes an open overlay on approval_request, protects focus, and preserves the draft across allow and Esc rejection", async () => {
    server.hangTasks = true;
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"rm -rf build"}',
      toolCallId: "appr-1",
    });
    server.onTask = () => [taskBegin(), userText("clean build"), call];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("clean build");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("rm -rf build"));

    // User types a half-finished steering draft and opens Help (F1).
    tui.term.type("keep dist");
    tui.term.send("\x1bOP"); // F1
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Keyboard shortcuts"));

    // Approval request arrives: closes Help overlay and focuses ApprovalPanel.
    const beforeApproval = tui.term.mark();
    server.emitServerEvent(session!.sessionId, {
      type: "approval_request",
      toolCall: call,
    });
    await vi.waitFor(() =>
      expect(tui.term.outputSince(beforeApproval)).toContain("Run this command?"),
    );

    // Pressing Ctrl+L or F1 during approval must not steal focus or open overlays.
    tui.term.send("\x0c"); // Ctrl+L
    tui.term.send("\x1bOP"); // F1

    // Pressing 'y' answers the approval and restores editor focus with the draft intact.
    tui.term.send("y");
    await vi.waitFor(() =>
      expect(
        server.requests.find((r) => r.method === "POST" && r.path.endsWith("/approvals/appr-1"))
          ?.body,
      ).toEqual({ decision: "allow" }),
    );

    // Finish typing on the preserved draft and submit as steering.
    tui.term.type(" intact\r");
    await vi.waitFor(() => expect(steerTexts(session!)).toEqual(["keep dist intact"]));

    // Second approval: user types another draft, then rejects via Esc without losing draft or aborting.
    tui.term.type("still editing");
    const rejectCall = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"git reset --hard"}',
      toolCallId: "appr-2",
    });
    const beforeReject = tui.term.mark();
    server.emit(session!.sessionId, rejectCall);
    server.emitServerEvent(session!.sessionId, {
      type: "approval_request",
      toolCall: rejectCall,
    });
    await vi.waitFor(() => {
      const rendered = tui.term.outputSince(beforeReject);
      expect(rendered).toContain("Run this command?");
      expect(rendered).toContain("git reset --hard");
    });

    tui.term.send("\x1b"); // Esc rejects approval without aborting the turn
    await vi.waitFor(() =>
      expect(
        server.requests.find((r) => r.method === "POST" && r.path.endsWith("/approvals/appr-2"))
          ?.body,
      ).toEqual({ decision: "deny" }),
    );
    expect(session!.aborts).toBe(0);

    // Finish typing on the preserved draft after Esc rejection and submit as steering.
    tui.term.type(" safely\r");
    await vi.waitFor(() =>
      expect(steerTexts(session!)).toEqual(["keep dist intact", "still editing safely"]),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui: resume, Web-launched turns, Esc abort vs exit detach, and compaction", () => {
  it("resumes a running Session without duplicating history, aborts once on Esc, and detaches on /exit", async () => {
    const steering = userText(userSteeringText("keep the old API"));
    server.history = [
      taskBegin(),
      userText("first question"),
      assistantText("first answer"),
      taskEnd(),
    ];
    server.liveRun = [
      taskBegin(),
      userText("fix the failing test"),
      partialText("start", "Renaming the helper"),
      steering,
    ];
    server.beforeHistoryRead = () => {
      server.emit(SESSION_ID, partialText("delta", " the helper"));
      server.emit(SESSION_ID, steering);
    };
    const session = server.addSession({ sessionId: SESSION_ID, status: "running" });

    const tui = launchTui({ resume: "cec67b17" });
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Renaming the helper"));

    server.emit(SESSION_ID, partialText("delta", " now."));
    server.emit(SESSION_ID, partialText("stop"));
    server.emit(SESSION_ID, assistantText("Renaming the helper now."));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Renaming the helper now."));

    // Pressing Esc aborts the running task at most once without exiting TUI.
    tui.term.send("\x1b");
    await vi.waitFor(() => expect(session.aborts).toBe(1));
    tui.term.send("\x1b");
    expect(session.aborts).toBe(1);
    expect(tui.term.started).toBe(true);

    // Leaving via /exit detaches without aborting again and prints the resume hint.
    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    expect(session.status).toBe("running");
    expect(session.aborts).toBe(1);
    expect(tui.out()).toContain(`penguin tui --resume ${SESSION_ID}`);

    // Final screen content has no duplicated history or overlap records.
    const finalFrame = tui.term.plainOutput();
    expect(finalFrame).toContain("first answer");
    expect(finalFrame).not.toContain("the helper the helper");
    expect(
      occurrences(finalFrame.slice(finalFrame.lastIndexOf("first answer")), "keep the old API"),
    ).toBe(1);
  });

  it("follows a Web-launched run on an idle Session, steers on Enter, and aborts on Esc", async () => {
    server.history = [taskBegin(), userText("earlier"), assistantText("earlier reply"), taskEnd()];
    const session = server.addSession({ sessionId: SESSION_ID, status: "idle" });

    const tui = launchTui({ resume: SESSION_ID });
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("earlier reply"));

    // Another surface (Web App) starts a run.
    session.status = "running";
    server.emitServerEvent(SESSION_ID, { type: "task_state", state: "running" });
    server.emit(SESSION_ID, taskBegin());
    server.emit(SESSION_ID, userText("launched from web"));
    server.emit(SESSION_ID, partialText("start", "Working in browser"));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("launched from web"));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Working in browser"));

    // Typing and pressing Enter steers the Web-launched run.
    tui.term.pasteAndSubmit("also update tests");
    await vi.waitFor(() => expect(steerTexts(session)).toEqual(["also update tests"]));

    // Pressing Esc aborts the Web-launched run.
    tui.term.send("\x1b");
    await vi.waitFor(() => expect(session.aborts).toBe(1));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(t.taskInterrupted()));

    // Ending the run returns TUI to idle cleanly so the next submit starts a new turn.
    const beforeIdle = tui.term.mark();
    session.status = "idle";
    server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });
    await vi.waitFor(() => expect(tui.term.writes.length).toBeGreaterThan(beforeIdle));

    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
      assistantText("Idle turn accepted."),
      taskEnd(),
    ];
    tui.term.pasteAndSubmit("next idle message");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Idle turn accepted."));
    expect(taskTexts(session)).toEqual(["next idle message"]);
    expect(steerTexts(session)).toEqual(["also update tests"]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("keeps a running compaction summary off screen", async () => {
    server.history = [];
    server.liveRun = [
      compactionBegin({ reason: "context", mode: "summarize", context: 150, turns: 3 }),
      partialText("start", "SECRET SUMMARY DRAFT"),
    ];
    const session = server.addSession({ sessionId: SESSION_ID, status: "compacting" });

    const tui = launchTui({ resume: SESSION_ID });
    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain(t.compactionStart("summarize", "context")),
    );

    server.emit(SESSION_ID, partialText("delta", " MORE SUMMARY"));
    server.emit(SESSION_ID, partialText("stop"));
    server.emit(
      SESSION_ID,
      compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
    );
    session.status = "idle";
    server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });

    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain(t.compactionStop("summarize", "completed")),
    );
    expect(tui.term.plainOutput()).not.toContain("SECRET SUMMARY DRAFT");
    expect(tui.term.plainOutput()).not.toContain("MORE SUMMARY");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("clears a pending approval prompt without hanging when another surface decides it first", async () => {
    server.hangTasks = true;
    const call = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo hi"}',
      toolCallId: "appr-remote",
    });
    server.onTask = () => [taskBegin(), userText("run echo"), call];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("run echo");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("echo hi"));

    const beforeApproval = tui.term.mark();
    server.emitServerEvent(session!.sessionId, { type: "approval_request", toolCall: call });
    await vi.waitFor(() =>
      expect(tui.term.outputSince(beforeApproval)).toContain("Run this command?"),
    );

    // Another surface approves the tool call and completes the run.
    server.emit(session!.sessionId, approvalDecision("allow", "appr-remote"));
    server.finishRun(session!.sessionId, [
      toolCallOutput({ toolCallId: "appr-remote", output: "hi", status: "completed" }),
      assistantText("Done remotely."),
      taskEnd(),
    ]);

    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Done remotely."));
    // TUI is back to idle and accepts /exit cleanly without hanging on the old approval.
    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("warns about omitted records and legacy server on resume, and projects lifecycle events cleanly", async () => {
    server.liveRunOmitted = 7;
    server.history = [taskBegin(), userText("old"), assistantText("old reply"), taskEnd()];
    server.liveRun = [
      taskBegin(),
      userText("harness internal prompt", "harness"),
      mcpConnectBegin(["docs"]),
      mcpConnectEnd({
        status: "completed",
        results: [
          { server: "docs", transport: "stdio", status: "completed", duration_ms: 12, tools: 1 },
        ],
      }),
      requestBegin("medium"),
      requestEnd("retryable", { attempt: 1, retryInMs: 500, errorCode: "timeout" }),
      withOrigin(
        toolCall({ name: "read_file", arguments: '{"file_path":"a/b.ts"}', toolCallId: "sub-tc" }),
        "sub-abc",
      ),
      tokenUsage(
        { cache_read: 0, cache_write: 400, output: 100, total: 500 },
        { cache_read: 0, cache_write: 400, output: 100, total: 500 },
      ),
      abortEvent("user_abort"),
    ];
    const session = server.addSession({ sessionId: SESSION_ID, status: "running" });

    const tui = launchTui({ resume: SESSION_ID });
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(t.chatRunOmitted(7)));
    server.emitServerEvent(SESSION_ID, { type: "resync_required" });
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("[stream]"));

    const beforeFinish = tui.term.mark();
    server.finishRun(SESSION_ID, []);
    await vi.waitFor(() => expect(tui.term.writes.length).toBeGreaterThan(beforeFinish));

    // Confirm the run returned to idle so endTask() has settled and rendered before asserting no [stats].
    tui.term.pasteAndSubmit("/compact");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(t.compactNothing()));

    const out = tui.term.plainOutput();
    expect(out).toContain(t.abortLabel({ errorCode: "user_abort" }));
    expect(out).toContain("agent-abc");
    expect(out).toContain("[stream]");
    expect(out).not.toContain("[stats]");
    expect(out).not.toContain("harness internal prompt");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;

    // Also verify legacy server warning when server lacks run-form live tail.
    server.legacyServer = true;
    server.liveRunOmitted = 0;
    server.history = [taskBegin(), userText("legacy prompt")];
    server.liveRun = [partialText("start", "Legacy tail")];
    session.status = "running";
    const legacyTui = launchTui({ resume: SESSION_ID });
    await vi.waitFor(() =>
      expect(legacyTui.term.plainOutput().replace(/\s+/g, " ")).toContain(t.chatServerTooOld()),
    );
    legacyTui.term.pasteAndSubmit("/exit");
    await legacyTui.done;
  });
});
