/**
 * Renderer port decoupling (`SessionRenderer`) across `SessionView` and `watchTask`, driven
 * against the real in-process `FakeServer` with `Transcript` and minimal custom renderers.
 *
 * - Given a running Session joined via SessionView with a Transcript renderer, replaying
 *   joined.messages into loadHistory and calling start() streams joinedRun + live frames past
 *   the cursor without duplicates and settles task stats on idle.
 * - Given an idle SessionView with a Transcript renderer (and no stdout sink), when another
 *   surface starts a goal run with task_state metadata, approval_request (main + subagent),
 *   and goal_* events, every structured signal reaches Transcript without writing raw ANSI
 *   goal lines to stdout.
 * - Given watchTask with a passive Transcript (no approvalPrompt), an approval_request still
 *   populates pendingApprovals and resolves when an external approval_decision arrives.
 * - Given watchTask on resync_required, a renderer with onResync receives the structured hook
 *   while a plain renderer with only printLine receives the dim fallback notice.
 * - Given watchTask waiting on a queued follow-up, passes over the earlier run and forwards
 *   task_state and records of the queued run once it begins.
 * - Given a running Session whose initial task_state snapshot carries pendingFollowUps,
 *   pendingSteering, subagents, and contextWindow, SessionView.start preserves the full
 *   snapshot and merges covered pre-cursor updates without letting stale state overwrite latest.
 * - Given a Session that finishes between waitReady and GET /messages?live=run, SessionView
 *   starts idle without leaking stale in-run pendingSteering or subagents.
 * - Given approvalPrompt returning undefined (detached or externally resolved), watchTask
 *   unlocks via endUserPrompt without calling noteApprovalDecision or POSTing to /approvals.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  approvalDecision,
  assistantText,
  hookEvent,
  partialText,
  requestEnd,
  taskBegin,
  taskEnd,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/penguin-core";
import { ServerClient, getMessages } from "@prismshadow/penguin-server/cli";

import { SessionStream, watchTask, type SessionRenderer } from "../src/server-task.js";
import { SessionView } from "../src/session-view.js";
import {
  Transcript,
  callKey,
  type AssistantTextEntry,
  type TaskStatsEntry,
} from "../src/transcript/index.js";
import { FakeServer } from "./fake-server.js";

const t = getMessages("en");
const SESSION_ID = "session-2026-12-14-01-00-00-abcd1234";

let server: FakeServer;
let uninstall: () => void;
let client: ServerClient;

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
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

afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
});

describe("SessionView + watchTask via SessionRenderer port", () => {
  it("joins a running Session into Transcript with history replay and live streaming without duplicates", async () => {
    const session = server.addSession({ sessionId: SESSION_ID });
    session.status = "running";
    server.history = [userText("first question"), assistantText("first answer")];
    server.liveRun = [
      userText("second question"),
      partialText("start", "working"),
      partialText("delta", " on it"),
    ];

    const transcript = new Transcript();
    const { view, joined } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
    });
    try {
      expect(joined.running).toBe(true);
      transcript.loadHistory(joined.messages, { sessionId: SESSION_ID });
      view.start();

      expect(transcript.status).toBe("running");
      expect(transcript.entries.map((e) => e.kind)).toEqual([
        "user_text",
        "assistant_text",
        "user_text",
        "assistant_text",
      ]);
      expect((transcript.entries[3] as AssistantTextEntry).text).toBe("working on it");
      expect((transcript.entries[3] as AssistantTextEntry).streaming).toBe(true);

      const done = view.untilIdle(view.runsEnded);
      server.emit(SESSION_ID, partialText("delta", "!"));
      server.emit(SESSION_ID, partialText("stop"));
      server.emit(SESSION_ID, assistantText("working on it!"));
      server.emit(
        SESSION_ID,
        tokenUsage(
          { cache_read: 0, cache_write: 0, output: 100, total: 1000 },
          { cache_read: 0, cache_write: 0, output: 100, total: 1000 },
        ),
      );
      server.emit(SESSION_ID, requestEnd("completed"));
      server.finishRun(SESSION_ID);
      await done;

      expect(transcript.status).toBe("idle");
      expect(transcript.entries.map((e) => e.kind)).toEqual([
        "user_text",
        "assistant_text",
        "user_text",
        "assistant_text",
        "task_stats",
      ]);
      const reply = transcript.entries[3] as AssistantTextEntry;
      expect(reply.text).toBe("working on it!");
      expect(reply.streaming).toBe(false);
      expect((transcript.entries[4] as TaskStatsEntry).usage.tokensDelta).toBe(1000);
    } finally {
      view.close();
    }
  });

  it("delivers task_state, approvals, and goal events to Transcript without writing plain goal text to out", async () => {
    server.addSession({ sessionId: SESSION_ID });
    const transcript = new Transcript();
    const rawWrites: string[] = [];
    const onBusy = vi.fn();

    const { view } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
      approvalPrompt: async () => "allow",
      out: { write: (text: string) => rawWrites.push(text) },
      onBusy,
    });
    try {
      view.start();
      view.expectGoal(true);
      const finished = view.untilIdle(view.runsEnded);

      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "running",
        contextWindow: 200_000,
        pendingSteering: [{ id: "st-1", text: "keep going" }],
      });
      server.emitServerEvent(SESSION_ID, {
        type: "goal_started",
        sessionId: SESSION_ID,
        objective: "Finish phase 2",
        budget: 50_000,
      });
      server.emitServerEvent(SESSION_ID, {
        type: "goal_round",
        sessionId: SESSION_ID,
        round: 1,
        used: 0,
        budget: 50_000,
      });
      server.emit(SESSION_ID, userText("round 1 protocol", "harness"));

      const tc = withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "call_g1" }),
        "sub-777",
      );
      server.emitServerEvent(SESSION_ID, {
        type: "approval_request",
        toolCall: tc,
        origin: ["sub-777"],
      });
      server.emit(SESSION_ID, withOrigin(approvalDecision("allow", "call_g1"), "sub-777"));
      server.emit(
        SESSION_ID,
        withOrigin(
          toolCallOutput({ output: "ok", toolCallId: "call_g1", status: "completed" }),
          "sub-777",
        ),
      );
      server.emitServerEvent(SESSION_ID, {
        type: "goal_finished",
        sessionId: SESSION_ID,
        outcome: "complete",
        rounds: 1,
        used: 8_000,
      });
      server.emit(
        SESSION_ID,
        hookEvent({
          hook: "stop",
          name: "goal",
          decision: "stop",
          output: { status: "complete", round: 1, tokens_used: 8_000, budget: 50_000 },
        }),
      );
      server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });
      await finished;

      expect(onBusy).toHaveBeenCalledTimes(1);
      expect(rawWrites).toEqual([]); // Transcript implements onGoalEvent -> no raw ANSI leak to out
      expect(transcript.usage.contextWindow).toBe(200_000);
      expect(transcript.goal).toEqual({
        status: "complete",
        objective: "Finish phase 2",
        round: 1,
        used: 8_000,
        budget: 50_000,
      });
      expect(transcript.findToolCall("call_g1", ["sub-777"])).toMatchObject({
        decision: "allow",
        output: "ok",
        outputStatus: "completed",
      });
      expect(transcript.pendingApprovals.size).toBe(0);
    } finally {
      view.close();
    }
  });

  it("populates pendingApprovals for a passive Transcript (no approvalPrompt) and resolves on remote decision", async () => {
    const session = server.addSession({ sessionId: SESSION_ID });
    session.status = "running";

    const stream = new SessionStream(client, SESSION_ID, t);
    const transcript = new Transcript();
    try {
      await stream.waitReady();
      const watching = watchTask(stream, {
        client,
        sessionId: SESSION_ID,
        t,
        renderer: transcript,
      });

      const tc = toolCall({
        name: "exec_command",
        arguments: '{"cmd":"echo 1"}',
        toolCallId: "call_p1",
      });
      server.emitServerEvent(SESSION_ID, { type: "approval_request", toolCall: tc });
      await vi.waitFor(() => {
        expect(transcript.pendingApprovals.has(callKey("call_p1"))).toBe(true);
      });
      // Passive watcher must never POST an approval decision on its own.
      expect(server.requests.some((r) => r.path.includes("/approvals/"))).toBe(false);

      server.emit(SESSION_ID, approvalDecision("deny", "call_p1"));
      server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });
      await watching;

      expect(transcript.pendingApprovals.size).toBe(0);
      expect(transcript.findToolCall("call_p1")!.decision).toBe("deny");
    } finally {
      stream.close();
    }
  });

  it("routes resync_required to onResync for structured renderers and printLine for plain renderers", async () => {
    const session = server.addSession({ sessionId: SESSION_ID });
    session.status = "running";

    // Structured renderer (implements onResync)
    const stream1 = new SessionStream(client, SESSION_ID, t);
    const structured = new Transcript();
    try {
      await stream1.waitReady();
      const w1 = watchTask(stream1, { client, sessionId: SESSION_ID, t, renderer: structured });
      server.emitServerEvent(SESSION_ID, { type: "resync_required" });
      server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });
      await w1;
      expect(structured.resynced).toBe(true);
      expect(structured.entries.some((e) => e.kind === "notice" && e.noticeKind === "resync")).toBe(
        true,
      );
    } finally {
      stream1.close();
    }

    // Plain minimal renderer (implements only handle + printLine)
    session.status = "running";
    const lines: string[] = [];
    const plain: SessionRenderer = {
      handle: () => undefined,
      printLine: (line) => {
        lines.push(line);
      },
    };
    const stream2 = new SessionStream(client, SESSION_ID, t);
    try {
      await stream2.waitReady();
      const w2 = watchTask(stream2, { client, sessionId: SESSION_ID, t, renderer: plain });
      server.emitServerEvent(SESSION_ID, { type: "resync_required" });
      server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });
      await w2;
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("reconnected");
    } finally {
      stream2.close();
    }
  });

  it("skips an earlier run when waiting on a queued follow-up and renders only the queued run", async () => {
    const session = server.addSession({ sessionId: SESSION_ID });
    session.status = "compacting";

    const stream = new SessionStream(client, SESSION_ID, t);
    const transcript = new Transcript();
    const queuedIds: Array<string | null> = [];
    try {
      await stream.waitReady();
      const watching = watchTask(stream, {
        client,
        sessionId: SESSION_ID,
        t,
        renderer: transcript,
        queued: {
          text: "after compaction",
          knownIds: stream.queuedAtReady,
          onQueued: (id) => queuedIds.push(id),
        },
      });

      // Earlier run emits messages while our follow-up is still queued -> ignored.
      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "compacting",
        pendingFollowUps: [{ id: "fu-1", text: "after compaction" }],
      });
      server.emit(SESSION_ID, assistantText("should be skipped"));
      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "idle",
        pendingFollowUps: [{ id: "fu-1", text: "after compaction" }],
      });
      // Queued follow-up leaves queue and starts its run!
      server.emitServerEvent(SESSION_ID, {
        type: "task_state",
        state: "running",
        contextWindow: 64_000,
        pendingFollowUps: [],
      });
      server.emit(SESSION_ID, taskBegin());
      server.emit(SESSION_ID, assistantText("queued reply"));
      server.emit(SESSION_ID, taskEnd());
      server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });

      const result = await watching;
      expect(result.withdrawn).toBeUndefined();
      expect(result.end).toEqual({ status: "completed" });
      expect(queuedIds).toEqual(["fu-1", null]);
      expect(transcript.usage.contextWindow).toBe(64_000);
      expect(transcript.entries).toHaveLength(1);
      expect((transcript.entries[0] as AssistantTextEntry).text).toBe("queued reply");
    } finally {
      stream.close();
    }
  });

  it("preserves full initial task_state on join and reconciles covered pre-cursor updates without stale overwrites", async () => {
    const session = server.addSession({ sessionId: SESSION_ID });
    session.status = "running";
    session.followUps = [{ id: "fu-1", input: [{ type: "text", text: "queued 1" }] }];

    // Intercept GET /messages?live=run to inject a richer initial task_state and a covered
    // pre-cursor task_state update (between waitReady and the history cursor).
    const origFetch = globalThis.fetch;
    let emitBetweenReadyAndCursor = true;
    let sendPostCursorIdle: (() => void) | null = null;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/stream")) {
        // Build an SSE stream with a rich initial snapshot + covered pre-cursor update + post-cursor idle.
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const send = (id: string, data: unknown) => {
              controller.enqueue(
                encoder.encode(`id: ${id}\nevent: server_event\ndata: ${JSON.stringify(data)}\n\n`),
              );
            };
            // Seq 1: initial snapshot consumed by waitReady()
            send("ep1-1", {
              type: "task_state",
              state: "running",
              contextWindow: 128_000,
              pendingFollowUps: [{ id: "fu-1", text: "queued 1" }],
              pendingSteering: [{ id: "st-1", text: "steer 1" }],
              subagents: [{ sessionId: "sub-1", running: true }],
            });
            // Seq 2: covered by live.cursor="ep1-3" -> carries fresher metadata before cursor
            send("ep1-2", {
              type: "task_state",
              state: "running",
              contextWindow: 128_000,
              pendingFollowUps: [
                { id: "fu-1", text: "queued 1" },
                { id: "fu-2", text: "queued 2" },
              ],
              pendingSteering: [{ id: "st-1", text: "steer 1" }],
              subagents: [
                { sessionId: "sub-1", running: true },
                { sessionId: "sub-2", running: true },
              ],
            });
            // Seq 4: post-cursor live flip to idle, triggered explicitly after covered seq 2 lands.
            sendPostCursorIdle = () => {
              send("ep1-4", {
                type: "task_state",
                state: "idle",
                contextWindow: 128_000,
                pendingFollowUps: [{ id: "fu-2", text: "queued 2" }],
                returnedSteering: [{ id: "st-1", text: "steer 1" }],
              });
            };
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      if (url.includes("/messages?live=run") && emitBetweenReadyAndCursor) {
        emitBetweenReadyAndCursor = false;
        return new Response(
          JSON.stringify({
            messages: [userText("earlier")],
            live: { cursor: "ep1-3", status: "running", records: [] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return origFetch(input, init);
    });

    const transcript = new Transcript();
    const { view } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
    });
    try {
      const done = view.untilIdle(view.runsEnded);
      view.start();

      // Immediately after start(), full initial snapshot (seq 1) is preserved!
      expect(transcript.status).toBe("running");
      expect(transcript.usage.contextWindow).toBe(128_000);
      expect(transcript.pendingFollowUps).toEqual([{ id: "fu-1", text: "queued 1" }]);
      expect(transcript.pendingSteering).toEqual([{ id: "st-1", text: "steer 1" }]);
      expect(transcript.subagentRuntime).toEqual([{ sessionId: "sub-1", running: true }]);

      // Covered seq 2 updates metadata cleanly before the post-cursor frame arrives.
      await vi.waitFor(() => {
        expect(transcript.pendingFollowUps).toHaveLength(2);
        expect(transcript.subagentRuntime).toHaveLength(2);
      });

      sendPostCursorIdle!();
      await done;

      expect(transcript.status).toBe("idle");
      expect(transcript.pendingFollowUps).toEqual([{ id: "fu-2", text: "queued 2" }]);
      expect(transcript.pendingSteering).toEqual([]);
      expect(transcript.returnedSteering).toEqual([{ id: "st-1", text: "steer 1" }]);
      expect(transcript.subagentRuntime).toEqual([]);
    } finally {
      view.close();
      vi.unstubAllGlobals();
    }
  });

  it("drops stale in-run pendingSteering and subagents when the run finishes before GET /messages", async () => {
    const origFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/stream")) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const send = (id: string, data: unknown) => {
              controller.enqueue(
                encoder.encode(`id: ${id}\nevent: server_event\ndata: ${JSON.stringify(data)}\n\n`),
              );
            };
            // Initial snapshot was still running with steering & subagent.
            send("ep2-1", {
              type: "task_state",
              state: "running",
              contextWindow: 64_000,
              pendingSteering: [{ id: "st-stale", text: "stale steer" }],
              subagents: [{ sessionId: "sub-stale", running: true }],
            });
            // Run ended before GET /messages read cursor ep2-2.
            send("ep2-2", {
              type: "task_state",
              state: "idle",
              contextWindow: 64_000,
              returnedSteering: [{ id: "st-stale", text: "stale steer" }],
            });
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
            messages: [userText("done")],
            live: { cursor: "ep2-2", status: "idle", records: [] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return origFetch(input, init);
    });

    const transcript = new Transcript();
    const { view, joined } = await SessionView.join({
      client,
      sessionId: SESSION_ID,
      t,
      renderer: () => transcript,
    });
    try {
      expect(joined.running).toBe(false);
      view.start();

      // Stale running snapshot must NOT leak pendingSteering or subagents onto an idle join.
      expect(transcript.status).toBe("idle");
      expect(transcript.usage.contextWindow).toBe(64_000);
      expect(transcript.pendingSteering).toEqual([]);
      expect(transcript.subagentRuntime).toEqual([]);

      // Covered idle frame ep2-2 still delivers returnedSteering once follow() drains it.
      await vi.waitFor(() => {
        expect(transcript.returnedSteering).toEqual([{ id: "st-stale", text: "stale steer" }]);
      });
    } finally {
      view.close();
      vi.unstubAllGlobals();
    }
  });

  it("skips POST and noteApprovalDecision when approvalPrompt returns undefined (detached/external)", async () => {
    const session = server.addSession({ sessionId: SESSION_ID });
    session.status = "running";

    const stream = new SessionStream(client, SESSION_ID, t);
    const events: string[] = [];
    const transcript = new Transcript();
    const spyRenderer: SessionRenderer = {
      handle: (msg) => transcript.handle(msg),
      followSession: (id) => transcript.followSession(id),
      setContextWindow: (w) => transcript.setContextWindow(w),
      onTaskState: (ev) => transcript.onTaskState(ev),
      onApprovalRequest: (ev) => {
        events.push(`req:${ev.toolCall.payload.tool_call_id}`);
        transcript.onApprovalRequest(ev);
      },
      beginUserPrompt: (tc) => events.push(`begin:${tc?.payload.tool_call_id}`),
      noteApprovalDecision: (tc, d) => {
        events.push(`note:${tc.payload.tool_call_id}:${d}`);
        transcript.noteApprovalDecision(tc, d);
      },
      endUserPrompt: () => events.push("end"),
      endTask: (ms) => transcript.endTask(ms),
    };

    try {
      await stream.waitReady();
      const watching = watchTask(stream, {
        client,
        sessionId: SESSION_ID,
        t,
        renderer: spyRenderer,
        approvalPrompt: async (tc) =>
          tc.payload.tool_call_id === "call_detached" ? undefined : "allow",
      });

      const detached = toolCall({
        name: "exec_command",
        arguments: '{"cmd":"sleep 1"}',
        toolCallId: "call_detached",
      });
      const answered = toolCall({
        name: "exec_command",
        arguments: '{"cmd":"echo ok"}',
        toolCallId: "call_answered",
      });
      server.emitServerEvent(SESSION_ID, { type: "approval_request", toolCall: detached });
      server.emitServerEvent(SESSION_ID, { type: "approval_request", toolCall: answered });

      await vi.waitFor(() => {
        expect(events).toContain("note:call_answered:allow");
      });
      server.emitServerEvent(SESSION_ID, { type: "task_state", state: "idle" });
      await watching;

      // Detached call unlocked without noteApprovalDecision or POST; answered call did both.
      expect(events).toContain("begin:call_detached");
      expect(events).not.toContain("note:call_detached:deny");
      expect(events).not.toContain("note:call_detached:allow");
      expect(events.filter((e) => e === "end")).toHaveLength(2);

      const approvalPosts = server.requests.filter(
        (r) => r.method === "POST" && r.path.includes("/approvals/"),
      );
      expect(approvalPosts.map((r) => r.path)).toEqual([
        `/api/sessions/${SESSION_ID}/approvals/call_answered`,
      ]);
      expect(transcript.findToolCall("call_detached")!.decision).toBeUndefined();
      expect(transcript.findToolCall("call_answered")!.decision).toBe("allow");
    } finally {
      stream.close();
    }
  });
});
