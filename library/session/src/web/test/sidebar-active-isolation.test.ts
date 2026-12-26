// @vitest-environment jsdom
/**
 * Sidebar active-session isolation (`createSidebarActiveSessionStore` + `useMainSidebarOpenSession`):
 *
 * - Clicking a session row flips `isActive` for only the previously active row and the clicked row
 *   without triggering a React re-render of the sidebar shell or unrelated sibling rows.
 * - Committing the new route `activeSessionId` clears pending state silently with zero extra
 *   row re-renders.
 * - External route changes (e.g. Back/Forward) update active rows cleanly, and aborted navigations
 *   clear stale pending highlights via `clearPendingIfToken`.
 * - What is typed right after the click is held for the clicked conversation (type-ahead.ts).
 */
import { StrictMode, act, createElement as h, memo, useSyncExternalStore } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { setNativeBrowserForTest } from "@prismshadow/penguin-web/internal";
import {
  createSidebarActiveSessionStore,
  type SidebarActiveSessionStore,
} from "@prismshadow/penguin-library-session/web/session-list/active-session-store";
import { endTyping } from "@prismshadow/penguin-library-session/web/chat/type-ahead";
import { useMainSidebarOpenSession } from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-open-session";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(async () => {
  endTyping(() => true);
  setNativeBrowserForTest(null);
  vi.useRealTimers();
  await unmountAll();
  vi.restoreAllMocks();
});

describe("SidebarActiveSessionStore", () => {
  it("re-renders only the two affected rows on click and zero rows on matching route commit", async () => {
    const store = createSidebarActiveSessionStore("s1");
    const renders: Record<string, number> = { parent: 0, s1: 0, s2: 0, s3: 0, s4: 0 };

    const Row = memo(function Row({ id }: { id: string }) {
      const active = useSyncExternalStore(
        store.subscribe,
        () => store.isActive(id),
        () => store.isActive(id),
      );
      renders[id] = (renders[id] ?? 0) + 1;
      return h("button", { type: "button", "data-id": id, "data-active": String(active) }, id);
    });

    function List({ routeActive }: { routeActive: string | null }) {
      renders.parent = (renders.parent ?? 0) + 1;
      store.syncRouteActive(routeActive);
      return h(
        "div",
        null,
        h(Row, { id: "s1" }),
        h(Row, { id: "s2" }),
        h(Row, { id: "s3" }),
        h(Row, { id: "s4" }),
      );
    }

    const view = await mount(h(List, { routeActive: "s1" }));
    expect(renders).toEqual({ parent: 1, s1: 1, s2: 1, s3: 1, s4: 1 });
    expect(document.querySelector('[data-id="s1"]')?.getAttribute("data-active")).toBe("true");
    expect(document.querySelector('[data-id="s2"]')?.getAttribute("data-active")).toBe("false");

    // Optimistic click on s2: ONLY s1 and s2 re-render; parent, s3, and s4 do zero work.
    await act(async () => {
      store.setPending("s2");
    });
    expect(renders).toEqual({ parent: 1, s1: 2, s2: 2, s3: 1, s4: 1 });
    expect(document.querySelector('[data-id="s1"]')?.getAttribute("data-active")).toBe("false");
    expect(document.querySelector('[data-id="s2"]')?.getAttribute("data-active")).toBe("true");

    // Route commits s2: parent re-renders once, active id stays s2, ZERO rows re-render.
    await view.rerender(h(List, { routeActive: "s2" }));
    expect(renders).toEqual({ parent: 2, s1: 2, s2: 2, s3: 1, s4: 1 });
    expect(store.getActiveId()).toBe("s2");
  });

  it("clears stale pending highlight when navigation is cancelled and notifies on external route change", () => {
    const store = createSidebarActiveSessionStore("s1");
    const calls = vi.fn();
    store.subscribe(calls);

    const t1 = store.setPending("s3");
    expect(store.getActiveId()).toBe("s3");
    expect(calls).toHaveBeenCalledTimes(1);

    // Newer click supersedes t1: clearing t1 must be a no-op.
    const t2 = store.setPending("s4");
    expect(store.getActiveId()).toBe("s4");
    store.clearPendingIfToken(t1);
    expect(store.getActiveId()).toBe("s4");

    // Aborted navigation clears t2 back to route active s1.
    store.clearPendingIfToken(t2);
    expect(store.getActiveId()).toBe("s1");

    // External route change (e.g. Back/Forward) reports that listeners need notification, in every
    // render until they have had it.
    expect(store.syncRouteActive("s2")).toBe(true);
    expect(store.getActiveId()).toBe("s2");
    expect(store.syncRouteActive("s2")).toBe(true);
    store.notify();
    expect(store.syncRouteActive("s2")).toBe(false);
  });
});

describe("S2: useMainSidebarOpenSession pending highlight lifetime", () => {
  it("unmarks the row of a conversation that is left, also where React renders the change twice", async () => {
    const Row = memo(function Row({ store }: { store: SidebarActiveSessionStore }) {
      const active = useSyncExternalStore(store.subscribe, () => store.isActive("s1"));
      return h("a", { "aria-current": active ? "page" : undefined }, "s1");
    });
    function List({ activeSessionId }: { activeSessionId: string | null }) {
      const { activeSessionStore } = useMainSidebarOpenSession({
        activeSessionId,
        modes: [],
        modeStates: [],
      } as unknown as Parameters<typeof useMainSidebarOpenSession>[0]);
      return h(Row, { store: activeSessionStore });
    }
    const at = (activeSessionId: string | null) =>
      h(StrictMode, null, h(List, { activeSessionId }));
    const view = await mount(at("s1"));
    expect(document.querySelector("a")?.getAttribute("aria-current")).toBe("page");
    await view.rerender(at(null));
    expect(document.querySelector("a")?.getAttribute("aria-current")).toBeNull();
  });

  it("holds the clicked row highlight past 400ms until the navigation commits, and clears on refused or superseded nav", async () => {
    vi.useFakeTimers();
    setNativeBrowserForTest(true);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      return setTimeout(() => cb(performance.now()), 16) as unknown as number;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));

    let latest: ReturnType<typeof useMainSidebarOpenSession> | null = null;
    const goCalls: string[] = [];
    const resolvers = new Map<string, () => void>();

    function Harness({
      activeSessionId,
      refuse = false,
    }: {
      activeSessionId: string | null;
      refuse?: boolean;
    }) {
      latest = useMainSidebarOpenSession({
        activeSessionId,
        setCurrentAgentId: vi.fn(),
        modes: [],
        modeStates: [],
        currentMode: -1,
        modeKey: "dev",
        currentProjectId: "p1",
        go: (to: string) => {
          goCalls.push(to);
          if (refuse) return Promise.resolve();
          return new Promise<void>((resolve) => {
            resolvers.set(to, resolve);
          });
        },
      } as unknown as Parameters<typeof useMainSidebarOpenSession>[0]);
      const active = useSyncExternalStore(
        latest.activeSessionStore.subscribe,
        () => latest!.activeSessionStore.getActiveId(),
        () => latest!.activeSessionStore.getActiveId(),
      );
      return h("div", { "data-active-session": active ?? "" });
    }

    const view = await mount(h(Harness, { activeSessionId: "s1" }));

    const makeSession = (sessionId: string): SessionInfo =>
      ({ sessionId, agentId: "a1", lastActiveAt: "2026-12-20T00:00:00Z" }) as SessionInfo;

    // Click s2; deferred paint fires after 16ms + 0ms, then route takes 600ms to commit (> old 400ms timer).
    await act(async () => {
      latest!.openSession(makeSession("s2"));
    });
    // The keyboard is the conversation's from the click on, though nothing has navigated yet.
    expect(goCalls).toEqual([]);
    expect((document.activeElement as HTMLElement).dataset.nextMessage).toBe("s2");
    expect(
      document.querySelector("[data-active-session]")?.getAttribute("data-active-session"),
    ).toBe("s2");

    // Advance 500ms: even after > 400ms, the pending highlight MUST STILL stay on s2 while
    // navigation has not yet committed!
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(goCalls).toEqual(["/chat/s2"]);
    expect(
      document.querySelector("[data-active-session]")?.getAttribute("data-active-session"),
    ).toBe("s2");

    // Now route commits s2 and navigation promise resolves: highlight stays on s2 seamlessly.
    await act(async () => {
      resolvers.get("/chat/s2")?.();
    });
    await view.rerender(h(Harness, { activeSessionId: "s2" }));
    expect(
      document.querySelector("[data-active-session]")?.getAttribute("data-active-session"),
    ).toBe("s2");

    // Superseded navigation: click s3, then click s4 before s3 resolves -> s4 stays highlighted
    // even when s3's promise settles later.
    await act(async () => {
      latest!.openSession(makeSession("s3"));
      vi.advanceTimersByTime(50);
    });
    await act(async () => {
      latest!.openSession(makeSession("s4"));
      vi.advanceTimersByTime(50);
    });
    await act(async () => {
      resolvers.get("/chat/s3")?.();
    });
    expect(
      document.querySelector("[data-active-session]")?.getAttribute("data-active-session"),
    ).toBe("s4");
    await act(async () => {
      resolvers.get("/chat/s4")?.();
    });
    await view.rerender(h(Harness, { activeSessionId: "s4" }));
    expect(
      document.querySelector("[data-active-session]")?.getAttribute("data-active-session"),
    ).toBe("s4");

    // Refused navigation (e.g. unsaved-form guard): highlight clears once transition settles.
    await view.rerender(h(Harness, { activeSessionId: "s4", refuse: true }));
    await act(async () => {
      latest!.openSession(makeSession("s5"));
    });
    expect(
      document.querySelector("[data-active-session]")?.getAttribute("data-active-session"),
    ).toBe("s5");
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(
      document.querySelector("[data-active-session]")?.getAttribute("data-active-session"),
    ).toBe("s4");
  });
});
