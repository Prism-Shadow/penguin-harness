// @vitest-environment jsdom
import { createElement as h, useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assistantText, userText } from "@prismshadow/amsp";
import type {
  GoalServerEvent,
  PendingFollowUpInfo,
  PendingSteeringInfo,
  ServerEvent,
  SessionInfo,
  SessionStatus,
  SubagentRuntimeInfo,
} from "@prismshadow/penguin-server/api";
import {
  PageWorkspaceContext,
  publishUserEvent,
  type HistoryStreamHandlers,
  type HistoryStreamQuery,
  type OpenPage,
  type StreamHandlers,
  type StreamOptions,
} from "@prismshadow/penguin-web/internal";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { MemoryRouter } from "react-router";
import {
  ensureSessionUiSnapshot,
  readSessionUiSnapshot,
  resetAllSessionUiSnapshots,
} from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import {
  archiveConversation,
  deleteConversation,
  type ActPlace,
} from "@prismshadow/penguin-library-session/web/session-list/conversation-acts";
import { createSessionsStore } from "@prismshadow/penguin-web/internal";
import { PageArea } from "@prismshadow/penguin-library-workspace/web/page-workspace/page-area";

interface LiveCall {
  sessionId: string;
  handlers: StreamHandlers;
  options?: Pick<StreamOptions, "lastEventId">;
  closed: boolean;
}

const mocks = vi.hoisted(() => ({
  liveCalls: [] as LiveCall[],
  historyCalls: [] as Array<{
    sessionId: string;
    query: HistoryStreamQuery;
    handlers: HistoryStreamHandlers;
  }>,
  goalResponse: { goal: null as unknown },
}));

vi.mock("@prismshadow/penguin-web/test/sse", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prismshadow/penguin-web/test/sse")>();
  return {
    ...actual,
    openSessionStream: (
      sessionId: string,
      handlers: StreamHandlers,
      options?: Pick<StreamOptions, "lastEventId">,
    ) => {
      const call: LiveCall = { sessionId, handlers, options, closed: false };
      mocks.liveCalls.push(call);
      return {
        close: () => {
          call.closed = true;
        },
      };
    },
    openHistoryStream: (
      sessionId: string,
      query: HistoryStreamQuery,
      handlers: HistoryStreamHandlers,
    ) => {
      mocks.historyCalls.push({ sessionId, query, handlers });
      return { close: () => undefined };
    },
    openTraceBodyStream: () => ({ close: () => undefined }),
  };
});

import {
  MAX_LOADING_BEHIND,
  MAX_RETAINED_OLDER_PAGES_CONTROLLERS,
  getParkedControllerStatsForTest,
  useSessionStream,
  type SessionStreamState,
} from "@prismshadow/penguin-library-session/web/chat/use-session-stream";

function stubSessionApi() {
  stubFetch(async ({ method, path, body }) => {
    const patchMatch = path.match(/^\/api\/sessions\/([^/]+)$/);
    if (patchMatch && method === "PATCH") {
      const sessionId = decodeURIComponent(patchMatch[1]!);
      const parsed = (body as { archived?: boolean } | null) ?? {};
      return json({
        session: {
          sessionId,
          agentId: "a1",
          title: sessionId,
          workspace: "/tmp/ws",
          archived: parsed.archived === true,
          status: "idle",
          createdAt: "2026-12-20T00:00:00Z",
          lastActiveAt: "2026-12-20T00:00:00Z",
        },
      });
    }
    if (patchMatch && method === "DELETE") {
      return json({ ok: true, skipped: [] });
    }
    if (path.endsWith("/goal")) {
      return json(mocks.goalResponse);
    }
    return apiError(404, "not_found");
  });
}

function finishHistory(callIndex: number) {
  const call = mocks.historyCalls[callIndex]!;
  call.handlers.onPage?.({
    windowId: `w-${callIndex}`,
    count: 0,
    bytes: 0,
    serverNowMs: null,
  });
  call.handlers.onDone?.(`w-${callIndex}`);
}

afterEach(async () => {
  await unmountAll();
  window.dispatchEvent(new Event("pagehide"));
  resetAllSessionUiSnapshots();
  mocks.liveCalls.length = 0;
  mocks.historyCalls.length = 0;
  mocks.goalResponse = { goal: null };
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useSessionStream parked controller lifecycle", () => {
  it("never disposes a parked controller when switching to draft (sessionId=null) and restores all state on reuse", async () => {
    let latest: SessionStreamState | null = null;
    function Probe({
      sessionId,
      status = "idle",
      lastActiveAt = 1000,
    }: {
      sessionId: string | null;
      status?: SessionStatus;
      lastActiveAt?: number | null;
    }) {
      latest = useSessionStream(sessionId, status, () => {}, "src-park-1", false, lastActiveAt);
      return null;
    }

    const sid = "sess-park-restore-1";
    const { rerender } = await mount(h(Probe, { sessionId: sid, lastActiveAt: 1000 }));
    expect(mocks.historyCalls).toHaveLength(1);
    expect(mocks.liveCalls).toHaveLength(1);

    const subagents: SubagentRuntimeInfo[] = [
      {
        sessionId: "child-1",
        name: "worker",
        status: "running",
        origin: ["child-1"],
      } as unknown as SubagentRuntimeInfo,
    ];
    const pendingFollowUps: PendingFollowUpInfo[] = [
      { id: "fu-1", content: "follow up" } as unknown as PendingFollowUpInfo,
    ];
    const returnedSteering: PendingSteeringInfo[] = [
      { id: "st-1", content: "returned steer" } as unknown as PendingSteeringInfo,
    ];
    const goalEv: GoalServerEvent = {
      type: "goal_started",
      objective: "Ship perf3",
      budget: 5,
    } as unknown as GoalServerEvent;

    await run(() => {
      finishHistory(0);
    });
    await run(() => {
      mocks.liveCalls[0]!.handlers.onServerEvent(
        {
          type: "task_state",
          state: "idle",
          queued: 2,
          subagents,
          pendingFollowUps,
          returnedSteering,
        } as Parameters<StreamHandlers["onServerEvent"]>[0],
        "1-42",
      );
      mocks.liveCalls[0]!.handlers.onServerEvent(goalEv, "1-43");
    });

    expect(latest!.loading).toBe(false);
    expect(latest!.queuedFollowUps).toBe(2);
    expect(latest!.subagents).toEqual(subagents);
    expect(latest!.pendingFollowUps).toEqual(pendingFollowUps);
    expect(latest!.returnedSteering).toEqual(returnedSteering);
    expect(latest!.goal?.objective).toBe("Ship perf3");

    // Switch this hook instance to draft (sessionId=null): parks sess-1, must NOT dispose it.
    await rerender(h(Probe, { sessionId: null }));

    // Mount a BRAND NEW hook instance for the same session: reuses parked controller, passes
    // lastEventId "1-43" so the server replays missed events, and restores all 5 state fields.
    await unmountAll();

    await mount(h(Probe, { sessionId: sid, lastActiveAt: 1000 }));
    expect(mocks.historyCalls).toHaveLength(1); // zero refetch!
    expect(mocks.liveCalls).toHaveLength(2);
    expect(mocks.liveCalls[1]!.options?.lastEventId).toBe("1-43");
    expect(latest!.loading).toBe(false);
    expect(latest!.queuedFollowUps).toBe(2);
    expect(latest!.subagents).toEqual(subagents);
    expect(latest!.pendingFollowUps).toEqual(pendingFollowUps);
    expect(latest!.returnedSteering).toEqual(returnedSteering);
    expect(latest!.goal?.objective).toBe("Ship perf3");
    // Reused controller must still be alive (not disposed) and accept new live records. Last: with
    // the Session at rest a record is the head of the queue starting, which leaves the queue with it.
    await run(() => {
      mocks.liveCalls[1]!.handlers.onRecord(assistantText("Still alive after park"), "1-44");
    });
    expect(
      latest!.model.items.some(
        (item) => item.kind === "assistant_text" && item.text.includes("Still alive after park"),
      ),
    ).toBe(true);
  });

  it("keeps the lists a state of the run brings again unchanged, but not the messages that came back", async () => {
    let latest: SessionStreamState | null = null;
    function Probe() {
      latest = useSessionStream("sess-same-lists", "idle", () => {}, "src-same", false, 1000);
      return null;
    }
    await mount(h(Probe));
    await run(() => finishHistory(0));
    const tell = (more: object) =>
      run(() =>
        mocks.liveCalls[0]!.handlers.onServerEvent(
          { type: "task_state", state: "idle", ...structuredClone(more) } as Parameters<
            StreamHandlers["onServerEvent"]
          >[0],
          null,
        ),
      );
    const lists = () => [latest!.subagents, latest!.pendingFollowUps, latest!.returnedSteering];
    await tell({});
    const empty = lists();
    await tell({});
    lists().forEach((list, i) => expect(list).toBe(empty[i]));

    const some = {
      subagents: [{ sessionId: "child", running: true }],
      pendingFollowUps: [{ id: "f", content: "next" }],
      returnedSteering: [{ id: "r", content: "back" }],
    };
    await tell(some);
    const held = lists();
    expect(held).toEqual([some.subagents, some.pendingFollowUps, some.returnedSteering]);
    await tell(some);
    expect(lists()[0]).toBe(held[0]);
    expect(lists()[1]).toBe(held[1]);
    // The message box asks again for one that did not get through when a new list comes.
    expect(lists()[2]).not.toBe(held[2]);
    await tell({ ...some, subagents: [{ sessionId: "child", running: false }] });
    expect(latest!.subagents).toEqual([{ sessionId: "child", running: false }]);
  });

  it("refetches history instead of reusing stale parked state when lastActiveAt advanced or unverified park aged out", async () => {
    let now = 100_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    let latest: SessionStreamState | null = null;
    function Probe({
      sessionId,
      lastActiveAt = 1000,
    }: {
      sessionId: string | null;
      lastActiveAt?: number | null;
    }) {
      latest = useSessionStream(sessionId, "idle", () => {}, "src-park-2", false, lastActiveAt);
      return null;
    }

    try {
      const sidMoved = "sess-park-moved";
      await mount(h(Probe, { sessionId: sidMoved, lastActiveAt: 1000 }));
      await run(() => finishHistory(0));
      await unmountAll(); // parks with lastActiveAt=1000, lastEventId=null

      // Reopen with newer lastActiveAt -> must evict and refetch!
      await mount(h(Probe, { sessionId: sidMoved, lastActiveAt: 2000 }));
      expect(mocks.historyCalls).toHaveLength(2);
      expect(latest!.loading).toBe(true);
      await run(() => finishHistory(1));
      await unmountAll();

      // Unverified park (lastEventId=null) aged past 30s -> must evict and refetch!
      const sidOld = "sess-park-aged";
      await mount(h(Probe, { sessionId: sidOld, lastActiveAt: 5000 }));
      await run(() => finishHistory(mocks.historyCalls.length - 1));
      await unmountAll();

      now += 35_000;
      await mount(h(Probe, { sessionId: sidOld, lastActiveAt: 5000 }));
      expect(mocks.historyCalls).toHaveLength(4);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("S1: keeps a running session's live stream parked across eviction, applies events arriving while away, and returns with no skeleton", async () => {
    let latest: SessionStreamState | null = null;
    let firstRender: { loading: boolean; queued: number; texts: string[] } | null = null;
    function Probe({
      sessionId,
      status = "running",
      lastActiveAt = 1000,
    }: {
      sessionId: string | null;
      status?: SessionStatus;
      lastActiveAt?: number | null;
    }) {
      const state = useSessionStream(
        sessionId,
        status,
        () => {},
        "src-s1-run",
        false,
        lastActiveAt,
      );
      firstRender ??= {
        loading: state.loading,
        queued: state.queuedFollowUps,
        texts: state.model.items.flatMap((i) => (i.kind === "assistant_text" ? [i.text] : [])),
      };
      latest = state;
      return null;
    }

    const sid = "sess-s1-running";
    await mount(h(Probe, { sessionId: sid, status: "running", lastActiveAt: 1000 }));
    await run(() => finishHistory(0));
    await run(() => {
      mocks.liveCalls[0]!.handlers.onServerEvent(
        { type: "task_state", state: "running", queued: 0 } as Parameters<
          StreamHandlers["onServerEvent"]
        >[0],
        "1-10",
      );
    });
    expect(latest!.taskState).toBe("running");

    // Evict (unmount) while running: live SSE must stay open and controller must NOT be disposed.
    await unmountAll();
    expect(mocks.liveCalls[0]!.closed).toBe(false);

    // Events arrive on the live stream while the user is away on another session!
    const returnedSteering: PendingSteeringInfo[] = [
      { id: "st-away", content: "steer while away" } as unknown as PendingSteeringInfo,
    ];
    mocks.liveCalls[0]!.handlers.onRecord(assistantText("Live answer streamed while away"), "1-11");
    mocks.liveCalls[0]!.handlers.onServerEvent(
      {
        type: "task_state",
        state: "running",
        queued: 1,
        returnedSteering,
      } as Parameters<StreamHandlers["onServerEvent"]>[0],
      "1-12",
    );

    // Return to the running session: NO history refetch, NO skeleton, and ALL events received
    // while away are there in the very first render, before any effect has run.
    firstRender = null;
    await mount(h(Probe, { sessionId: sid, status: "running", lastActiveAt: 2000 }));
    expect(mocks.historyCalls).toHaveLength(1);
    expect(firstRender).toEqual({
      loading: false,
      queued: 1,
      texts: ["Live answer streamed while away"],
    });
    expect(latest!.loading).toBe(false);
    expect(latest!.taskState).toBe("running");
    expect(latest!.queuedFollowUps).toBe(1);
    expect(latest!.returnedSteering).toEqual(returnedSteering);
    expect(
      latest!.model.items.some(
        (item) =>
          item.kind === "assistant_text" && item.text.includes("Live answer streamed while away"),
      ),
    ).toBe(true);
    // Switch away again, finish the run while away (running -> idle), then return:
    // still adopts the parked controller with the final completion record and idle state.
    await unmountAll();
    expect(mocks.liveCalls[0]!.closed).toBe(false);
    mocks.liveCalls[0]!.handlers.onRecord(assistantText("Final completion while away"), "1-13");
    mocks.liveCalls[0]!.handlers.onServerEvent(
      { type: "task_state", state: "idle", queued: 0 } as Parameters<
        StreamHandlers["onServerEvent"]
      >[0],
      "1-14",
    );
    await mount(h(Probe, { sessionId: sid, status: "idle", lastActiveAt: 3000 }));
    expect(mocks.historyCalls).toHaveLength(1);
    expect(latest!.loading).toBe(false);
    expect(latest!.taskState).toBe("idle");
    expect(
      latest!.model.items.some(
        (item) =>
          item.kind === "assistant_text" && item.text.includes("Final completion while away"),
      ),
    ).toBe(true);
  });

  it("is whole in every render of a return, also in one its page makes as it mounts", async () => {
    let loadingRenders = 0;
    function Probe({ sessionId }: { sessionId: string }) {
      const [, render] = useState(0);
      const state = useSessionStream(sessionId, "idle", () => {}, "src-park-frames", false, 1000);
      if (state.loading) loadingRenders += 1;
      useEffect(() => render(1), []);
      return null;
    }
    const sid = "sess-park-frames";
    await mount(h(Probe, { sessionId: sid }));
    expect(loadingRenders).toBeGreaterThan(1);
    await run(() => finishHistory(0));
    await unmountAll();

    loadingRenders = 0;
    await mount(h(Probe, { sessionId: sid }));
    expect(mocks.historyCalls).toHaveLength(1);
    expect(loadingRenders).toBe(0);
  });

  describe("a conversation left before its history is there", () => {
    let latest: SessionStreamState;
    let loadingRenders = 0;
    function Probe({ sessionId }: { sessionId: string }) {
      latest = useSessionStream(sessionId, "idle", () => {}, "src-left-early", false, 1000);
      if (latest.loading) loadingRenders += 1;
      return null;
    }
    const visit = (sessionId: string) => mount(h(Probe, { sessionId }));

    it("goes on loading behind, and is whole in every render of the return", async () => {
      await visit("early");
      await unmountAll();
      expect(mocks.liveCalls[0]!.closed).toBe(false);

      await run(() => finishHistory(0));
      expect(mocks.liveCalls[0]!.closed).toBe(true);

      loadingRenders = 0;
      await visit("early");
      expect(mocks.historyCalls).toHaveLength(1);
      expect(loadingRenders).toBe(0);
    });

    it("waits for the same load when it is back before the load has ended", async () => {
      stubSessionApi();
      mocks.goalResponse = { goal: { objective: "Ship it", status: "active" } };
      await visit("early");
      await unmountAll();
      await run(() => mocks.liveCalls[0]!.handlers.onOpen?.());
      expect(latest.goal).toBeNull();

      await visit("early");
      expect(latest.loading).toBe(true);
      // The stream opened while nobody was there to ask for the goal.
      expect(latest.goal?.objective).toBe("Ship it");
      await run(() => finishHistory(0));
      expect(latest.loading).toBe(false);
      expect(mocks.historyCalls).toHaveLength(1);
      expect(mocks.liveCalls).toHaveLength(1);
    });

    it("goes on for the last few alone when the list is walked down", async () => {
      const walked = Array.from({ length: MAX_LOADING_BEHIND + 2 }, (_, i) => `walked-${i}`);
      for (const sessionId of walked) {
        await visit(sessionId);
        await unmountAll();
      }
      expect(mocks.liveCalls.map((call) => call.closed)).toEqual(
        walked.map((_, i) => i < walked.length - MAX_LOADING_BEHIND),
      );
    });

    it("is asked for anew when its load has hung", async () => {
      await visit("early");
      await unmountAll();
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
      await visit("early");
      vi.restoreAllMocks();
      expect(mocks.liveCalls[0]!.closed).toBe(true);
      expect(mocks.historyCalls).toHaveLength(2);
    });

    it("is asked for anew when its load failed behind, not shown empty", async () => {
      await visit("early");
      await unmountAll();
      await run(() =>
        mocks.historyCalls[0]!.handlers.onError({ code: "test_failure", message: "cut off" }),
      );
      expect(getParkedControllerStatsForTest().total).toBe(0);
      await visit("early");
      expect(latest.loading).toBe(true);
      expect(mocks.historyCalls).toHaveLength(2);
    });

    it("is not kept a second time when it is reconnected instead", async () => {
      await visit("early");
      await run(() => latest.reconnect());
      expect(mocks.liveCalls.map((call) => call.closed)).toEqual([true, false]);
      expect(getParkedControllerStatsForTest().total).toBe(0);
    });
  });

  it("S1: never drops a session with older pages loaded even after visiting more than 8 idle sessions", async () => {
    let latest: SessionStreamState | null = null;
    function Probe({
      sessionId,
      lastActiveAt = 1000,
    }: {
      sessionId: string | null;
      lastActiveAt?: number | null;
    }) {
      latest = useSessionStream(sessionId, "idle", () => {}, "src-s1-older", false, lastActiveAt);
      return null;
    }

    const sidOlder = "sess-s1-older-pages";
    await mount(h(Probe, { sessionId: sidOlder, lastActiveAt: 1000 }));

    // Deliver tail window with `before` cursor (indicating older history exists).
    // Include `units: 20` (= TAIL_UNITS) so stream-controller does not auto-backfill and waits for explicit loadOlder().
    const emptyPrior = {
      subagentTokens: 0,
      elapsedMs: 0,
      apiMs: 0,
      toolMs: 0,
      sessionTokens: 0,
      contextTokens: 0,
    };
    await run(() => {
      const tailCall = mocks.historyCalls[0]!;
      const tailMsg = JSON.stringify(userText("Tail prompt"));
      tailCall.handlers.onPage?.({
        windowId: "w-tail",
        count: 1,
        bytes: tailMsg.length + 1,
        page: {
          before: "0:1",
          earlierTurns: 1,
          units: 20,
          prior: emptyPrior,
        },
        serverNowMs: null,
      });
      tailCall.handlers.onRecords?.(
        { windowId: "w-tail", offset: 0, text: `${tailMsg}\n` },
        "records",
      );
      tailCall.handlers.onDone?.("w-tail");
    });

    // Load older page (explicit scroll-up backfill).
    await run(() => {
      latest!.loadOlder();
    });
    const olderCall = mocks.historyCalls.find((c) => c.query.kind === "before");
    expect(olderCall).toBeDefined();
    await run(() => {
      const oldMsg = JSON.stringify(userText("Older page prompt"));
      olderCall!.handlers.onPage?.({
        windowId: "w-old",
        count: 1,
        bytes: oldMsg.length + 1,
        page: {
          earlierTurns: 0,
          units: 1,
          prior: emptyPrior,
        },
        serverNowMs: null,
      });
      olderCall!.handlers.onRecords?.(
        { windowId: "w-old", offset: 0, text: `${oldMsg}\n` },
        "records",
      );
      olderCall!.handlers.onDone?.("w-old");
    });
    // Wait past BUMP_MIN_INTERVAL_MS (120ms) so the coalesced version commit re-renders Probe.
    await run(async () => {
      await new Promise((r) => setTimeout(r, 160));
    });
    expect(latest!.prefixItems.length).toBeGreaterThan(0);

    // Switch away from sidOlder (evict it).
    await unmountAll();

    // Visit and evict 10 OTHER idle first-page-only sessions (> MAX_PARKED_CONTROLLERS = 8).
    for (let i = 0; i < 10; i += 1) {
      const idx = mocks.historyCalls.length;
      await mount(h(Probe, { sessionId: `sess-s1-idle-${i}`, lastActiveAt: 1000 }));
      await run(() => finishHistory(idx));
      await unmountAll();
    }

    const historyCallsBeforeReturn = mocks.historyCalls.length;
    // Return to sidOlder: MUST still be parked with zero refetch, no skeleton, and older prefixItems intact!
    await mount(h(Probe, { sessionId: sidOlder, lastActiveAt: 1000 }));
    expect(mocks.historyCalls).toHaveLength(historyCallsBeforeReturn);
    expect(latest!.loading).toBe(false);
    expect(
      latest!.prefixItems.some(
        (item) => item.kind === "user_text" && item.text === "Older page prompt",
      ),
    ).toBe(true);
  });

  it("A1: closes a parked running session's live stream once it turns idle while keeping returnedSteering and Last-Event-ID replay", async () => {
    let latest: SessionStreamState | null = null;
    function Probe({
      sessionId,
      status = "running",
      lastActiveAt = 1000,
    }: {
      sessionId: string | null;
      status?: SessionStatus;
      lastActiveAt?: number | null;
    }) {
      latest = useSessionStream(sessionId, status, () => {}, "src-a1-settle", false, lastActiveAt);
      return null;
    }

    const sid = "sess-a1-settle";
    await mount(h(Probe, { sessionId: sid, status: "running", lastActiveAt: 1000 }));
    await run(() => finishHistory(0));
    await run(() => {
      mocks.liveCalls[0]!.handlers.onServerEvent(
        { type: "task_state", state: "running", queued: 0 } as Parameters<
          StreamHandlers["onServerEvent"]
        >[0],
        "ep-10",
      );
    });

    // Park while running -> live stream stays open.
    await unmountAll();
    expect(mocks.liveCalls[0]!.closed).toBe(false);

    // Run finishes while parked, delivering a final record and returnedSteering in the idle task_state!
    const returnedSteering: PendingSteeringInfo[] = [
      { id: "st-end", content: "returned on idle" } as unknown as PendingSteeringInfo,
    ];
    mocks.liveCalls[0]!.handlers.onRecord(assistantText("Done while away"), "ep-11");
    mocks.liveCalls[0]!.handlers.onServerEvent(
      {
        type: "task_state",
        state: "idle",
        queued: 0,
        returnedSteering,
      } as Parameters<StreamHandlers["onServerEvent"]>[0],
      "ep-12",
    );

    // Live stream MUST close immediately once idle!
    expect(mocks.liveCalls[0]!.closed).toBe(true);

    // Returning reuses the parked controller with zero history refetch, reconnects with Last-Event-ID,
    // and preserves both the final record and returnedSteering.
    await mount(h(Probe, { sessionId: sid, status: "idle", lastActiveAt: 2000 }));
    expect(mocks.historyCalls).toHaveLength(1);
    expect(mocks.liveCalls).toHaveLength(2);
    expect(mocks.liveCalls[1]!.options?.lastEventId).toBe("ep-12");
    expect(latest!.taskState).toBe("idle");
    expect(latest!.returnedSteering).toEqual(returnedSteering);
    expect(
      latest!.model.items.some(
        (item) => item.kind === "assistant_text" && item.text.includes("Done while away"),
      ),
    ).toBe(true);
  });

  it("A1: bounds retained older-pages entries (LRU cap 8) and closes idle streams across 30 scrolled-up sessions", async () => {
    let latest: SessionStreamState | null = null;
    function Probe({ sessionId }: { sessionId: string | null }) {
      latest = useSessionStream(sessionId, "idle", () => {}, "src-a1-30", false, 1000);
      return null;
    }

    const emptyPrior = {
      subagentTokens: 0,
      elapsedMs: 0,
      apiMs: 0,
      toolMs: 0,
      sessionTokens: 0,
      contextTokens: 0,
    };

    async function visitAndScrollUp(sid: string) {
      const tailIdx = mocks.historyCalls.length;
      await mount(h(Probe, { sessionId: sid }));
      await run(() => {
        const tailCall = mocks.historyCalls[tailIdx]!;
        const tailMsg = JSON.stringify(userText(`Tail ${sid}`));
        tailCall.handlers.onPage?.({
          windowId: `w-tail-${sid}`,
          count: 1,
          bytes: tailMsg.length + 1,
          page: { before: "0:1", earlierTurns: 1, units: 20, prior: emptyPrior },
          serverNowMs: null,
        });
        tailCall.handlers.onRecords?.(
          { windowId: `w-tail-${sid}`, offset: 0, text: `${tailMsg}\n` },
          "records",
        );
        tailCall.handlers.onDone?.(`w-tail-${sid}`);
      });
      await run(() => {
        latest!.loadOlder();
      });
      const olderCall = mocks.historyCalls[mocks.historyCalls.length - 1]!;
      expect(olderCall.query.kind).toBe("before");
      await run(() => {
        const oldMsg = JSON.stringify(userText(`Older ${sid}`));
        olderCall.handlers.onPage?.({
          windowId: `w-old-${sid}`,
          count: 1,
          bytes: oldMsg.length + 1,
          page: { earlierTurns: 0, units: 1, prior: emptyPrior },
          serverNowMs: null,
        });
        olderCall.handlers.onRecords?.(
          { windowId: `w-old-${sid}`, offset: 0, text: `${oldMsg}\n` },
          "records",
        );
        olderCall.handlers.onDone?.(`w-old-${sid}`);
      });
      // Park idle with older pages loaded.
      await unmountAll();
    }

    for (let i = 0; i < 30; i += 1) {
      await visitAndScrollUp(`sess-a1-scroll-${i}`);
    }

    // All 30 idle streams MUST be closed and retained older-pages entries MUST stay <= cap (8)!
    const openStreams = mocks.liveCalls.filter((c) => !c.closed);
    expect(openStreams).toHaveLength(0);
    const stats = getParkedControllerStatsForTest();
    expect(stats.withOlderPages).toBe(MAX_RETAINED_OLDER_PAGES_CONTROLLERS);
    expect(stats.total).toBe(MAX_RETAINED_OLDER_PAGES_CONTROLLERS);
    expect(stats.liveConnections).toBe(0);

    // Most recent 8 (sess-a1-scroll-22..29) still reuse without refetch; oldest (sess-a1-scroll-0..21) evicted and refetch!
    const historyBefore = mocks.historyCalls.length;
    await mount(h(Probe, { sessionId: "sess-a1-scroll-29" }));
    expect(mocks.historyCalls).toHaveLength(historyBefore);
    expect(latest!.prefixItems.length).toBeGreaterThan(0);
    await unmountAll();

    await mount(h(Probe, { sessionId: "sess-a1-scroll-22" }));
    expect(mocks.historyCalls).toHaveLength(historyBefore);
    expect(latest!.prefixItems.length).toBeGreaterThan(0);
    await unmountAll();

    await mount(h(Probe, { sessionId: "sess-a1-scroll-21" }));
    expect(mocks.historyCalls).toHaveLength(historyBefore + 1);
    await unmountAll();

    await mount(h(Probe, { sessionId: "sess-a1-scroll-0" }));
    expect(mocks.historyCalls).toHaveLength(historyBefore + 2);
    await unmountAll();
  });

  it("A1 & N5: releases parked streams and UI snapshots on pagehide, app/PageArea unmount, sidebar archive/delete, and user events", async () => {
    stubSessionApi();
    let latest: SessionStreamState | null = null;
    function Probe({
      sessionId,
      status = "idle",
    }: {
      sessionId: string | null;
      status?: SessionStatus;
    }) {
      latest = useSessionStream(sessionId, status, () => {}, "src-a1-rel", false, 1000);
      return null;
    }

    // 1. pagehide closes even a running parked stream and disposes all parked entries.
    await mount(h(Probe, { sessionId: "sess-pagehide", status: "running" }));
    await run(() => finishHistory(0));
    await run(() => {
      mocks.liveCalls[0]!.handlers.onServerEvent(
        { type: "task_state", state: "running", queued: 0 } as Parameters<
          StreamHandlers["onServerEvent"]
        >[0],
        "p-1",
      );
    });
    await unmountAll();
    expect(mocks.liveCalls[0]!.closed).toBe(false);
    window.dispatchEvent(new Event("pagehide"));
    expect(mocks.liveCalls[0]!.closed).toBe(true);
    const histAfterPagehide = mocks.historyCalls.length;
    await mount(h(Probe, { sessionId: "sess-pagehide", status: "idle" }));
    expect(mocks.historyCalls).toHaveLength(histAfterPagehide + 1);
    await unmountAll();

    // 2. Sidebar archive and delete release BOTH UI snapshots and parked streams (even while active!).
    const makeSessionInfo = (id: string): SessionInfo =>
      ({
        sessionId: id,
        agentId: "a1",
        title: id,
        workspace: "/tmp/ws",
        archived: false,
        status: "idle",
        createdAt: "2026-12-20T00:00:00Z",
        lastActiveAt: "2026-12-20T00:00:00Z",
      }) as unknown as SessionInfo;

    const list = createSessionsStore();
    const actsAt = (activeSessionId: string | null): ActPlace => ({
      navigate: vi.fn(),
      user: null,
      projectId: "p1",
      setCurrentAgentId: vi.fn(),
      onNavigate: vi.fn(),
      store: list,
      activeSessionId,
    });

    // Park a running session and stash a UI snapshot, then archive it from the sidebar.
    const idxArch = mocks.historyCalls.length;
    const liveArchIdx = mocks.liveCalls.length;
    await mount(h(Probe, { sessionId: "sess-sidebar-archive", status: "running" }));
    await run(() => finishHistory(idxArch));
    await run(() => {
      mocks.liveCalls[liveArchIdx]!.handlers.onServerEvent(
        { type: "task_state", state: "running", queued: 0 } as Parameters<
          StreamHandlers["onServerEvent"]
        >[0],
        "sa-1",
      );
    });
    ensureSessionUiSnapshot("acct:proj", "sess-sidebar-archive")!.composer.text = "unsent";
    await unmountAll(); // parked with open live stream
    expect(mocks.liveCalls[liveArchIdx]!.closed).toBe(false);

    await run(() =>
      archiveConversation({ current: actsAt("other") }, makeSessionInfo("sess-sidebar-archive")),
    );
    expect(mocks.liveCalls[liveArchIdx]!.closed).toBe(true);
    expect(readSessionUiSnapshot("acct:proj", "sess-sidebar-archive")).toBeNull();
    const histAfterArch = mocks.historyCalls.length;
    const checkArch = await mount(h(Probe, { sessionId: "sess-sidebar-archive", status: "idle" }));
    expect(mocks.historyCalls).toHaveLength(histAfterArch + 1); // evicted -> refetched
    await checkArch.unmount();

    // Delete an ACTIVE session from the sidebar: its stream + UI snapshot clear and unmount must NOT re-park it!
    const idxDel = mocks.historyCalls.length;
    const liveDelIdx = mocks.liveCalls.length;
    const activeDel = await mount(h(Probe, { sessionId: "sess-sidebar-delete", status: "idle" }));
    await run(() => finishHistory(idxDel));
    ensureSessionUiSnapshot("acct:proj", "sess-sidebar-delete")!.composer.text = "draft to drop";
    await run(() =>
      deleteConversation(actsAt("sess-sidebar-delete"), makeSessionInfo("sess-sidebar-delete")),
    );
    expect(readSessionUiSnapshot("acct:proj", "sess-sidebar-delete")).toBeNull();
    // Now the deleted active session unmounts (after navigate): MUST NOT re-park!
    await activeDel.unmount();
    expect(mocks.liveCalls[liveDelIdx]!.closed).toBe(true);
    const histAfterDel = mocks.historyCalls.length;
    const checkDel = await mount(h(Probe, { sessionId: "sess-sidebar-delete", status: "idle" }));
    expect(mocks.historyCalls).toHaveLength(histAfterDel + 1);
    await checkDel.unmount();

    // 3. Remote/Settings user-channel events (session_deleted & session_archived) release parked streams and UI snapshots.
    const idxEv = mocks.historyCalls.length;
    const liveEvIdx = mocks.liveCalls.length;
    await mount(h(Probe, { sessionId: "sess-event-del", status: "running" }));
    await run(() => finishHistory(idxEv));
    await run(() => {
      mocks.liveCalls[liveEvIdx]!.handlers.onServerEvent(
        { type: "task_state", state: "running", queued: 0 } as Parameters<
          StreamHandlers["onServerEvent"]
        >[0],
        "ev-1",
      );
    });
    ensureSessionUiSnapshot("acct:proj", "sess-event-del")!.composer.text = "drop via event";
    await unmountAll();
    expect(mocks.liveCalls[liveEvIdx]!.closed).toBe(false);
    publishUserEvent({
      type: "session_deleted",
      sessionId: "sess-event-del",
      projectId: "p1",
    } as ServerEvent);
    expect(mocks.liveCalls[liveEvIdx]!.closed).toBe(true);
    expect(readSessionUiSnapshot("acct:proj", "sess-event-del")).toBeNull();

    // Remote machine_event-wrapped session_archived releases too.
    const idxMachArch = mocks.historyCalls.length;
    const liveMachIdx = mocks.liveCalls.length;
    await mount(h(Probe, { sessionId: "sess-mach-arch", status: "running" }));
    await run(() => finishHistory(idxMachArch));
    await run(() => {
      mocks.liveCalls[liveMachIdx]!.handlers.onServerEvent(
        { type: "task_state", state: "running", queued: 0 } as Parameters<
          StreamHandlers["onServerEvent"]
        >[0],
        "ma-1",
      );
    });
    ensureSessionUiSnapshot("acct:proj", "sess-mach-arch")!.composer.text = "drop remote";
    await unmountAll();
    expect(mocks.liveCalls[liveMachIdx]!.closed).toBe(false);
    publishUserEvent({
      type: "machine_event",
      machineId: "m1",
      event: {
        type: "session_archived",
        sessionId: "sess-mach-arch",
        projectId: "p1",
        archived: true,
      },
    } as ServerEvent);
    expect(mocks.liveCalls[liveMachIdx]!.closed).toBe(true);
    expect(readSessionUiSnapshot("acct:proj", "sess-mach-arch")).toBeNull();

    // 4. Closing a session page in PageArea releases its parked stream, and unmounting PageArea
    // closes all parked streams and prevents child unmount from re-parking.
    const page1: OpenPage = {
      id: "chat:sess-app-unmount",
      kind: "session",
      title: "s",
      path: "/chat/sess-app-unmount",
    };
    const page2: OpenPage = {
      id: "chat:sess-page-close",
      kind: "session",
      title: "s2",
      path: "/chat/sess-page-close",
    };
    const makeWs = (pages: OpenPage[], active: OpenPage) =>
      ({
        accountScope: "acct",
        scope: "proj",
        current: active,
        layout: {
          pages,
          visible: [active.id],
          focus: active.id,
          recent: pages.map((p) => p.id),
          minimized: [],
        },
        focus: vi.fn(),
        exitFullScreen: null,
      }) as unknown as NonNullable<React.ContextType<typeof PageWorkspaceContext>>;

    const idxClose = mocks.historyCalls.length;
    const liveCloseIdx = mocks.liveCalls.length;
    const appMount = await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/chat/sess-page-close"] },
        h(
          PageWorkspaceContext.Provider,
          { value: makeWs([page2], page2) },
          h(PageArea, {
            renderRoute: (loc) => {
              const p = typeof loc === "string" ? loc : loc.pathname;
              const sid = p.replace("/chat/", "");
              return h(Probe, { sessionId: sid, status: "running" });
            },
            layers: null,
          }),
        ),
      ),
    );
    await run(() => finishHistory(idxClose));
    await run(() => {
      mocks.liveCalls[liveCloseIdx]!.handlers.onServerEvent(
        { type: "task_state", state: "running", queued: 0 } as Parameters<
          StreamHandlers["onServerEvent"]
        >[0],
        "pc-1",
      );
    });
    // Close page2 by dropping it from layout.pages while switching to page1 -> page2's live stream closes!
    const idxApp = mocks.historyCalls.length;
    const liveAppIdx = mocks.liveCalls.length;
    await appMount.rerender(
      h(
        MemoryRouter,
        { initialEntries: ["/chat/sess-app-unmount"] },
        h(
          PageWorkspaceContext.Provider,
          { value: makeWs([page1], page1) },
          h(PageArea, {
            renderRoute: (loc) => {
              const p = typeof loc === "string" ? loc : loc.pathname;
              const sid = p.replace("/chat/", "");
              return h(Probe, { sessionId: sid, status: "running" });
            },
            layers: null,
          }),
        ),
      ),
    );
    expect(mocks.liveCalls[liveCloseIdx]!.closed).toBe(true);
    await run(() => finishHistory(idxApp));
    await run(() => {
      mocks.liveCalls[liveAppIdx]!.handlers.onServerEvent(
        { type: "task_state", state: "running", queued: 0 } as Parameters<
          StreamHandlers["onServerEvent"]
        >[0],
        "app-1",
      );
    });
    await appMount.unmount();
    expect(mocks.liveCalls[liveAppIdx]!.closed).toBe(true);
    const histAfterApp = mocks.historyCalls.length;
    await mount(h(Probe, { sessionId: "sess-app-unmount", status: "idle" }));
    expect(mocks.historyCalls).toHaveLength(histAfterApp + 1);
    expect(latest).not.toBeNull();
  });
});
