/**
 * Structured TUI background-subagent approval and origin-record forwarding while parent Session
 * is idle (`SessionView`, `ApprovalResponder`, `Transcript`, `createApprovalFlow`).
 *
 * Scenarios:
 * - Given an idle Session joined via SessionView with a running background subagent and a
 *   replayed approval_request carrying multi-hop `ev.origin` (absent on `tc.origin`), when the
 *   prompt opens while the user has a draft, the stream keeps consuming nested records, draft is
 *   preserved, and an explicit user decline POSTs `{ decision: "deny" }` to the parent Session's
 *   `/approvals/:toolCallId` endpoint without implicit grants.
 * - Given an open idle background-subagent approval prompt (and a second queued one), when an
 *   external `approval_decision` arrives on the SSE stream (or an SSE reconnect replays the same
 *   approval), the prompt clears cleanly without any stale or duplicate POST and restores draft.
 * - Given a running parent task with a pending child approval, when the parent transitions to
 *   idle while the child is still running, the approval survives `endTask` and keeps streaming;
 *   when the child later stops (or a stale request arrives for a stopped child while idle), the
 *   prompt clears with zero POST.
 * - Given an open idle background-subagent approval prompt, when a new parent task starts with
 *   its own approval (`child -> parent` transition), prompts stay serialized without interleaving;
 *   when the SessionView detaches while an idle prompt is open, zero POST is sent even if the
 *   prompt settles afterward.
 * - Given a plain `StreamRenderer` on an idle SessionView, nested origin records and idle
 *   `approval_request` frames are ignored while idle (preserving plain readline semantics), while
 *   a subsequent normal task streams and handles approvals normally.
 */
import { PassThrough } from "node:stream";
import type { Terminal } from "@earendil-works/pi-tui";
import {
  approvalDecision,
  assistantText,
  partialText,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/penguin-core";
import { ServerClient, getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StreamRenderer } from "@prismshadow/penguin-cli-runtime/render";
import { SessionView } from "@prismshadow/penguin-cli-runtime/session-view";
import { Transcript, callKey } from "@prismshadow/penguin-cli-runtime/transcript";
import { createApprovalFlow } from "../src/approval-flow.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");
const SESSION_ID = "session-2026-12-14-02-00-00-abcd1234";
const CHILD_ID = "session-2026-12-14-02-01-00-1111aaaa";
const GRANDCHILD_ID = "session-2026-12-14-02-02-00-2222bbbb";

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

/** Stubs GET `/stream` and `/messages?live=run` for idle replay tests while delegating POSTs to FakeServer. */
function stubIdleReplayStream(
  origFetch: typeof globalThis.fetch,
  opts: {
    initialEvents: Array<{ data: Record<string, unknown>; id?: string }>;
    cursor?: string;
    status?: "idle" | "running";
  },
): { getStream: () => ControlledSse } {
  const encoder = new TextEncoder();
  let streamApi: ControlledSse | null = null;
  let seq = 100;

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
          messages: [userText("launch background worker")],
          live: { cursor: opts.cursor ?? "ep-10", status: opts.status ?? "idle", records: [] },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return origFetch(input, init);
  });

  return {
    getStream: () => {
      if (!streamApi) throw new Error("stream not opened");
      return streamApi;
    },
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

function approvalPosts(): Array<{ path: string; body?: Record<string, unknown> }> {
  return server.requests.filter((r) => r.method === "POST" && r.path.includes("/approvals/"));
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

describe("SessionView idle background-subagent approvals and origin forwarding", () => {
  it("replays idle nested approval_request with ev.origin, keeps consuming stream, preserves draft, and posts explicit user decline", async () => {
    // Raw toolCall omits `origin`; server delivers full multi-hop origin on `ev.origin`.
    const nestedCall = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"rm -rf build"}',
      toolCallId: "call_deep_1",
    });
    const { getStream } = stubIdleReplayStream(globalThis.fetch, {
      initialEvents: [
        {
          data: {
            type: "task_state",
            state: "idle",
            subagents: [{ sessionId: CHILD_ID, subagentId: "worker", running: true }],
          },
        },
        {
          data: {
            type: "approval_request",
            toolCall: nestedCall,
            origin: [CHILD_ID, GRANDCHILD_ID],
          },
        },
      ],
    });

    const transcript = new Transcript();
    const { term, screen, flow, unsub } = createTestTui(transcript);
    screen.setDraft("keep my idle draft");

    const { view, joined } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
      approvalPrompt: (tc) => flow.prompt(tc, () => false),
    });

    try {
      expect(joined.running).toBe(false);
      transcript.loadHistory(joined.messages, { sessionId: SESSION_ID });
      view.start();

      // Prompt opens while parent is idle and shows grandchild origin + command.
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));
      const rendered = screen.getRenderedLines(90).join("\n");
      expect(rendered).toContain("rm -rf build");
      expect(rendered).toContain(`agent-${GRANDCHILD_ID.slice(-8)}`);
      expect(
        transcript.pendingApprovals.has(callKey("call_deep_1", [CHILD_ID, GRANDCHILD_ID])),
      ).toBe(true);

      // Stream continues consuming nested origin records while awaiting user input.
      const sibling = withOrigin(
        withOrigin(
          toolCall({
            name: "read_file",
            arguments: '{"file_path":"README.md"}',
            toolCallId: "call_sibling",
          }),
          GRANDCHILD_ID,
        ),
        CHILD_ID,
      );
      getStream().sendRecord(sibling);
      await vi.waitFor(() =>
        expect(transcript.findToolCall("call_sibling", [CHILD_ID, GRANDCHILD_ID])).toBeDefined(),
      );
      expect(approvalPosts()).toEqual([]); // No implicit grants while awaiting user input.

      // User declines with `n`: POST uses parent Session ID + raw tool_call_id (server key contract).
      term.send("n");
      await vi.waitFor(() => expect(approvalPosts()).toHaveLength(1));
      expect(approvalPosts()[0]).toMatchObject({
        path: `/api/sessions/${SESSION_ID}/approvals/call_deep_1`,
        body: { decision: "deny" },
      });
      expect(screen.hasActiveApproval()).toBe(false);
      expect(screen.getDraft()).toBe("keep my idle draft");
      expect(transcript.findToolCall("call_deep_1", [CHILD_ID, GRANDCHILD_ID])?.decision).toBe(
        "deny",
      );
      expect(transcript.findToolCall("call_deep_1")).toBeUndefined();
      expect(transcript.pendingApprovals.size).toBe(0);
    } finally {
      unsub();
      flow.clear();
      view.close();
    }
  });

  it("clears idle prompt without stale or duplicate POST on external approval_decision and deduplicates replays", async () => {
    const call1 = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"echo one"}', toolCallId: "call_ext_1" }),
      CHILD_ID,
    );
    const call2 = withOrigin(
      toolCall({ name: "exec_command", arguments: '{"cmd":"echo two"}', toolCallId: "call_ext_2" }),
      CHILD_ID,
    );
    const { getStream } = stubIdleReplayStream(globalThis.fetch, {
      initialEvents: [
        {
          data: {
            type: "task_state",
            state: "idle",
            subagents: [{ sessionId: CHILD_ID, subagentId: null, running: true }],
          },
        },
        { data: { type: "approval_request", toolCall: call1, origin: [CHILD_ID] } },
      ],
    });

    const transcript = new Transcript();
    const { term, screen, flow, unsub } = createTestTui(transcript);
    screen.setDraft("unsent message");

    const { view } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
      approvalPrompt: (tc) => flow.prompt(tc, () => false),
    });

    try {
      view.start();
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));

      // Replaying the same approval_request (e.g. reconnect) must not queue a duplicate prompt.
      getStream().sendServerEvent({
        type: "approval_request",
        toolCall: call1,
        origin: [CHILD_ID],
      });
      getStream().sendServerEvent({
        type: "approval_request",
        toolCall: call2,
        origin: [CHILD_ID],
      });

      // External surface decides call1 while it is open on screen.
      getStream().sendRecord(withOrigin(approvalDecision("allow", "call_ext_1"), CHILD_ID));
      await vi.waitFor(() => {
        expect(transcript.findToolCall("call_ext_1", [CHILD_ID])?.decision).toBe("allow");
        expect(screen.getRenderedLines(90).join("\n")).toContain("echo two");
      });
      expect(approvalPosts()).toEqual([]);

      // User approves call2; only call2 is POSTed once and draft is preserved.
      term.send("y");
      await vi.waitFor(() => expect(approvalPosts()).toHaveLength(1));
      expect(approvalPosts()[0]).toMatchObject({
        path: `/api/sessions/${SESSION_ID}/approvals/call_ext_2`,
        body: { decision: "allow" },
      });
      expect(screen.hasActiveApproval()).toBe(false);
      expect(screen.getDraft()).toBe("unsent message");
    } finally {
      unsub();
      flow.clear();
      view.close();
    }
  });

  it("preserves running child approval across parent->idle and clears without POST when child stops", async () => {
    const childCall1 = withOrigin(
      toolCall({
        name: "exec_command",
        arguments: '{"cmd":"pytest"}',
        toolCallId: "call_survive",
      }),
      CHILD_ID,
    );
    const childCall2 = withOrigin(
      toolCall({
        name: "exec_command",
        arguments: '{"cmd":"npm test"}',
        toolCallId: "call_stopped",
      }),
      CHILD_ID,
    );

    const transcript = new Transcript();
    const { term, screen, flow, unsub } = createTestTui(transcript);
    const { view } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
      approvalPrompt: (tc) => flow.prompt(tc, () => false),
    });

    try {
      view.start();
      const runDone = view.untilIdle(view.runsEnded);

      // Parent starts running with a background child that requests approval.
      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "running",
        subagents: [{ sessionId: CHILD_ID, subagentId: null, running: true }],
      });
      server.emitServerEvent(SESSION_ID, {
        type: "approval_request",
        toolCall: childCall1,
        origin: [CHILD_ID],
      });
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));

      // Parent finishes (idle) while child is STILL running -> untilIdle settles AND prompt stays open!
      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "idle",
        subagents: [{ sessionId: CHILD_ID, subagentId: null, running: true }],
      });
      await runDone;

      expect(transcript.status).toBe("idle");
      expect(screen.hasActiveApproval()).toBe(true);
      expect(transcript.pendingApprovals.has(callKey("call_survive", [CHILD_ID]))).toBe(true);

      // User approves after parent went idle.
      term.send("y");
      await vi.waitFor(() => expect(approvalPosts()).toHaveLength(1));
      expect(approvalPosts()[0]).toMatchObject({
        path: `/api/sessions/${SESSION_ID}/approvals/call_survive`,
        body: { decision: "allow" },
      });

      // Second request arrives while idle, then child stops -> prompt clears with zero extra POST.
      server.emitServerEvent(SESSION_ID, {
        type: "approval_request",
        toolCall: childCall2,
        origin: [CHILD_ID],
      });
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(true));

      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "idle",
        subagents: [{ sessionId: CHILD_ID, subagentId: null, running: false }],
      });
      await vi.waitFor(() => expect(screen.hasActiveApproval()).toBe(false));
      expect(transcript.pendingApprovals.size).toBe(0);

      // A late/stale approval_request for the now-stopped child is ignored while idle.
      server.emitServerEvent(SESSION_ID, {
        type: "approval_request",
        toolCall: withOrigin(
          toolCall({
            name: "exec_command",
            arguments: '{"cmd":"stale"}',
            toolCallId: "call_stale",
          }),
          CHILD_ID,
        ),
        origin: [CHILD_ID],
      });
      await Promise.resolve();
      expect(screen.hasActiveApproval()).toBe(false);
      expect(transcript.pendingApprovals.size).toBe(0);
      expect(approvalPosts()).toHaveLength(1);
    } finally {
      unsub();
      flow.clear();
      view.close();
    }
  });

  it("serializes child->parent transition approvals and sends zero POST on detach while awaiting input", async () => {
    const childCall = withOrigin(
      toolCall({
        name: "exec_command",
        arguments: '{"cmd":"echo child-first"}',
        toolCallId: "call_child_1",
      }),
      CHILD_ID,
    );
    const parentCall = toolCall({
      name: "exec_command",
      arguments: '{"cmd":"echo parent-second"}',
      toolCallId: "call_parent_1",
    });

    // 1. child -> parent transition keeps prompts serialized without interleaving.
    const transcript1 = new Transcript();
    const { term, screen, flow, unsub } = createTestTui(transcript1);
    const { view: view1 } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript1,
      approvalPrompt: (tc) => flow.prompt(tc, () => false),
    });

    try {
      view1.start();
      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "idle",
        subagents: [{ sessionId: CHILD_ID, subagentId: null, running: true }],
      });
      server.emitServerEvent(SESSION_ID, {
        type: "approval_request",
        toolCall: childCall,
        origin: [CHILD_ID],
      });
      await vi.waitFor(() =>
        expect(screen.getRenderedLines(90).join("\n")).toContain("child-first"),
      );

      // Parent task begins and immediately requests its own approval while child prompt is still open.
      const runDone = view1.untilIdle(view1.runsEnded);
      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "running",
        subagents: [{ sessionId: CHILD_ID, subagentId: null, running: true }],
      });
      server.emitServerEvent(SESSION_ID, { type: "approval_request", toolCall: parentCall });
      await vi.waitFor(() => expect(transcript1.status).toBe("running"));

      // Child prompt remains active (parent did not clobber or interleave it).
      expect(screen.getRenderedLines(90).join("\n")).toContain("child-first");
      expect(screen.getRenderedLines(90).join("\n")).not.toContain("parent-second");

      // Answering child advances cleanly to parent prompt.
      term.send("y");
      await vi.waitFor(() =>
        expect(screen.getRenderedLines(90).join("\n")).toContain("parent-second"),
      );
      term.send("n");
      await vi.waitFor(() => expect(approvalPosts()).toHaveLength(2));
      expect(approvalPosts().map((r) => [r.path, r.body])).toEqual([
        [`/api/sessions/${SESSION_ID}/approvals/call_child_1`, { decision: "allow" }],
        [`/api/sessions/${SESSION_ID}/approvals/call_parent_1`, { decision: "deny" }],
      ]);

      server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });
      await runDone;
    } finally {
      unsub();
      flow.clear();
      view1.close();
    }

    // 2. Detach (`view.close()`) while an idle approvalPrompt is pending never POSTs even if resolved later.
    const postsBeforeDetach = approvalPosts().length;
    const transcript2 = new Transcript();
    let resolveDelayed!: (decision: "allow" | "deny" | undefined) => void;
    let promptOpened = false;
    const { view: view2 } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript2,
      approvalPrompt: () => {
        promptOpened = true;
        return new Promise((res) => {
          resolveDelayed = res;
        });
      },
    });
    view2.start();
    server.emitServerEvent(SESSION_ID, {
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: CHILD_ID, subagentId: null, running: true }],
    });
    server.emitServerEvent(SESSION_ID, {
      type: "approval_request",
      toolCall: withOrigin(
        toolCall({
          name: "exec_command",
          arguments: '{"cmd":"echo detach"}',
          toolCallId: "call_det",
        }),
        CHILD_ID,
      ),
      origin: [CHILD_ID],
    });
    await vi.waitFor(() => expect(promptOpened).toBe(true));

    view2.close();
    resolveDelayed("allow");
    await Promise.resolve();
    await Promise.resolve();
    expect(approvalPosts()).toHaveLength(postsBeforeDetach);
  });

  it("preserves plain StreamRenderer idle isolation and normal task execution", async () => {
    const chunks: string[] = [];
    const out = new PassThrough();
    out.on("data", (chunk: Buffer) => chunks.push(chunk.toString("utf8")));
    const renderer = new StreamRenderer(out, t);
    const prompted: string[] = [];

    const { view } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => renderer,
      approvalPrompt: async (tc) => {
        prompted.push(tc.payload.tool_call_id);
        return "allow";
      },
    });

    try {
      view.start();

      // While idle, nested origin frames and approval_request must NOT fire on plain StreamRenderer.
      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "idle",
        subagents: [{ sessionId: CHILD_ID, subagentId: null, running: true }],
      });
      server.emit(
        SESSION_ID,
        withOrigin(
          toolCallOutput({ toolCallId: "bg-1", output: "bg output", status: "completed" }),
          CHILD_ID,
        ),
      );
      server.emitServerEvent(SESSION_ID, {
        type: "approval_request",
        toolCall: withOrigin(
          toolCall({ name: "exec_command", arguments: '{"cmd":"bg"}', toolCallId: "bg-appr" }),
          CHILD_ID,
        ),
        origin: [CHILD_ID],
      });

      // Normal task still runs, prompts, POSTs, and streams output cleanly.
      const done = view.untilIdle(view.runsEnded);
      server.emitServerEvent(SESSION_ID, { type: "task_state", state: "running" });
      server.emitServerEvent(SESSION_ID, {
        type: "approval_request",
        toolCall: toolCall({
          name: "exec_command",
          arguments: '{"cmd":"echo ok"}',
          toolCallId: "normal_1",
        }),
      });
      server.emit(SESSION_ID, partialText("start", "All done."));
      server.emit(SESSION_ID, partialText("stop"));
      server.emit(SESSION_ID, assistantText("All done."));
      server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });
      await done;

      expect(prompted).toEqual(["normal_1"]);
      expect(approvalPosts()).toHaveLength(1);
      expect(approvalPosts()[0]).toMatchObject({
        path: `/api/sessions/${SESSION_ID}/approvals/normal_1`,
        body: { decision: "allow" },
      });
      expect(chunks.join("")).toContain("All done.");
      expect(chunks.join("")).not.toContain("bg output");
    } finally {
      view.close();
    }
  });
});
