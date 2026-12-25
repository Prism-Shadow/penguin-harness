/**
 * End-to-end behavior tests for PenguinHarness TUI controls, pickers, queues, slash commands,
 * remote safety, external editor, and bilingual output.
 *
 * Scenarios:
 * - Given a running Task, Enter sends `steerIfBusy`, `Alt+Enter` sends `queueIfBusy` and populates
 *   the queue bar, and `Alt+Up` withdraws the queued message via `DELETE /follow-ups/:id` (or
 *   `DELETE /steer/:id`), merging with any existing draft; a 409 already-started preserves the draft.
 * - Given configured Project models (with one missing a key), `Ctrl+L` and `/model` open the model
 *   picker hiding unavailable rows while offering `Add or connect model`, selecting a ready model
 *   runs `POST /switch-model`, direct `/login provider/model` opens targeted setup for the unready
 *   model, and `/switch-model` before the first message holds the model without creating a Session.
 * - Given `/thinking`, setting a level before the first message holds and pins it on create, bare
 *   `/thinking` opens the interactive thinking picker and PATCHes the live Session, and invalid
 *   levels display a localized error.
 * - Given multiple Agents, `/agent` opens the Agent picker and switches to a fresh conversation on
 *   the chosen Agent while detaching from the old Session without aborting it.
 * - Given multiple Sessions for an Agent, `/resume` opens the Session picker and switches to the
 *   chosen Session's history without duplicates.
 * - Given a live Session, `/compact` runs proactive compaction (handling 409 nothing-to-compact),
 *   `/clear` starts a fresh lazy Session while keeping the old one resumable, `/goal` starts a goal
 *   run with goal progress events, and installed plugin composer modes toggle and attach `promptHooks`.
 * - Given a remote `--server` URL and a real local directory as `--workspace`, `@` completion never
 *   reads or suggests local files, whereas a loopback session completes local workspace files.
 * - Given `Ctrl+G`, the TUI suspends, invokes the external editor seam, updates the draft, and
 *   resumes (or reports a notice when no editor is configured); running in `zh` renders Chinese copy.
 * - Given commands before a Session exists or while busy, `/compact`, `/clear`, `/goal`, `/agent`,
 *   `/resume`, and `/model` enforce valid state transitions without corrupting the session or draft.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Terminal } from "@earendil-works/pi-tui";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  partialText,
  sessionUpdate,
  taskBegin,
  taskEnd,
  userText,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InteractiveLaunchOptions } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { runTui, type TuiRuntimeOptions } from "../src/app.js";
import { FakeServer, type FakeSessionState } from "@prismshadow/penguin-cli-runtime/testing";
import { fullscreenPlainText } from "./tui-frame.js";

const t = getMessages("en");

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  startCount = 0;
  stopCount = 0;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 100, rows = 30) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void): void {
    this.started = true;
    this.startCount += 1;
    this.onInput = onInput;
  }

  stop(): void {
    this.started = false;
    this.stopCount += 1;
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
    return this.outputSince(0);
  }

  plainNormalized(): string {
    return this.plainOutput().replace(/\s+/g, " ");
  }

  outputSince(offset: number): string {
    return fullscreenPlainText(this.writes.slice(offset).join(""));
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
      processHooks: false,
      ...runtime,
    },
  );
  return { term, out: () => stdoutText, done };
}

/**
 * Wraps the installed FakeServer fetch stub to add `queueIfBusy: true` queueing and
 * `DELETE /steer/:id` recall (endpoints the real server supports that FakeServer does not yet
 * implement) without modifying shared `fake-server.ts`.
 */
function enableQueueIfBusyAndSteerRecall(server: FakeServer) {
  const baseFetch = globalThis.fetch;
  let nextFollowUp = 1;
  let nextSteer = 1;
  const pendingSteers = new Map<string, Array<{ id: string; text: string }>>();

  const emitState = (session: FakeSessionState): void => {
    const steers = pendingSteers.get(session.sessionId) ?? [];
    server.emitServerEvent(session.sessionId, {
      type: "task_state",
      state: session.status,
      pendingSteering: steers,
      pendingFollowUps: session.followUps.map((f) => ({
        id: String(f.id),
        text: (f.input as Array<{ text?: string }> | undefined)?.[0]?.text ?? "",
      })),
    });
  };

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
      if (session && session.status !== "idle") {
        if (body.queueIfBusy === true) {
          server.requests.push({ method, path: url.pathname, search: url.search, body });
          const id = `fu-${nextFollowUp++}`;
          session.followUps.push({ ...body, id });
          emitState(session);
          return new Response(JSON.stringify({ sessionId, queued: true }), {
            status: 202,
            headers: { "content-type": "application/json" },
          });
        }
        if (body.steerIfBusy === true && session.status === "running") {
          const text = (body.input as Array<{ text?: string }> | undefined)?.[0]?.text ?? "";
          const list = pendingSteers.get(sessionId) ?? [];
          list.push({ id: `st-${nextSteer++}`, text });
          pendingSteers.set(sessionId, list);
          const res = await baseFetch(input, init);
          emitState(session);
          return res;
        }
      }
    }

    const steerDel = /^\/api\/sessions\/([^/]+)\/steer\/([^/]+)$/.exec(url.pathname);
    if (steerDel && method === "DELETE") {
      const sessionId = decodeURIComponent(steerDel[1]!);
      const steerId = decodeURIComponent(steerDel[2]!);
      server.requests.push({ method, path: url.pathname, search: url.search });
      const session = server.sessions.get(sessionId);
      const list = pendingSteers.get(sessionId) ?? [];
      const idx = list.findIndex((s) => s.id === steerId);
      if (!session || idx < 0) {
        return new Response(
          JSON.stringify({ error: { code: "not_pending", message: "Already delivered." } }),
          { status: 409, headers: { "content-type": "application/json" } },
        );
      }
      const [removed] = list.splice(idx, 1);
      emitState(session);
      return new Response(JSON.stringify({ text: removed!.text, images: [], files: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    return baseFetch(input, init);
  }) as typeof globalThis.fetch;

  return { pendingSteers, emitState };
}

const taskTexts = (s: FakeSessionState): string[] =>
  s.tasks.map((b) => (b.input as Array<{ text: string }>)[0]!.text);

let server: FakeServer;
let uninstall: () => void;
const tempDirs: string[] = [];

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
});

afterEach(async () => {
  uninstall();
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
  vi.restoreAllMocks();
});

describe("runTui: mid-run Enter steer, Alt+Enter follow-up queue, and Alt+Up recall", () => {
  it("steers on Enter, queues on Alt+Enter, and recalls queued items into draft preserving existing text", async () => {
    server.hangTasks = true;
    server.onTask = () => [taskBegin(), userText("working")];
    const ext = enableQueueIfBusyAndSteerRecall(server);

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("working");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("working"));
    await vi.waitFor(() => {
      const busyOut = tui.term.plainOutput();
      expect(busyOut).toContain("Esc interrupt");
      expect(busyOut).toContain("Alt+Enter queue");
    });

    // Enter while running -> steerIfBusy: true
    tui.term.pasteAndSubmit("steer note");
    await vi.waitFor(() => expect(session!.steers).toEqual([{ text: "steer note" }]));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Queued (1)"));

    // Alt+Enter while running -> queueIfBusy: true
    tui.term.send("\x1b[200~follow up task\x1b[201~");
    tui.term.send("\x1b\r"); // Alt+Enter
    await vi.waitFor(() => expect(session!.followUps).toHaveLength(1));
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Queued (2)"));
    expect(
      server.requests.some(
        (r) => r.method === "POST" && r.path.endsWith("/tasks") && r.body?.queueIfBusy === true,
      ),
    ).toBe(true);

    // User types partial draft, then presses Alt+Up: recalls follow-up first and keeps partial draft.
    tui.term.type("extra line");
    tui.term.send("\x1b\x1b[A"); // Alt+Up
    await vi.waitFor(() =>
      expect(
        server.requests.some((r) => r.method === "DELETE" && r.path.includes("/follow-ups/fu-1")),
      ).toBe(true),
    );
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Recalled queued message"));

    // Submit the merged draft via Alt+Enter to verify both recalled text and existing draft survived.
    tui.term.send("\x1b\r");
    await vi.waitFor(() => expect(session!.followUps).toHaveLength(1));
    expect((session!.followUps[0]!.input as Array<{ text: string }>)[0]!.text).toBe(
      "follow up task\nextra line",
    );

    // Withdraw follow-up behind our back so Alt+Up sees 409 follow_up_started without clobbering draft.
    session!.followUps.splice(0);
    tui.term.type("keep my draft");
    const beforeConflict = tui.term.mark();
    tui.term.send("\x1b\x1b[A");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(beforeConflict)).toContain("already started"),
    );

    // Clear stale follow-up from state, wait for queue bar to reflect 1 item, then recall steer via DELETE /steer/:id.
    const beforeStateSync = tui.term.mark();
    ext.emitState(session!);
    await vi.waitFor(() => expect(tui.term.outputSince(beforeStateSync)).toContain("Queued (1)"));
    tui.term.send("\x03"); // Clear draft first
    tui.term.send("\x1b\x1b[A");
    await vi.waitFor(() =>
      expect(
        server.requests.some((r) => r.method === "DELETE" && r.path.includes("/steer/st-1")),
      ).toBe(true),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui: /model, Ctrl+L, /switch-model, and /thinking controls", () => {
  it("opens the model picker on Ctrl+L, switches models in place, and holds /switch-model before first message", async () => {
    server.projectModels = [
      {
        provider: "prov-default",
        modelId: "model-default",
        effective: { apiKeySource: "provider" },
        isDefault: true,
      },
      {
        provider: "openrouter",
        modelId: "claude-opus-5",
        effective: { apiKeySource: "provider" },
      },
      {
        provider: "deepseek",
        modelId: "deepseek-locked",
        effective: { apiKeySource: "none" },
        envKey: "DEEPSEEK_API_KEY",
      },
    ];
    server.switchModel = (_s, target) => ({
      completed: true,
      messages: [
        compactionBegin({ reason: "manual", mode: "summarize", context: 1000, turns: 1 }),
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
        sessionUpdate({ provider: target.provider, model_id: target.modelId }),
      ],
    });
    server.onTask = () => [taskBegin(), userText("hi"), assistantText("hello"), taskEnd()];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));
    await vi.waitFor(() => {
      const idleOut = tui.term.plainOutput();
      expect(idleOut).toContain("Ctrl+L model");
      expect(idleOut).toContain("/ commands");
      expect(idleOut).toContain("F1 help");
    });

    // Before first message: /switch-model holds the model via transient footer flash without creating a Session.
    tui.term.pasteAndSubmit("/switch-model openrouter claude-opus-5");
    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain(t.switchModelHeld("claude-opus-5 (openrouter)")),
    );
    expect(server.sessions.size).toBe(0);

    // Send first message -> creates Session on held model.
    tui.term.pasteAndSubmit("hi");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    expect(session!.provider).toBe("openrouter");
    expect(session!.modelId).toBe("claude-opus-5");

    // Ctrl+L opens model picker hiding unavailable rows while offering Add or connect model;
    // filter to model-default and select.
    const markPicker = tui.term.mark();
    tui.term.send("\x0c");
    await vi.waitFor(() => expect(tui.term.outputSince(markPicker)).toContain("Switch model"));
    const pickerOut = tui.term.outputSince(markPicker);
    expect(pickerOut).toContain("model-default");
    expect(pickerOut).toContain("claude-opus-5");
    expect(pickerOut).toContain("Add or connect model");
    expect(pickerOut).not.toContain("deepseek-locked");
    expect(pickerOut).not.toContain("unavailable");
    tui.term.type("model-default");
    tui.term.send("\r");

    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain(
        t.switchModelDone("claude-opus-5 (openrouter)", "model-default (prov-default)"),
      ),
    );
    expect(session!.modelId).toBe("model-default");

    // Direct `/login provider/model` reaches targeted setup for the hidden unready model without writing on Esc.
    const modelWritesBefore = server.requests.filter(
      (r) => r.method !== "GET" && r.path.includes("/models"),
    ).length;
    const markLogin = tui.term.mark();
    tui.term.pasteAndSubmit("/login deepseek/deepseek-locked");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(markLogin)).toContain("API key for DeepSeek"),
    );
    tui.term.send("\x1b"); // Cancel targeted setup
    tui.term.type("after login cancel");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("after login cancel"));
    expect(
      server.requests.filter((r) => r.method !== "GET" && r.path.includes("/models")).length,
    ).toBe(modelWritesBefore);
    expect(session!.modelId).toBe("model-default");
    tui.term.send("\x03"); // Clear draft before exiting

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("holds /thinking before first message, opens the thinking picker on bare /thinking, and reports invalid levels", async () => {
    server.onTask = () => [taskBegin(), userText("go"), assistantText("done"), taskEnd()];
    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("/thinking bogus");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(t.thinkingInvalid("bogus")));

    tui.term.pasteAndSubmit("/thinking high");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(t.thinkingHeld("high")));
    expect(server.sessions.size).toBe(0);

    tui.term.pasteAndSubmit("go");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    expect(session!.patches).toEqual([{ thinkingLevel: "high" }]);

    // Bare /thinking opens picker; press Down (high -> xhigh) and Enter to re-pin live Session.
    const markPicker = tui.term.mark();
    tui.term.pasteAndSubmit("/thinking");
    await vi.waitFor(() => expect(tui.term.outputSince(markPicker)).toContain("Thinking level"));
    tui.term.send("\x1b[B"); // Down
    tui.term.send("\r");

    await vi.waitFor(() => expect(tui.term.plainNormalized()).toContain(t.thinkingSet("xhigh")));
    expect(session!.thinkingLevel).toBe("xhigh");

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui: /agent and /resume pickers", () => {
  it("switches Agents via the /agent picker while detaching from the old Session without aborting it", async () => {
    server.agents = [
      { agentId: "default_agent", name: "Default Agent", description: "Primary" },
      { agentId: "coder", name: "Coder Agent", description: "Writes code" },
    ];
    server.hangTasks = true;
    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
    ];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    tui.term.pasteAndSubmit("start work");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [firstSession] = [...server.sessions.values()];

    // Open /agent picker, filter to coder, and confirm.
    const markPicker = tui.term.mark();
    tui.term.pasteAndSubmit("/agent");
    await vi.waitFor(() => expect(tui.term.outputSince(markPicker)).toContain("Switch Agent"));
    tui.term.type("coder");
    tui.term.send("\r");

    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Switched to Agent coder"));
    // Old Session remains running untouched on the server.
    expect(firstSession!.status).toBe("running");
    expect(firstSession!.aborts).toBe(0);

    // Next message creates a Session on the new Agent.
    server.hangTasks = false;
    tui.term.pasteAndSubmit("hello coder");
    await vi.waitFor(() => expect(server.sessions.size).toBe(2));
    const sessions = [...server.sessions.values()];
    expect(sessions[1]!.agentId).toBe("coder");
    expect(taskTexts(sessions[1]!)).toEqual(["hello coder"]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("resumes another Session via the /resume picker and loads its history once", async () => {
    const s1 = server.addSession({
      sessionId: "session-2026-11-01-10-00-00-aaaa1111",
      title: "Alpha discussion",
      lastActiveAt: "2026-11-01T10:00:00.000Z",
    });
    const s2 = server.addSession({
      sessionId: "session-2026-11-02-10-00-00-bbbb2222",
      title: "Beta bugfix",
      lastActiveAt: "2026-11-02T10:00:00.000Z",
    });
    server.history = [
      taskBegin(),
      userText("beta question"),
      assistantText("beta answer"),
      taskEnd(),
    ];

    const tui = launchTui({ resume: s1.sessionId });
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("beta answer"));

    // Open /resume picker and choose Beta bugfix (s2).
    const markPicker = tui.term.mark();
    tui.term.pasteAndSubmit("/resume");
    await vi.waitFor(() => expect(tui.term.outputSince(markPicker)).toContain("Resume Session"));
    expect(tui.term.outputSince(markPicker)).toContain("Beta bugfix");
    tui.term.type("Beta");
    tui.term.send("\r");

    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(s2.sessionId));

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
    expect(tui.out()).toContain(`penguin tui --resume ${s2.sessionId}`);
  });
});

describe("runTui: /compact, /clear, /goal, and plugin composer modes", () => {
  it("handles /compact, /clear, /goal progress, and plugin composer modes with promptHooks", async () => {
    server.plugins.library = [
      {
        name: "discuss",
        composerMode: true,
        composerCommand: "outline",
        description: "Outline mode",
      },
    ];
    server.plugins.agentHooks.set("default_project/default_agent", ["discuss"]);
    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
      assistantText("ok"),
      taskEnd(),
    ];

    const tui = launchTui();
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Toggle plugin composer mode before creating a Session: no Session created yet.
    tui.term.pasteAndSubmit("/outline");
    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain(t.composerModeState("outline", true)),
    );
    expect(tui.term.plainOutput()).toContain("/outline");
    expect(server.sessions.size).toBe(0);

    // Send a message carrying `promptHooks: ["discuss"]`.
    tui.term.pasteAndSubmit("draft spec");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [first] = [...server.sessions.values()];
    expect(first!.tasks[0]?.promptHooks).toEqual(["discuss"]);

    // /compact with 409 nothing_to_compact shows localized notice.
    tui.term.pasteAndSubmit("/compact");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(t.compactNothing()));

    // /compact with server streaming compaction succeeds cleanly.
    server.compact = () => [
      compactionBegin({ reason: "manual", mode: "summarize", context: 2000, turns: 1 }),
      compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
    ];
    tui.term.pasteAndSubmit("/compact");
    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain(t.compactionStop("summarize", "completed")),
    );

    // /clear starts a fresh lazy Session and advertises the old Session's resume command.
    tui.term.pasteAndSubmit("/clear");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(t.clearDone()));
    expect(tui.term.plainOutput()).toContain(`penguin tui --resume ${first!.sessionId}`);
    expect(server.sessions.size).toBe(1);

    // /goal creates the replacement Session and renders goal_round / goal_finished from server events.
    server.hangTasks = true;
    server.onTask = () => [taskBegin(), userText("ship it")];
    tui.term.pasteAndSubmit("/goal:50k ship it");
    await vi.waitFor(() => expect(server.sessions.size).toBe(2));
    const goalSession = [...server.sessions.values()][1]!;
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("ship it"));
    server.emitServerEvent(goalSession.sessionId, {
      type: "goal_started",
      objective: "ship it",
      budget: 50_000,
    });
    server.emitServerEvent(goalSession.sessionId, {
      type: "goal_round",
      round: 1,
      used: 1200,
      budget: 50_000,
    });
    server.emitServerEvent(goalSession.sessionId, {
      type: "goal_finished",
      outcome: "complete",
      rounds: 1,
      used: 1200,
    });
    server.finishRun(goalSession.sessionId, [assistantText("shipped"), taskEnd()]);
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain(t.goalRound(1)));
    await vi.waitFor(() =>
      expect(tui.term.plainOutput()).toContain(t.goalFinished("complete", 1, "1.2k")),
    );

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});

describe("runTui: remote workspace safety, external editor, and bilingual copy", () => {
  it("disables local `@` file completion for remote servers while keeping it for loopback sessions", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "penguin-tui-remote-"));
    tempDirs.push(dir);
    await writeFile(path.join(dir, "secret-local-file.txt"), "local only\n");

    // 1. Remote server (non-loopback): typing `@sec` + Tab must NOT complete local files.
    process.env.PENGUIN_API_TOKEN = "remote-test-token";
    const remoteTui = launchTui({
      server: "https://remote.example.test",
      workspace: dir,
    });
    await vi.waitFor(() => expect(remoteTui.term.started).toBe(true));
    expect(remoteTui.term.plainOutput()).toContain("remote");

    const flushMicrotasks = async (): Promise<void> => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    };
    const beforeRemoteAt = remoteTui.term.mark();
    remoteTui.term.type("@secret");
    await flushMicrotasks();
    remoteTui.term.send("\t");
    await flushMicrotasks();
    expect(remoteTui.term.outputSince(beforeRemoteAt)).not.toContain("secret-local-file.txt");

    remoteTui.term.send("\x03"); // clear draft
    remoteTui.term.pasteAndSubmit("/exit");
    await remoteTui.done;

    // 2. Local loopback server: typing `@secret` + Tab completes `@secret-local-file.txt `.
    delete process.env.PENGUIN_API_TOKEN;
    const localTui = launchTui({ workspace: dir });
    await vi.waitFor(() => expect(localTui.term.started).toBe(true));

    const beforeLocalAt = localTui.term.mark();
    localTui.term.type("@secret");
    await vi.waitFor(() =>
      expect(localTui.term.outputSince(beforeLocalAt)).toContain("secret-local-file.txt"),
    );

    localTui.term.send("\x03");
    localTui.term.pasteAndSubmit("/exit");
    await localTui.done;
  });

  it("suspends the screen for Ctrl+G external editor and renders Chinese copy under zh locale", async () => {
    const editedCalls: string[] = [];
    const tui = launchTui(
      {},
      {
        externalEditor: (draft) => {
          editedCalls.push(draft);
          return { ok: true, text: `${draft} (edited)` };
        },
      },
      "zh",
    );
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Verify Chinese copy renders cleanly without the removed startup new-conversation notice.
    expect(tui.term.plainOutput()).not.toContain(getMessages("zh").chatNewConversation());
    expect(tui.term.plainOutput()).toContain("查看命令");

    const beforeHelp = tui.term.mark();
    tui.term.send("\x1bOP"); // F1 opens Help overlay in Chinese
    await vi.waitFor(() => expect(tui.term.outputSince(beforeHelp)).toContain("快捷键"));
    tui.term.send("\x1b"); // Esc closes Help overlay

    // Ctrl+G suspends terminal, edits draft, resumes terminal, and puts edited text into draft.
    tui.term.type("你好");
    const stopsBefore = tui.term.stopCount;
    tui.term.send("\x07"); // Ctrl+G
    await vi.waitFor(() => expect(editedCalls).toEqual(["你好"]));
    await vi.waitFor(() => expect(tui.term.stopCount).toBeGreaterThan(stopsBefore));
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
      assistantText("收到"),
      taskEnd(),
    ];
    tui.term.send("\r");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    expect(taskTexts(session!)).toEqual(["你好 (edited)"]);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });

  it("enforces busy/empty guards, direct /agent /resume /model commands, Alt+Enter when idle, and missing-editor notices", async () => {
    server.agents = [
      { agentId: "default_agent", name: "Default Agent", description: "" },
      { agentId: "reviewer", name: "Reviewer", description: "" },
    ];
    server.onTask = (_s, body) => [
      taskBegin(),
      userText((body.input as Array<{ text: string }>)[0]!.text),
      assistantText("ok"),
      taskEnd(),
    ];

    const tui = launchTui({}, { env: {} });
    await vi.waitFor(() => expect(tui.term.started).toBe(true));

    // Before first message: /compact and /clear say no conversation; /model bad args shows usage;
    // bare /switch-model reports current model; /agent unknown reports not found.
    tui.term.pasteAndSubmit("/compact");
    tui.term.pasteAndSubmit("/clear");
    tui.term.pasteAndSubmit("/model only-one-arg");
    tui.term.pasteAndSubmit("/switch-model");
    tui.term.pasteAndSubmit("/agent nonexistent");
    tui.term.pasteAndSubmit("/agent default_agent");
    tui.term.pasteAndSubmit("/resume missing-id");
    tui.term.pasteAndSubmit("/goal:bad fix");
    tui.term.send("\x07"); // Ctrl+G with empty env -> missing editor notice

    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Set $VISUAL or $EDITOR"));
    const out = tui.term.plainNormalized();
    expect(out).toContain(t.chatNoConversation());
    expect(out).toContain(t.switchModelUsage().replace(/\s+/g, " "));
    expect(out).toContain(t.switchModelCurrent("model-default (prov-default)"));
    expect(out).toContain('Agent "nonexistent" was not found');
    expect(out).toContain("Already on Agent default_agent.");
    expect(out).toContain(t.goalBudgetInvalid("bad"));
    expect(server.sessions.size).toBe(0);

    // Direct /agent reviewer switches immediately without opening a picker.
    tui.term.pasteAndSubmit("/agent reviewer");
    await vi.waitFor(() => expect(tui.term.plainOutput()).toContain("Switched to Agent reviewer"));

    // Alt+Enter while idle creates the Session on reviewer and starts a normal turn.
    server.hangTasks = true;
    tui.term.send("\x1b[200~idle followup\x1b[201~");
    tui.term.send("\x1b\r");
    await vi.waitFor(() => expect(server.sessions.size).toBe(1));
    const [session] = [...server.sessions.values()];
    expect(session!.agentId).toBe("reviewer");
    expect(taskTexts(session!)).toEqual(["idle followup"]);

    // While busy: /compact, /clear, and /goal are refused cleanly without breaking the running task.
    tui.term.pasteAndSubmit("/compact");
    tui.term.pasteAndSubmit("/clear");
    tui.term.pasteAndSubmit("/goal fix tests");
    await vi.waitFor(() =>
      expect(tui.term.plainNormalized()).toContain(
        "/goal is unavailable while a run is in progress",
      ),
    );
    expect(tui.term.plainNormalized()).toContain("/compact is unavailable");
    expect(tui.term.plainNormalized()).toContain("/clear is unavailable");

    // /help opens Help overlay and Esc closes it without aborting the running task.
    const beforeHelp = tui.term.mark();
    tui.term.send("\x03"); // clear restored /goal draft
    tui.term.pasteAndSubmit("/help");
    await vi.waitFor(() =>
      expect(tui.term.outputSince(beforeHelp)).toContain("Keyboard shortcuts"),
    );
    tui.term.send("\x1b"); // closes Help overlay, does NOT abort
    expect(session!.aborts).toBe(0);

    tui.term.pasteAndSubmit("/exit");
    await tui.done;
  });
});
