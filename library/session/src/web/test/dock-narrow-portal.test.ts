// @vitest-environment jsdom
/**
 * Regression tests for wide ↔ narrow (`1024px`) dock portal survival:
 *
 * - Crossing `(max-width: 1023.98px)` in either direction increments `instantVersion()`
 *   immediately so `useDockMount` does not linger a closing surface across the breakpoint.
 * - Mounting a native dock panel in `ChatDockArea` / `DockPanelArea` and resizing
 *   wide → narrow → wide (including rapid flips within < 200ms) keeps the portaled DOM node
 *   visibly attached inside the active `NativePanelSlot` — never stranded in the hidden
 *   parking `<div>`, never unmounted/remounted.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createElement as h, useEffect, useSyncExternalStore } from "react";
import { mount, run, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

type ChangeListener = (event: { matches: boolean; media: string }) => void;

const NARROW_QUERY = "(max-width: 1023.98px)";
let narrowMatches = false;
const narrowListeners = new Set<ChangeListener>();

function setViewportNarrow(next: boolean): void {
  if (narrowMatches === next) return;
  narrowMatches = next;
  const event = { matches: next, media: NARROW_QUERY };
  for (const listener of [...narrowListeners]) listener(event);
}

function controllableMatchMedia(media: string) {
  const isNarrowQuery = media === NARROW_QUERY;
  return {
    get matches() {
      return isNarrowQuery ? narrowMatches : false;
    },
    media,
    onchange: null,
    addEventListener: (type: string, listener: ChangeListener) => {
      if (isNarrowQuery && type === "change") narrowListeners.add(listener);
    },
    removeEventListener: (type: string, listener: ChangeListener) => {
      if (isNarrowQuery && type === "change") narrowListeners.delete(listener);
    },
    addListener: (listener: ChangeListener) => {
      if (isNarrowQuery) narrowListeners.add(listener);
    },
    removeListener: (listener: ChangeListener) => {
      if (isNarrowQuery) narrowListeners.delete(listener);
    },
    dispatchEvent: () => false,
  };
}

class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let dock: typeof import("@prismshadow/penguin-library-session/web/dock/dock-state");
let ChatDockArea: typeof import("@prismshadow/penguin-library-session/web/dock/dock-panel").ChatDockArea;
let DockPanel: typeof import("@prismshadow/penguin-library-session/web/dock/dock-panel").DockPanel;
let useDockMount: typeof import("@prismshadow/penguin-library-session/web/dock/use-dock-mount").useDockMount;
let registerDockPanel: typeof import("@prismshadow/penguin-library-session/web/dock/panel-registry").registerDockPanel;

beforeAll(async () => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: controllableMatchMedia,
  });
  if (typeof globalThis.ResizeObserver === "undefined") {
    Object.defineProperty(globalThis, "ResizeObserver", {
      configurable: true,
      value: NoopResizeObserver,
    });
  }
  dock = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
  ({ ChatDockArea, DockPanel } =
    await import("@prismshadow/penguin-library-session/web/dock/dock-panel"));
  ({ useDockMount } = await import("@prismshadow/penguin-library-session/web/dock/use-dock-mount"));
  ({ registerDockPanel } =
    await import("@prismshadow/penguin-library-session/web/dock/panel-registry"));
});

const unregister: (() => void)[] = [];
let scopeSeq = 0;
let mountCounts: Record<string, number> = {};
let activeStates: Record<string, boolean> = {};

function makeNativePanelBody(id: string) {
  return function NativeTestBody({ active }: { active: boolean }) {
    activeStates[id] = active;
    useEffect(() => {
      mountCounts[id] = (mountCounts[id] ?? 0) + 1;
    }, []);
    return h(
      "div",
      { "data-testid": `native-body-${id}`, "data-active": String(active) },
      h("textarea", { "data-testid": `native-input-${id}`, defaultValue: `draft-${id}` }),
    );
  };
}

/** Mirrors main-chat-body.tsx + main-chat-dock.tsx wiring for both right and bottom docks. */
function ResponsiveDockHarness({ sessionId }: { sessionId: string }) {
  useSyncExternalStore(dock.subscribeDock, dock.dockVersion);
  const views = dock.dockViews();
  const rightMount = useDockMount(
    views.find((v) => v.position === "right") ?? null,
    dock.closedDockView("right"),
  );
  const bottomMount = useDockMount(
    views.find((v) => v.position === "bottom") ?? null,
    dock.closedDockView("bottom"),
  );

  return h(
    "div",
    { "data-dock-host": "" },
    h(
      ChatDockArea,
      {
        mounts: [rightMount, bottomMount],
        sessionId,
        toolbar: null,
        right: rightMount.view
          ? h(DockPanel, {
              view: rightMount.view,
              open: rightMount.open,
              animateEntrance: rightMount.animateEntrance,
            })
          : null,
      },
      h(
        "div",
        { "data-dock-bottom-area": "" },
        h("div", { "data-testid": "chat-main" }, "conversation"),
        bottomMount.view
          ? h(DockPanel, {
              view: bottomMount.view,
              open: bottomMount.open,
              animateEntrance: bottomMount.animateEntrance,
            })
          : null,
      ),
    ),
  );
}

function assertPanelVisiblyInOpenDock(
  id: string,
  expectedPosition: "right" | "bottom",
): HTMLElement {
  const body = document.querySelector<HTMLElement>(`[data-testid="native-body-${id}"]`);
  expect(body).not.toBeNull();
  // Must NEVER be stranded inside the hidden parking div or any hidden tab wrapper.
  expect(body!.closest("[hidden]")).toBeNull();
  expect(body!.closest(".hidden")).toBeNull();
  const openDock = body!.closest<HTMLElement>(
    `[data-testid="dock"][data-position="${expectedPosition}"][data-open="true"]`,
  );
  expect(openDock).not.toBeNull();
  // Verify the hidden parking container does not hold this panel's body.
  const parking = document.querySelector<HTMLElement>("[data-dock-area] > div[hidden]");
  expect(parking).not.toBeNull();
  expect(parking!.contains(body!)).toBe(false);
  expect(body!.dataset["active"]).toBe("true");
  expect(activeStates[id]).toBe(true);
  return body!;
}

beforeEach(() => {
  setViewportNarrow(false);
  mountCounts = {};
  activeStates = {};
  for (const [id, order] of [
    ["test-editor", 1],
    ["test-console", 2],
  ] as const) {
    unregister.push(
      registerDockPanel({
        id,
        label: () => `Panel ${id}`,
        glyph: "M4 4h16v16H4z",
        order,
        Body: makeNativePanelBody(id),
      }),
    );
  }
  scopeSeq += 1;
  dock.setDockScope(`narrow-portal-${scopeSeq}`);
});

afterEach(async () => {
  await unmountAll();
  for (const done of unregister.splice(0)) done();
  setViewportNarrow(false);
});

describe("wide ↔ narrow (1024px) dock portal survival", () => {
  it("increments instantVersion() immediately on crossing (max-width: 1023.98px)", () => {
    expect(dock.isNarrow()).toBe(false);
    const v0 = dock.instantVersion();

    setViewportNarrow(true);
    expect(dock.isNarrow()).toBe(true);
    expect(dock.instantVersion()).toBe(v0 + 1);

    setViewportNarrow(false);
    expect(dock.isNarrow()).toBe(false);
    expect(dock.instantVersion()).toBe(v0 + 2);
  });

  it("keeps a portaled native panel visibly attached across wide → narrow → wide without remounting", async () => {
    const sessionId = dock.currentDockScope();
    dock.openPanel("test-editor", "right");
    await mount(h(ResponsiveDockHarness, { sessionId }));
    await settle();

    const initialBody = assertPanelVisiblyInOpenDock("test-editor", "right");
    const textarea = document.querySelector<HTMLTextAreaElement>(
      '[data-testid="native-input-test-editor"]',
    )!;
    textarea.value = "unsaved edits survive resize";

    // Wide → Narrow: right panel merges into the single bottom dock.
    await run(() => setViewportNarrow(true));
    await settle();
    const narrowBody = assertPanelVisiblyInOpenDock("test-editor", "bottom");
    expect(narrowBody).toBe(initialBody);
    expect(textarea.value).toBe("unsaved edits survive resize");
    expect(mountCounts["test-editor"]).toBe(1);

    // Narrow → Wide: panel returns to the right dock, still visible and never parked.
    await run(() => setViewportNarrow(false));
    await settle();
    const wideAgainBody = assertPanelVisiblyInOpenDock("test-editor", "right");
    expect(wideAgainBody).toBe(initialBody);
    expect(textarea.value).toBe("unsaved edits survive resize");
    expect(mountCounts["test-editor"]).toBe(1);
  });

  it("survives rapid wide ↔ narrow flips within < 200ms without stranding the portal in the hidden parking div", async () => {
    const sessionId = dock.currentDockScope();
    dock.openPanel("test-editor", "right");
    dock.openPanel("test-console", "bottom");
    // Focus the right panel so it is the active tab when merged into the narrow bottom dock.
    dock.activateTab("test-editor");

    await mount(h(ResponsiveDockHarness, { sessionId }));
    await settle();

    const editorNode = assertPanelVisiblyInOpenDock("test-editor", "right");
    const consoleNode = assertPanelVisiblyInOpenDock("test-console", "bottom");

    // Rapid flips well under the 200ms DOCK_TRANSITION_MS linger window.
    const delay = (ms: number) =>
      run(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
      });
    await run(() => setViewportNarrow(true));
    assertPanelVisiblyInOpenDock("test-editor", "bottom");

    await delay(25);
    await run(() => setViewportNarrow(false));
    expect(assertPanelVisiblyInOpenDock("test-editor", "right")).toBe(editorNode);
    expect(assertPanelVisiblyInOpenDock("test-console", "bottom")).toBe(consoleNode);

    await delay(25);
    await run(() => setViewportNarrow(true));
    expect(assertPanelVisiblyInOpenDock("test-editor", "bottom")).toBe(editorNode);

    await delay(25);
    await run(() => setViewportNarrow(false));
    expect(assertPanelVisiblyInOpenDock("test-editor", "right")).toBe(editorNode);
    expect(assertPanelVisiblyInOpenDock("test-console", "bottom")).toBe(consoleNode);

    // Wait past DOCK_TRANSITION_MS (200ms) to verify no stale collapse timer detaches the portal.
    await delay(260);
    await settle();
    expect(assertPanelVisiblyInOpenDock("test-editor", "right")).toBe(editorNode);
    expect(assertPanelVisiblyInOpenDock("test-console", "bottom")).toBe(consoleNode);
    expect(mountCounts["test-editor"]).toBe(1);
    expect(mountCounts["test-console"]).toBe(1);

    // Also verify landing on narrow and waiting past 200ms keeps the active merged panel visible.
    await run(() => setViewportNarrow(true));
    await delay(260);
    await settle();
    expect(assertPanelVisiblyInOpenDock("test-editor", "bottom")).toBe(editorNode);
    expect(mountCounts["test-editor"]).toBe(1);
  });
});
