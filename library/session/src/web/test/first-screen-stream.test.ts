// @vitest-environment jsdom
/**
 * First-screen-first progressive transcript rendering (`MessageStream` / `initialScreenRange`).
 */
import { act, createElement as h, memo, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { toolCall } from "@prismshadow/amsp";
import {
  LocaleProvider,
  ThemeProvider,
  approvalKey,
  onSettingsRequest,
  type ChatItem,
  type TaskStats,
} from "@prismshadow/penguin-web/internal";
import {
  MessageItems,
  MessageStream,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { useMainChatActions } from "@prismshadow/penguin-library-session/web/chat/session/main-chat-actions";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const baseCtx: StreamRenderContext = {
  origin: [],
  pendingApprovals: new Map(),
  onApprove: async () => {},
  taskRunning: false,
};

function longParagraph(prefix: string, lines: number): string {
  return Array.from(
    { length: lines },
    (_, i) => `${prefix} line ${i + 1}: ` + "word ".repeat(14),
  ).join("\n\n");
}

const longItems: ChatItem[] = [
  { kind: "user_text", id: 1, text: "Turn 1 question" },
  { kind: "assistant_text", id: 2, text: longParagraph("Turn 1 answer", 32), streaming: false },
  { kind: "user_text", id: 3, text: "Turn 2 question" },
  { kind: "assistant_text", id: 4, text: longParagraph("Turn 2 answer", 14), streaming: false },
  { kind: "user_text", id: 5, text: "Turn 3 question" },
  {
    kind: "assistant_text",
    id: 6,
    text: longParagraph("Turn 3 final answer", 18),
    streaming: false,
  },
];

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * Deterministic scheduler controller covering every async primitive used by `MessageStream` and
 * `TranscriptRows` (`requestAnimationFrame` / `cancelAnimationFrame`, `scheduler.yield`,
 * and `setTimeout` / `clearTimeout`), preventing macrotask races under parallel CPU load.
 */
function installDeterministicSchedulers() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let nextRafId = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    rafQueue.delete(id);
  });
  const yieldQueue: Array<() => void> = [];
  vi.stubGlobal("scheduler", {
    yield: () =>
      new Promise<void>((resolve) => {
        yieldQueue.push(resolve);
      }),
  });
  return {
    rafQueue,
    yieldQueue,
    flushRaf: async () => {
      await act(async () => {
        const pending = [...rafQueue.values()];
        rafQueue.clear();
        for (const cb of pending) cb(performance.now());
      });
    },
    flushYield: async () => {
      await act(async () => {
        const pending = yieldQueue.splice(0);
        for (const resolve of pending) resolve();
      });
    },
  };
}

describe("MessageStream first-screen-first progressive fill", () => {
  it("keeps the rows on screen as they are while the fill ends and older history joins above", async () => {
    class StubRO {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", StubRO);
    const sched = installDeterministicSchedulers();
    document.documentElement.style.setProperty("--duration-spring-spatial-default", "315ms");
    const rose: string[] = [];
    const animate = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = function (this: HTMLElement) {
      if (this.dataset?.streamBlock) rose.push(this.dataset.streamBlock);
      return { finished: Promise.resolve(), cancel() {} } as unknown as Animation;
    } as typeof HTMLElement.prototype.animate;
    const stream = (items: ChatItem[], version: number) =>
      h(
        MemoryRouter,
        { initialEntries: ["/"] },
        h(LocaleProvider, null, h(MessageStream, { items, version, ctx: baseCtx })),
      );
    const rowEl = (key: string) => document.querySelector(`[data-stream-block="${key}"]`);
    try {
      const view = await mount(stream(longItems, 1));
      const shown = ["anchor-5", "turn-6"].map(rowEl);
      expect(shown).not.toContain(null);

      for (let step = 0; step < 8 && rowEl("anchor-1") === null; step += 1) {
        await sched.flushRaf();
        await sched.flushYield();
      }
      expect(rowEl("anchor-1")).not.toBeNull();
      expect(rowEl("turn-6")).toBe(shown[1]);

      const older: ChatItem[] = Array.from({ length: 24 }, (_, i) =>
        i % 2 === 0
          ? { kind: "user_text" as const, id: 100 + i, text: `Older question ${i}` }
          : {
              kind: "assistant_text" as const,
              id: 100 + i,
              text: `Older answer ${i}`,
              streaming: false,
            },
      );
      await view.rerender(stream([...older, ...longItems], 2));
      for (let step = 0; step < 4; step += 1) {
        await sched.flushRaf();
        await sched.flushYield();
      }
      // `toBe`: the same element, not one that looks like it.
      expect(rowEl("anchor-5")).toBe(shown[0]);
      expect(rowEl("turn-6")).toBe(shown[1]);
      expect(rose).toEqual([]);
    } finally {
      HTMLElement.prototype.animate = animate;
      document.documentElement.style.removeProperty("--duration-spring-spatial-default");
    }
  });

  it("mounts only the trailing viewport synchronously on Frame 1, then fills off-screen turns in slices", async () => {
    class StubRO {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", StubRO);
    const sched = installDeterministicSchedulers();

    await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/"] },
        h(LocaleProvider, null, h(MessageStream, { items: longItems, version: 1, ctx: baseCtx })),
      ),
    );

    // Frame 1 (before any rAF runs): Turn 3 (last screen) is in the DOM, Turn 1 is NOT yet
    // mounted, and a top spacer holds the off-screen height.
    expect(document.querySelector('[data-stream-block="turn-6"]')).not.toBeNull();
    expect(document.querySelector('[data-stream-block="anchor-5"]')).not.toBeNull();
    expect(document.querySelector('[data-stream-block="turn-2"]')).toBeNull();
    expect(document.querySelector('[data-stream-spacer="top"]')).not.toBeNull();

    // Deterministically step rAF + scheduler.yield slices until all blocks fill in.
    for (
      let step = 0;
      step < 8 && document.querySelector('[data-stream-block="turn-2"]') === null;
      step += 1
    ) {
      await sched.flushRaf();
      await sched.flushYield();
    }

    expect(document.querySelector('[data-stream-block="turn-2"]')).not.toBeNull();
    expect(document.querySelector('[data-stream-block="anchor-1"]')).not.toBeNull();
    expect(document.querySelector('[data-stream-spacer="top"]')).toBeNull();
  });
});

describe("S4: useMainChatActions ctx updates when models load for an unpriced active model", () => {
  it("recomputes memoized turn costs when models arrives even if activeModelRef has no price", async () => {
    const turnStats: TaskStats = {
      tokensByBucket: { cacheRead: 0, cacheWrite: 1_000_000, output: 0 },
      elapsedDeltaMs: 100,
    } as unknown as TaskStats;
    const pricedTurnModel = { provider: "acme", modelId: "priced-m" };
    const unpricedActiveModel = { provider: "acme", modelId: "unpriced-m" };

    let memoRenders = 0;
    let lastCost: number | null = null;
    const CostProbe = memo(function CostProbe({ ctx }: { ctx: StreamRenderContext }) {
      memoRenders += 1;
      lastCost = ctx.taskCost?.(turnStats, pricedTurnModel) ?? null;
      return h("span", { "data-cost": String(lastCost) });
    });

    const stableFns = {
      navigate: vi.fn(),
      addSession: vi.fn(),
      openWorkspaceFile: vi.fn(),
      setMemoryRequest: vi.fn(),
      setSubagentFocus: vi.fn(),
      setSubagentTaskScope: vi.fn(),
      files: { known: vi.fn(), ask: vi.fn() },
      onStop: vi.fn(),
      onRetry: vi.fn(),
      onApprove: vi.fn(),
      onSendToBackground: vi.fn(),
      composerRef: { current: null },
      stream: {
        pendingApprovals: new Map(),
        bodies: { load: vi.fn() },
        taskState: "idle",
        model: { items: [] },
        subagents: [],
      },
      selected: { sessionId: "s1", workspace: "/tmp/ws", provider: "acme", modelId: "unpriced-m" },
    };

    function Harness({ models }: { models: { models: unknown[] } | null }) {
      const actions = useMainChatActions({
        ...stableFns,
        user: null,
        projectId: "p1",
        models,
        activeModelRef: unpricedActiveModel,
        deletedMemoryKeys: undefined,
        a2uiActions: undefined,
      } as unknown as Parameters<typeof useMainChatActions>[0]);
      return h(CostProbe, { ctx: actions.ctx });
    }

    const view = await mount(h(Harness, { models: null }));
    expect(memoRenders).toBe(1);
    expect(lastCost).toBeNull();

    // Models arrive: active model is STILL unpriced (modelPricing stays undefined),
    // but the historical turn's model IS priced -> ctx MUST update so CostProbe re-renders!
    await view.rerender(
      h(Harness, {
        models: {
          models: [
            { provider: "acme", modelId: "unpriced-m" },
            {
              provider: "acme",
              modelId: "priced-m",
              pricing: { cacheRead: 1.0, cacheWrite: 3.0, output: 15.0 },
            },
          ],
        },
      }),
    );

    expect(memoRenders).toBe(2);
    expect(lastCost).toBe(3);
  });
});

describe("the help beside a failed request", () => {
  it("leads from a network failure to the proxy's own row in Settings", async () => {
    const asked: string[] = [];
    const stop = onSettingsRequest((path) => asked.push(path));
    let fix: StreamRenderContext["onFixRequest"];
    function Page() {
      const { ctx } = useMainChatActions({
        openWorkspaceFile: vi.fn(),
        files: { known: vi.fn(), ask: vi.fn() },
        composerRef: { current: null },
        selected: { sessionId: "s1", workspace: "/tmp/ws", provider: "acme", modelId: "m" },
        stream: {
          pendingApprovals: new Map(),
          bodies: { load: vi.fn() },
          taskState: "idle",
          model: { items: [] },
          subagents: [],
        },
        user: null,
        projectId: "p1",
        models: null,
        activeModelRef: null,
      } as unknown as Parameters<typeof useMainChatActions>[0]);
      fix = ctx.onFixRequest;
      return null;
    }
    await mount(h(Page));
    fix?.("network", null);
    stop();
    expect(asked).toEqual(["/settings/server#proxy"]);
  });
});

describe("useMainChatActions and the table of approvals", () => {
  it("takes a request off a step that had ended before the request was closed", async () => {
    const pendingApprovals = new Map();
    const step: Extract<ChatItem, { kind: "tool_call" }> = {
      kind: "tool_call",
      id: 1,
      toolCallId: "call-1",
      name: "exec_command",
      argumentsText: '{"cmd":"ls"}',
      callStreaming: false,
      callComplete: true,
      output: "",
      outputStreaming: false,
      outputComplete: false,
    };
    const items: ChatItem[] = [
      step,
      { kind: "user_text", id: 2, text: "and one more thing" },
      { ...step, id: 3, toolCallId: "call-2", output: "done", outputComplete: true },
    ];
    const kept = {
      openWorkspaceFile: vi.fn(),
      files: { known: vi.fn(), ask: vi.fn() },
      composerRef: { current: null },
      selected: { sessionId: "s1", workspace: "/tmp/ws", provider: "acme", modelId: "m" },
    };
    const stream = {
      pendingApprovals,
      bodies: { load: vi.fn() },
      taskState: "running",
      model: { items },
      subagents: [],
    };
    let version = 0;
    let draw = () => {};
    // The page draws itself: what stands around it does not.
    function Page() {
      const [approvalsVersion, set] = useState(version);
      draw = () => set(version);
      const { ctx } = useMainChatActions({
        ...kept,
        stream: { ...stream, approvalsVersion },
        user: null,
        projectId: "p1",
        models: null,
        activeModelRef: null,
      } as unknown as Parameters<typeof useMainChatActions>[0]);
      return h(MessageItems, { items, ctx });
    }
    const allow = () => document.querySelector("[data-decision=allow]");

    await mount(h(MemoryRouter, null, h(LocaleProvider, null, h(ThemeProvider, null, h(Page)))));
    expect(allow()).toBeNull();
    pendingApprovals.set(approvalKey([], "call-1"), {
      toolCall: toolCall({ name: "exec_command", arguments: '{"cmd":"ls"}', toolCallId: "call-1" }),
    });
    version = 1;
    await act(async () => draw());
    expect(allow()).not.toBeNull();
    // The run is stopped: the step ends, and the request is closed a moment later.
    Object.assign(step, { outputComplete: true, outputStatus: "aborted" });
    version = 2;
    await act(async () => draw());
    // What the step still does by itself after its end is over by then.
    await act(() => new Promise<void>((done) => setTimeout(done, 1500)));
    expect(allow()).not.toBeNull();
    pendingApprovals.clear();
    version = 3;
    await act(async () => draw());
    await vi.waitFor(() => expect(allow()).toBeNull());
  });
});
