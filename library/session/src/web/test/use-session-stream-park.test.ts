// @vitest-environment jsdom
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assistantText } from "@prismshadow/amsp";
import type {
  PendingSteeringInfo,
  ServerEvent,
  SessionInfo,
  SessionStatus,
} from "@prismshadow/penguin-server/api";
import {
  PageWorkspaceContext,
  publishUserEvent,
  type HistoryStreamHandlers,
  type HistoryStreamQuery,
  type OpenPage,
  type StreamHandlers,
  type StreamOptions,
  createSessionsStore,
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

import { useSessionStream, type SessionStreamState } from "../chat/use-session-stream";
import { getParkedControllerStatsForTest } from "../chat/kept-conversations";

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
