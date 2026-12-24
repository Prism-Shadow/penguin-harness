// @vitest-environment jsdom
/**
 * First-screen-first progressive transcript rendering (`MessageStream` / `initialScreenRange`).
 *
 * - On switch/open of a multi-turn conversation, Render 1 synchronously commits ONLY the
 *   trailing screen (or the blocks around a restored scroll anchor) with a top spacer sized
 *   from cached/estimated heights — skipping off-screen turns on Frame 1.
 * - Off-screen turns fill in idle-time slices (`rAF` + `scheduler.yield()`/`setTimeout(0)` +
 *   `startTransition`) until the full transcript is mounted and spacers disappear.
 * - An outline jump (`penguin:outline-jump`) flushes all remaining blocks immediately.
 * - Given rows on screen, when the rest is filled in, or older history joins above and carries the
 *   transcript past the length from which only a window of it is mounted, those rows stay the
 *   elements they were and none of them plays the entrance of a new message.
 * - A request in the page's one table of approvals shows on its step. A stopped run ends the step
 *   first and takes the request out of the table after it: then it goes from the step too, also
 *   where later steps follow.
 */
import { act, createElement as h, memo, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { toolCall } from "@prismshadow/amsp";
import {
  LocaleProvider,
  S,
  ThemeProvider,
  approvalKey,
  type ChatItem,
  type TaskStats,
} from "@prismshadow/penguin-web/internal";
import {
  MessageItems,
  MessageStream,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import {
  carryRange,
  rangeIn,
  initialScreenRange,
} from "@prismshadow/penguin-library-session/web/chat/transcript-rows";
import { ConversationOutline } from "@prismshadow/penguin-library-session/web/chat/conversation-outline";
import { LiveSize } from "@prismshadow/penguin-ui";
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

describe("initialScreenRange", () => {
  it("picks the minimal trailing blocks covering one viewport when following", () => {
    const blocks = [
      { key: "anchor-1", estHeight: 80 },
      { key: "turn-2", estHeight: 2000 },
      { key: "anchor-3", estHeight: 80 },
      { key: "turn-4", estHeight: 450 },
      { key: "anchor-5", estHeight: 80 },
      { key: "turn-6", estHeight: 900 },
    ];
    expect(initialScreenRange(blocks, null, null, 800)).toEqual({ start: 4, end: 6 });

    // Cached heights override content estimates.
    const cached = new Map<string, number>([
      ["anchor-5", 60],
      ["turn-6", 200],
      ["turn-4", 600],
    ]);
    expect(initialScreenRange(blocks, cached, null, 800)).toEqual({ start: 3, end: 6 });
  });

  it("centers the initial slice around a restored scrolled-up anchor", () => {
    const blocks = [
      { key: "anchor-1", estHeight: 80 },
      { key: "turn-2", estHeight: 900 },
      { key: "anchor-3", estHeight: 80 },
      { key: "turn-4", estHeight: 900 },
      { key: "anchor-5", estHeight: 80 },
      { key: "turn-6", estHeight: 900 },
    ];
    expect(initialScreenRange(blocks, null, "turn-2", 800)).toEqual({ start: 0, end: 3 });
  });
});

describe("carryRange", () => {
  const list = (...keys: string[]) => keys.map((key) => ({ key }));

  it("moves the mounted rows down by as many as joined above them", () => {
    const held = rangeIn(list("a", "b", "c", "d"), { start: 1, end: 3 });
    const now = list("x", "y", "a", "b", "c", "d");
    expect(carryRange(held, now, false)).toEqual(rangeIn(now, { start: 3, end: 5 }));
  });

  it("keeps the same rows where others came in above them or among them", () => {
    const held = rangeIn(list("a", "b", "c", "d", "e"), { start: 2, end: 4 });
    const above = carryRange(held, list("a", "new", "b", "c", "d", "e"), false);
    expect(above).toMatchObject({ start: 3, end: 5 });
    const among = carryRange(held, list("a", "b", "c", "new", "d", "e"), false);
    expect(among).toMatchObject({ start: 2, end: 5 });
  });

  it("keeps a range that reached the end at the end", () => {
    const held = rangeIn(list("a", "b", "c", "d"), { start: 2, end: 4 });
    expect(carryRange(held, list("x", "a", "b", "c", "d", "new"), false)).toMatchObject({
      start: 3,
      end: 6,
    });
  });

  it("keeps a short transcript whole, and one read afresh opens anew at its end", () => {
    const whole = rangeIn(list("a", "b"), { start: 0, end: 2 });
    expect(carryRange(whole, list("x", "a", "b"), true)).toMatchObject({ start: 0, end: 3 });
    const tail = rangeIn(list("a", "b"), { start: 1, end: 2 });
    expect(carryRange(tail, list("p", "q", "r"), false)).toBeNull();
  });
});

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

  it("flushes off-screen turns immediately on penguin:outline-jump", async () => {
    class StubRO {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", StubRO);
    installDeterministicSchedulers();

    await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/"] },
        h(LocaleProvider, null, h(MessageStream, { items: longItems, version: 1, ctx: baseCtx })),
      ),
    );

    expect(document.querySelector('[data-stream-block="turn-2"]')).toBeNull();
    const scroller = document.querySelector<HTMLElement>("[data-find-region='conversation']")!;
    await act(async () => {
      scroller.dispatchEvent(new CustomEvent("penguin:outline-jump", { detail: { id: 1 } }));
    });
    expect(document.querySelector('[data-stream-block="turn-2"]')).not.toBeNull();
    expect(document.querySelector('[data-stream-spacer="top"]')).toBeNull();
  });

  it("S5 & N3: rise-in animation still fires for new live messages during fill and after fill is interrupted", async () => {
    const roCallbacks: ResizeObserverCallback[] = [];
    class StubRO {
      constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", StubRO);
    const sched = installDeterministicSchedulers();

    document.documentElement.style.setProperty("--duration-spring-spatial-default", "315ms");
    const animatedBlocks: string[] = [];
    const origAnimate = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = vi.fn(function (this: HTMLElement) {
      const key = this.dataset?.streamBlock ?? "";
      if (key) animatedBlocks.push(key);
      return {
        finished: Promise.resolve(),
        cancel() {},
      } as unknown as Animation;
    }) as unknown as typeof HTMLElement.prototype.animate;

    try {
      const view = await mount(
        h(
          MemoryRouter,
          { initialEntries: ["/"] },
          h(LocaleProvider, null, h(MessageStream, { items: longItems, version: 1, ctx: baseCtx })),
        ),
      );
      // Mark stream painted (1 rAF): TranscriptRows is now deterministically paused
      // inside `await yieldToMain()` (queued in `sched.yieldQueue`), so no fill slice can run yet.
      await sched.flushRaf();
      expect(sched.yieldQueue).toHaveLength(1);
      expect(document.querySelector('[data-stream-block="turn-2"]')).toBeNull();
      expect(animatedBlocks).toEqual([]);

      // N3: a genuinely new live message arriving mid-fill still rises in!
      const withMidFillLive: ChatItem[] = [
        ...longItems,
        { kind: "user_text", id: 450, text: "Mid-fill live prompt" },
      ];
      await view.rerender(
        h(
          MemoryRouter,
          { initialEntries: ["/"] },
          h(
            LocaleProvider,
            null,
            h(MessageStream, { items: withMidFillLive, version: 2, ctx: baseCtx }),
          ),
        ),
      );
      expect(animatedBlocks).toContain("anchor-450");
      animatedBlocks.length = 0;

      // S5: interrupt the fill by crossing VIRTUALIZE_MIN_BLOCKS (> 20 blocks).
      const manyMore: ChatItem[] = [
        ...withMidFillLive,
        ...Array.from({ length: 18 }, (_, i) =>
          i % 2 === 0
            ? { kind: "user_text" as const, id: 100 + i, text: `Extra Q ${i}` }
            : {
                kind: "assistant_text" as const,
                id: 100 + i,
                text: `Extra A ${i}`,
                streaming: false,
              },
        ),
      ];
      await view.rerender(
        h(
          MemoryRouter,
          { initialEntries: ["/"] },
          h(LocaleProvider, null, h(MessageStream, { items: manyMore, version: 3, ctx: baseCtx })),
        ),
      );
      // Resolving the interrupted fill loop's stale yield callback must be a clean no-op.
      await sched.flushYield();
      animatedBlocks.length = 0;

      // Append a brand new live message AFTER the interrupted fill and let ResizeObserver/rAF
      // advance the trailing window: riseIn MUST animate it!
      const withLive: ChatItem[] = [
        ...manyMore,
        { kind: "user_text", id: 500, text: "Brand new live prompt" },
      ];
      await view.rerender(
        h(
          MemoryRouter,
          { initialEntries: ["/"] },
          h(LocaleProvider, null, h(MessageStream, { items: withLive, version: 4, ctx: baseCtx })),
        ),
      );
      await act(async () => {
        for (const cb of roCallbacks) cb([], {} as ResizeObserver);
      });
      await sched.flushRaf();
      expect(animatedBlocks).toContain("anchor-500");
    } finally {
      HTMLElement.prototype.animate = origAnimate;
      document.documentElement.style.removeProperty("--duration-spring-spatial-default");
    }
  });
});

describe("B2: ConversationOutline keyboard focus stability", () => {
  it("keeps focus on the exact same tick button DOM node across HoverCard open and close", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // The rail is for a pointer that can hover.
    vi.stubGlobal("matchMedia", (media: string) => ({
      media,
      matches: media.includes("hover: hover"),
      addEventListener() {},
      removeEventListener() {},
    }));
    const entries = [
      { anchorId: 1, question: "First question", answer: "First answer" },
      { anchorId: 3, question: "Second question", answer: "Second answer" },
      { anchorId: 5, question: "Third question", answer: "Third answer" },
      { anchorId: 7, question: "Fourth question", answer: "Fourth answer" },
      { anchorId: 9, question: "Fifth question", answer: "Fifth answer" },
      { anchorId: 11, question: "Sixth question", answer: "Sixth answer" },
    ];
    const fit = { gutter: new LiveSize(200), height: new LiveSize(600) };
    function Harness() {
      const scrollRef = useRef<HTMLDivElement>(null);
      return h(
        LocaleProvider,
        null,
        h(
          "div",
          null,
          h("div", { ref: scrollRef }),
          h(ConversationOutline, {
            entries,
            version: 1,
            scrollRef,
            running: false,
            fit,
          }),
        ),
      );
    }

    await mount(h(Harness));
    const tick = document.querySelector<HTMLButtonElement>('[data-outline-tick="3"]')!;
    expect(tick).not.toBeNull();
    // At rest, no HoverCardContent popup is mounted.
    expect(document.querySelector("[data-outline-card]")).toBeNull();

    // Focus the tick: focus MUST stay on the exact same button element (never unmount/remount).
    await act(async () => {
      tick.focus();
    });
    expect(document.activeElement).toBe(tick);
    expect(document.querySelector('[data-outline-tick="3"]')).toBe(tick);

    // Advance past CARD_DELAY_MS (150ms) so HoverCardContent mounts on focus deterministically.
    await act(async () => {
      vi.advanceTimersByTime(220);
    });
    expect(document.querySelector("[data-outline-card]")).not.toBeNull();
    expect(document.activeElement).toBe(tick);
    expect(document.querySelector('[data-outline-tick="3"]')).toBe(tick);

    // Close HoverCard via Escape while keeping focus on the same tick button.
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      vi.advanceTimersByTime(50);
    });
    expect(document.querySelector("[data-outline-card]")).toBeNull();
    expect(document.activeElement).toBe(tick);
    expect(document.querySelector('[data-outline-tick="3"]')).toBe(tick);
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
    const allow = () => document.querySelector(`button[aria-label="${S.chat.approve}"]`);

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
