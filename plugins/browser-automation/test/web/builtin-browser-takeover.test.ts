/**
 * Take control in the Web App (plugins/browser-automation/src/web): the agents' turn leases in the
 * window's state, the overlay over the page and the buttons as rendered to static markup, the
 * round trip a button makes against the fetch fake, and the agent's cursor (node env, no DOM).
 *
 * - A lease on a tab of the chosen backend keeps the agent's mark on between commands; the page is
 *   the agent's alone (the shield) unless the user's setting lets them act, and once the user takes
 *   control it is theirs ("Hand back to Agent"). A lease that ends, or is another backend's, does
 *   nothing; a status read replaces its backend's leases; lost events drop them all.
 * - The overlay always draws the agent's cursor, named "Agent" with what it is doing, and the
 *   shield only while the user's input is blocked; it says nothing over the page itself.
 * - The operation bar is there the whole time an agent's turn holds the tab: what the agent is
 *   doing (or that it uses the tab, between commands) with "Take control" while input is blocked,
 *   no button with the user's setting on, "Hand back to Agent" once the user holds the tab, and
 *   nothing once the turn lets go. It is one line whatever it says: a long action is cut with an
 *   ellipsis, its buttons and its close cross whole. (Where it floats, and closing it:
 *   builtin-browser-driving-bar.test.ts.)
 * - Taking control posts to the tab and applies the answer at once; a refusal says why and reads
 *   the status again.
 * - The cursor rests in the middle of the page before any gesture; given a gesture the server
 *   told, it passes through the gesture's points in between at their pace, not only its end, and
 *   rests on the last, or goes straight there under reduced motion; a click shows its press mark
 *   briefly once the cursor is there; the label is the agent's latest action until the next one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  BuiltinBrowserLease,
  BuiltinBrowserServerEvent,
  BuiltinBrowserTab,
} from "@prismshadow/penguin-server/api";
import "@prismshadow/penguin-web/test/plugin-host";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  INITIAL_BROWSER_STATE,
  agentHoldsAlone,
  leaseOfTab,
  reduceBrowser,
  tabBusy,
  userHolds,
  type BrowserAction,
  type BrowserState,
} from "../../src/web/browser-state";
import { browserState, dispatchBrowser } from "../../src/web/browser-store";
import { switchTabControl } from "../../src/web/browser-actions";
import { AgentOverlay } from "../../src/web/agent-overlay";
import { DrivingBar, drivingBarText } from "../../src/web/driving-bar";
import {
  PRESS_MARK_MS,
  cursorAt,
  cursorLabel,
  cursorTrack,
  noteCursorEvent,
  pointAlong,
} from "../../src/web/agent-cursor";
import { S as B } from "../../src/web/strings";

const toasts = vi.hoisted(() => [] as string[]);
vi.mock("@prismshadow/penguin-ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prismshadow/penguin-ui")>();
  return {
    ...actual,
    toastSuccess: (text: string) => toasts.push(`success: ${text}`),
    toastError: (text: string) => toasts.push(`error: ${text}`),
  };
});

beforeEach(() => {
  toasts.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function tab(id: number): BuiltinBrowserTab {
  return {
    id,
    url: `https://example.com/${id}`,
    title: `Page ${id}`,
    loading: false,
    canGoBack: false,
    canGoForward: false,
  };
}

const run = (state: BrowserState, ...actions: BrowserAction[]) =>
  actions.reduce(reduceBrowser, state);
const event = (e: BuiltinBrowserServerEvent): BrowserAction => ({ type: "event", event: e });
const lease = (over: Partial<BuiltinBrowserLease> = {}): BuiltinBrowserLease => ({
  sessionId: "s1",
  tabIds: [3],
  control: "agent",
  allowWhileDriving: false,
  ...over,
});
const control = (l: BuiltinBrowserLease | null, sessionId = "s1", backend = "builtin" as const) =>
  event({ type: "builtin_browser_control", backend, sessionId, lease: l });

/** A desktop window on the built-in browser with tabs 3 and 4 open. */
const READY = run(
  INITIAL_BROWSER_STATE,
  { type: "supported", supported: true },
  {
    type: "status",
    status: {
      available: true,
      backend: "builtin",
      backends: [{ backend: "builtin", available: true }],
      tabs: [tab(3), tab(4)],
      activeTabId: 3,
    },
  },
);

describe("the agents' turn leases in the window's state", () => {
  it("keeps the agent's mark on between commands, and the page the agent's alone", () => {
    const held = run(READY, control(lease()));
    expect(tabBusy(held, 3)).toBe(true);
    expect(agentHoldsAlone(held, 3)).toBe(true);
    expect(userHolds(held, 3)).toBe(false);
    expect(tabBusy(held, 4)).toBe(false);
  });

  it("leaves the page open to the user whose setting lets them act", () => {
    const shared = run(READY, control(lease({ allowWhileDriving: true })));
    expect(tabBusy(shared, 3)).toBe(true);
    expect(agentHoldsAlone(shared, 3)).toBe(false);
  });

  it("hands the page to the user who took control", () => {
    const taken = run(READY, control(lease()), control(lease({ control: "user" })));
    expect(userHolds(taken, 3)).toBe(true);
    expect(agentHoldsAlone(taken, 3)).toBe(false);
    expect(tabBusy(taken, 3)).toBe(false);
  });

  it("forgets a lease that ended, and ignores another backend's", () => {
    expect(leaseOfTab(run(READY, control(lease()), control(null)), 3)).toBeNull();
    expect(leaseOfTab(run(READY, control(lease(), "s1", "chrome" as never)), 3)).toBeNull();
  });

  it("takes a status read's leases for its backend, and drops them all when events were lost", () => {
    const read = run(READY, control(lease({ sessionId: "gone" })), {
      type: "status",
      status: {
        available: true,
        backend: "builtin",
        backends: [{ backend: "builtin", available: true }],
        tabs: [tab(3), tab(4)],
        activeTabId: 3,
        leases: [lease({ sessionId: "s2", tabIds: [4] })],
      },
    });
    expect(leaseOfTab(read, 3)).toBeNull();
    expect(leaseOfTab(read, 4)?.sessionId).toBe("s2");
    expect(leaseOfTab(run(read, { type: "resync" }), 4)).toBeNull();
  });
});

describe("the overlay and the buttons", () => {
  const overlay = (shield: boolean) =>
    renderToStaticMarkup(
      createElement(AgentOverlay, {
        boxRef: { current: null },
        view: { current: null },
        tabId: 3,
        shield,
      }),
    );

  it("lays the shield over the page only while the user's input is blocked, saying nothing itself", () => {
    expect(overlay(true)).toContain('data-testid="driving-shield"');
    expect(overlay(true)).toContain('data-shield="on"');
    expect(overlay(false)).not.toContain('data-testid="driving-shield"');
    expect(overlay(false)).toContain('data-shield="off"');
    expect(overlay(true)).not.toContain(B.builtinBrowser.takeControl);
  });

  it("draws the agent's cursor, named, whether or not the shield is on", () => {
    for (const shield of [true, false]) {
      expect(overlay(shield)).toContain('data-testid="agent-cursor"');
      expect(overlay(shield)).toContain(B.builtinBrowser.cursorName);
    }
  });
});

describe("the operation bar over the page", () => {
  const bar = (state: BrowserState) =>
    renderToStaticMarkup(createElement(DrivingBar, { state, tabId: 3 }));
  const held = run(READY, control(lease()));
  const busy = run(
    held,
    event({ type: "builtin_browser_activity", tabId: 3, busy: true, action: "click" }),
  );

  it("says what the agent is doing, with Take control, while its turn blocks the user's input", () => {
    const shown = bar(busy);
    expect(shown).toContain(B.builtinBrowser.agentBusy(B.builtinBrowser.actions.click));
    expect(shown).toContain(B.builtinBrowser.takeControl);
    expect(shown).toContain('data-control="agent"');
  });

  it("stays between the agent's commands, saying the agent uses the tab", () => {
    const idle = run(
      busy,
      event({ type: "builtin_browser_activity", tabId: 3, busy: false, action: "click" }),
    );
    expect(drivingBarText(idle, 3)).toBe(B.builtinBrowser.agentBusyTab);
    expect(bar(idle)).toContain(B.builtinBrowser.takeControl);
  });

  it("offers no control to take when the user's setting lets them act alongside the agent", () => {
    const shared = run(READY, control(lease({ allowWhileDriving: true })));
    expect(bar(shared)).toContain(B.builtinBrowser.agentBusyTab);
    expect(bar(shared)).not.toContain(B.builtinBrowser.takeControl);
  });

  it("turns to Hand back to Agent once the user holds the tab", () => {
    const user = bar(run(READY, control(lease({ control: "user" }))));
    expect(user).toContain(B.builtinBrowser.userHoldsTab);
    expect(user).toContain(B.builtinBrowser.handBack);
    expect(user).not.toContain(B.builtinBrowser.takeControl);
    expect(user).toContain('data-control="user"');
  });

  it("keeps a long action on one line, cut with an ellipsis, its buttons whole", () => {
    const long = "replaying-a-recorded-session-from-a-newer-server-with-a-very-long-action-name";
    const shown = bar(
      run(
        held,
        event({ type: "builtin_browser_activity", tabId: 3, busy: true, action: long as never }),
      ),
    );
    // The kit ItemTitle's one truncating line.
    expect(shown).toMatch(
      new RegExp(`data-slot="item-title"[^>]*><span class="min-w-0 truncate">[^<]*${long}`),
    );
    expect(shown).toContain(`>${B.builtinBrowser.takeControl}</button>`);
    expect(shown).toContain(`aria-label="${B.builtinBrowser.hideBar}"`);
  });

  it("is gone once the turn lets go, and on a tab no turn holds", () => {
    expect(bar(run(held, control(null)))).toBe("");
    expect(renderToStaticMarkup(createElement(DrivingBar, { state: held, tabId: 4 }))).toBe("");
  });
});

describe("taking control from the window", () => {
  beforeEach(() => {
    dispatchBrowser({ type: "supported", supported: true });
    dispatchBrowser({
      type: "status",
      status: {
        available: true,
        backend: "builtin",
        backends: [{ backend: "builtin", available: true }],
        tabs: [tab(3)],
        activeTabId: 3,
        leases: [lease()],
      },
    });
  });

  it("posts to the tab and applies the answer before the event arrives", async () => {
    const fetch = stubFetch(() => json({ lease: lease({ control: "user" }) }));
    await switchTabControl(3, "user");
    expect(fetch.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /api/builtin-browser/tabs/3/control",
    ]);
    expect(fetch.requests[0]?.body).toEqual({ to: "user" });
    expect(userHolds(browserState(), 3)).toBe(true);
  });

  it("says why when refused, and reads the status again", async () => {
    const fetch = stubFetch((request) =>
      request.path.endsWith("/control")
        ? apiError(409, "not_driven", "No agent is driving tab 3 now.")
        : json({
            available: true,
            backend: "builtin",
            backends: [{ backend: "builtin", available: true }],
            tabs: [tab(3)],
            activeTabId: 3,
            leases: [],
          }),
    );
    await switchTabControl(3, "user");
    await vi.waitFor(() => expect(leaseOfTab(browserState(), 3)).toBeNull());
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatch(/^error: /);
    expect(fetch.requests.map((r) => `${r.method} ${r.path}`)).toContain(
      "GET /api/builtin-browser/status",
    );
  });
});

describe("the agent's cursor", () => {
  const points = [
    { x: 0, y: 0, at: 0 },
    { x: 100, y: 50, at: 100 },
    { x: 100, y: 150, at: 300 },
  ];

  it("follows a gesture's points at their pace and rests on the last", () => {
    expect(pointAlong(points, 50)).toEqual({ x: 50, y: 25 });
    expect(pointAlong(points, 200)).toEqual({ x: 100, y: 100 });
    expect(pointAlong(points, 10_000)).toEqual({ x: 100, y: 150 });
    expect(pointAlong([], 10)).toBeNull();
  });

  const PAGE = { width: 1280, height: 800 };

  it("rests in the middle of the page before the agent's first gesture", () => {
    expect(cursorAt(undefined, 0, PAGE)).toEqual({ x: 640, y: 400, pressed: false });
  });

  it("goes straight to a gesture's last point under reduced motion", () => {
    const move = { kind: "move" as const, points, receivedAt: 1_000 };
    expect(cursorAt(move, 1_050, PAGE)).toMatchObject({ x: 50, y: 25 });
    expect(cursorAt(move, 1_050, PAGE, true)).toMatchObject({ x: 100, y: 150 });
  });

  it("shows a click's press mark briefly", () => {
    const click = { kind: "click" as const, points: [{ x: 4, y: 4, at: 0 }], receivedAt: 1_000 };
    expect(cursorAt(click, 1_000, PAGE).pressed).toBe(true);
    expect(cursorAt(click, 1_000 + PRESS_MARK_MS, PAGE).pressed).toBe(false);
  });

  it("marks a press that comes with a path once the cursor has glided there", () => {
    const click = { kind: "click" as const, points, receivedAt: 1_000 };
    expect(cursorAt(click, 1_050, PAGE)).toMatchObject({ x: 50, y: 25, pressed: false });
    expect(cursorAt(click, 1_300, PAGE)).toMatchObject({ x: 100, y: 150, pressed: true });
    expect(cursorAt(click, 1_300 + PRESS_MARK_MS, PAGE).pressed).toBe(false);
  });

  it("passes through a told gesture's points in between, not only its end", () => {
    noteCursorEvent(
      {
        type: "builtin_browser_activity",
        tabId: 9,
        busy: true,
        action: "click",
        pointer: { kind: "move", points },
      },
      2_000,
    );
    const seen = new Set<string>();
    for (let t = 2_000; t <= 2_320; t += 16) {
      const at = cursorAt(cursorTrack(9), t, PAGE);
      seen.add(`${at.x},${at.y}`);
    }
    expect(seen.size).toBeGreaterThan(10);
    expect(seen.has("100,150")).toBe(true);
    expect(seen.has("0,0")).toBe(true);
  });

  it("labels the cursor with the agent's latest action until the next, and forgets a closed tab", () => {
    noteCursorEvent({ type: "builtin_browser_activity", tabId: 8, busy: true, action: "click" }, 0);
    noteCursorEvent(
      { type: "builtin_browser_activity", tabId: 8, busy: false, action: "click" },
      5,
    );
    expect(cursorLabel(8)).toBe("click");
    noteCursorEvent(
      {
        type: "builtin_browser_activity",
        tabId: 8,
        busy: true,
        action: "click",
        pointer: { kind: "move", points },
      },
      10,
    );
    expect(cursorTrack(8)?.receivedAt).toBe(10);
    noteCursorEvent({ type: "builtin_browser_activity", tabId: 8, busy: true, action: "type" }, 20);
    expect(cursorLabel(8)).toBe("type");
    noteCursorEvent({ type: "builtin_browser_close", tabId: 8 }, 30);
    expect(cursorLabel(8)).toBeUndefined();
    expect(cursorTrack(8)).toBeUndefined();
  });
});
