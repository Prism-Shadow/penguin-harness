/**
 * The built-in browser's pages, hosted once for the whole app. AppLayout mounts this; the
 * detached /terminal window and the full-window workbench route do not, and only the desktop
 * app's main window has a `<webview>` element at all — everywhere else this renders nothing.
 *
 * Why here and not in the dock: a `<webview>` reloads its page whenever it is moved in the
 * DOM, and the dock's bodies move — between the right and bottom docks, in and out of the
 * narrow merged view, with every conversation switch. So the pages live in this one layer,
 * in creation order, never re-parented, and are laid OVER the dock's viewport slot by
 * coordinates (geometry.ts): the active tab covers the visible part of the slot, every other
 * page parks off-screen at a real size, so a page an agent works in while the dock is closed
 * keeps a desktop layout. A tab given a fixed page size (`resize`, by the user or an agent) is
 * laid out at that size wherever it is, and drawn scaled down to fit the slot, centred in it.
 * While a browser panel is on screen a frame loop follows its slot,
 * because the dock resizes, slides and moves with the layout around it and nothing announces
 * all of those. The pages have no stacking order of their own: the Chat window is its own
 * stacking context and this layer comes after it in the tree, so the page on screen (and the
 * agent ring over it) paints over everything in that window — a dock surface lifted to
 * fullscreen with the slot inside it included — and under every overlay in the portal root. A
 * surface of the OTHER dock lifted over the slot (the bottom dock climbing over the right one)
 * covers the page by geometry instead: the part it covers is cut from the page's frame, frame by
 * frame through its enter and exit animations. A slot whose window is not on screen (a workbench
 * tab shown over the Chat window) is not a visible slot at all, so its page parks.
 *
 * It also runs the lifecycle the server asks for over the user channel: `builtin_browser_open`
 * creates a page; as soon as the page's element knows its webContents id, the id claims the
 * request (the first window to claim wins, and a 409 removes this copy); `builtin_browser_close`
 * removes one. An agent opening a page or starting to act for the conversation on screen brings
 * the browser's dock tab up — once per conversation, so hiding it again is respected.
 *
 * And it keeps a tab while the conversation on screen shows the browser in its own docks (a
 * conversation switched to does not inherit the panel from the one left): a panel showing no
 * tab, the first time, after a restart or a reload of this window, or after the last tab closed,
 * opens the new-tab page at once. The homepage when one is set, a blank page otherwise. Out of
 * sight it opens nothing, so an agent closing the last tab leaves none until the panel is shown
 * again.
 *
 * While an agent's turn holds the tab on screen, the agent overlay (agent-overlay.tsx) lies over
 * the page area like the ring: the shield that catches the user's pointer while their input is
 * blocked, the floating operation bar with "Take control" and "Hand back to Agent"
 * (driving-bar.tsx), and the agent's cursor. They live here, not in the panel, because the page
 * paints over everything in the Chat window: only this layer draws over it.
 *
 * And it says once when the browser gets too heavy: each load warning the server starts giving
 * raises one toast, wherever the user is in the app; the toolbar's mark carries it after that.
 *
 * Every window, `<webview>` or not, follows the agent browser's state (BrowserFollower): the
 * user's own Chrome needs no page here, so a plain browser window offers the Browser panel too.
 * A backend switch or word on the user's Chrome is followed by a fresh status read, which brings
 * the chosen backend's tabs and settles what an event alone cannot (a revoked Chrome that was the
 * last one paired). While the agents drive Chrome the built-in pages stay hosted, out of sight.
 */
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";

import type { BuiltinBrowserLoadWarning } from "@prismshadow/penguin-server/api";
import { toastAttention } from "@prismshadow/penguin-ui";
import {
  currentDockScope,
  isTabShown,
  openEventStream,
  openPanel,
  toneInk,
} from "@prismshadow/penguin-web-plugin";
import { isBlankUrl } from "./address";
import { noteCursorEvent } from "./agent-cursor";
import { AgentOverlay, type OverlayView } from "./agent-overlay";
import { DrivingBar } from "./driving-bar";
import {
  claimGuest,
  closeBrowserTab,
  refreshBrowserSettings,
  refreshBrowserStatus,
} from "./browser-actions";
import {
  isBuiltinBrowserEvent,
  publishBuiltinBrowserEvent,
  publishBuiltinBrowserResync,
  subscribeBuiltinBrowserEvents,
  subscribeBuiltinBrowserResync,
} from "./browser-events";
import {
  activeTab,
  agentHoldsAlone,
  guestByKey,
  leaseOfTab,
  shouldReveal,
  type BrowserGuest,
  type BrowserState,
} from "./browser-state";
import { browserState, dispatchBrowser, subscribeBrowser } from "./browser-store";
import {
  DEFAULT_PARK_SIZE,
  PARK_LEFT,
  parkedPlacement,
  samePlacement,
  shownSize,
  sizedPlacement,
  slotPlacement,
  type Placement,
  type Rect,
  type Size,
} from "./geometry";
import { watchGuestId } from "./guest-id";
import { loadWarningText, newWarnings } from "./load";
import { forgetOnScreenReport, reportOnScreenTab } from "./on-screen-report";
import { yieldPointerToApp } from "./pointer-yield";
import { hasVisibleSlot, slotsVersion, subscribeSlots, visibleSlot } from "./slot-registry";
import { registerWebview, webviewSupported, type WebviewElement } from "./webview-registry";

/** The dock tab of the browser panel. */
const BROWSER_TAB = "builtin-browser";

/**
 * Status re-reads while the server says the browser cannot run (ms). A shell that was slow to
 * answer the server's handshake at startup counts as unavailable until the server asks again,
 * which it does on the next status request.
 */
const STATUS_RETRY_MS = [3_000, 10_000, 30_000] as const;

/** A page's clipping frame and the page inside it, parked until the first placement. */
const FRAME_STYLE: CSSProperties = {
  position: "fixed",
  left: PARK_LEFT,
  top: 0,
  width: DEFAULT_PARK_SIZE.width,
  height: DEFAULT_PARK_SIZE.height,
  overflow: "hidden",
};
const VIEW_STYLE: CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
  width: DEFAULT_PARK_SIZE.width,
  height: DEFAULT_PARK_SIZE.height,
  // A page with a fixed size is drawn scaled about its top left corner (geometry.ts).
  transformOrigin: "0 0",
};
const RING_STYLE: CSSProperties = { display: "none" };

interface PageHost {
  frame: HTMLDivElement | null;
  view: WebviewElement | null;
  /** What was last written to the two boxes; a frame that computes the same writes nothing. */
  applied: Placement | undefined;
  /** The size it parks at: the size it was last shown at, or the default. */
  parkSize: Size;
}

/** Each hosted page's boxes, by guest key. */
const hosts = new Map<string, PageHost>();

function hostFor(key: string): PageHost {
  let host = hosts.get(key);
  if (host === undefined) {
    host = {
      frame: null,
      view: null,
      applied: undefined,
      parkSize: DEFAULT_PARK_SIZE,
    };
    hosts.set(key, host);
  }
  return host;
}

/**
 * The boxes of dock surfaces lifted to fullscreen that do not hold the slot: what such a surface
 * covers of the slot is not on screen, whatever the page's own paint order.
 */
function coversOf(slot: HTMLElement): Rect[] {
  const covers: Rect[] = [];
  for (const box of document.querySelectorAll<HTMLElement>(
    "[data-fullscreen] > [data-dock-content]",
  )) {
    if (!box.contains(slot)) covers.push(toRect(box.getBoundingClientRect()));
  }
  return covers;
}

function toRect(box: DOMRect): Rect {
  return { left: box.left, top: box.top, width: box.width, height: box.height };
}

function writeRect(style: CSSStyleDeclaration, rect: Rect): void {
  style.left = `${rect.left}px`;
  style.top = `${rect.top}px`;
  style.width = `${rect.width}px`;
  style.height = `${rect.height}px`;
}

/** A tab's fixed page size, for the guest showing it; null while it fits the panel. */
function fixedSize(state: BrowserState, guest: BrowserGuest): Size | null {
  if (guest.tabId === null) return null;
  const viewport = state.tabs.find((tab) => tab.id === guest.tabId)?.viewport;
  return viewport === undefined ? null : { width: viewport.width, height: viewport.height };
}

/**
 * Lays every hosted page out for this frame: the active tab over the visible slot, unless its
 * page is blank or crashed (the panel's own surface shows then: the blank state, or the crash
 * with its Reload), and everything else parked. The ring and the agent overlay, when mounted,
 * frame the visible slot, blank or crashed page or not, and the overlay hears where the page is
 * drawn inside it (`view`, null without a page: the cursor then hides).
 * What a fullscreen surface of the other dock covers is cut away (coversOf). The server
 * hears which tab is on screen, none while the window is hidden: that tab runs at full speed, and
 * the parked ones may be throttled.
 */
function placePages(
  ring: HTMLDivElement | null,
  overlay: HTMLDivElement | null = null,
  view: { current: OverlayView | null } = { current: null },
): void {
  const state = browserState();
  const tab = state.backend === "builtin" ? activeTab(state) : null;
  const slot = tab === null ? null : visibleSlot();
  const onScreen =
    slot === null
      ? null
      : slotPlacement(
          toRect(slot.element.getBoundingClientRect()),
          slot.clips.map((clip) => toRect(clip.getBoundingClientRect())),
          DEFAULT_PARK_SIZE,
          coversOf(slot.element),
        );
  const showPage =
    onScreen !== null &&
    onScreen.shown &&
    tab !== null &&
    tab.crashed === undefined &&
    !(isBlankUrl(tab.url) && !tab.loading);
  reportOnScreenTab(
    showPage && tab !== null && document.visibilityState !== "hidden" ? tab.id : null,
  );
  for (const guest of state.guests) {
    const host = hosts.get(guest.key);
    if (host === undefined || host.frame === null || host.view === null) continue;
    const shown = showPage && onScreen !== null && guest.tabId !== null && guest.tabId === tab?.id;
    // A tab with a fixed size is that size on screen (scaled to fit) and parked alike.
    const fixed = fixedSize(state, guest);
    const placement =
      shown && onScreen !== null
        ? fixed === null
          ? onScreen
          : sizedPlacement(onScreen, fixed)
        : parkedPlacement(fixed ?? host.parkSize);
    host.parkSize = shownSize(placement) ?? host.parkSize;
    if (shown) {
      view.current = {
        left: placement.view.left,
        top: placement.view.top,
        scale: placement.scale,
        width: placement.view.width,
        height: placement.view.height,
      };
    }
    if (samePlacement(host.applied, placement)) continue;
    writeRect(host.frame.style, placement.frame);
    writeRect(host.view.style, placement.view);
    host.view.style.transform = placement.scale === 1 ? "" : `scale(${placement.scale})`;
    host.applied = placement;
  }
  // Over the page area whatever it shows: the bar and the shield belong to the lease, not to the
  // page, so a blank or crashed tab under a lease (the panel's own surface) is covered alike.
  for (const box of [ring, overlay]) {
    if (box === null) continue;
    if (onScreen !== null && onScreen.shown) {
      box.style.display = "";
      writeRect(box.style, onScreen.frame);
    } else {
      box.style.display = "none";
    }
  }
  if (!showPage) view.current = null;
}

/**
 * One hosted page. Memoised, and its element props never change after creation: React must
 * never touch the element again — a new `src` would navigate it, and a remount would reload it.
 */
const GuestPage = memo(function GuestPage({ guest }: { guest: BrowserGuest }) {
  const { key } = guest;

  const frameRef = useCallback(
    (element: HTMLDivElement) => {
      const host = hostFor(key);
      host.frame = element;
      host.applied = undefined;
      return () => {
        hosts.delete(key);
      };
    },
    [key],
  );

  const viewRef = useCallback(
    (element: HTMLWebViewElement) => {
      const view = element as WebviewElement;
      const host = hostFor(key);
      host.view = view;
      host.applied = undefined;
      registerWebview(key, view);
      // The tab id exists once the page has attached, and the request is claimed with it at
      // once (guest-id.ts): the claim brings the new tab to the front.
      const stopWatching = watchGuestId(view, (tabId) => {
        const current = guestByKey(browserState(), key);
        if (current !== null && current.tabId === null) void claimGuest(current, tabId);
      });
      // The page asked to close itself (window.close()).
      const close = () => {
        const tabId = guestByKey(browserState(), key)?.tabId ?? null;
        if (tabId !== null) closeBrowserTab(tabId);
      };
      // A press inside the page reaches the page alone, yet to the app it is a press outside
      // every open menu: replayed on the element as the page takes focus, the app's own
      // outside-press handlers close whatever was open.
      const pressedInside = () => {
        view.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      };
      view.addEventListener("close", close);
      view.addEventListener("focus", pressedInside);
      return () => {
        stopWatching();
        view.removeEventListener("close", close);
        view.removeEventListener("focus", pressedInside);
        registerWebview(key, null);
        host.view = null;
      };
    },
    [key],
  );

  return (
    <div ref={frameRef} data-testid="builtin-browser-page" data-guest={key} style={FRAME_STYLE}>
      {/* partition before src: the page's profile has to be set before its first load. */}
      <webview ref={viewRef} partition={guest.partition} src={guest.src} style={VIEW_STYLE} />
    </div>
  );
});

export function BuiltinBrowserLayer() {
  // Decided once: whether this window has the element does not change while it is open.
  const [supported] = useState(webviewSupported);
  return (
    <>
      <BrowserFollower host={supported} />
      {supported ? <LayerHost /> : null}
    </>
  );
}

/**
 * Every window: reads the status, opens the plugin's own `/api/builtin-browser/events` stream
 * (passing `host=1` only on desktop Electron windows that can host `<webview>` guests), re-reads
 * status after a backend switch, Chrome extension update, or stream reconnect. An agent opening a
 * page or starting to act for the conversation on screen brings the Browser panel up, once per
 * conversation. Unmounting (signing out) closes the stream and stops offering the browser.
 */
function BrowserFollower({ host }: { host: boolean }) {
  useEffect(() => {
    void refreshBrowserStatus();
    const revealed = new Set<string>();
    let openedOnce = false;
    const stopStream = openEventStream(
      host ? "/api/builtin-browser/events?host=1" : "/api/builtin-browser/events",
      {
        onEvent: (raw) => {
          if (raw !== null && typeof raw === "object" && isBuiltinBrowserEvent(raw)) {
            publishBuiltinBrowserEvent(raw);
          }
        },
        onOpen: () => {
          if (openedOnce) publishBuiltinBrowserResync();
          openedOnce = true;
        },
      },
    );
    const offEvents = subscribeBuiltinBrowserEvents((event) => {
      dispatchBrowser({ type: "event", event });
      noteCursorEvent(event, performance.now());
      if (event.type === "builtin_browser_backend" || event.type === "builtin_browser_extension") {
        void refreshBrowserStatus();
      }
      const conversation = currentDockScope();
      const onScreen = {
        conversation,
        browserShown:
          isTabShown(BROWSER_TAB) || (browserState().scope === conversation && hasVisibleSlot()),
      };
      if (shouldReveal(event, onScreen, revealed)) {
        revealed.add(conversation);
        openPanel(BROWSER_TAB);
      }
    });
    const offResync = subscribeBuiltinBrowserResync(() => {
      dispatchBrowser({ type: "resync" });
      void refreshBrowserStatus();
    });
    return () => {
      stopStream();
      offEvents();
      offResync();
      dispatchBrowser({ type: "unreachable" });
    };
  }, [host]);
  return null;
}

function LayerHost() {
  const state = useSyncExternalStore(subscribeBrowser, browserState);
  useSyncExternalStore(subscribeSlots, slotsVersion);
  const slotShown = hasVisibleSlot();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<OverlayView | null>(null);
  const place = useCallback(() => placePages(ringRef.current, overlayRef.current, viewRef), []);

  // This window hosts the built-in browser's pages from here on: read its settings, and re-read
  // them (and forget which tab the server was told is on screen) when the channel comes back
  // past its replay buffer. Unmounting (signing out) drops the pages, and the store forgets
  // them with it.
  useEffect(() => {
    dispatchBrowser({ type: "supported", supported: true });
    void refreshBrowserSettings();
    const offResync = subscribeBuiltinBrowserResync(() => {
      forgetOnScreenReport();
      void refreshBrowserSettings();
    });
    return () => {
      offResync();
      dispatchBrowser({ type: "supported", supported: false });
    };
  }, []);

  // A shell slow to answer the server's handshake reads as unavailable until it is asked again.
  const available = state.available || state.backend !== "builtin";
  useEffect(() => {
    if (available) return;
    let cancelled = false;
    let attempt = 0;
    let timer = 0;
    const schedule = () => {
      const delay = STATUS_RETRY_MS[attempt];
      if (cancelled || delay === undefined) return;
      attempt += 1;
      timer = window.setTimeout(() => void refreshBrowserStatus().then(schedule), delay);
    };
    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [available]);

  // A dock surface lifting off to cover the page, or returning, is the one change to the boxes
  // around a slot while it stays mounted: the dock's content box becomes fixed and its
  // placeholder stops clipping it. The clips are cached per slot (slot-registry.ts), and the dock
  // drops the caches itself at each step of its fullscreen phase,
  // once the step is in the DOM — not the store's flag, which flips before the exit animation has
  // run and says nothing when it ends; the frame loop below reads them afresh on its next tick.

  // After every render: a new page gets its boxes, and a switched tab moves at once.
  useLayoutEffect(() => place());

  // One toast for each load warning as the server starts giving it; while it stands, the
  // toolbar's mark says it, and a warning that clears and comes back is a new crossing.
  const warnings = state.metrics?.warnings;
  const warned = useRef<readonly BuiltinBrowserLoadWarning[]>([]);
  useEffect(() => {
    const next = warnings ?? [];
    const fresh = newWarnings(warned.current, next);
    warned.current = next;
    if (fresh.length === 0) return;
    const now = browserState();
    const text = loadWarningText(now.metrics, now.tabs.length);
    if (text !== null) toastAttention(text);
  }, [warnings]);

  // A window hidden or shown again (minimized, closed to the tray) changes what is on screen, and
  // a hidden window lays out no frames to notice it by.
  useEffect(() => {
    const changed = () => {
      place();
    };
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, [place]);

  // While a browser panel is on screen, follow its slot every frame.
  useEffect(() => {
    if (!slotShown) return;
    let frame = requestAnimationFrame(function tick() {
      place();
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [slotShown, place]);

  // The pages let the pointer through while the app holds a press or drags one of its pages.
  useEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    return yieldPointerToApp(root);
  }, []);

  // The agent-at-work ring frames the page on screen while an agent acts in that tab or its turn
  // holds it. The overlay is there while a turn holds it, whoever has control: the operation bar
  // always, and the cursor (with the shield while the user's input is blocked) while the agent has.
  const selected = activeTab(state);
  const lease = selected === null ? null : leaseOfTab(state, selected.id);
  const agentHolds = lease?.control === "agent";
  const ringShown =
    slotShown && selected !== null && (state.activity[selected.id] !== undefined || agentHolds);
  const overlayShown = slotShown && selected !== null && lease !== null;

  return (
    <div ref={rootRef} data-testid="builtin-browser-layer">
      {state.guests.map((guest) => (
        <GuestPage key={guest.key} guest={guest} />
      ))}
      {ringShown && (
        <div
          ref={ringRef}
          aria-hidden
          data-testid="builtin-browser-agent-ring"
          style={RING_STYLE}
          className={`browser-agent-ring pointer-events-none fixed ${toneInk.busy}`}
        />
      )}
      {overlayShown && selected !== null && (
        <AgentOverlay
          boxRef={overlayRef}
          view={viewRef}
          tabId={selected.id}
          shield={agentHoldsAlone(state, selected.id)}
          cursor={agentHolds}
          bar={<DrivingBar state={state} tabId={selected.id} />}
        />
      )}
    </div>
  );
}
