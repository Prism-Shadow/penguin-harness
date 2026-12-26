/** @vitest-environment jsdom */
/**
 * The operation bar over a page an agent's turn holds (plugins/browser-automation/src/web/
 * driving-bar.tsx), with the window's browser layer and its Browser panel mounted together on a
 * desktop window (a stand-in `<webview>` element) and the server behind the fetch fake.
 *
 * - The bar floats over the page area in the layer that draws over the page, above the shield:
 *   the panel lays out nothing between its toolbar and its page area, so the page never moves.
 * - Its × hides it for this lease: the page stays locked, and the toolbar shows a mark in its
 *   place that brings it back. A press on the locked page brings it back, and so does the next
 *   lease, even the same Session's.
 * - "Take control" on the floating bar still hands the page to the user, and the bar turns to
 *   "Hand back to Agent", which it shows again even though the agent's bar had been closed.
 */
import { act, createElement, Fragment } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BuiltinBrowserLease, BuiltinBrowserTab } from "@prismshadow/penguin-server/api";
// The browser reaches the app's own helpers through the plugin face; this hands them over.
import "@prismshadow/penguin-web/test/plugin-host";
import { BuiltinBrowserLayer } from "../../src/web/browser-layer";
import { BuiltinBrowserPanel } from "../../src/web/browser-panel";
import { browserState, dispatchBrowser } from "../../src/web/browser-store";
import { guestKey } from "../../src/web/browser-state";
import { S } from "../../src/web/strings";
import { click, mount, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const partition = "persist:penguin-browser-project-" + "a".repeat(64);
const tab = (id: number): BuiltinBrowserTab => ({
  id,
  sessionId: "s1",
  partition,
  title: `Page ${id}`,
  url: `https://example.test/${id}`,
  loading: false,
  canGoBack: false,
  canGoForward: false,
});
const lease = (over: Partial<BuiltinBrowserLease> = {}): BuiltinBrowserLease => ({
  sessionId: "s1",
  tabIds: [3],
  control: "agent",
  allowWhileDriving: false,
  ...over,
});

/** The server's word on the lease of Session s1 (null: it ended). */
const control = (l: BuiltinBrowserLease | null) =>
  act(async () => {
    dispatchBrowser({
      type: "event",
      event: { type: "builtin_browser_control", backend: "builtin", sessionId: "s1", lease: l },
    });
  });

let wire: ReturnType<typeof stubFetch>;

beforeEach(async () => {
  const get = customElements.get.bind(customElements);
  vi.spyOn(customElements, "get").mockImplementation((name) =>
    name === "webview" ? HTMLElement : get(name),
  );
  wire = stubFetch((request) =>
    request.path.endsWith("/status")
      ? json({
          available: true,
          backend: "builtin",
          backends: [{ backend: "builtin", available: true }],
          tabs: browserState().tabs,
          activeTabId: browserState().activeTabId,
        })
      : request.path.endsWith("/settings")
        ? json({ homepage: null })
        : request.path.endsWith("/control")
          ? json({ lease: lease({ control: "user" }) })
          : new Response(null, { status: 204 }),
  );
  dispatchBrowser({ type: "supported", supported: true });
  dispatchBrowser({ type: "scope", scope: "s1", projectId: "p" });
  dispatchBrowser({
    type: "event",
    event: {
      type: "builtin_browser_open",
      requestId: "3",
      sessionId: "s1",
      partition,
      url: "https://example.test/3",
      activate: true,
    },
  });
  dispatchBrowser({ type: "attached", key: guestKey("3"), tabId: 3 });
  dispatchBrowser({
    type: "event",
    event: { type: "builtin_browser_tabs", backend: "builtin", tabs: [tab(3)], activeTabId: 3 },
  });
  await mount(
    createElement(
      Fragment,
      null,
      createElement(BuiltinBrowserLayer),
      createElement(BuiltinBrowserPanel, { active: true }),
    ),
  );
  await settle();
  await control(lease());
});

afterEach(async () => {
  await control(null);
  await unmountAll();
  dispatchBrowser({ type: "supported", supported: false });
  vi.restoreAllMocks();
});

const bar = () => document.querySelector('[data-testid="builtin-browser-driving-bar"]');
const mark = () => document.querySelector('[data-testid="builtin-browser-bar-mark"]');
const overlay = () => document.querySelector('[data-testid="builtin-browser-agent-overlay"]');
const button = (root: Element | null, name: string) =>
  [...(root?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === name || b.getAttribute("aria-label") === name,
  ) ?? null;
const closeBar = () => click(button(bar(), S.builtinBrowser.hideBar)!);
const pressLockedPage = () =>
  act(async () => {
    document
      .querySelector('[data-testid="driving-shield"]')!
      .dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
  });

it("floats over the page in the layer above the shield, leaving the panel's layout alone", () => {
  expect(bar()).not.toBeNull();
  expect(overlay()?.contains(bar())).toBe(true);
  expect(overlay()?.getAttribute("data-shield")).toBe("on");
  // In the overlay the bar comes after the shield, so it paints over it and takes its presses.
  const shield = overlay()!.querySelector('[data-testid="driving-shield"]')!;
  expect(shield.compareDocumentPosition(bar()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The page area follows the toolbar directly: nothing is laid out between them.
  const viewport = document.querySelector('[data-testid="builtin-browser-viewport"]')!;
  expect(viewport.previousElementSibling?.contains(bar()) ?? false).toBe(false);
  expect(viewport.previousElementSibling?.querySelector("input[aria-label]")).not.toBeNull();
  expect(bar()?.textContent).toContain(S.builtinBrowser.agentBusyTab);
  expect(button(bar(), S.builtinBrowser.takeControl)).not.toBeNull();
});

it("hides for this lease when closed, the page still locked, and the toolbar's mark brings it back", async () => {
  await closeBar();
  expect(bar()).toBeNull();
  expect(overlay()?.getAttribute("data-shield")).toBe("on");
  expect(mark()?.getAttribute("aria-label")).toBe(S.builtinBrowser.agentBusyTab);
  // Still closed while the same lease goes on.
  await control(lease({ tabIds: [3, 4] }));
  expect(bar()).toBeNull();
  await click(mark()!);
  expect(bar()).not.toBeNull();
  expect(mark()).toBeNull();
});

it("comes back on a press on the locked page", async () => {
  await closeBar();
  await pressLockedPage();
  expect(bar()).not.toBeNull();
  expect(button(bar(), S.builtinBrowser.takeControl)).not.toBeNull();
});

it("comes back with the next lease, even the same Session's next turn", async () => {
  await closeBar();
  await control(null);
  expect(bar()).toBeNull();
  expect(mark()).toBeNull();
  await control(lease());
  expect(bar()).not.toBeNull();
});

it("still hands the page to the user from the floating bar, then floats Hand back to Agent", async () => {
  await click(button(bar(), S.builtinBrowser.takeControl)!);
  expect(wire.requests.map((r) => `${r.method} ${r.path}`)).toContain(
    "POST /api/builtin-browser/tabs/3/control",
  );
  expect(bar()?.getAttribute("data-control")).toBe("user");
  expect(overlay()?.contains(bar())).toBe(true);
  expect(overlay()?.getAttribute("data-shield")).toBe("off");
  expect(button(bar(), S.builtinBrowser.handBack)).not.toBeNull();
  // Closable the same way, and back from the toolbar's mark.
  await closeBar();
  expect(bar()).toBeNull();
  expect(mark()?.getAttribute("aria-label")).toBe(S.builtinBrowser.userHoldsTab);
  await click(mark()!);
  expect(button(bar(), S.builtinBrowser.handBack)).not.toBeNull();
});

it("shows again when control changes hands after the agent's bar was closed", async () => {
  await closeBar();
  await control(lease({ control: "user" }));
  expect(bar()?.getAttribute("data-control")).toBe("user");
});
