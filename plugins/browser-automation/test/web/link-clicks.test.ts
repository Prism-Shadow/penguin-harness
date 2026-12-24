/** @vitest-environment jsdom */
/**
 * A plain click on a web link in a conversation (`ChatModule.linkActions`' `open`, link-row.ts),
 * and where the user chooses such clicks open (Settings › Browser, browser-actions.ts):
 *
 * - In the desktop app, with the built-in browser running and the in-app choice kept, the click
 *   is taken: the Browser panel comes up in the conversation's dock and the link opens there in
 *   a new tab, asked for as the user's page, in the conversation on screen.
 * - With the system-browser choice, or where the built-in browser cannot show the page (a
 *   browser window, the agents on the user's Chrome), the click is not taken and nothing is
 *   asked of the server: the link keeps its own new tab.
 * - The choice applies at once and is stored; a refused write puts the stored choice back and
 *   says why.
 * - The choice is offered only where a click can open inside the app, and is there in the page's
 *   first frame: the window knows its browser before the page opens.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { BuiltinBrowserStatus } from "@prismshadow/penguin-server/api";
// The browser reaches the app's own helpers through the plugin face; this hands them over.
import "@prismshadow/penguin-web/test/plugin-host";
import { setBrowserLinks } from "../../src/web/browser-actions";
import { BrowserLinksSection } from "../../src/web/browser-links-section";
import { browserState, dispatchBrowser } from "../../src/web/browser-store";
import { openClickedLink } from "../../src/web/link-row";
import { isTabShown, setDockScope } from "@prismshadow/penguin-library-session/web/dock/dock-state";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const HREF = "https://docs.example.test/guide?step=2";

const toasts = vi.hoisted(() => [] as string[]);

vi.mock("@prismshadow/penguin-ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prismshadow/penguin-ui")>();
  return {
    ...actual,
    toastError: (text: string) => toasts.push(`error: ${text}`),
  };
});

/** What GET /status answers on the desktop for its admin, on the built-in browser. */
const desktopStatus = (over: Partial<BuiltinBrowserStatus> = {}): BuiltinBrowserStatus => ({
  available: true,
  backend: "builtin",
  backends: [{ backend: "builtin", available: true }],
  tabs: [],
  activeTabId: null,
  ...over,
});

beforeEach(() => {
  // The desktop shell defines `<webview>`, a hyphenless name `define` refuses.
  const get = customElements.get.bind(customElements);
  vi.spyOn(customElements, "get").mockImplementation((name) =>
    name === "webview" ? HTMLElement : get(name),
  );
  localStorage.clear();
  toasts.length = 0;
  setDockScope("conversation-a");
  dispatchBrowser({ type: "scope", scope: "conversation-a", projectId: "p" });
  dispatchBrowser({ type: "supported", supported: true });
  dispatchBrowser({ type: "status", status: desktopStatus() });
  dispatchBrowser({ type: "links", links: "builtin" });
});

afterEach(() => {
  setDockScope(null);
  dispatchBrowser({ type: "supported", supported: false });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("opens a clicked link as the user's page in this conversation's browser panel", async () => {
  const fetch = stubFetch(() => json({ tab: { id: 7, url: HREF, title: "", loading: true } }));
  expect(openClickedLink(HREF)).toBe(true);
  expect(isTabShown("builtin-browser")).toBe(true);
  await vi.waitFor(() => expect(fetch.requests).toHaveLength(1));
  const [request] = fetch.requests;
  expect(`${request!.method} ${request!.path}`).toBe("POST /api/builtin-browser/tabs");
  expect(request!.body).toEqual({
    url: HREF,
    activate: true,
    projectId: "p",
    sessionId: "conversation-a",
    userPage: true,
  });
});

it("leaves the click to the link's own new tab when the user chose the system browser", () => {
  const fetch = stubFetch();
  dispatchBrowser({ type: "links", links: "system" });
  expect(openClickedLink(HREF)).toBe(false);
  expect(fetch.requests).toEqual([]);
});

it("leaves the click alone where the built-in browser cannot show the page", () => {
  const fetch = stubFetch();
  // A browser window: no page host here.
  dispatchBrowser({ type: "supported", supported: false });
  expect(openClickedLink(HREF)).toBe(false);
  // The desktop app with the agents on the user's Chrome.
  dispatchBrowser({ type: "supported", supported: true });
  dispatchBrowser({
    type: "status",
    status: desktopStatus({
      backend: "chrome",
      backends: [
        { backend: "builtin", available: true },
        { backend: "chrome", available: true },
      ],
    }),
  });
  expect(openClickedLink(HREF)).toBe(false);
  expect(fetch.requests).toEqual([]);
});

it("applies the user's choice at once and stores it", async () => {
  const fetch = stubFetch(() => json({ links: "system" }));
  const saving = setBrowserLinks("system");
  expect(browserState().links).toBe("system");
  await saving;
  expect(fetch.requests.map((r) => [`${r.method} ${r.path}`, r.body])).toEqual([
    ["PUT /api/builtin-browser/links", { links: "system" }],
  ]);
  expect(browserState().links).toBe("system");
  expect(toasts).toEqual([]);
});

it("puts the stored choice back and says why when the write is refused", async () => {
  stubFetch(() => apiError(403, "human_required", "Only a person can choose this."));
  await setBrowserLinks("system");
  expect(browserState().links).toBe("builtin");
  expect(toasts).toHaveLength(1);
  expect(toasts[0]).toMatch(/^error: /);
});

const drawn = () => renderToStaticMarkup(createElement(BrowserLinksSection));

it("offers the choice only where the app can open the link", () => {
  expect(drawn()).toContain('data-settings-anchor="browser-links"');
  dispatchBrowser({
    type: "status",
    status: desktopStatus({
      backend: "chrome",
      backends: [
        { backend: "builtin", available: true },
        { backend: "chrome", available: true },
      ],
    }),
  });
  expect(drawn()).toBe("");
  dispatchBrowser({ type: "status", status: desktopStatus() });
  vi.restoreAllMocks();
  expect(drawn()).toBe("");
});

it("has the choice before the server names the browser in use, unless it was Chrome last time", async () => {
  vi.resetModules();
  const fresh = await import("../../src/web/browser-links-section");
  const first = () => renderToStaticMarkup(createElement(fresh.BrowserLinksSection));
  expect(first()).toContain('data-settings-anchor="browser-links"');
  localStorage.setItem("penguin-links-choosable", "0");
  expect(first()).toBe("");
});
