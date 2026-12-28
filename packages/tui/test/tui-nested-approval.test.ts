/**
 * Follow-up coverage for nested approvals, 404 ghost cleanup, and network-error recovery
 * (`ApprovalResponder`, `SessionView`, `Transcript`, `createApprovalFlow`, `StreamRenderer`).
 *
 * Scenarios:
 * - Given a structured TUI with a pending nested `[A, B]` approval (plus a sibling `[A]` approval),
 *   when the user responds and POST `/approvals/:id` returns 404 with no SSE `approval_decision`,
 *   only the matching `[A, B]` entry and its `approvalPending` flag clear without recording any
 *   decision, without a send-failure notice, and without touching `[A]` or re-opening.
 * - Given a structured TUI with a live `[A, B]` approval on a connected SSE stream (no disconnect),
 *   when the user's first POST fails with a network error, no automatic POST runs and the prompt
 *   re-opens once for a new explicit user decision; a second explicit user action succeeds, while
 *   a second network failure stops without looping.
 * - Given an in-flight approval POST that fails with a network error, when the approval is decided
 *   externally, its origin stops, or the view closes before the POST settles, no recovery prompt
 *   re-opens and no extra POST is sent; plain readline (`StreamRenderer`) does not re-prompt on
 *   network failure without SSE replay, and passive watchers (no `approvalPrompt`) never POST.
 * - Given a nested `[A, B]` approval when `task_state` reports `A` stopped and `B` running,
 *   `[A, B]` stays live and interactive while `[A]`'s approval is pruned with zero POST.
 * - Given a nested `[A, B]` approval when `task_state` reports `A` running and `B` stopped,
 *   `[A, B]` is pruned and cancelled with zero POST (and stale `[A, B]` requests are ignored) while
 *   `[A]`'s approval stays live and interactive.
 */
import { PassThrough } from "node:stream";
import type { Terminal } from "@earendil-works/pi-tui";
import { approvalDecision, toolCall, userText, withOrigin } from "@prismshadow/penguin-core";
import { ServerClient, getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StreamRenderer } from "@prismshadow/penguin-cli-runtime/render";
import { ApprovalResponder } from "@prismshadow/penguin-cli-runtime/server-task";
import { SessionView } from "@prismshadow/penguin-cli-runtime/session-view";
import { Transcript, callKey } from "@prismshadow/penguin-cli-runtime/transcript";
import { createApprovalFlow } from "../src/approval-flow.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");
const SESSION_ID = "session-2026-12-14-03-00-00-abcd1234";
const SUB_A = "session-2026-12-14-03-01-00-aaaa1111";
const SUB_B = "session-2026-12-14-03-02-00-bbbb2222";

class FakeTerminal implements Terminal {
  columns = 90;
  rows = 24;
  kittyProtocolActive = false;
  private onInput?: (data: string) => void;

  start(onInput: (data: string) => void): void {
    this.onInput = onInput;
  }
  stop(): void {
    this.onInput = undefined;
  }
  async drainInput(): Promise<void> {}
  write(): void {}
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
}

interface ControlledSse {
  sendServerEvent(data: Record<string, unknown>, id?: string): void;
  sendRecord(record: unknown, id?: string): void;
  close(): void;
}

type ApprovalPostHandler = (
  toolCallId: string,
  body: Record<string, unknown>,
  attempt: number,
) => Promise<Response | "delegate"> | Response | "delegate";

function stubControlledSession(
  origFetch: typeof globalThis.fetch,
  opts: {
    initialEvents: Array<{ data: Record<string, unknown>; id?: string }>;
    status?: "idle" | "running";
    onApprovalPost?: ApprovalPostHandler;
  },
): {
  getStream: () => ControlledSse;
  postAttempts: Array<{ toolCallId: string; body: Record<string, unknown> }>;
} {
  const encoder = new TextEncoder();
  let streamApi: ControlledSse | null = null;
  let seq = 100;
  const postAttempts: Array<{ toolCallId: string; body: Record<string, unknown> }> = [];

  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/stream")) {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false;
          const enqueue = (chunk: string): void => {
            if (!closed) controller.enqueue(encoder.encode(chunk));
          };
          init?.signal?.addEventListener(
            "abort",
            () => {
              closed = true;
              try {
                controller.error(new DOMException("aborted", "AbortError"));
              } catch {
                /* already closed */
              }
            },
            { once: true },
          );
          const api: ControlledSse = {
            sendServerEvent(data, id) {
              const idLine = id !== undefined ? `id: ${id}\n` : "";
              enqueue(`${idLine}event: server_event\ndata: ${JSON.stringify(data)}\n\n`);
            },
            sendRecord(record, id) {
              const frameId = id ?? `ep-${seq++}`;
              enqueue(`id: ${frameId}\ndata: ${JSON.stringify(record)}\n\n`);
            },
            close() {
              if (closed) return;
              closed = true;
              try {
                controller.close();
              } catch {
                /* already closed */
              }
            },
          };
          streamApi = api;
          for (const ev of opts.initialEvents) {
            api.sendServerEvent(ev.data, ev.id);
          }
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }
    if (url.includes("/messages?live=run")) {
      return new Response(
        JSON.stringify({
          messages: [userText("run nested agent")],
          live: { cursor: "ep-10", status: opts.status ?? "idle", records: [] },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    const approvalMatch = /\/approvals\/([^/?]+)$/.exec(url);
    if (approvalMatch && (init?.method ?? "GET").toUpperCase() === "POST") {
      const toolCallId = decodeURIComponent(approvalMatch[1]!);
      const body =
        typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      postAttempts.push({ toolCallId, body });
      if (opts.onApprovalPost) {
        const res = await opts.onApprovalPost(toolCallId, body, postAttempts.length);
        if (res !== "delegate") return res;
      }
    }
    return origFetch(input, init);
  });

  return {
    getStream: () => {
      if (!streamApi) throw new Error("stream not opened");
      return streamApi;
    },
    postAttempts,
  };
}

let server: FakeServer;
let uninstall: () => void;
let client: ServerClient;
const screens: PenguinTuiScreen[] = [];

function createTestTui(transcript: Transcript) {
  const term = new FakeTerminal();
  const screen = createTuiScreen({
    terminal: term,
    color: false,
    spinnerIntervalMs: 0,
    approvalGuardMs: 0,
  });
  screens.push(screen);
  screen.start();
  const flow = createApprovalFlow({
    getScreen: () => screen,
    getTranscript: () => transcript,
    isLeaving: () => false,
  });
  const unsub = transcript.subscribe(() => {
    flow.settleIfResolved();
  });
  return { term, screen, flow, unsub };
}

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  server.addSession({ sessionId: SESSION_ID, status: "idle" });
  client = new ServerClient(
    {
      baseUrl: process.env.PENGUIN_API_URL!,
      root: process.env.PENGUIN_HOME!,
      autoStarted: false,
      loopback: true,
      fromRoot: false,
    },
    t,
  );
});

afterEach(async () => {
  while (screens.length > 0) {
    await screens.pop()!.dispose();
  }
  vi.unstubAllGlobals();
  uninstall();
  vi.restoreAllMocks();
});

describe("nested approvals, 404 cleanup, and network recovery", () => {
  it("clears matching approval and approvalPending on 404 without writing a decision or touching other origins", async () => {
    const nestedCall = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo deep"}',
      toolCallId: "call_404",
    });
    const siblingCall = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo sibling"}',
      toolCallId: "call_sibling_live",
    });
    const { postAttempts } = stubControlledSession(globalThis.fetch, {
      initialEvents: [
        {
          data: {
            type: "task_state",
            state: "idle",
            subagents: [
              { sessionId: SUB_A, subagentId: "a", running: true },
              { sessionId: SUB_B, subagentId: "b", running: true },
            ],
          },
        },
        { data: { type: "approval_request", toolCall: nestedCall, origin: [SUB_A, SUB_B] } },
        { data: { type: "approval_request", toolCall: siblingCall, origin: [SUB_A] } },
      ],
      onApprovalPost: (toolCallId) =>
        toolCallId === "call_404"
          ? new Response(JSON.stringify({ error: "approval not found" }), {
              status: 404,
              headers: { "content-type": "application/json" },
            })
          : "delegate",
    });

    const transcript = new Transcript();
    const { term, screen, flow, unsub } = createTestTui(transcript);
    const { view, joined } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
      approvalPrompt: (tc) => flow.prompt(tc, () => false),
    });

    try {
      transcript.loadHistory(joined.messages, { sessionId: SESSION_ID });
      view.start();

      // First prompt is [SUB_A, SUB_B] -> user allows -> server answers 404 with no SSE decision.
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));
      expect(transcript.pendingApprovals.has(callKey("call_404", [SUB_A, SUB_B]))).toBe(true);
      expect(transcript.pendingApprovals.has(callKey("call_sibling_live", [SUB_A]))).toBe(true);

      term.send("y");
      await vi.waitFor(() =>
        expect(transcript.pendingApprovals.has(callKey("call_404", [SUB_A, SUB_B]))).toBe(false),
      );

      // 404 cleared the ghost pending approval + tool flag without writing any decision or failure notice.
      const clearedEntry = transcript.findToolCall("call_404", [SUB_A, SUB_B]);
      expect(clearedEntry?.approvalPending).toBe(false);
      expect(clearedEntry?.decision).toBeUndefined();
      expect(
        transcript.entries.some(
          (e) => e.kind === "notice" && e.text.includes("Failed to send approval decision"),
        ),
      ).toBe(false);
      expect(postAttempts).toHaveLength(1);

      // Mismatched origin clear is a no-op; sibling [SUB_A] approval stays intact and interactive.
      transcript.clearPendingApproval("call_sibling_live", [SUB_A, SUB_B]);
      expect(transcript.pendingApprovals.has(callKey("call_sibling_live", [SUB_A]))).toBe(true);
      expect(transcript.findToolCall("call_sibling_live", [SUB_A])?.approvalPending).toBe(true);

      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));
      term.send("n");
      await vi.waitFor(() => expect(transcript.pendingApprovals.size).toBe(0));
      expect(transcript.findToolCall("call_sibling_live", [SUB_A])?.decision).toBe("deny");
    } finally {
      view.close();
      unsub();
    }
  });

  it("re-opens prompt once on network failure in structured TUI without SSE disconnect and never loops or auto-POSTs", async () => {
    const callRecover = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo retry-me"}',
      toolCallId: "call_net_recover",
    });
    const callFailTwice = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo fail-twice"}',
      toolCallId: "call_net_twice",
    });
    const perIdAttempts = new Map<string, number>();

    const { getStream, postAttempts } = stubControlledSession(globalThis.fetch, {
      initialEvents: [
        {
          data: {
            type: "task_state",
            state: "idle",
            subagents: [
              { sessionId: SUB_A, subagentId: "a", running: true },
              { sessionId: SUB_B, subagentId: "b", running: true },
            ],
          },
        },
        { data: { type: "approval_request", toolCall: callRecover, origin: [SUB_A, SUB_B] } },
      ],
      onApprovalPost: (toolCallId) => {
        const count = (perIdAttempts.get(toolCallId) ?? 0) + 1;
        perIdAttempts.set(toolCallId, count);
        if (toolCallId === "call_net_recover" && count === 1) {
          return Promise.reject(new TypeError("fetch failed"));
        }
        if (toolCallId === "call_net_twice") {
          return Promise.reject(new TypeError("fetch failed"));
        }
        return "delegate";
      },
    });

    const transcript = new Transcript();
    const { term, screen, flow, unsub } = createTestTui(transcript);
    const { view, joined } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
      approvalPrompt: (tc) => flow.prompt(tc, () => false),
    });

    try {
      transcript.loadHistory(joined.messages, { sessionId: SESSION_ID });
      view.start();

      // First explicit decision fails with a network error while SSE stays connected.
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));
      term.send("y");

      // Prompt re-opens awaiting a NEW explicit user action — no automatic second POST.
      await vi.waitFor(() =>
        expect(
          transcript.entries.some(
            (e) => e.kind === "notice" && e.text.includes("Failed to send approval decision"),
          ),
        ).toBe(true),
      );
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));
      expect(postAttempts).toHaveLength(1);
      expect(transcript.pendingApprovals.has(callKey("call_net_recover", [SUB_A, SUB_B]))).toBe(
        true,
      );
      expect(transcript.findToolCall("call_net_recover", [SUB_A, SUB_B])?.decision).toBeUndefined();

      // User explicitly chooses deny on the recovered prompt -> succeeds.
      term.send("n");
      await vi.waitFor(() => expect(postAttempts).toHaveLength(2));
      expect(postAttempts[1]).toEqual({
        toolCallId: "call_net_recover",
        body: { decision: "deny" },
      });
      await vi.waitFor(() => expect(transcript.pendingApprovals.size).toBe(0));
      expect(transcript.findToolCall("call_net_recover", [SUB_A, SUB_B])?.decision).toBe("deny");

      // Second request fails on both initial and recovered POST -> stops after one recovery (no loop).
      const noticesBefore = transcript.entries.filter(
        (e) => e.kind === "notice" && e.text.includes("Failed to send approval decision"),
      ).length;
      getStream().sendServerEvent({
        type: "approval_request",
        toolCall: callFailTwice,
        origin: [SUB_A, SUB_B],
      });
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));
      term.send("n");
      await vi.waitFor(() => expect(perIdAttempts.get("call_net_twice")).toBe(1));
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));
      term.send("n");
      await vi.waitFor(() =>
        expect(
          transcript.entries.filter(
            (e) => e.kind === "notice" && e.text.includes("Failed to send approval decision"),
          ).length,
        ).toBe(noticesBefore + 2),
      );
      expect(screen.hasActiveApproval()).toBe(false);
      expect(perIdAttempts.get("call_net_twice")).toBe(2);
    } finally {
      view.close();
      unsub();
    }
  });

  it("suppresses network recovery when externally decided, stopped, closed, or on plain readline / passive watchers", async () => {
    // 1) External decision arriving while POST is in flight suppresses recovery and extra POST.
    let rejectInFlight!: (err: Error) => void;
    const postCount = vi.fn();
    const fakeClient = {
      request: () => {
        postCount();
        return new Promise<unknown>((_res, rej) => {
          rejectInFlight = rej;
        });
      },
    } as unknown as ServerClient;

    const transcript = new Transcript();
    const promptSpy = vi.fn(async () => "allow" as const);
    const responder = new ApprovalResponder({
      client: fakeClient,
      sessionId: SESSION_ID,
      approvalPrompt: promptSpy,
      getRenderer: () => transcript,
    });
    responder.syncTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: SUB_A, subagentId: "a", running: true }],
    });
    const tc1 = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "call_ext" });
    const ev1 = { type: "approval_request" as const, toolCall: tc1, origin: [SUB_A] };
    transcript.onApprovalRequest(ev1);
    responder.enqueue(ev1);
    await vi.waitFor(() => expect(postCount).toHaveBeenCalledTimes(1));

    // External decision arrives before network error rejects.
    responder.noteDecision("call_ext", [SUB_A]);
    transcript.handle(withOrigin(approvalDecision("deny", "call_ext"), SUB_A));
    rejectInFlight(new TypeError("fetch failed"));
    await responder.drain();
    expect(promptSpy).toHaveBeenCalledTimes(1);
    expect(postCount).toHaveBeenCalledTimes(1);
    expect(transcript.findToolCall("call_ext", [SUB_A])?.decision).toBe("deny");

    // 2) Origin stopped while POST is in flight suppresses recovery.
    const tc2 = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "call_stop" });
    const ev2 = { type: "approval_request" as const, toolCall: tc2, origin: [SUB_A] };
    transcript.onApprovalRequest(ev2);
    responder.enqueue(ev2);
    await vi.waitFor(() => expect(postCount).toHaveBeenCalledTimes(2));
    responder.syncTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: SUB_A, subagentId: "a", running: false }],
    });
    rejectInFlight(new TypeError("fetch failed"));
    await responder.drain();
    expect(promptSpy).toHaveBeenCalledTimes(2);
    expect(postCount).toHaveBeenCalledTimes(2);

    // 3) Responder closed while POST is in flight suppresses recovery.
    responder.syncTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: SUB_A, subagentId: "a", running: true }],
    });
    const tc3 = toolCall({ name: "exec_command", arguments: "{}", toolCallId: "call_close" });
    const ev3 = { type: "approval_request" as const, toolCall: tc3, origin: [SUB_A] };
    transcript.onApprovalRequest(ev3);
    responder.enqueue(ev3);
    await vi.waitFor(() => expect(postCount).toHaveBeenCalledTimes(3));
    responder.close();
    rejectInFlight(new TypeError("fetch failed"));
    await responder.drain();
    expect(promptSpy).toHaveBeenCalledTimes(3);
    expect(postCount).toHaveBeenCalledTimes(3);

    // 4) Plain readline StreamRenderer does not locally re-prompt on network error.
    const out = new PassThrough();
    const streamRenderer = new StreamRenderer(out, t);
    const plainPrompt = vi.fn(async () => "allow" as const);
    const failClient = {
      request: vi.fn().mockRejectedValue(new TypeError("fetch failed")),
    } as unknown as ServerClient;
    const plainResponder = new ApprovalResponder({
      client: failClient,
      sessionId: SESSION_ID,
      approvalPrompt: plainPrompt,
      getRenderer: () => streamRenderer,
    });
    plainResponder.enqueue({
      type: "approval_request",
      toolCall: toolCall({ name: "exec_command", arguments: "{}", toolCallId: "call_plain" }),
    });
    await plainResponder.drain();
    expect(plainPrompt).toHaveBeenCalledTimes(1);
    expect(failClient.request).toHaveBeenCalledTimes(1);

    // 5) Passive watcher (no approvalPrompt) never prompts or POSTs.
    const passiveClient = { request: vi.fn() } as unknown as ServerClient;
    const passiveResponder = new ApprovalResponder({
      client: passiveClient,
      sessionId: SESSION_ID,
      getRenderer: () => transcript,
    });
    passiveResponder.enqueue({
      type: "approval_request",
      toolCall: toolCall({ name: "exec_command", arguments: "{}", toolCallId: "call_passive" }),
    });
    await passiveResponder.drain();
    expect(passiveClient.request).not.toHaveBeenCalled();
  });

  it("keeps [A, B] approval live when A stops while B is still running, pruning only A", async () => {
    const callA = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo from-a"}',
      toolCallId: "call_a_stopped",
    });
    const callB = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo from-b"}',
      toolCallId: "call_b_running",
    });
    const { getStream, postAttempts } = stubControlledSession(globalThis.fetch, {
      initialEvents: [
        {
          data: {
            type: "task_state",
            state: "idle",
            subagents: [
              { sessionId: SUB_A, subagentId: "a", running: true },
              { sessionId: SUB_B, subagentId: "b", running: true },
            ],
          },
        },
        { data: { type: "approval_request", toolCall: callA, origin: [SUB_A] } },
        { data: { type: "approval_request", toolCall: callB, origin: [SUB_A, SUB_B] } },
      ],
    });

    const transcript = new Transcript();
    const { term, screen, flow, unsub } = createTestTui(transcript);
    const { view, joined } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
      approvalPrompt: (tc) => flow.prompt(tc, () => false),
    });

    try {
      transcript.loadHistory(joined.messages, { sessionId: SESSION_ID });
      view.start();

      // Prompt opens for A first; both A and [A, B] are pending.
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));
      expect(screen.getRenderedLines(90).join("\n")).toContain("echo from-a");

      // A stops while B keeps running -> A clears with zero POST, [A, B] stays live and opens.
      getStream().sendServerEvent({
        type: "task_state",
        state: "idle",
        subagents: [
          { sessionId: SUB_A, subagentId: "a", running: false },
          { sessionId: SUB_B, subagentId: "b", running: true },
        ],
      });

      await vi.waitFor(() =>
        expect(transcript.pendingApprovals.has(callKey("call_a_stopped", [SUB_A]))).toBe(false),
      );
      expect(transcript.findToolCall("call_a_stopped", [SUB_A])?.approvalPending).toBe(false);
      expect(transcript.pendingApprovals.has(callKey("call_b_running", [SUB_A, SUB_B]))).toBe(true);
      expect(transcript.findToolCall("call_b_running", [SUB_A, SUB_B])?.approvalPending).toBe(true);

      await vi.waitFor(() =>
        expect(screen.getRenderedLines(90).join("\n")).toContain("echo from-b"),
      );
      expect(postAttempts).toEqual([]);

      // Explicit decision on [A, B] still POSTs cleanly.
      term.send("n");
      await vi.waitFor(() => expect(postAttempts).toHaveLength(1));
      expect(postAttempts[0]).toEqual({
        toolCallId: "call_b_running",
        body: { decision: "deny" },
      });
      expect(transcript.pendingApprovals.size).toBe(0);
    } finally {
      view.close();
      unsub();
    }
  });

  it("prunes and ignores [A, B] approval when B stops while A is still running, keeping A live", async () => {
    const callB = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo deep-stopped"}',
      toolCallId: "call_b_stopped",
    });
    const callA = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo a-alive"}',
      toolCallId: "call_a_running",
    });
    const callBStale = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo deep-late"}',
      toolCallId: "call_b_late",
    });
    const { getStream, postAttempts } = stubControlledSession(globalThis.fetch, {
      initialEvents: [
        {
          data: {
            type: "task_state",
            state: "idle",
            subagents: [
              { sessionId: SUB_A, subagentId: "a", running: true },
              { sessionId: SUB_B, subagentId: "b", running: true },
            ],
          },
        },
        { data: { type: "approval_request", toolCall: callB, origin: [SUB_A, SUB_B] } },
        { data: { type: "approval_request", toolCall: callA, origin: [SUB_A] } },
      ],
    });

    const transcript = new Transcript();
    const { term, screen, flow, unsub } = createTestTui(transcript);
    const { view, joined } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
      approvalPrompt: (tc) => flow.prompt(tc, () => false),
    });

    try {
      transcript.loadHistory(joined.messages, { sessionId: SESSION_ID });
      view.start();

      // Prompt opens for [A, B] first.
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));
      expect(screen.getRenderedLines(90).join("\n")).toContain("echo deep-stopped");

      // B stops while A stays running -> [A, B] clears with zero POST, A stays live and opens.
      getStream().sendServerEvent({
        type: "task_state",
        state: "idle",
        subagents: [
          { sessionId: SUB_A, subagentId: "a", running: true },
          { sessionId: SUB_B, subagentId: "b", running: false },
        ],
      });

      await vi.waitFor(() =>
        expect(transcript.pendingApprovals.has(callKey("call_b_stopped", [SUB_A, SUB_B]))).toBe(
          false,
        ),
      );
      expect(transcript.findToolCall("call_b_stopped", [SUB_A, SUB_B])?.approvalPending).toBe(
        false,
      );
      expect(transcript.pendingApprovals.has(callKey("call_a_running", [SUB_A]))).toBe(true);

      // A late approval_request for stopped [A, B] is ignored while A remains interactive.
      getStream().sendServerEvent({
        type: "approval_request",
        toolCall: callBStale,
        origin: [SUB_A, SUB_B],
      });
      await vi.waitFor(() =>
        expect(screen.getRenderedLines(90).join("\n")).toContain("echo a-alive"),
      );
      expect(transcript.pendingApprovals.has(callKey("call_b_late", [SUB_A, SUB_B]))).toBe(false);
      expect(postAttempts).toEqual([]);

      term.send("n");
      await vi.waitFor(() => expect(postAttempts).toHaveLength(1));
      expect(postAttempts[0]).toEqual({
        toolCallId: "call_a_running",
        body: { decision: "deny" },
      });
      expect(transcript.pendingApprovals.size).toBe(0);
    } finally {
      view.close();
      unsub();
    }
  });
});
