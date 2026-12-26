// @vitest-environment jsdom
/**
 * Lossless per-session UI state persistence across unmount + remount.
 *
 * PageArea evicts inactive session `<Activity>` subtrees past the mount cap to keep heap and
 * DOM bounded. Every piece of session UI state must rebuild identically when reopened:
 * 1. Store lifecycle (LRU eviction, scope isolation, healed-id move, deletion disposal).
 * 2. Scroll position anchored to a message block (survives preceding-block height changes and
 *    `<Activity mode="hidden">` 0-height collapse) + follow state (bottom follow vs paused).
 * 3. Expanded / collapsed blocks (SessionWorkGroup header & step disclosures, CompactionBanner,
 *    McpConnectBanner, HarnessInjectedBanner, BackgroundDoneBanner, MessageFilesCard,
 *    MemoryChangesCard).
 * 4. Composer draft (live text, staged references, AttachmentTray images/files without premature
 *    disposal, goal toggle + budget, caret selection, and clean clearing on send, which takes
 *    only what the message carried: what was written while it was on its way stays).
 * 5. Open panel commands (`fileOpenRequest`, `memoryRequest`, `subagentFocus`, `subagentTaskScope`).
 */
import { act, createElement as h, createRef, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existingFiles } from "./existing-files";
import { MemoryRouter } from "react-router";
import {
  AttachmentTray,
  AuthProvider,
  FindRevealContext,
  LocaleProvider,
  S,
  ThemeProvider,
  type ChatItem,
  type ToolCallItem,
} from "@prismshadow/penguin-web/internal";
import {
  SessionUiStateProvider,
  clearComposerUiSnapshot,
  deleteSessionUiSnapshot,
  deleteSessionUiSnapshotEverywhere,
  ensureSessionUiSnapshot,
  moveSessionUiSnapshot,
  readGroupDisclosure,
  readRowDisclosure,
  readSessionUiSnapshot,
  resetAllSessionUiSnapshots,
  writeGroupDisclosure,
  writeRowDisclosure,
} from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import {
  MessageStream,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { SessionWorkGroup } from "@prismshadow/penguin-library-session/web/chat/work-group";
import { CompactionBanner } from "@prismshadow/penguin-library-session/web/chat/compaction-banner";
import { McpConnectBanner } from "@prismshadow/penguin-library-session/web/chat/mcp-connect-banner";
import { HarnessInjectedBanner } from "@prismshadow/penguin-library-session/web/chat/harness-banner";
import { BackgroundDoneBanner } from "@prismshadow/penguin-library-session/web/chat/background-done-banner";
import { MessageFilesCard } from "@prismshadow/penguin-library-session/web/chat/message-files-card";
import { MemoryChangesCard } from "@prismshadow/penguin-library-session/web/chat/memory-changes-card";
import {
  ChatInput,
  type ComposerControl,
} from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { click, mount, type, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const SCOPE = "acct-1:proj-1";

const baseCtx: StreamRenderContext = {
  origin: [],
  pendingApprovals: new Map(),
  onApprove: async () => {},
  taskRunning: false,
};

function setupGlobals(): void {
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
}

beforeEach(() => {
  resetAllSessionUiSnapshots();
  setupGlobals();
});

afterEach(async () => {
  await unmountAll();
  resetAllSessionUiSnapshots();
  vi.unstubAllGlobals();
});

describe("session-ui-state store lifecycle", () => {
  it("isolates scopes, moves snapshots on healed session id, and disposes trays on delete/evict", () => {
    const trayA = new AttachmentTray();
    const disposeA = vi.spyOn(trayA, "dispose");
    const snapA = ensureSessionUiSnapshot(SCOPE, "s-a")!;
    snapA.composer = { text: "hello", tray: trayA };
    snapA.panels = {
      fileOpenRequest: { path: "README.md" },
      memoryRequest: { target: null },
      subagentFocus: { sessionId: "child-1", origin: ["child-1"] },
      subagentTaskScope: { anchorSessionId: "child-1" },
    };

    // Moving to a healed session id carries all state without disposing the tray.
    moveSessionUiSnapshot(SCOPE, "s-a", "s-a-healed");
    expect(readSessionUiSnapshot(SCOPE, "s-a")).toBeNull();
    const moved = readSessionUiSnapshot(SCOPE, "s-a-healed")!;
    expect(moved.composer.text).toBe("hello");
    expect(moved.composer.tray).toBe(trayA);
    expect(moved.panels.fileOpenRequest).toEqual({ path: "README.md" });
    expect(disposeA).not.toHaveBeenCalled();

    // Another scope cannot see it.
    expect(readSessionUiSnapshot("acct-2:proj-1", "s-a-healed")).toBeNull();

    // Clearing composer removes composer draft without touching panels.
    clearComposerUiSnapshot(SCOPE, "s-a-healed");
    expect(readSessionUiSnapshot(SCOPE, "s-a-healed")!.composer).toEqual({});
    expect(readSessionUiSnapshot(SCOPE, "s-a-healed")!.panels.fileOpenRequest).toEqual({
      path: "README.md",
    });

    // Deleting disposes any stashed tray.
    const trayB = new AttachmentTray();
    const disposeB = vi.spyOn(trayB, "dispose");
    ensureSessionUiSnapshot(SCOPE, "s-b")!.composer.tray = trayB;
    deleteSessionUiSnapshot(SCOPE, "s-b");
    expect(disposeB).toHaveBeenCalledTimes(1);
    expect(readSessionUiSnapshot(SCOPE, "s-b")).toBeNull();

    // deleteSessionUiSnapshotEverywhere removes across all scopes.
    const trayC = new AttachmentTray();
    const disposeC = vi.spyOn(trayC, "dispose");
    ensureSessionUiSnapshot("acct-2:proj-1", "s-c")!.composer.tray = trayC;
    deleteSessionUiSnapshotEverywhere("s-c");
    expect(disposeC).toHaveBeenCalledTimes(1);
    expect(readSessionUiSnapshot("acct-2:proj-1", "s-c")).toBeNull();

    // Evicting the oldest scope (cap = 2) disposes its trays.
    const trayOld = new AttachmentTray();
    const disposeOld = vi.spyOn(trayOld, "dispose");
    ensureSessionUiSnapshot("scope-1", "s-1")!.composer.tray = trayOld;
    ensureSessionUiSnapshot("scope-2", "s-2");
    ensureSessionUiSnapshot("scope-3", "s-3");
    expect(disposeOld).toHaveBeenCalledTimes(1);
    expect(readSessionUiSnapshot("scope-1", "s-1")).toBeNull();
  });

  it("reads/writes group and row disclosure entries cleanly and no-ops without context", () => {
    const ctx = { scopeKey: SCOPE, sessionId: "s-disc" };
    writeGroupDisclosure(ctx, "wg-1", {
      mode: "compact",
      open: true,
      disclosures: new Map([["step-1", true]]),
    });
    expect(readGroupDisclosure(ctx, "wg-1", "compact")).toEqual({
      mode: "compact",
      open: true,
      disclosures: new Map([["step-1", true]]),
    });
    // Mode mismatch returns null rather than applying stale mode overrides.
    expect(readGroupDisclosure(ctx, "wg-1", "expanded")).toBeNull();

    writeRowDisclosure(ctx, "row-1", true);
    expect(readRowDisclosure(ctx, "row-1")).toBe(true);

    // Null context is a safe no-op.
    writeRowDisclosure(null, "row-2", true);
    expect(readRowDisclosure(null, "row-2")).toBeUndefined();
  });
});

describe("MessageStream message-anchored scroll & follow persistence", () => {
  const items: ChatItem[] = [
    { kind: "user_text", id: 1, text: "First prompt" },
    { kind: "assistant_text", id: 2, text: "First answer", streaming: false },
    { kind: "user_text", id: 3, text: "Second prompt" },
    { kind: "assistant_text", id: 4, text: "Second answer", streaming: false },
    { kind: "user_text", id: 5, text: "Third prompt" },
    { kind: "assistant_text", id: 6, text: "Third answer", streaming: false },
  ];

  function mockLayout(
    scroller: HTMLElement,
    blockHeights: Record<string, number>,
    clientHeight = 400,
  ): void {
    const blocks = [...scroller.querySelectorAll<HTMLElement>("[data-stream-block]")];
    const offsets = new Map<HTMLElement, { top: number; height: number }>();
    let y = 0;
    for (const block of blocks) {
      const key = block.dataset.streamBlock!;
      const height = blockHeights[key] ?? 200;
      offsets.set(block, { top: y, height });
      y += height;
    }
    const totalHeight = y;
    Object.defineProperty(scroller, "clientHeight", { value: clientHeight, configurable: true });
    Object.defineProperty(scroller, "scrollHeight", { value: totalHeight, configurable: true });
    scroller.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: clientHeight,
        left: 0,
        right: 800,
        width: 800,
        height: clientHeight,
        x: 0,
        y: 0,
        toJSON() {},
      }) as DOMRect;
    for (const [block, geo] of offsets) {
      block.getBoundingClientRect = () => {
        const top = geo.top - scroller.scrollTop;
        return {
          top,
          bottom: top + geo.height,
          left: 0,
          right: 800,
          width: 800,
          height: geo.height,
          x: 0,
          y: top,
          toJSON() {},
        } as DOMRect;
      };
    }
  }

  function renderStream(sessionId: string) {
    return h(
      MemoryRouter,
      { initialEntries: ["/"] },
      h(
        LocaleProvider,
        null,
        h(
          SessionUiStateProvider,
          { scopeKey: SCOPE, sessionId },
          h(MessageStream, { items, version: 1, ctx: baseCtx }),
        ),
      ),
    );
  }

  it("restores scroll anchored to the message block, to the fraction, even when earlier blocks change height", async () => {
    vi.stubGlobal("ResizeObserver", undefined);
    // Use synchronous rAF for deterministic anchor persistence in jsdom.
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(performance.now());
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    const initialHeights: Record<string, number> = {
      "anchor-1": 100,
      "turn-2": 300.4,
      "anchor-3": 100,
      "turn-4": 400,
      "anchor-5": 100,
      "turn-6": 400,
    };
    const first = await mount(renderStream("s-scroll"));
    const scroller1 = document.querySelector<HTMLElement>("[data-find-region='conversation']")!;
    mockLayout(scroller1, initialHeights, 400);

    // User wheels up and scrolls so turn-4 (starts at y=500.4) sits at -39.6px from viewport top (scrollTop = 540).
    await act(async () => {
      scroller1.dispatchEvent(new WheelEvent("wheel", { deltaY: -60, bubbles: true }));
      scroller1.scrollTop = 540;
      scroller1.dispatchEvent(new Event("scroll"));
    });

    const saved = readSessionUiSnapshot(SCOPE, "s-scroll")!.scroll!;
    expect(saved.following).toBe(false);
    expect(saved.anchorBlockKey).toBe("turn-4");
    expect(saved.anchorOffsetPx).toBeCloseTo(-39.6);

    // Simulate <Activity mode="hidden"> collapsing scrollHeight to 0 right before unmount:
    // the saved message anchor must NOT be overwritten with a zeroed measurement.
    Object.defineProperty(scroller1, "scrollHeight", { value: 0, configurable: true });
    await first.unmount();
    expect(readSessionUiSnapshot(SCOPE, "s-scroll")!.scroll).toEqual(saved);

    // Remount after eviction with turn-2 grown by +250px (550.4 instead of 300.4).
    // Now turn-4 starts at y = 100 + 550.4 + 100 = 750.4.
    // Restoring to turn-4 at -39.6px MUST land at scrollTop = 790 (not the raw old 540px!).
    const grownHeights: Record<string, number> = {
      ...initialHeights,
      "turn-2": 550.4,
    };
    const roCallbacks: ResizeObserverCallback[] = [];
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);

    await mount(renderStream("s-scroll"));
    const scroller2 = document.querySelector<HTMLElement>("[data-find-region='conversation']")!;
    mockLayout(scroller2, grownHeights, 400);
    await act(async () => {
      for (const cb of roCallbacks) cb([], {} as ResizeObserver);
    });

    expect(scroller2.scrollTop).toBeCloseTo(790);
    // Jump-to-latest button is shown because follow stayed paused.
    expect(document.querySelector(`button[aria-label="${S.chat.jumpToLatest}"]`)).not.toBeNull();
  });

  it("keeps follow=true at the bottom across unmount and remount", async () => {
    const roCallbacks: ResizeObserverCallback[] = [];
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(performance.now());
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    const heights: Record<string, number> = {
      "anchor-1": 200,
      "turn-2": 300,
      "anchor-3": 200,
      "turn-4": 300,
      "anchor-5": 200,
      "turn-6": 300,
    };
    const first = await mount(renderStream("s-follow"));
    const scroller1 = document.querySelector<HTMLElement>("[data-find-region='conversation']")!;
    mockLayout(scroller1, heights, 400);
    await act(async () => {
      for (const cb of roCallbacks) cb([], {} as ResizeObserver);
    });
    expect(scroller1.scrollTop).toBe(1500);
    await first.unmount();

    expect(readSessionUiSnapshot(SCOPE, "s-follow")?.scroll?.following).toBe(true);

    roCallbacks.length = 0;
    await mount(renderStream("s-follow"));
    const scroller2 = document.querySelector<HTMLElement>("[data-find-region='conversation']")!;
    mockLayout(scroller2, heights, 400);
    await act(async () => {
      for (const cb of roCallbacks) cb([], {} as ResizeObserver);
    });
    expect(scroller2.scrollTop).toBe(1500);
    expect(document.querySelector(`button[aria-label="${S.chat.jumpToLatest}"]`)).toBeNull();
  });

  it("B1: drops pending restore and falls back to bottom/follow when the saved anchor is missing", async () => {
    const roCallbacks: ResizeObserverCallback[] = [];
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(performance.now());
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    // Pre-populate a stale scroll anchor that does not exist in `items` (both medium and >20 virtualized).
    const snap = ensureSessionUiSnapshot(SCOPE, "s-missing-anchor")!;
    snap.scroll = { following: false, anchorBlockKey: "turn-999", anchorOffsetPx: -20 };

    const manyItems: ChatItem[] = Array.from({ length: 24 }, (_, idx) =>
      idx % 2 === 0
        ? { kind: "user_text" as const, id: idx + 1, text: `Prompt ${idx + 1}` }
        : {
            kind: "assistant_text" as const,
            id: idx + 1,
            text: `Answer ${idx + 1}`,
            streaming: false,
          },
    );

    await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/"] },
        h(
          LocaleProvider,
          null,
          h(
            SessionUiStateProvider,
            { scopeKey: SCOPE, sessionId: "s-missing-anchor" },
            h(MessageStream, { items: manyItems, version: 1, ctx: baseCtx }),
          ),
        ),
      ),
    );

    const scroller = document.querySelector<HTMLElement>("[data-find-region='conversation']")!;
    Object.defineProperty(scroller, "clientHeight", { value: 400, configurable: true });
    Object.defineProperty(scroller, "scrollHeight", { value: 2400, configurable: true });
    await act(async () => {
      for (const cb of roCallbacks) cb([], {} as ResizeObserver);
    });

    // Must fall back to the base landing (bottom + follow resumed, no jump button, no stuck scrollTop=0).
    expect(scroller.scrollTop).toBe(2400);
    expect(document.querySelector(`button[aria-label="${S.chat.jumpToLatest}"]`)).toBeNull();
    expect(readSessionUiSnapshot(SCOPE, "s-missing-anchor")?.scroll?.following).toBe(true);
  });

  it("B1: drops pending restore when saved anchor belongs to an unloaded older history page", async () => {
    const roCallbacks: ResizeObserverCallback[] = [];
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(performance.now());
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    // Backfilled older pages use negative ids (e.g. anchor--5). Reloading with only the tail window
    // leaves anchor--5 absent even though older.hasMore is true.
    const snap = ensureSessionUiSnapshot(SCOPE, "s-older-missing")!;
    snap.scroll = { following: false, anchorBlockKey: "anchor--5", anchorOffsetPx: 0 };

    const view = await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/"] },
        h(
          LocaleProvider,
          null,
          h(
            SessionUiStateProvider,
            { scopeKey: SCOPE, sessionId: "s-older-missing" },
            h(MessageStream, {
              items,
              version: 1,
              ctx: baseCtx,
              older: {
                hasMore: true,
                loading: false,
                error: null,
                prependedCount: 0,
                onLoad: () => {},
              },
            }),
          ),
        ),
      ),
    );
    const scroller = document.querySelector<HTMLElement>("[data-find-region='conversation']")!;
    mockLayout(
      scroller,
      {
        "anchor-1": 200,
        "turn-2": 300,
        "anchor-3": 200,
        "turn-4": 300,
        "anchor-5": 200,
        "turn-6": 300,
      },
      400,
    );
    await act(async () => {
      for (const cb of roCallbacks) cb([], {} as ResizeObserver);
    });

    expect(scroller.scrollTop).toBe(1500);
    expect(document.querySelector(`button[aria-label="${S.chat.jumpToLatest}"]`)).toBeNull();
    // Unmounting must NOT re-save the stale anchor--5.
    await view.unmount();
    expect(readSessionUiSnapshot(SCOPE, "s-older-missing")?.scroll?.following).toBe(true);
  });

  it("B1: keyboard scroll during a pending restore immediately drops it and respects user scroll", async () => {
    const roCallbacks: ResizeObserverCallback[] = [];
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(performance.now());
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    const snap = ensureSessionUiSnapshot(SCOPE, "s-kbd-scroll")!;
    snap.scroll = { following: false, anchorBlockKey: "turn-4", anchorOffsetPx: -40 };

    // Mount initially empty (items still arriving), then press PageDown before restore applies.
    const view = await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/"] },
        h(
          LocaleProvider,
          null,
          h(
            SessionUiStateProvider,
            { scopeKey: SCOPE, sessionId: "s-kbd-scroll" },
            h(MessageStream, { items, version: 1, ctx: baseCtx }),
          ),
        ),
      ),
    );
    const scroller = document.querySelector<HTMLElement>("[data-find-region='conversation']")!;
    mockLayout(
      scroller,
      {
        "anchor-1": 100,
        "turn-2": 300,
        "anchor-3": 100,
        "turn-4": 400,
        "anchor-5": 100,
        "turn-6": 400,
      },
      400,
    );

    // User presses PageDown and browser scrolls to y=120 BEFORE ResizeObserver fires restore.
    await act(async () => {
      scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }));
      scroller.scrollTop = 120;
      scroller.dispatchEvent(new Event("scroll"));
    });

    // Later ResizeObserver callback must NOT yank scrollTop back to turn-4 (y=540).
    await act(async () => {
      for (const cb of roCallbacks) cb([], {} as ResizeObserver);
    });
    expect(scroller.scrollTop).toBe(120);
    // And persistScrollNow was no longer suppressed: anchor updated to turn-2 (y=100, offset -20).
    expect(readSessionUiSnapshot(SCOPE, "s-kbd-scroll")?.scroll?.anchorBlockKey).toBe("turn-2");
    await view.unmount();
  });

  it("B1 & R1: starts the restore timeout only after the first transcript page arrives, not at mount", async () => {
    const roCallbacks: ResizeObserverCallback[] = [];
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(performance.now());
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // R1: slow remote history (> 1500 ms with items=[]) MUST NOT expire the pending restore!
      const slowSnap = ensureSessionUiSnapshot(SCOPE, "s-slow-history")!;
      slowSnap.scroll = { following: false, anchorBlockKey: "turn-4", anchorOffsetPx: -20 };

      const slowView = await mount(
        h(
          MemoryRouter,
          { initialEntries: ["/"] },
          h(
            LocaleProvider,
            null,
            h(
              SessionUiStateProvider,
              { scopeKey: SCOPE, sessionId: "s-slow-history" },
              h(MessageStream, { items: [], version: 1, ctx: baseCtx }),
            ),
          ),
        ),
      );

      // More than 800 ms passes while waiting for the first transcript page to arrive.
      await act(async () => {
        vi.advanceTimersByTime(1500);
      });

      // First transcript page arrives at t=1500ms: saved anchor MUST still restore!
      await slowView.rerender(
        h(
          MemoryRouter,
          { initialEntries: ["/"] },
          h(
            LocaleProvider,
            null,
            h(
              SessionUiStateProvider,
              { scopeKey: SCOPE, sessionId: "s-slow-history" },
              h(MessageStream, { items, version: 2, ctx: baseCtx }),
            ),
          ),
        ),
      );
      const slowScroller = document.querySelector<HTMLElement>(
        "[data-find-region='conversation']",
      )!;
      mockLayout(
        slowScroller,
        {
          "anchor-1": 200,
          "turn-2": 300,
          "anchor-3": 200,
          "turn-4": 300,
          "anchor-5": 200,
          "turn-6": 300,
        },
        400,
      );
      await act(async () => {
        for (const cb of roCallbacks) cb([], {} as ResizeObserver);
      });
      // turn-4 starts at y=700, anchorOffsetPx=-20 => scrollTop = 720 (NOT bottom 1500!).
      expect(slowScroller.scrollTop).toBe(720);
      await slowView.unmount();

      // B1: once the first transcript page HAS arrived, if layout stays unmeasurable past <= 1s,
      // the restore times out and falls back to bottom follow.
      roCallbacks.length = 0;
      const timeoutSnap = ensureSessionUiSnapshot(SCOPE, "s-timeout")!;
      timeoutSnap.scroll = { following: false, anchorBlockKey: "turn-4", anchorOffsetPx: 0 };

      const timeoutView = await mount(
        h(
          MemoryRouter,
          { initialEntries: ["/"] },
          h(
            LocaleProvider,
            null,
            h(
              SessionUiStateProvider,
              { scopeKey: SCOPE, sessionId: "s-timeout" },
              h(MessageStream, { items, version: 1, ctx: baseCtx }),
            ),
          ),
        ),
      );

      // Anchor exists in items, but scrollHeight stays 0 past 1000ms -> timeout drops restore!
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      const timeoutScroller = document.querySelector<HTMLElement>(
        "[data-find-region='conversation']",
      )!;
      mockLayout(
        timeoutScroller,
        {
          "anchor-1": 200,
          "turn-2": 300,
          "anchor-3": 200,
          "turn-4": 300,
          "anchor-5": 200,
          "turn-6": 300,
        },
        400,
      );
      await act(async () => {
        for (const cb of roCallbacks) cb([], {} as ResizeObserver);
      });
      expect(timeoutScroller.scrollTop).toBe(1500);
      expect(readSessionUiSnapshot(SCOPE, "s-timeout")?.scroll?.following).toBe(true);
      await timeoutView.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("expanded/collapsed transcript blocks persist across unmount + remount", () => {
  const workItems: ChatItem[] = [
    { kind: "thinking", id: 10, thinking: "Deep thought body", streaming: false },
    {
      kind: "tool_call",
      id: 11,
      toolCallId: "tc-11",
      name: "exec_command",
      argumentsText: JSON.stringify({ cmd: "echo hi", description: "Run echo" }),
      callStreaming: false,
      callComplete: true,
      output: "hello from tool",
      outputStreaming: false,
      outputComplete: true,
    } satisfies ToolCallItem,
  ];

  const wrap = (sessionId: string, node: ReturnType<typeof h>) =>
    h(
      MemoryRouter,
      { initialEntries: ["/"] },
      h(
        ThemeProvider,
        null,
        h(
          LocaleProvider,
          null,
          h(
            FindRevealContext.Provider,
            { value: false },
            h(SessionUiStateProvider, { scopeKey: SCOPE, sessionId }, node),
          ),
        ),
      ),
    );

  it("restores SessionWorkGroup open state and inner step disclosures", async () => {
    const view = () =>
      wrap(
        "s-wg",
        h(SessionWorkGroup, {
          items: workItems,
          ctx: { ...baseCtx, taskRunning: false },
          isLast: false,
        }),
      );

    const m1 = await mount(view());
    // Settled work group starts collapsed; click header to expand it.
    const headerBtn = document.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(headerBtn.getAttribute("aria-expanded")).toBe("false");
    await click(headerBtn);
    expect(headerBtn.getAttribute("aria-expanded")).toBe("true");
    // Expand the first inner step row (thinking block) as well.
    const innerButtons = [...document.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")];
    const stepBtn = innerButtons[1]!;
    expect(stepBtn.getAttribute("aria-expanded")).toBe("false");
    await click(stepBtn);
    expect(stepBtn.getAttribute("aria-expanded")).toBe("true");
    await m1.unmount();

    // Remounting rebuilds both the group's open state and the inner step's disclosure.
    await mount(view());
    const remountedButtons = [
      ...document.querySelectorAll<HTMLButtonElement>("button[aria-expanded]"),
    ];
    expect(remountedButtons[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(remountedButtons[1]!.getAttribute("aria-expanded")).toBe("true");
  });

  it("restores CompactionBanner, McpConnectBanner, HarnessInjectedBanner, BackgroundDoneBanner, MessageFilesCard, and MemoryChangesCard", async () => {
    const compactionView = () =>
      wrap(
        "s-banners",
        h(CompactionBanner, {
          item: {
            kind: "compaction",
            id: 20,
            mode: "summarize",
            reason: "manual",
            running: false,
            status: "completed",
            thinkingText: "Reviewing prior turns",
            summaryText: "Compacted summary details",
          },
          ctx: baseCtx,
        }),
      );
    const c1 = await mount(compactionView());
    const cBtn = document.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(cBtn.getAttribute("aria-expanded")).toBe("false");
    await click(cBtn);
    expect(cBtn.getAttribute("aria-expanded")).toBe("true");
    await c1.unmount();

    await mount(compactionView());
    expect(
      document
        .querySelector<HTMLButtonElement>("button[aria-expanded]")!
        .getAttribute("aria-expanded"),
    ).toBe("true");
    await unmountAll();

    // McpConnectBanner
    const mcpView = () =>
      wrap(
        "s-banners",
        h(McpConnectBanner, {
          item: {
            kind: "mcp_connect",
            id: 21,
            running: false,
            servers: ["docs"],
            results: [{ server: "docs", status: "completed", durationMs: 12 }],
            tools: [{ name: "mcp__docs__search", description: "Search docs" }],
            toolCount: 1,
          },
        }),
      );
    const m1 = await mount(mcpView());
    const mBtn = document.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(mBtn.getAttribute("aria-expanded")).toBe("false");
    await click(mBtn);
    expect(mBtn.getAttribute("aria-expanded")).toBe("true");
    await m1.unmount();

    await mount(mcpView());
    expect(
      document
        .querySelector<HTMLButtonElement>("button[aria-expanded]")!
        .getAttribute("aria-expanded"),
    ).toBe("true");
    await unmountAll();

    // HarnessInjectedBanner
    const harnessView = () =>
      wrap(
        "s-banners",
        h(HarnessInjectedBanner, {
          text: "Injected harness note",
          persistKey: "harness-22",
        }),
      );
    const h1 = await mount(harnessView());
    const hBtn = document.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(hBtn.getAttribute("aria-expanded")).toBe("false");
    await click(hBtn);
    expect(hBtn.getAttribute("aria-expanded")).toBe("true");
    await h1.unmount();

    await mount(harnessView());
    expect(
      document
        .querySelector<HTMLButtonElement>("button[aria-expanded]")!
        .getAttribute("aria-expanded"),
    ).toBe("true");
    await unmountAll();

    // BackgroundDoneBanner
    const bgView = () =>
      wrap(
        "s-banners",
        h(BackgroundDoneBanner, {
          done: { id: "bg-1", kind: "command", status: "completed", detail: "exit 0" },
          body: "All passed",
          persistKey: "bg-23",
        }),
      );
    const b1 = await mount(bgView());
    const bBtn = document.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(bBtn.getAttribute("aria-expanded")).toBe("false");
    await click(bBtn);
    expect(bBtn.getAttribute("aria-expanded")).toBe("true");
    await b1.unmount();

    await mount(bgView());
    expect(
      document
        .querySelector<HTMLButtonElement>("button[aria-expanded]")!
        .getAttribute("aria-expanded"),
    ).toBe("true");
    await unmountAll();

    // MessageFilesCard (ChangesList fold toggle)
    const filesView = () =>
      wrap(
        "s-banners",
        h(MessageFilesCard, {
          text: "Updated `src/a.ts`, `src/b.ts`, `src/c.ts`, `src/d.ts`, `src/e.ts`, `src/f.ts`",
          workspace: "/ws",
          files: existingFiles(),
          onOpenFile: () => {},
          persistKey: "files-24",
        }),
      );
    const f1 = await mount(filesView());
    await waitFor(
      () => document.querySelector<HTMLButtonElement>("[data-slot='changes-toggle']") !== null,
    );
    const fToggle = document.querySelector<HTMLButtonElement>("[data-slot='changes-toggle']")!;
    expect(fToggle.getAttribute("aria-expanded")).toBe("false");
    await click(fToggle);
    expect(fToggle.getAttribute("aria-expanded")).toBe("true");
    await f1.unmount();

    await mount(filesView());
    await waitFor(
      () => document.querySelector<HTMLButtonElement>("[data-slot='changes-toggle']") !== null,
    );
    expect(
      document
        .querySelector<HTMLButtonElement>("[data-slot='changes-toggle']")!
        .getAttribute("aria-expanded"),
    ).toBe("true");
    await unmountAll();

    // MemoryChangesCard (ChangesList fold toggle)
    const memView = () =>
      wrap(
        "s-banners",
        h(MemoryChangesCard, {
          rows: [
            { scope: "workspace", file: "a.md", op: "write" },
            { scope: "workspace", file: "b.md", op: "write" },
            { scope: "workspace", file: "c.md", op: "write" },
            { scope: "workspace", file: "d.md", op: "write" },
            { scope: "workspace", file: "e.md", op: "write" },
            { scope: "workspace", file: "f.md", op: "write" },
          ],
          onLocateChange: () => {},
          persistKey: "memory-25",
        }),
      );
    const mem1 = await mount(memView());
    const memToggle = document.querySelector<HTMLButtonElement>("[data-slot='changes-toggle']")!;
    expect(memToggle.getAttribute("aria-expanded")).toBe("false");
    await click(memToggle);
    expect(memToggle.getAttribute("aria-expanded")).toBe("true");
    await mem1.unmount();

    await mount(memView());
    expect(
      document
        .querySelector<HTMLButtonElement>("[data-slot='changes-toggle']")!
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });
});

describe("ChatInput draft state persists across unmount + remount", () => {
  function stubAuth() {
    stubFetch(async ({ path }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      return apiError(404, "not_found");
    });
  }

  function renderComposer(
    sessionId: string,
    extra: Partial<ComponentProps<typeof ChatInput>> = {},
  ) {
    return h(
      MemoryRouter,
      { initialEntries: ["/"] },
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(
            LocaleProvider,
            null,
            h(
              SessionUiStateProvider,
              { scopeKey: SCOPE, sessionId },
              h(ChatInput, {
                status: "idle",
                sessionId,
                agents: [],
                skills: [],
                approvalMode: "always-ask",
                approvalModes: ["always-ask"],
                modelRef: { provider: "openai", modelId: "gpt-4o" },
                contextNow: 0,
                onSend: async () => true,
                onStop: async () => {},
                ...extra,
              } as ComponentProps<typeof ChatInput>),
            ),
          ),
        ),
      ),
    );
  }

  it("restores live text, staged references, AttachmentTray files, and caret selection, then clears on send", async () => {
    stubAuth();
    const control1 = createRef<ComposerControl>();
    const onSend = vi.fn(async () => true);

    const m1 = await mount(
      renderComposer("s-draft", {
        controlRef: control1,
        onSend,
      }),
    );
    await waitFor(() => document.querySelector("textarea") !== null);

    // Stage text, a reference chip, a file attachment, and caret selection.
    await act(async () => {
      control1.current!.restoreMessage({
        text: "Keep this unsent draft",
        images: [],
        files: [{ fileName: "note.txt", dataUrl: "data:text/plain;base64,aGVsbG8=" }],
        skills: [],
      });
      control1.current!.addReference({ kind: "file", path: "docs/spec.md", text: "@docs/spec.md" });
    });
    const ta1 = document.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(ta1.value).toBe("Keep this unsent draft");
    // Flush applyRecalled/addReference focus rAF before positioning the caret.
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    });
    await act(async () => {
      ta1.setSelectionRange(5, 9);
      ta1.dispatchEvent(new Event("select", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("spec.md");
    expect(document.body.textContent).toContain("note.txt");

    // Unmount (simulating PageArea evicting this session).
    await m1.unmount();

    const stashed = readSessionUiSnapshot(SCOPE, "s-draft")!.composer;
    expect(stashed.text).toBe("Keep this unsent draft");
    expect(stashed.references).toEqual([
      { kind: "file", path: "docs/spec.md", text: "@docs/spec.md" },
    ]);
    expect(stashed.tray).toBeDefined();
    expect(stashed.tray!.getSnapshot().files).toHaveLength(1);
    expect(stashed.selection).toMatchObject({ start: 5, end: 9 });

    // Remount WITHOUT passing initialText: everything rebuilds from the store.
    const control2 = createRef<ComposerControl>();
    await mount(
      renderComposer("s-draft", {
        controlRef: control2,
        onSend,
        autoFocus: true,
      }),
    );
    await waitFor(() => document.querySelector("textarea") !== null);
    const ta2 = document.querySelector<HTMLTextAreaElement>("textarea")!;
    // It takes the keyboard a frame later, and leaves the selection alone.
    await waitFor(() => document.activeElement === ta2);
    expect(ta2.value).toBe("Keep this unsent draft");
    expect(document.body.textContent).toContain("spec.md");
    expect(document.body.textContent).toContain("note.txt");
    expect(ta2.selectionStart).toBe(5);
    expect(ta2.selectionEnd).toBe(9);

    // Sending clears the composer snapshot so reopening later starts clean.
    const submitBtn = document.querySelector<HTMLButtonElement>(
      `button[type="submit"], button[aria-label="${S.chat.send}"]`,
    );
    expect(submitBtn).not.toBeNull();
    await click(submitBtn!);
    await waitFor(() => onSend.mock.calls.length === 1);
    expect(readSessionUiSnapshot(SCOPE, "s-draft")!.composer).toEqual({});
  });

  it.each(["on screen", "evicted"])(
    "keeps what is typed and quoted while a message is on its way, the composer %s",
    async (where) => {
      stubAuth();
      const control = createRef<ComposerControl>();
      let accept: (ok: boolean) => void = () => {};
      const onSend = vi.fn(() => new Promise<boolean>((resolve) => (accept = resolve)));
      const onTextChange = vi.fn();
      const mounted = await mount(
        renderComposer("s-next", { controlRef: control, onSend, onTextChange }),
      );
      await waitFor(() => document.querySelector("textarea") !== null);
      const box = () => document.querySelector<HTMLTextAreaElement>("textarea")!;
      await type(box(), "Fix the build");
      await click(document.querySelector(`button[aria-label="${S.chat.send}"]`)!);
      await waitFor(() => onSend.mock.calls.length === 1);

      await type(box(), "Fix the build and run the tests");
      await act(async () => {
        control.current!.addReference({ kind: "file", path: "a.md", text: "@a.md" });
      });
      if (where === "evicted") await mounted.unmount();
      onTextChange.mockClear();
      await act(async () => accept(true));

      if (where === "on screen") {
        expect(box().value).toBe("and run the tests");
        expect(document.body.textContent).toContain("a.md");
        // The host cached the rest again, after dropping its copy with the message.
        expect(onTextChange.mock.calls).toEqual([["and run the tests"]]);
      } else {
        expect(onTextChange).not.toHaveBeenCalled();
      }
      const stored = readSessionUiSnapshot(SCOPE, "s-next")?.composer;
      if (where === "evicted") {
        expect(stored?.text).toBe("and run the tests");
        expect(stored?.references).toEqual([{ kind: "file", path: "a.md", text: "@a.md" }]);
      }
    },
  );

  it("puts the caret at the end of a draft it was given, which nobody has edited here", async () => {
    stubAuth();
    await mount(renderComposer("s-given", { initialText: "half a thought", autoFocus: true }));
    await waitFor(() => document.querySelector("textarea") !== null);
    const field = document.querySelector<HTMLTextAreaElement>("textarea")!;
    await waitFor(() => document.activeElement === field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([14, 14]);
  });

  it("restores goal mode and budget across unmount + remount", async () => {
    stubAuth();
    const control1 = createRef<ComposerControl>();

    const m1 = await mount(
      renderComposer("s-goal", {
        controlRef: control1,
        initialGoal: true,
      }),
    );
    await waitFor(() => document.querySelector("textarea") !== null);
    await act(async () => {
      control1.current!.fillPrompt("Goal objective draft", []);
    });
    await m1.unmount();

    const stashed = readSessionUiSnapshot(SCOPE, "s-goal")!.composer;
    expect(stashed.text).toBe("Goal objective draft");
    expect(stashed.goalOn).toBe(true);

    // Remount WITHOUT initialGoal: goal mode restores from the snapshot.
    await mount(renderComposer("s-goal"));
    await waitFor(() => document.querySelector("textarea") !== null);
    expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe(
      "Goal objective draft",
    );
    // Goal chip badge is visible when goalOn is true.
    expect(document.body.textContent).toContain(S.chat.goalMode);
  });

  it("N5: healing a session id never leaves an orphaned old-id snapshot whose LRU eviction disposes the live tray", async () => {
    stubAuth();
    const control = createRef<ComposerControl>();
    const view = await mount(renderComposer("s-heal-old", { controlRef: control }));
    await waitFor(() => document.querySelector("textarea") !== null);

    await act(async () => {
      control.current!.restoreMessage({
        text: "Unsent draft during id heal",
        images: [],
        files: [{ fileName: "keep.txt", dataUrl: "data:text/plain;base64,Ym9keQ==" }],
        skills: [],
      });
    });
    expect(document.body.textContent).toContain("keep.txt");

    // Simulate compaction self-heal: move snapshot old -> new, then rerender composer with new id.
    moveSessionUiSnapshot(SCOPE, "s-heal-old", "s-heal-new");
    await view.rerender(renderComposer("s-heal-new", { controlRef: control }));

    // Must NOT recreate an orphaned entry under the old id.
    expect(readSessionUiSnapshot(SCOPE, "s-heal-old")).toBeNull();

    // Fill LRU past 40 sessions to evict any old entries; live composer tray must stay intact!
    for (let i = 0; i < 45; i += 1) {
      ensureSessionUiSnapshot(SCOPE, `s-lru-filler-${i}`);
    }
    expect(document.body.textContent).toContain("keep.txt");
    expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe(
      "Unsent draft during id heal",
    );
  });

  it("hands its words, quotations and files over to another conversation, and keeps none", async () => {
    stubAuth();
    const control = createRef<ComposerControl>();
    const QUOTE = { kind: "excerpt", excerpt: "said before", text: "> said before" } as const;
    const onSkillsChange = vi.fn();
    const view = await mount(
      renderComposer("s-folder-gone", { controlRef: control, onSkillsChange }),
    );
    await waitFor(() => document.querySelector("textarea") !== null);
    await act(async () => {
      control.current!.restoreMessage({
        text: "Carry on elsewhere",
        images: [],
        files: [{ fileName: "plan.txt", dataUrl: "data:text/plain;base64,Ym9keQ==" }],
        skills: [],
      });
      control.current!.addReference(QUOTE);
    });
    expect(document.body.textContent).toContain(QUOTE.excerpt);
    let given: ReturnType<ComposerControl["handOver"]> | null = null;
    await act(async () => {
      given = control.current!.handOver();
    });
    // The page may stay mounted behind the next one: nothing of it stands in the box any more.
    expect(document.querySelector("textarea")!.value).toBe("");
    expect(document.body.textContent).not.toContain("plan.txt");
    expect(document.body.textContent).not.toContain(QUOTE.excerpt);
    expect(onSkillsChange).toHaveBeenLastCalledWith([], []);
    await view.unmount();
    const { text, references, tray } = given!;
    expect(text).toBe("Carry on elsewhere");
    // Its files outlive the composer that staged them.
    expect(tray!.getSnapshot().files.map((file) => file.name)).toEqual(["plan.txt"]);
    const left = readSessionUiSnapshot(SCOPE, "s-folder-gone")?.composer;
    expect(left?.text).toBeUndefined();
    expect(left?.tray).toBeUndefined();
    await mount(
      renderComposer("s-other", {
        variant: undefined,
        draftUploads: { tray: tray!, references },
      }),
    );
    await waitFor(() => document.body.textContent!.includes("plan.txt"));
    expect(document.body.textContent).toContain(QUOTE.excerpt);
    tray!.dispose();
  });
});
