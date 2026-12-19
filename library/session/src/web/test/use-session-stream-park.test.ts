// @vitest-environment jsdom
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  GoalServerEvent,
  PendingFollowUpInfo,
  PendingSteeringInfo,
  SessionStatus,
  SubagentRuntimeInfo,
} from "@prismshadow/penguin-server/api";
import type {
  HistoryStreamHandlers,
  HistoryStreamQuery,
  StreamHandlers,
  StreamOptions,
} from "@prismshadow/penguin-web/internal";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

interface LiveCall {
  sessionId: string;
  handlers: StreamHandlers;
  options?: Pick<StreamOptions, "lastEventId">;
  closed: boolean;
}

const mocks = vi.hoisted(() => ({
  liveCalls: [] as LiveCall[],
  historyCalls: [] as Array<{ sessionId: string; query: HistoryStreamQuery; handlers: HistoryStreamHandlers }>,
  disposedCount: 0,
  goalResponse: { goal: null as unknown },
}));

vi.mock("@prismshadow/penguin-web/internal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prismshadow/penguin-web/internal")>();
  return {
    ...actual,
    createStreamController: (deps: Parameters<typeof actual.createStreamController>[0]) => {
      const ctrl = actual.createStreamController(deps);
      const origDispose = ctrl.dispose;
      return {
        ...ctrl,
        dispose: () => {
          mocks.disposedCount += 1;
          origDispose();
        },
      };
    },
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
    getGoal: async () => mocks.goalResponse as Awaited<ReturnType<typeof actual.getGoal>>,
    probeSession: async () => undefined,
  };
});

import {
  useSessionStream,
  type SessionStreamState,
} from "@prismshadow/penguin-library-session/web/chat/use-session-stream";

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
  mocks.liveCalls.length = 0;
  mocks.historyCalls.length = 0;
  mocks.disposedCount = 0;
  mocks.goalResponse = { goal: null };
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
      { sessionId: "child-1", name: "worker", status: "running", origin: ["child-1"] } as unknown as SubagentRuntimeInfo,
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
    expect(mocks.disposedCount).toBe(0);

    // Mount a BRAND NEW hook instance for the same session: reuses parked controller, passes
    // lastEventId "1-43" so the server replays missed events, and restores all 5 state fields.
    await unmountAll();
    expect(mocks.disposedCount).toBe(0);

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
});
