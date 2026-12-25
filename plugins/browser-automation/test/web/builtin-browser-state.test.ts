/**
 * The agent browser's state in a window (plugins/browser-automation/src/web/browser-state.ts): the
 * built-in browser's tab registry, the pages this window hosts, the agent's activity, the
 * homepage and the browser's load — driven by the user channel's events and the window's own
 * actions (claim, close, activate, settings read or saved, a new tab asked for) — and the rule
 * that keeps a tab open while the panel is on screen, which counts only the docks of the
 * conversation on screen (another conversation's panel showing opens nothing here). Then the
 * second backend, the user's own Chrome:
 *
 * - Given a server with no desktop shell, the Browser panel is offered in a window that cannot
 *   host a page, and the agents' backend is Chrome; given a server too old to name backends, the
 *   built-in rule alone decides.
 * - A desktop admin hears both backends' tab lists: each replaces only its own registry, so the
 *   built-in pages and their tabs survive a Chrome list and the other way round, and the
 *   built-in list does not make an unconnected Chrome look connected.
 * - A backend switch moves the window to the new backend as its entry last stood and drops the
 *   activity marks; a repeated switch changes nothing.
 * - The server's word on the user's Chrome: connected makes it drivable and names it, a
 *   disconnection does not (unless the admin's switch is why), a revoke of the Chrome shown
 *   takes it away, and every word is counted.
 * - Closing a Chrome tab here drops it at once and holds back a stale list, as built-in closes do.
 * - Chrome never gets the new-tab page by itself, and a link opens where the chosen backend can
 *   take it: the built-in browser while it runs here, Chrome while it is connected, else nowhere.
 *   A plain click on a link opens in the built-in browser only while it runs here and the user
 *   keeps the in-app choice; the status brings that choice, and the window's own change sets it.
 * - A refused status read stops offering the browser.
 * - Session switches show only their own tabs and remember each active page; background opens
 *   never replace the foreground page, and guest order/identity stay intact for playback.
 * - Pending opens belong to their original scope, so an empty incoming Session gets its own page.
 * - Draft adoption keeps pages and Project storage, including a pending popup; closing the last
 *   page cannot reveal another Session's page.
 *
 * Then the third backend, a server's own Chrome (hosted), and the state kept per server:
 *
 * - Hosted has a registry of its own; a status and a tab list on hosted fill it and leave the
 *   other two alone. A status that says Chrome did not start carries what it printed; a tab in
 *   the list is word that it runs after all.
 * - The Browser panel is offered where a server offers hosted, and a link opens in it while it
 *   can run.
 * - Each server has its own state: a machine's status and events land in that machine's state,
 *   never in this server's or another machine's, and a machine nothing was heard of reads as an
 *   empty state.
 */
import { describe, expect, it } from "vitest";
import type {
  BrowserBackendInfo,
  BrowserExtensionRecord,
  BuiltinBrowserMetrics,
  BuiltinBrowserServerEvent,
  BuiltinBrowserStatus,
  BuiltinBrowserTab,
} from "@prismshadow/penguin-server/api";
import {
  INITIAL_BROWSER_STATE,
  NO_BROWSER_SCOPE,
  activeTab,
  addressOf,
  browserOffered,
  chromeInfo,
  currentActivity,
  guestByKey,
  guestForTab,
  guestKey,
  hostedInfo,
  linkTarget,
  opensLinkClicks,
  reduceBrowser,
  shouldReveal,
  shownActiveTab,
  shownTabs,
  tabBusy,
  canOfferFirstTab,
  type BrowserAction,
  type BrowserState,
} from "../../src/web/browser-state";

function tab(id: number, over: Partial<BuiltinBrowserTab> = {}): BuiltinBrowserTab {
  return {
    id,
    url: `https://example.com/${id}`,
    title: `Page ${id}`,
    loading: false,
    canGoBack: false,
    canGoForward: false,
    ...over,
  };
}

/** A status's backend fields, as a desktop server answers them for its admin. */
const BUILTIN = {
  backend: "builtin" as const,
  backends: [{ backend: "builtin" as const, available: true }],
};

function run(state: BrowserState, ...actions: BrowserAction[]): BrowserState {
  return actions.reduce(reduceBrowser, state);
}

const event = (e: BuiltinBrowserServerEvent): BrowserAction => ({ type: "event", event: e });

const open = (requestId: string, over: Partial<{ url: string; activate: boolean }> = {}) =>
  event({
    type: "builtin_browser_open",
    requestId,
    url: over.url ?? "https://example.com/",
    activate: over.activate ?? true,
  });

/** The docks on screen: `conversation`'s arrangement, showing the browser panel or not. */
const docks = (conversation: string, browserShown = true) => ({ conversation, browserShown });
const SHOWN = docks(NO_BROWSER_SCOPE);
const HIDDEN = docks(NO_BROWSER_SCOPE, false);

/** A desktop window whose server said the browser is available, with no tabs yet. */
const READY = run(
  INITIAL_BROWSER_STATE,
  { type: "supported", supported: true },
  { type: "status", status: { available: true, ...BUILTIN, tabs: [], activeTabId: null } },
);

describe("availability", () => {
  it("offers the browser only where it can be hosted and the server can drive it", () => {
    expect(browserOffered(INITIAL_BROWSER_STATE)).toBe(false);
    expect(browserOffered(READY)).toBe(true);
    const shellTooOld = reduceBrowser(READY, {
      type: "status",
      status: {
        available: false,
        reason: "shell_unsupported",
        ...BUILTIN,
        tabs: [],
        activeTabId: null,
      },
    });
    expect(browserOffered(shellTooOld)).toBe(false);
    expect(shellTooOld.reason).toBe("shell_unsupported");
    // A plain browser tab: the server may be fine, but there is no <webview> here.
    const noWebview = reduceBrowser(INITIAL_BROWSER_STATE, {
      type: "status",
      status: { available: true, ...BUILTIN, tabs: [], activeTabId: null },
    });
    expect(browserOffered(noWebview)).toBe(false);
  });

  it("stops offering it when the status is refused", () => {
    expect(browserOffered(reduceBrowser(READY, { type: "unreachable" }))).toBe(false);
  });

  it("takes the registry from the status", () => {
    const state = reduceBrowser(READY, {
      type: "status",
      status: { available: true, ...BUILTIN, tabs: [tab(3), tab(5)], activeTabId: 5 },
    });
    expect(state.tabs.map((t) => t.id)).toEqual([3, 5]);
    expect(activeTab(state)?.id).toBe(5);
  });
});

describe("pages this window hosts", () => {
  it("creates a page for an open request, keyed by the request", () => {
    const state = run(READY, open("r1", { url: "https://amazon.com/" }));
    expect(state.guests).toEqual([
      {
        key: guestKey("r1"),
        scope: "~none",
        partition: "persist:penguin-browser",
        src: "https://amazon.com/",
        requestId: "r1",
        tabId: null,
        activate: true,
      },
    ]);
  });

  it("starts a page asked for with no address on the blank page", () => {
    expect(run(READY, open("r1", { url: "" })).guests[0]?.src).toBe("about:blank");
  });

  it("creates one page per request, however often the event arrives", () => {
    expect(run(READY, open("r1"), open("r1")).guests).toHaveLength(1);
  });

  it("creates nothing in a window that cannot host a page", () => {
    const plain = { ...READY, supported: false };
    expect(run(plain, open("r1")).guests).toEqual([]);
  });

  it("only ever appends pages, so none is moved in the DOM", () => {
    const state = run(READY, open("a"), open("b"), open("c"));
    expect(state.guests.map((g) => g.requestId)).toEqual(["a", "b", "c"]);
    const afterClose = run(
      state,
      { type: "attached", key: guestKey("b"), tabId: 12 },
      { type: "closed", tabId: 12 },
      open("d"),
    );
    expect(afterClose.guests.map((g) => g.requestId)).toEqual(["a", "c", "d"]);
  });

  it("learns a page's tab id once, and gives one tab id to one page", () => {
    const state = run(
      READY,
      open("a"),
      open("b"),
      { type: "attached", key: guestKey("a"), tabId: 7 },
      { type: "attached", key: guestKey("a"), tabId: 99 },
      { type: "attached", key: guestKey("b"), tabId: 7 },
    );
    expect(guestByKey(state, guestKey("a"))?.tabId).toBe(7);
    expect(guestByKey(state, guestKey("b"))?.tabId).toBeNull();
    expect(guestForTab(state, 7)?.requestId).toBe("a");
    expect(guestForTab(state, null)).toBeNull();
  });

  it("drops its copy when another window claimed the request first", () => {
    const state = run(READY, open("a"), { type: "rejected", key: guestKey("a") });
    expect(state.guests).toEqual([]);
  });

  it("forgets every page when it stops hosting (signing out unmounts the layer)", () => {
    const state = run(READY, open("a"), { type: "supported", supported: false });
    expect(state.guests).toEqual([]);
  });
});

describe("tabs and closing", () => {
  const withTabs = run(
    READY,
    open("a"),
    { type: "attached", key: guestKey("a"), tabId: 1 },
    open("b"),
    { type: "attached", key: guestKey("b"), tabId: 2 },
    event({
      type: "builtin_browser_tabs",
      backend: "builtin",
      tabs: [tab(1), tab(2)],
      activeTabId: 2,
    }),
  );

  it("replaces the registry whole on every tabs event", () => {
    const next = reduceBrowser(
      withTabs,
      event({
        type: "builtin_browser_tabs",
        backend: "builtin",
        tabs: [tab(2, { title: "Renamed" })],
        activeTabId: 2,
      }),
    );
    expect(next.tabs).toEqual([tab(2, { title: "Renamed" })]);
  });

  it("removes a tab the server closed, page and all", () => {
    const next = reduceBrowser(withTabs, event({ type: "builtin_browser_close", tabId: 2 }));
    expect(next.tabs.map((t) => t.id)).toEqual([1]);
    expect(next.guests.map((g) => g.tabId)).toEqual([1]);
    expect(next.activeTabId).toBe(1);
  });

  it("closes a tab here at once, and keeps a stale snapshot from bringing it back", () => {
    const closed = reduceBrowser(withTabs, { type: "closed", tabId: 2 });
    expect(closed.tabs.map((t) => t.id)).toEqual([1]);
    expect(closed.guests.map((g) => g.tabId)).toEqual([1]);
    expect(closed.activeTabId).toBe(1);
    // A snapshot published before the close still lists tab 2.
    const stale = reduceBrowser(
      closed,
      event({
        type: "builtin_browser_tabs",
        backend: "builtin",
        tabs: [tab(1), tab(2)],
        activeTabId: 2,
      }),
    );
    expect(stale.tabs.map((t) => t.id)).toEqual([1]);
    expect(stale.activeTabId).toBeNull();
    // Once the server stops listing it, the tab id is no longer held back.
    const settled = reduceBrowser(
      stale,
      event({ type: "builtin_browser_tabs", backend: "builtin", tabs: [tab(1)], activeTabId: 1 }),
    );
    expect(settled.closing).toEqual([]);
    expect(settled.activeTabId).toBe(1);
  });

  it("brings a tab to the front here before the server confirms", () => {
    const next = reduceBrowser(withTabs, { type: "activated", tabId: 1 });
    expect(activeTab(next)?.id).toBe(1);
    expect(reduceBrowser(next, { type: "activated", tabId: 1 })).toBe(next);
  });
});

describe("agent activity", () => {
  const busy = (tabId: number, on: boolean, sessionId?: string) =>
    event({
      type: "builtin_browser_activity",
      tabId,
      busy: on,
      action: "scan",
      ...(sessionId !== undefined ? { sessionId } : {}),
    });

  it("marks a tab while an agent acts in it", () => {
    const state = run(READY, { type: "scope", scope: "s1" }, busy(4, true, "s1"));
    expect(tabBusy(state, 4)).toBe(true);
    expect(currentActivity(state)).toEqual({ action: "scan", sessionId: "s1" });
    const done = reduceBrowser(state, busy(4, false));
    expect(tabBusy(done, 4)).toBe(false);
    expect(currentActivity(done)).toBeNull();
  });

  it("names the active tab's activity first", () => {
    const state = run(
      READY,
      event({
        type: "builtin_browser_tabs",
        backend: "builtin",
        tabs: [tab(1), tab(2)],
        activeTabId: 2,
      }),
      busy(1, true),
      event({
        type: "builtin_browser_activity",
        tabId: 2,
        busy: true,
        action: "click",
      }),
    );
    expect(currentActivity(state)?.action).toBe("click");
  });

  it("keeps the state as it is for the pointer gestures of an action it already shows", () => {
    const state = run(READY, { type: "scope", scope: "s1" }, busy(4, true, "s1"));
    const gesture = event({
      type: "builtin_browser_activity",
      tabId: 4,
      busy: true,
      action: "scan",
      sessionId: "s1",
      pointer: { kind: "move", points: [{ x: 1, y: 2, at: 0 }] },
    });
    expect(reduceBrowser(state, gesture)).toBe(state);
  });

  it("drops the marks of a closed tab, and every mark on a resync", () => {
    const state = run(READY, busy(1, true), busy(2, true));
    expect(tabBusy(reduceBrowser(state, { type: "closed", tabId: 1 }), 1)).toBe(false);
    expect(currentActivity(reduceBrowser(state, { type: "resync" }))).toBeNull();
  });
});

describe("shouldReveal", () => {
  const onScreen = { conversation: "s1", browserShown: false };
  const opened = (sessionId?: string): BuiltinBrowserServerEvent => ({
    type: "builtin_browser_open",
    requestId: "r",
    url: "https://example.com/",
    activate: true,
    ...(sessionId !== undefined ? { sessionId } : {}),
  });
  const acting = (busy: boolean, sessionId = "s1"): BuiltinBrowserServerEvent => ({
    type: "builtin_browser_activity",
    tabId: 1,
    busy,
    action: "navigate",
    sessionId,
  });

  it("brings the browser up for the conversation on screen", () => {
    expect(shouldReveal(opened("s1"), onScreen, new Set())).toBe(true);
    expect(shouldReveal(acting(true), onScreen, new Set())).toBe(true);
  });

  it("leaves it alone for another conversation, no conversation, or a finished step", () => {
    expect(shouldReveal(opened("s2"), onScreen, new Set())).toBe(false);
    expect(shouldReveal(opened(), onScreen, new Set())).toBe(false);
    expect(shouldReveal(acting(false), onScreen, new Set())).toBe(false);
    expect(shouldReveal({ type: "builtin_browser_close", tabId: 1 }, onScreen, new Set())).toBe(
      false,
    );
  });

  it("does nothing while the browser is already showing", () => {
    expect(shouldReveal(acting(true), { ...onScreen, browserShown: true }, new Set())).toBe(false);
  });

  it("brings it up once per conversation, so hiding it again is respected", () => {
    expect(shouldReveal(acting(true), onScreen, new Set(["s1"]))).toBe(false);
  });
});

describe("settings", () => {
  it("has no homepage until the server names one, and follows it being cleared", () => {
    expect(READY.homepage).toBeNull();
    const set = reduceBrowser(READY, {
      type: "settings",
      settings: { homepage: "https://example.com/start" },
    });
    expect(set.homepage).toBe("https://example.com/start");
    const cleared = reduceBrowser(set, { type: "settings", settings: { homepage: null } });
    expect(cleared.homepage).toBeNull();
  });

  it("keeps the same state object when nothing changed, so nothing re-renders", () => {
    expect(reduceBrowser(READY, { type: "settings", settings: { homepage: null } })).toBe(READY);
  });

  it("keeps the homepage across the window's other changes", () => {
    const set = reduceBrowser(READY, {
      type: "settings",
      settings: { homepage: "https://example.com/start" },
    });
    const after = run(set, open("r1"), { type: "resync" }, { type: "supported", supported: false });
    expect(after.homepage).toBe("https://example.com/start");
  });
});

describe("load", () => {
  const heavy: BuiltinBrowserMetrics = {
    at: 1,
    tabs: [
      { tabId: 1, memoryKB: 1_400_000, cpuPercent: 3 },
      { tabId: 2, memoryKB: 300_000, cpuPercent: 0 },
    ],
    totalKB: 1_700_000,
    warnings: ["memory"],
    heavyTabIds: [1, 2],
  };

  it("has no measurement until the first one, then follows each", () => {
    expect(READY.metrics).toBeNull();
    const warned = run(READY, event({ type: "builtin_browser_metrics", metrics: heavy }));
    expect(warned.metrics).toEqual(heavy);
    const calm = { ...heavy, at: 2, totalKB: 500_000, warnings: [], heavyTabIds: [] };
    expect(run(warned, event({ type: "builtin_browser_metrics", metrics: calm })).metrics).toEqual(
      calm,
    );
  });

  it("takes the status's measurement, and keeps the last one when a status has none", () => {
    const status = { available: true, ...BUILTIN, tabs: [tab(1), tab(2)], activeTabId: 1 };
    const read = run(READY, { type: "status", status: { ...status, metrics: heavy } });
    expect(read.metrics).toEqual(heavy);
    expect(run(read, { type: "status", status }).metrics).toEqual(heavy);
  });

  it("shows a crashed tab as the server reports it", () => {
    const state = run(
      READY,
      event({
        type: "builtin_browser_tabs",
        backend: "builtin",
        tabs: [tab(4, { crashed: "oom" })],
        activeTabId: 4,
      }),
    );
    expect(activeTab(state)?.crashed).toBe("oom");
  });
});

describe("the new-tab page", () => {
  const listed = (...tabs: BuiltinBrowserTab[]) =>
    event({
      type: "builtin_browser_tabs",
      backend: "builtin",
      tabs,
      activeTabId: tabs.at(-1)?.id ?? null,
    });

  it("is opened for a panel on screen with no tab: the first time, or after a restart", () => {
    expect(canOfferFirstTab(READY, SHOWN)).toBe(true);
  });

  it("is not opened out of sight, or where the browser cannot be used", () => {
    expect(canOfferFirstTab(READY, HIDDEN)).toBe(false);
    expect(canOfferFirstTab(INITIAL_BROWSER_STATE, SHOWN)).toBe(false);
    expect(canOfferFirstTab(reduceBrowser(READY, { type: "unreachable" }), SHOWN)).toBe(false);
  });

  it("is opened only for the conversation whose own docks show the browser", () => {
    const incoming = run(READY, { type: "scope", scope: "b" });
    // Switching away from a conversation that showed it: its panel is still mounted for a
    // render, but the docks on screen are the incoming one's, and they do not show the browser.
    expect(canOfferFirstTab(incoming, docks("b", false))).toBe(false);
    expect(canOfferFirstTab(incoming, docks("a"))).toBe(false);
    expect(canOfferFirstTab(incoming, docks("b"))).toBe(true);
  });

  it("is not opened beside a tab that is open", () => {
    expect(canOfferFirstTab(run(READY, listed(tab(1))), SHOWN)).toBe(false);
  });

  it("is not opened beside a tab on its way", () => {
    // Asked for by any window, the agent or a page: the page is being created here.
    const creating = run(READY, open("r1"));
    expect(canOfferFirstTab(creating, SHOWN)).toBe(false);
    // Claimed, not yet in the registry.
    const claimed = run(creating, { type: "attached", key: guestKey("r1"), tabId: 4 });
    expect(canOfferFirstTab(claimed, SHOWN)).toBe(false);
    // This window's own request, before the server has asked it for the page.
    const asking = reduceBrowser(READY, { type: "opening", delta: 1 });
    expect(canOfferFirstTab(asking, SHOWN)).toBe(false);
    expect(canOfferFirstTab(reduceBrowser(asking, { type: "opening", delta: -1 }), SHOWN)).toBe(
      true,
    );
  });

  it("replaces the last tab once it closes, however it closed", () => {
    const one = run(
      READY,
      open("r1"),
      { type: "attached", key: guestKey("r1"), tabId: 4 },
      listed(tab(4)),
    );
    expect(canOfferFirstTab(one, SHOWN)).toBe(false);
    // Its × here, or the agent's close through the server.
    expect(canOfferFirstTab(reduceBrowser(one, { type: "closed", tabId: 4 }), SHOWN)).toBe(true);
    const byAgent = run(one, event({ type: "builtin_browser_close", tabId: 4 }));
    expect(canOfferFirstTab(byAgent, SHOWN)).toBe(true);
    // Closed while the panel was out of sight: nothing until it is shown again.
    expect(canOfferFirstTab(byAgent, HIDDEN)).toBe(false);
  });

  it("counts this window's requests on their way, and never below none", () => {
    const twice = run(
      READY,
      { type: "opening", delta: 1 },
      { type: "opening", delta: 1 },
      { type: "opening", delta: -1 },
    );
    expect(twice.opening).toBe(1);
    expect(run(READY, { type: "opening", delta: -1 }).opening).toBe(0);
  });
});

describe("the address a tab shows", () => {
  const home = "https://home.example/";

  it("is the address its page was opened at while the first page is on its way", () => {
    const opening = tab(4, { url: "", title: "", loading: true });
    const state = run(
      READY,
      open("r1", { url: home }),
      { type: "attached", key: guestKey("r1"), tabId: 4 },
      event({ type: "builtin_browser_tabs", backend: "builtin", tabs: [opening], activeTabId: 4 }),
    );
    expect(addressOf(state, opening)).toBe(home);
  });

  it("is the page's own once it committed, and blank for a blank new tab", () => {
    const loaded = tab(4, { url: "https://home.example/welcome", loading: true });
    const state = run(READY, open("r1", { url: home }), {
      type: "attached",
      key: guestKey("r1"),
      tabId: 4,
    });
    expect(addressOf(state, loaded)).toBe("https://home.example/welcome");
    const blank = run(READY, open("r2", { url: "about:blank" }), {
      type: "attached",
      key: guestKey("r2"),
      tabId: 5,
    });
    expect(addressOf(blank, tab(5, { url: "", title: "", loading: true }))).toBe("");
  });

  it("is the registry's for a tab whose page this window does not host", () => {
    expect(addressOf(READY, tab(8, { url: "", title: "", loading: true }))).toBe("");
  });
});

// ------------------------------------------------------------------- the user's own Chrome

const CHROME_130: BrowserExtensionRecord = {
  id: "ext-1",
  name: "Chrome 130 on macOS",
  version: "0.2.13",
  createdAt: "2026-10-02T08:00:00.000Z",
  lastSeenAt: "2026-10-02T09:00:00.000Z",
  connected: true,
};

const chromeEntry = (over: Partial<BrowserBackendInfo> = {}): BrowserBackendInfo => ({
  backend: "chrome",
  available: true,
  extension: {
    id: CHROME_130.id,
    name: CHROME_130.name,
    version: CHROME_130.version,
    connected: true,
    lastSeenAt: CHROME_130.lastSeenAt,
  },
  ...over,
});

const UNPAIRED = chromeEntry({
  available: false,
  reason: "extension_not_paired",
  extension: undefined,
});
const DISCONNECTED = chromeEntry({
  available: false,
  reason: "extension_disconnected",
  extension: { ...chromeEntry().extension!, connected: false },
});

/** GET /status as a server answers it for one backend among `backends`. */
const status = (
  backend: "builtin" | "chrome",
  backends: BrowserBackendInfo[],
  tabs: BuiltinBrowserTab[] = [],
  activeTabId: number | null = null,
): BuiltinBrowserStatus => {
  const entry = backends.find((b) => b.backend === backend);
  return {
    available: entry?.available === true,
    ...(entry?.reason !== undefined ? { reason: entry.reason } : {}),
    backend,
    backends,
    tabs,
    activeTabId,
  };
};

const chromeTabs = (tabs: BuiltinBrowserTab[], activeTabId: number | null) =>
  event({ type: "builtin_browser_tabs", backend: "chrome", tabs, activeTabId });

/** A plain browser window against a server with no desktop shell, its Chrome connected. */
const WEB_CONNECTED = run(INITIAL_BROWSER_STATE, {
  type: "status",
  status: status("chrome", [chromeEntry()], [tab(1201)], 1201),
});

/** The desktop app's window for its admin, on the built-in browser, its Chrome connected too. */
const DESKTOP = run(
  READY,
  {
    type: "status",
    status: status("builtin", [{ backend: "builtin", available: true }, chromeEntry()]),
  },
  open("a"),
  { type: "attached", key: guestKey("a"), tabId: 3 },
  event({ type: "builtin_browser_tabs", backend: "builtin", tabs: [tab(3)], activeTabId: 3 }),
);

describe("where the browser is offered", () => {
  it("offers the panel without a page host when the server has the user's Chrome, even unpaired", () => {
    const web = reduceBrowser(INITIAL_BROWSER_STATE, {
      type: "status",
      status: status("chrome", [UNPAIRED]),
    });
    expect(web.supported).toBe(false);
    expect(web.backend).toBe("chrome");
    expect(browserOffered(web)).toBe(true);
    expect(chromeInfo(web)?.reason).toBe("extension_not_paired");
    expect(linkTarget(web)).toBeNull();
  });

  it("falls back to the built-in rule alone for a server too old to name its backends", () => {
    const old = { available: true, tabs: [], activeTabId: null } as unknown as BuiltinBrowserStatus;
    const desktop = run(
      INITIAL_BROWSER_STATE,
      { type: "supported", supported: true },
      {
        type: "status",
        status: old,
      },
    );
    expect(desktop.backend).toBe("builtin");
    expect(browserOffered(desktop)).toBe(true);
    expect(
      browserOffered(reduceBrowser(INITIAL_BROWSER_STATE, { type: "status", status: old })),
    ).toBe(false);
  });

  it("stops offering it once the status is refused", () => {
    expect(browserOffered(reduceBrowser(WEB_CONNECTED, { type: "unreachable" }))).toBe(false);
  });
});

describe("two registries", () => {
  it("takes the Chrome tabs from a status on Chrome, leaving the built-in registry alone", () => {
    expect(shownTabs(WEB_CONNECTED).tabs.map((t) => t.id)).toEqual([1201]);
    expect(shownActiveTab(WEB_CONNECTED)?.id).toBe(1201);
    expect(WEB_CONNECTED.tabs).toEqual([]);
  });

  it("keeps the built-in tabs and pages when the user's Chrome reports its list, and the other way round", () => {
    const heard = reduceBrowser(DESKTOP, chromeTabs([tab(1201), tab(1202)], 1202));
    expect(heard.tabs.map((t) => t.id)).toEqual([3]);
    expect(heard.guests.map((g) => g.tabId)).toEqual([3]);
    expect(activeTab(heard)?.id).toBe(3);
    expect(heard.chrome.tabs.map((t) => t.id)).toEqual([1201, 1202]);
    const back = reduceBrowser(
      heard,
      event({
        type: "builtin_browser_tabs",
        backend: "builtin",
        tabs: [tab(3), tab(4)],
        activeTabId: 4,
      }),
    );
    expect(back.chrome.tabs.map((t) => t.id)).toEqual([1201, 1202]);
    expect(back.tabs.map((t) => t.id)).toEqual([3, 4]);
  });

  it("does not take a built-in list as word that an unconnected Chrome runs", () => {
    const onChrome = run(DESKTOP, {
      type: "status",
      status: status("chrome", [{ backend: "builtin", available: true }, DISCONNECTED]),
    });
    expect(onChrome.available).toBe(false);
    const heard = reduceBrowser(
      onChrome,
      event({ type: "builtin_browser_tabs", backend: "builtin", tabs: [tab(3)], activeTabId: 3 }),
    );
    expect(heard.available).toBe(false);
    expect(heard.reason).toBe("extension_disconnected");
  });

  it("closes a Chrome tab here at once, and keeps a stale list from bringing it back", () => {
    const two = reduceBrowser(WEB_CONNECTED, chromeTabs([tab(1201), tab(1202)], 1202));
    const closed = reduceBrowser(two, { type: "chrome-closed", tabId: 1202 });
    expect(closed.chrome.tabs.map((t) => t.id)).toEqual([1201]);
    expect(closed.chrome.activeTabId).toBe(1201);
    const stale = reduceBrowser(closed, chromeTabs([tab(1201), tab(1202)], 1202));
    expect(stale.chrome.tabs.map((t) => t.id)).toEqual([1201]);
    expect(reduceBrowser(stale, chromeTabs([tab(1201)], 1201)).chrome.closing).toEqual([]);
  });

  it("brings a Chrome tab to the front here, not a built-in one", () => {
    const two = reduceBrowser(DESKTOP, chromeTabs([tab(1201), tab(1202)], 1202));
    const picked = reduceBrowser(two, { type: "activated", tabId: 1201, backend: "chrome" });
    expect(picked.chrome.activeTabId).toBe(1201);
    expect(picked.activeTabId).toBe(3);
  });
});

describe("switching backends", () => {
  it("moves to the new backend as its entry last stood, and drops the activity marks", () => {
    const busy = reduceBrowser(
      DESKTOP,
      event({ type: "builtin_browser_activity", tabId: 3, busy: true, action: "scan" }),
    );
    const moved = reduceBrowser(
      busy,
      event({ type: "builtin_browser_backend", backend: "chrome" }),
    );
    expect(moved.backend).toBe("chrome");
    expect(moved.available).toBe(true);
    expect(moved.activity).toEqual({});
    // The built-in pages stay hosted, out of sight.
    expect(moved.guests.map((g) => g.tabId)).toEqual([3]);
    expect(
      reduceBrowser(moved, event({ type: "builtin_browser_backend", backend: "chrome" })),
    ).toBe(moved);
  });

  it("names the active Chrome tab's activity once the agents drive Chrome", () => {
    const onChrome = run(
      WEB_CONNECTED,
      event({ type: "builtin_browser_activity", tabId: 1201, busy: true, action: "exec" }),
    );
    expect(currentActivity(onChrome)?.action).toBe("exec");
  });

  it("never opens the new-tab page in the user's Chrome", () => {
    const desktopOnChrome = reduceBrowser(
      { ...READY, backends: [{ backend: "builtin", available: true }, chromeEntry()] },
      event({ type: "builtin_browser_backend", backend: "chrome" }),
    );
    expect(canOfferFirstTab(desktopOnChrome, SHOWN)).toBe(false);
    expect(canOfferFirstTab(WEB_CONNECTED, SHOWN)).toBe(false);
  });
});

describe("the server's word on the user's Chrome", () => {
  const extension = (
    state: "connected" | "disconnected" | "replaced" | "revoked",
    record: BrowserExtensionRecord = CHROME_130,
  ) => event({ type: "builtin_browser_extension", state, extension: record });

  it("makes a Chrome that connects drivable and names it, and counts every word", () => {
    const waiting = reduceBrowser(INITIAL_BROWSER_STATE, {
      type: "status",
      status: status("chrome", [DISCONNECTED]),
    });
    const connected = reduceBrowser(waiting, extension("connected"));
    expect(connected.available).toBe(true);
    expect(chromeInfo(connected)?.extension?.name).toBe("Chrome 130 on macOS");
    expect(connected.extension).toEqual({ seq: 1, last: "connected" });
    expect(linkTarget(connected)).toBe("chrome");
  });

  it("makes a Chrome that went away undrivable, still named, and an admin's switch stays the reason", () => {
    const gone = reduceBrowser(
      WEB_CONNECTED,
      extension("disconnected", { ...CHROME_130, connected: false }),
    );
    expect(gone.available).toBe(false);
    expect(gone.reason).toBe("extension_disconnected");
    expect(chromeInfo(gone)?.extension?.connected).toBe(false);
    const switchedOff = run(
      INITIAL_BROWSER_STATE,
      {
        type: "status",
        status: status("chrome", [chromeEntry({ available: false, reason: "extension_disabled" })]),
      },
      extension("disconnected"),
    );
    expect(switchedOff.reason).toBe("extension_disabled");
  });

  it("takes a revoked Chrome away when it is the one shown, and leaves it when another was revoked", () => {
    const revoked = reduceBrowser(WEB_CONNECTED, extension("revoked"));
    expect(revoked.available).toBe(false);
    expect(chromeInfo(revoked)?.extension).toBeUndefined();
    const other = reduceBrowser(
      WEB_CONNECTED,
      extension("revoked", { ...CHROME_130, id: "ext-2" }),
    );
    expect(other.available).toBe(true);
    expect(other.extension.seq).toBe(1);
  });

  it("names the Chrome that replaced another and waits for it to connect", () => {
    const replaced = reduceBrowser(
      WEB_CONNECTED,
      extension("replaced", {
        ...CHROME_130,
        id: "ext-2",
        name: "Chrome 131 on Linux",
        connected: false,
      }),
    );
    expect(chromeInfo(replaced)?.extension?.name).toBe("Chrome 131 on Linux");
    expect(replaced.available).toBe(true);
  });
});

describe("where a link opens", () => {
  it("opens in the built-in browser while it runs here, else in a connected Chrome, else nowhere", () => {
    expect(linkTarget(DESKTOP)).toBe("builtin");
    expect(linkTarget(WEB_CONNECTED)).toBe("chrome");
    const gone = reduceBrowser(
      WEB_CONNECTED,
      event({ type: "builtin_browser_extension", state: "disconnected" }),
    );
    expect(linkTarget(gone)).toBeNull();
  });

  it("takes a plain click in the built-in browser only while it runs here and the user keeps the in-app choice", () => {
    expect(DESKTOP.links).toBe("builtin");
    expect(opensLinkClicks(DESKTOP)).toBe(true);
    // The agents' Chrome is no in-app browser: the click keeps its new tab.
    expect(opensLinkClicks(WEB_CONNECTED)).toBe(false);
    const chose = reduceBrowser(DESKTOP, { type: "links", links: "system" });
    expect(opensLinkClicks(chose)).toBe(false);
    expect(reduceBrowser(chose, { type: "links", links: "system" })).toBe(chose);
  });

  it("follows the choice the status brings, and keeps the one it has when an older server names none", () => {
    const stored = reduceBrowser(DESKTOP, {
      type: "status",
      status: { ...status("builtin", [{ backend: "builtin", available: true }]), links: "system" },
    });
    expect(stored.links).toBe("system");
    const older = reduceBrowser(stored, {
      type: "status",
      status: status("builtin", [{ backend: "builtin", available: true }]),
    });
    expect(older.links).toBe("system");
  });
});

describe("conversation browser scopes", () => {
  const owned = (id: number, sessionId: string) => tab(id, { sessionId });
  const snapshot = (tabs: BuiltinBrowserTab[], activeTabId: number) =>
    event({ type: "builtin_browser_tabs", backend: "builtin", tabs, activeTabId });

  it("switches only the visible pages and remembers active tabs without changing guests", () => {
    let state = run(
      READY,
      { type: "scope", scope: "a" },
      event({
        type: "builtin_browser_open",
        requestId: "a1",
        sessionId: "a",
        url: "https://a.test",
        activate: true,
      }),
      { type: "attached", key: guestKey("a1"), tabId: 1 },
      snapshot([owned(1, "a"), owned(2, "a"), owned(3, "b")], 1),
    );
    const guest = state.guests[0];
    expect(shownTabs(state).tabs.map((tab) => tab.id)).toEqual([1, 2]);
    state = run(
      state,
      { type: "scope", scope: "b" },
      { type: "activated", tabId: 3 },
      { type: "scope", scope: "a" },
    );
    expect(activeTab(state)?.id).toBe(1);
    state = run(state, snapshot([owned(1, "a"), owned(2, "a"), owned(3, "b"), owned(4, "b")], 4));
    expect(activeTab(state)?.id).toBe(1);
    expect(state.guests[0]).toBe(guest);
    state = run(state, { type: "closed", tabId: 1 });
    expect(activeTab(state)?.id).toBe(2);
    state = run(state, { type: "closed", tabId: 2 });
    expect(activeTab(state)).toBeNull();
    expect(shownTabs(state).tabs).toEqual([]);
    expect(canOfferFirstTab(state, docks(state.scope))).toBe(true);
  });

  it("counts outstanding opens in the scope that requested them", () => {
    let state = run(
      READY,
      { type: "scope", scope: "a" },
      { type: "opening", delta: 1, scope: "a" },
    );
    expect(canOfferFirstTab(state, docks(state.scope))).toBe(false);
    state = run(state, { type: "scope", scope: "b" });
    expect(canOfferFirstTab(state, docks(state.scope))).toBe(true);
    state = run(
      state,
      event({
        type: "builtin_browser_open",
        requestId: "slow-a",
        sessionId: "a",
        activate: true,
        url: "https://a.test",
      }),
    );
    expect(canOfferFirstTab(state, docks(state.scope))).toBe(true);
    state = run(state, { type: "opening", delta: -1, scope: "a" }, { type: "scope", scope: "a" });
    expect(canOfferFirstTab(state, docks(state.scope))).toBe(false);
  });

  it("adopts draft pages and a pending popup without replacing elements or storage", () => {
    const partition = "persist:penguin-browser-project-" + "a".repeat(64);
    let state = run(
      READY,
      { type: "scope", scope: "draft" },
      event({
        type: "builtin_browser_open",
        requestId: "first",
        sessionId: "draft",
        partition,
        url: "https://a.test",
        activate: true,
      }),
      { type: "attached", key: guestKey("first"), tabId: 1 },
      snapshot([owned(1, "draft")], 1),
      event({
        type: "builtin_browser_open",
        requestId: "popup",
        sessionId: "draft",
        partition,
        url: "https://a.test/popup",
        activate: true,
      }),
    );
    const before = state.guests.map(({ key, src, partition }) => ({ key, src, partition }));
    state = run(
      state,
      event({ type: "builtin_browser_session", fromSessionId: "draft", sessionId: "saved" }),
    );
    expect(activeTab(state)?.id).toBe(1);
    expect(state.guests.map(({ key, src, partition }) => ({ key, src, partition }))).toEqual(
      before,
    );
    expect(state.guests.every((guest) => guest.scope === "saved")).toBe(true);
    state = run(state, { type: "scope", scope: "draft" });
    expect(canOfferFirstTab(state, docks(state.scope))).toBe(true);
  });
});

/** A machine's status as its server answers the hub's admin: its own Chrome, found and not started yet. */
const HOSTED_STATUS: BuiltinBrowserStatus = {
  available: true,
  backend: "hosted",
  backends: [
    { backend: "chrome", available: false, reason: "extension_not_paired" },
    { backend: "hosted", available: true, chrome: { path: "/usr/bin/chromium", running: false } },
  ],
  tabs: [],
  activeTabId: null,
};

const HOSTED = reduceBrowser(INITIAL_BROWSER_STATE, { type: "status", status: HOSTED_STATUS });

const hostedTabs = (tabs: BuiltinBrowserTab[], activeTabId: number | null): BrowserAction =>
  event({ type: "builtin_browser_tabs", backend: "hosted", tabs, activeTabId });

describe("a server's own Chrome", () => {
  it("is offered without a page host, and takes the links while it can run", () => {
    expect(HOSTED.backend).toBe("hosted");
    expect(hostedInfo(HOSTED)?.chrome?.path).toBe("/usr/bin/chromium");
    expect(browserOffered(HOSTED)).toBe(true);
    expect(linkTarget(HOSTED)).toBe("hosted");
  });

  it("keeps its tabs in a registry of its own", () => {
    const listed = run(HOSTED, hostedTabs([tab(1), tab(2)], 2));
    expect(shownTabs(listed).tabs.map((t) => t.id)).toEqual([1, 2]);
    expect(shownActiveTab(listed)?.id).toBe(2);
    expect(listed.tabs).toEqual([]);
    expect(listed.chrome.tabs).toEqual([]);
    const fromStatus = reduceBrowser(INITIAL_BROWSER_STATE, {
      type: "status",
      status: { ...HOSTED_STATUS, tabs: [tab(7)], activeTabId: 7 },
    });
    expect(fromStatus.hosted.tabs.map((t) => t.id)).toEqual([7]);
  });

  it("closes and activates a tab here at once, and keeps a stale list from bringing it back", () => {
    const two = run(HOSTED, hostedTabs([tab(1), tab(2)], 2));
    const front = reduceBrowser(two, { type: "activated", tabId: 1, backend: "hosted" });
    expect(front.hosted.activeTabId).toBe(1);
    expect(front.activeTabId).toBeNull();
    const closed = reduceBrowser(two, { type: "chrome-closed", tabId: 2, backend: "hosted" });
    expect(closed.hosted.tabs.map((t) => t.id)).toEqual([1]);
    expect(closed.hosted.activeTabId).toBe(1);
    expect(closed.chrome.closing).toEqual([]);
    const stale = run(closed, hostedTabs([tab(1), tab(2)], 2));
    expect(stale.hosted.tabs.map((t) => t.id)).toEqual([1]);
  });

  it("says why it cannot run, with what Chrome printed, until a tab shows it runs after all", () => {
    const failed = reduceBrowser(INITIAL_BROWSER_STATE, {
      type: "status",
      status: {
        ...HOSTED_STATUS,
        available: false,
        reason: "hosted_launch_failed",
        detail: "Running as root without --no-sandbox is not supported.",
        backends: [
          {
            backend: "hosted",
            available: false,
            reason: "hosted_launch_failed",
            detail: "Running as root without --no-sandbox is not supported.",
          },
        ],
      },
    });
    expect(failed.available).toBe(false);
    expect(failed.reason).toBe("hosted_launch_failed");
    expect(failed.detail).toBe("Running as root without --no-sandbox is not supported.");
    expect(linkTarget(failed)).toBeNull();
    // An empty list says nothing; a tab is a page of a Chrome that runs.
    expect(run(failed, hostedTabs([], null)).available).toBe(false);
    const running = run(failed, hostedTabs([tab(1)], 1));
    expect(running.available).toBe(true);
    expect(running.reason).toBeNull();
    expect(running.detail).toBeNull();
  });

  it("is not opened a new-tab page just for being looked at", () => {
    expect(wantsNewTabPage(HOSTED, docks(NO_BROWSER_SCOPE))).toBe(false);
  });
});

describe("one state per server", () => {
  const MACHINE = "machine-1";

  it("reads a machine nothing was heard of as an empty state", () => {
    expect(serverBrowser(INITIAL_BROWSER_SERVERS, MACHINE)).toBe(INITIAL_BROWSER_STATE);
    expect(serverBrowser(INITIAL_BROWSER_SERVERS, null)).toBe(INITIAL_BROWSER_STATE);
    expect(anyBrowserOffered(INITIAL_BROWSER_SERVERS)).toBe(false);
  });

  it("puts a machine's status and events in that machine's state, and nowhere else", () => {
    const hub = reduceServers(INITIAL_BROWSER_SERVERS, null, {
      type: "status",
      status: { available: true, ...BUILTIN, tabs: [tab(1)], activeTabId: 1 },
    });
    const hubState = serverBrowser(hub, null);
    const withMachine = [
      { type: "status", status: HOSTED_STATUS } as const,
      hostedTabs([tab(41), tab(42)], 42),
      event({ type: "builtin_browser_activity", tabId: 42, busy: true, action: "scan" }),
    ].reduce((servers, action) => reduceServers(servers, MACHINE, action), hub);

    const machine = serverBrowser(withMachine, MACHINE);
    expect(machine.backend).toBe("hosted");
    expect(shownTabs(machine).tabs.map((t) => t.id)).toEqual([41, 42]);
    expect(tabBusy(machine, 42)).toBe(true);
    // This server's state is the very same object: nothing a machine says re-renders its panel.
    expect(serverBrowser(withMachine, null)).toBe(hubState);
    expect(serverBrowser(withMachine, "machine-2")).toBe(INITIAL_BROWSER_STATE);
    expect(anyBrowserOffered(withMachine)).toBe(true);
  });

  it("leaves a machine's state alone when this server's changes", () => {
    const machine = reduceServers(INITIAL_BROWSER_SERVERS, MACHINE, {
      type: "status",
      status: HOSTED_STATUS,
    });
    const before = serverBrowser(machine, MACHINE);
    const after = reduceServers(
      machine,
      null,
      event({ type: "builtin_browser_backend", backend: "chrome" }),
    );
    expect(serverBrowser(after, null).backend).toBe("chrome");
    expect(serverBrowser(after, MACHINE)).toBe(before);
  });

  it("returns the same set when an action changes nothing", () => {
    const servers = reduceServers(INITIAL_BROWSER_SERVERS, MACHINE, {
      type: "status",
      status: HOSTED_STATUS,
    });
    expect(reduceServers(servers, MACHINE, { type: "supported", supported: false })).toBe(servers);
  });

  it("keeps the window's store per server too", () => {
    const hubBefore = browserState();
    dispatchBrowser({ type: "status", status: HOSTED_STATUS }, "store-machine");
    dispatchBrowser(hostedTabs([tab(5)], 5), "store-machine");
    expect(browserState("store-machine").hosted.tabs.map((t) => t.id)).toEqual([5]);
    expect(browserState()).toBe(hubBefore);
    expect(browserState("another-machine")).toBe(INITIAL_BROWSER_STATE);
  });
});
