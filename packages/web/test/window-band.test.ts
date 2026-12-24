// @vitest-environment jsdom
/**
 * The desktop window's top row as the Web App draws it: the window's own buttons
 * (web-app/window-chrome.tsx) and the app window's controls in that row (the app layout's use of
 * them). There is no title band: the row holds the window's buttons and the page's title and
 * actions, in the same places whether the sidebar is open or folded.
 * The desktop shell is faked at its one edge, the bridge its preload hands the page. The layout
 * mounts with the real sidebar and no contributed section or mode, and a chat
 * module that opens no draft.
 *
 * - Given the bridge on Windows, minimize, maximize and close are drawn and each reaches the
 *   bridge; the middle one reads Restore once the bridge reports the window maximized and Maximize
 *   again once restored; and the page declares that it lays out the top row itself, naming the
 *   platform, so the shell withdraws its fallback.
 * - Given the bridge on macOS, the page declares the row but draws no window button: the
 *   system's traffic lights are the window's.
 * - Given no bridge (a browser, or an older desktop shell), nothing is drawn and nothing declared.
 * - Given the bridge, the app window has no title band and no window title; its top row holds the
 *   sidebar toggle, which is the only fold button anywhere, and drags the window; nothing in the
 *   sidebar's own column does, so no drag region lies over the buttons; back and forward are
 *   available only while the window's history has a page that way, follow it as it changes, and go
 *   there.
 * - Given the bridge, hiding the sidebar leaves the toggle, back and forward where
 *   they were: the same elements, still in the top row, the toggle now naming its way back.
 * - Given the bridge on macOS, the shell is told where the top row's line is, for the traffic
 *   lights, whatever page is on screen; an older shell without that call is not called.
 * - Given the bridge on macOS and the page zoomed, the row leaves the traffic lights, which keep
 *   their size, as many of the window's points as at the page's own size, and zoomed in more, by
 *   what the air after them grows with the page; it follows each new zoom; an older
 *   shell, which says no zoom, gets the room of the page's own size; and the sidebar cannot be
 *   narrower than its floor plus what the lights take more, so back and forward stay on it.
 *   Windows, whose controls the page draws, leaves none.
 * - Given no bridge, the top row holds the toggle and search (the browser has its own back and
 *   forward), and nothing drags the window.
 * - Given no Navigation API to ask, back and forward stay available.
 */
import { createElement as h } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { WindowChrome } from "../src/web-app/window-chrome";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { whereIs } from "./helpers/agent-app";
import { mountAppWindow } from "./helpers/app-window";
import { button, click, mount, run, unmountAll, waitFor } from "./helpers/dom";

/** The shell's bridge, recording what the page asked of it; `maximize` plays the window's side. */
function fakeBridge(platform: "win32" | "darwin" | "linux", extra: Record<string, unknown> = {}) {
  const calls: string[] = [];
  let maximized = false;
  const listeners = new Set<(maximized: boolean) => void>();
  const bridge = {
    platform,
    bandHeight: 36,
    isMaximized: () => maximized,
    onMaximizedChange: (listener: (maximized: boolean) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    minimize: () => calls.push("minimize"),
    toggleMaximize: () => calls.push("toggleMaximize"),
    close: () => calls.push("close"),
    ...extra,
  };
  vi.stubGlobal("penguinWindow", bridge);
  return {
    calls,
    report: (next: boolean) =>
      run(() => {
        maximized = next;
        for (const listener of listeners) listener(next);
      }),
  };
}

/** The window's history as the Navigation API reports it, changed the way a navigation would. */
function fakeHistory(reach: { canGoBack: boolean; canGoForward: boolean }) {
  const listeners = new Set<() => void>();
  const navigation = {
    ...reach,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal("navigation", navigation);
  return {
    move: (next: { canGoBack: boolean; canGoForward: boolean }) =>
      run(() => {
        Object.assign(navigation, next);
        for (const listener of listeners) listener();
      }),
  };
}

/** The page's zoom as the shell says it, and a step of the View menu. */
function fakeZoom(zoom: number) {
  const listeners = new Set<(zoom: number) => void>();
  return {
    bridge: {
      zoomFactor: () => zoom,
      onZoomChange: (listener: (zoom: number) => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    zoomTo: (next: number) =>
      run(() => {
        zoom = next;
        for (const listener of listeners) listener(next);
      }),
  };
}

const root = () => document.documentElement;
/** What the row leaves the traffic lights, in the page's pixels; NaN where it leaves nothing. */
const lightsRoom = () => Number.parseFloat(root().style.getPropertyValue("--window-lights-room"));
const band = () => document.querySelector<HTMLElement>('[data-slot="window-nav"]');
const named = (name: string) => [...document.querySelectorAll(`[aria-label="${name}"]`)];
const inBand = (name: string) =>
  band()?.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`) ?? null;

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
  // The fold is remembered across loads; each scenario starts on a pinned sidebar.
  localStorage.clear();
});

describe("the window's own buttons", () => {
  it("reach the bridge on Windows, and the middle one follows the window's state", async () => {
    const shell = fakeBridge("win32");
    await mount(h(WindowChrome));
    await click(button(en.window.minimize));
    await click(button(en.window.maximize));
    await click(button(en.window.close));
    expect(shell.calls).toEqual(["minimize", "toggleMaximize", "close"]);

    await shell.report(true);
    expect(named(en.window.maximize)).toEqual([]);
    expect(named(en.window.restore)).toHaveLength(1);
    await shell.report(false);
    expect(named(en.window.maximize)).toHaveLength(1);
  });

  it("declare the top row and its platform, so the shell's fallback gives way", async () => {
    fakeBridge("linux");
    await mount(h(WindowChrome));
    expect(root().hasAttribute("data-window-controls")).toBe(true);
    expect(root().getAttribute("data-window-platform")).toBe("linux");
  });

  it("are the system's on macOS: the band is declared, no button drawn", async () => {
    fakeBridge("darwin");
    await mount(h(WindowChrome));
    expect(root().hasAttribute("data-window-controls")).toBe(true);
    expect(named(en.window.close)).toEqual([]);
  });

  it("are neither drawn nor declared without a bridge", async () => {
    await mount(h(WindowChrome));
    expect(root().hasAttribute("data-window-controls")).toBe(false);
    expect(root().hasAttribute("data-window-platform")).toBe(false);
    expect(named(en.window.close)).toEqual([]);
  });
});

describe("the app window's top row", () => {
  it("has no title band and no window title, and holds the only fold button", async () => {
    fakeBridge("win32");
    fakeHistory({ canGoBack: false, canGoForward: false });
    await mountAppWindow();
    await waitFor(() => band() !== null);
    expect(document.querySelector('[data-slot="title-bar"]')).toBeNull();
    expect(document.querySelector('[data-slot="title-bar-title"]')).toBeNull();
    expect(inBand(en.nav.collapseSidebar)).not.toBeNull();
    expect(named(en.nav.collapseSidebar)).toHaveLength(1);
    // The row itself drags the window, and no drag region of the sidebar's lies over its buttons.
    expect(band()!.hasAttribute("data-window-drag")).toBe(true);
    const sidebar = document.querySelector('[data-slot="sidebar-container"]');
    expect(sidebar?.querySelector("[data-window-drag]")).toBeNull();

    await click(inBand(en.nav.collapseSidebar)!);
    expect(inBand(en.nav.expandSidebar)).not.toBeNull();
    expect(named(en.nav.expandSidebar)).toHaveLength(1);
  });

  it("keeps the toggle, back and forward in place as the sidebar folds and unfolds", async () => {
    fakeBridge("darwin");
    fakeHistory({ canGoBack: true, canGoForward: false });
    await mountAppWindow();
    await waitFor(() => band() !== null);
    const toggle = inBand(en.nav.collapseSidebar)!;
    const back = inBand(en.nav.back)!;
    await click(toggle);
    expect(toggle.isConnected).toBe(true);
    expect(toggle.getAttribute("aria-label")).toBe(en.nav.expandSidebar);
    expect(inBand(en.nav.back)).toBe(back);
    await click(toggle);
    expect(inBand(en.nav.collapseSidebar)).toBe(toggle);
    expect(inBand(en.nav.back)).toBe(back);
  });

  it("tells the macOS shell where the row's line is, whatever page is on screen", async () => {
    const placed: number[] = [];
    fakeBridge("darwin", { placeWindowButtons: (y: number) => placed.push(y) });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return { height: this.dataset.slot === "window-row-line" ? 36 : 0 } as DOMRect;
    });
    // The row's owner alone, as beside a page that fills the window: no WindowNav.
    await mount(h(WindowChrome));
    vi.restoreAllMocks();
    expect(placed).toEqual([36]);
  });

  it("asks an older macOS shell for nothing it cannot do", async () => {
    fakeBridge("darwin");
    await mountAppWindow();
    await waitFor(() => band() !== null);
    expect(inBand(en.nav.back)).not.toBeNull();
  });

  it("leaves the same air after the traffic lights at every zoom", async () => {
    const shell = fakeZoom(1);
    fakeBridge("darwin", shell.bridge);
    await mount(h(WindowChrome));
    expect(lightsRoom()).toBe(93);
    for (const zoom of [0.25, 0.5, 1 / 1.2, 1.2, 1.728, 5]) {
      await shell.zoomTo(zoom);
      // The lights end at 76 of the window's points; 17 of air follow, as many of the page's pixels at least.
      expect(lightsRoom() * zoom).toBeCloseTo(76 + Math.max(17, 17 * zoom), 6);
    }
    await unmountAll();
    expect(lightsRoom()).toBeNaN();
  });

  it("leaves them the room of the page's own size when the shell says no zoom", async () => {
    fakeBridge("darwin");
    await mount(h(WindowChrome));
    expect(lightsRoom()).toBe(93);
  });

  it("leaves no room for lights in full screen, where there are none", async () => {
    let fullScreen = false;
    let told = (_: boolean) => {};
    fakeBridge("darwin", {
      isFullScreen: () => fullScreen,
      onFullScreenChange: (listener: (state: boolean) => void) => {
        told = listener;
        return () => {};
      },
    });
    const turn = (next: boolean) =>
      run(() => {
        fullScreen = next;
        told(next);
      });
    await mount(h(WindowChrome));
    expect(lightsRoom()).toBe(93);
    await turn(true);
    expect(lightsRoom()).toBeNaN();
    await turn(false);
    expect(lightsRoom()).toBe(93);
  });

  it("leaves no room for lights on Windows", async () => {
    fakeBridge("win32", fakeZoom(0.5).bridge);
    await mount(h(WindowChrome));
    expect(lightsRoom()).toBeNaN();
  });

  it("widens the narrowest sidebar by what the lights take more when zoomed out", async () => {
    localStorage.setItem("penguin.sidebarWidth", "200");
    const shell = fakeZoom(1);
    fakeBridge("darwin", shell.bridge);
    await mountAppWindow();
    await waitFor(() => named(en.nav.resizeSidebar).length > 0);
    const width = () =>
      Number.parseFloat(
        document
          .querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!
          .style.getPropertyValue("--sidebar-width"),
      );
    const floor = () => Number(named(en.nav.resizeSidebar)[0]!.getAttribute("aria-valuemin"));
    const narrowest = width();
    expect(floor()).toBe(narrowest);
    await shell.zoomTo(0.5);
    expect(width()).toBe(narrowest + 93);
    expect(floor()).toBe(narrowest + 93);
    await shell.zoomTo(1.5);
    expect(width()).toBe(narrowest);
    expect(floor()).toBe(narrowest);
  });

  it("offers back and forward only while the history has a page that way, and goes there", async () => {
    fakeBridge("win32");
    const history = fakeHistory({ canGoBack: false, canGoForward: false });
    const router = await mountAppWindow();
    await waitFor(() => band() !== null);
    expect(inBand(en.nav.back)!.disabled).toBe(true);
    expect(inBand(en.nav.forward)!.disabled).toBe(true);

    await history.move({ canGoBack: true, canGoForward: false });
    expect(inBand(en.nav.back)!.disabled).toBe(false);
    expect(inBand(en.nav.forward)!.disabled).toBe(true);
    await click(inBand(en.nav.back)!);
    expect(whereIs(router)).toBe("/chat");
  });

  it("keeps back and forward available when the Navigation API cannot be asked", async () => {
    fakeBridge("win32");
    await mountAppWindow();
    await waitFor(() => band() !== null);
    expect(inBand(en.nav.back)!.disabled).toBe(false);
    expect(inBand(en.nav.forward)!.disabled).toBe(false);
  });

  it("holds the toggle and search without a bridge, and nothing drags", async () => {
    fakeHistory({ canGoBack: true, canGoForward: true });
    await mountAppWindow();
    await waitFor(() => named(en.nav.collapseSidebar).length > 0);
    expect([...band()!.querySelectorAll("button")]).toEqual([
      ...named(en.nav.collapseSidebar),
      ...named(en.nav.search),
    ]);
    expect(document.querySelector("[data-window-drag]")).toBeNull();
    expect(named(en.nav.collapseSidebar)).toHaveLength(1);
    expect(named(en.nav.back)).toEqual([]);
  });
});
