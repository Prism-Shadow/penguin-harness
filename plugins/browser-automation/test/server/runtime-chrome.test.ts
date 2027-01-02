/**
 * The chrome backend above the wire: a member's own Chrome, through the routes, over a fake
 * extension at the socket (fake-chrome.ts) and a real database.
 *
 * - Given a connected Chrome, when the agent opens a tab, the extension creates it (the
 *   server never asks a window to), the call waits for its page, and the user's windows hear
 *   the tab list, named as Chrome's; when it closes the tab, the extension closes it.
 * - Switching to a tab shows it in the user's Chrome; an action's own activation of its tab
 *   does not steal the user's focus.
 * - When the user takes a tab back while an action runs in it, the action answers 409
 *   `tab_released`, and so does every later call on that tab — the agent must not retry it.
 * - When Chrome goes away, the backend is `extension_disconnected` but the tab list stays;
 *   when it comes back, it is not available again until the list is replaced by what Chrome
 *   reports — never offered with the list it had before.
 * - Raw CDP that reaches the user's cookies, stores, the browser, other targets, the disk or the
 *   downloads is refused (403 `cdp_refused`) and never sent to Chrome — a drag that drops files
 *   on the page among them — and so is a navigation to anything but a web page (400); a
 *   page-level method, and a drag without files, goes through.
 * - No network or audit event from the user's Chrome reaches the server's listeners, even one
 *   the extension relays: their headers carry the user's cookies.
 * - What the extension refuses with reaches the agent as the route's own answer: a tab gone 404,
 *   taken back 409, the extension paused 503, a refused command 403, a bad address 400, and
 *   Chrome's own CDP error 422.
 * - A page size is a window of the tab's own sized to it when Chrome gives that size; when it
 *   gives another, or the extension is too old to size windows, the size is emulated, sent again
 *   before every later action; fitting again clears it and leaves the window as it is.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  BuiltinBrowserServerEvent,
  BuiltinBrowserStatus,
  BuiltinBrowserTab,
} from "@prismshadow/penguin-server/api";
import { Amr } from "@prismshadow/penguin-server/plugin";
import type { AppEnv } from "@prismshadow/penguin-server/plugin";
import { ExtensionPairing } from "../../src/server/extension-pairing.js";
import { builtinBrowserRoutes } from "../../src/server/routes.js";
import { BuiltinBrowser } from "../../src/server/service.js";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { AUTH_SCHEMA } from "@prismshadow/penguin-library-auth";
import { MACHINE_SCHEMA } from "@prismshadow/penguin-library-machine";
import { BrowserExtensionsRepo } from "@prismshadow/penguin-library-machine/browser-extensions";
import type { UserRow } from "@prismshadow/penguin-library-principal";
import { handleError } from "./host.js";
import { FakeChrome } from "./fake-chrome.js";
import { evaluated, expressionOf } from "./fake-shell.js";
import type { CdpHandler } from "./fake-shell.js";

const FAST = {
  quietMs: 0,
  inputPace: 0,
  reloadWaitMs: 200,
  loadWaitMs: 500,
  openClaimMs: 300,
  closeWaitMs: 200,
  publishDelayMs: 0,
  viewportSettleMs: 100,
};

let root: string;
let db: DatabaseSync;
const browsers: BuiltinBrowser[] = [];
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-bb-chrome-"));
  db = openDatabase(":memory:", [AUTH_SCHEMA, MACHINE_SCHEMA]);
  db.exec(
    "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('alice', 'h', 0, '2026-10-02T00:00:00.000Z')",
  );
});
afterEach(async () => {
  for (const b of browsers.splice(0)) {
    b.dispose();
    await b.history.flush();
  }
  db.close();
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

interface Harness {
  browser: BuiltinBrowser;
  /** What alice's windows heard. */
  events: BuiltinBrowserServerEvent[];
  call(method: string, url: string, body?: unknown): Promise<Response>;
  /** Pairs a Chrome to alice and connects it; resolves once it answered hello. */
  connect(chrome?: FakeChrome): Promise<FakeChrome>;
}

function mount(): Harness {
  const store = new BrowserExtensionsRepo(db);
  const events: BuiltinBrowserServerEvent[] = [];
  const browser = new BuiltinBrowser({
    port: null,
    root,
    publish: () => {},
    log: () => {},
    sleep: async () => {},
    timing: FAST,
    chrome: {
      store,
      enabled: () => true,
      publishTo: (userId, event) => {
        if (userId === "alice") events.push(event);
      },
    },
  });
  browsers.push(browser);
  const pairing = new ExtensionPairing({
    store,
    user: (userId) => ({ userId, displayName: null }),
    installId: () => "install-1",
    serverVersion: "0.2.13",
    now: Date.now,
  });
  const app = new Hono<AppEnv>();
  app.onError((err, c) => handleError(err, c));
  app.use("*", async (c, next) => {
    c.set("user", { userId: "alice", isAdmin: false } as UserRow);
    const amr = Amr.PASSWORD;
    c.set("authContext", { principalId: "alice", isAdmin: false, amr: amr.values });
    c.set("amr", amr);
    await next();
  });
  app.route("/api/builtin-browser", builtinBrowserRoutes(browser, { pairing }));
  let token: string | null = null;
  return {
    browser,
    events,
    call: async (method, url, body) =>
      app.request(`/api/builtin-browser${url}`, {
        method,
        headers: body !== undefined ? { "content-type": "application/json" } : {},
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
    connect: async (chrome = new FakeChrome()) => {
      if (token === null) {
        const { code } = pairing.mint("alice");
        token = pairing.pair({ code, name: "Chrome 130 on Linux", version: "0.2.13" }).token;
      }
      browser.connect(token, chrome);
      await until(() => browser.extensions?.unavailability("alice") === null, "the hello");
      return chrome;
    },
  };
}

const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const errorOf = async (res: Response) =>
  (await res.json()) as { error: { code: string; message: string; reason?: string } };
async function until(ready: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** A page in Chrome: loaded, and any other script reads it as a scan does. */
const page: CdpHandler = (_tabId, method, params) => {
  if (method !== "Runtime.evaluate") return {};
  if (expressionOf(params).includes("return document.readyState;")) return evaluated("complete");
  return evaluated({ content: "<p>hi</p>" });
};

describe("tabs in the user's Chrome", () => {
  it("opens a tab through the extension and waits for its page; closing it closes it there", async () => {
    const h = mount();
    const chrome = await h.connect();
    chrome.cdp = page;
    const res = await h.call("POST", "/tabs", { url: "example.test/start" });
    expect(res.status).toBe(200);
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(res);
    expect(chrome.commands).toContainEqual({
      op: "open-tab",
      url: "https://example.test/start",
      activate: true,
    });
    // The page was waited for, in the tab the extension made.
    expect(chrome.commands.some((c) => c.op === "cdp" && c.tabId === tab.id)).toBe(true);
    // No window was asked to create it.
    expect(h.events.some((e) => e.type === "builtin_browser_open")).toBe(false);
    await until(
      () =>
        h.events.some(
          (e) => e.type === "builtin_browser_tabs" && e.backend === "chrome" && e.tabs.length === 1,
        ),
      "the tab list",
    );

    expect((await h.call("DELETE", `/tabs/${tab.id}`)).status).toBe(204);
    expect(chrome.commands).toContainEqual({ op: "close-tab", tabId: tab.id });
    expect((await json<{ tabs: BuiltinBrowserTab[] }>(await h.call("GET", "/tabs"))).tabs).toEqual(
      [],
    );
  });

  it("shows a tab the agent switches to in the user's Chrome, but not one an action works in", async () => {
    const h = mount();
    const chrome = await h.connect();
    chrome.cdp = page;
    const first = (await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}))).tab;
    const second = (await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}))).tab;
    // A blank tab has no page to wait for.
    expect(chrome.commands.filter((c) => c.op === "cdp")).toEqual([]);

    expect((await h.call("POST", `/tabs/${first.id}/activate`, {})).status).toBe(200);
    expect(chrome.commands).toContainEqual({ op: "activate-tab", tabId: first.id });

    const scanned = await h.call("POST", `/tabs/${second.id}/scan`, {});
    expect(scanned.status).toBe(200);
    expect(chrome.commands).not.toContainEqual({ op: "activate-tab", tabId: second.id });
    expect(h.browser.extensions?.runtimeFor("alice")?.tabs.activeTabId).toBe(second.id);
  });
});

describe("a tab the user takes back", () => {
  it("ends the action running in it with tab_released, and every later call on it too", async () => {
    const h = mount();
    const chrome = await h.connect();
    chrome.cdp = page;
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    // The agent's raw command hangs in the page until the user presses Cancel on the bar.
    chrome.cdp = () => new Promise(() => {});
    const running = h.call("POST", `/tabs/${tab.id}/cdp`, { method: "Page.reload" });
    await until(() => chrome.commands.some((c) => c.op === "cdp"), "the command reaching Chrome");
    chrome.release(tab.id, "user");

    const res = await running;
    expect(res.status).toBe(409);
    expect((await errorOf(res)).error.code).toBe("tab_released");
    const later = await h.call("POST", `/tabs/${tab.id}/scan`, {});
    expect(later.status).toBe(409);
    expect((await errorOf(later)).error.code).toBe("tab_released");
    // It left the agent's tab list.
    expect((await json<{ tabs: BuiltinBrowserTab[] }>(await h.call("GET", "/tabs"))).tabs).toEqual(
      [],
    );
  });
});

describe("Chrome going away and coming back", () => {
  it("keeps the tab list while disconnected, and is back only with Chrome's own list", async () => {
    const h = mount();
    const chrome = await h.connect();
    const opened: number[] = [];
    for (let i = 0; i < 2; i++) {
      opened.push(
        (await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}))).tab.id,
      );
    }
    chrome.drop();

    const away = await json<BuiltinBrowserStatus>(await h.call("GET", "/status"));
    expect(away).toMatchObject({ available: false, reason: "extension_disconnected" });
    expect(away.tabs.map((t) => t.id)).toEqual(opened);
    const refused = await h.call("POST", `/tabs/${opened[0]}/scan`, {});
    expect(refused.status).toBe(503);
    expect((await errorOf(refused)).error.reason).toBe("extension_disconnected");
    expect(h.events).toContainEqual(
      expect.objectContaining({ type: "builtin_browser_extension", state: "disconnected" }),
    );

    // Back again: Chrome still has the second tab; the first was closed meanwhile. It says
    // hello at once and lists its tabs late.
    const back = new FakeChrome();
    back.guests.set(opened[1]!, { ...away.tabs[1]! });
    const listTabs = back.holdTabs();
    const reconnected = h.connect(back);
    await until(() => back.commands.some((c) => c.op === "tabs"), "the tab list request");
    const greeted = await json<BuiltinBrowserStatus>(await h.call("GET", "/status"));
    expect(greeted).toMatchObject({ available: false, reason: "extension_disconnected" });

    listTabs();
    await reconnected;
    const status = await json<BuiltinBrowserStatus>(await h.call("GET", "/status"));
    expect(status).toMatchObject({ available: true, backend: "chrome" });
    expect(status.tabs.map((t) => t.id)).toEqual([opened[1]]);
  });
});

describe("raw CDP on the user's Chrome", () => {
  it.each([
    "Network.getAllCookies",
    "Network.getCookies",
    "Network.setCookie",
    "Network.clearBrowserCookies",
    "Network.clearBrowserCache",
    "Network.setRequestInterception",
    "Network.loadNetworkResource",
    "Storage.getCookies",
    "Fetch.enable",
    "Browser.close",
    "Target.createTarget",
    "Extensions.loadUnpacked",
    "Security.setIgnoreCertificateErrors",
    "DOM.setFileInputFiles",
    "Page.setDownloadBehavior",
  ])("refuses %s without sending it to Chrome", async (method) => {
    const h = mount();
    const chrome = await h.connect();
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    const res = await h.call("POST", `/tabs/${tab.id}/cdp`, { method });
    expect(res.status).toBe(403);
    expect((await errorOf(res)).error.code).toBe("cdp_refused");
    expect(chrome.commands.some((c) => c.op === "cdp" && c.method === method)).toBe(false);
  });

  it("refuses a drag that drops files from the user's disk, and passes one without", async () => {
    const h = mount();
    const chrome = await h.connect();
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    const drop = (data: Record<string, unknown>) =>
      h.call("POST", `/tabs/${tab.id}/cdp`, {
        method: "Input.dispatchDragEvent",
        params: { type: "drop", x: 1, y: 1, data: { items: [], dragOperationsMask: 1, ...data } },
      });
    const drags = () =>
      chrome.commands.filter((c) => c.op === "cdp" && c.method === "Input.dispatchDragEvent");
    const refused = await drop({ files: ["/etc/passwd"] });
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).error.code).toBe("cdp_refused");
    expect(drags()).toEqual([]);

    expect((await drop({})).status).toBe(200);
    expect(drags()).toHaveLength(1);
  });

  it("hears no network or audit event from the user's Chrome, even one the extension relays", async () => {
    const h = mount();
    const chrome = await h.connect();
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    const heard: string[] = [];
    h.browser.relayRuntime({ userId: "alice", isAdmin: false }).link.onEvent((event) => {
      if (event.kind === "cdp-event") heard.push(event.method);
    });
    for (const [method, params] of [
      ["Network.requestWillBeSentExtraInfo", { headers: { Cookie: "sid=secret" } }],
      ["Network.responseReceivedExtraInfo", { headers: { "Set-Cookie": "sid=secret" } }],
      ["Audits.issueAdded", { issue: { code: "CookieIssue" } }],
      ["Page.javascriptDialogOpening", { message: "Sure?", type: "confirm" }],
    ] as const) {
      chrome.event({ kind: "cdp-event", tabId: tab.id, method, params });
    }
    await until(() => heard.length > 0, "the page event");
    expect(heard).toEqual(["Page.javascriptDialogOpening"]);
  });

  it("refuses a navigation to anything but a web page or about:blank", async () => {
    const h = mount();
    const chrome = await h.connect();
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    const res = await h.call("POST", `/tabs/${tab.id}/cdp`, {
      method: "Page.navigate",
      params: { url: "file:///etc/passwd" },
    });
    expect(res.status).toBe(400);
    expect((await errorOf(res)).error.code).toBe("invalid_url");
    expect(chrome.commands.some((c) => c.op === "cdp" && c.method === "Page.navigate")).toBe(false);
  });

  it.each([
    ["no_such_tab", 404, "no_such_tab"],
    ["tab_released", 409, "tab_released"],
    ["extension_paused", 503, "browser_unavailable"],
    ["cdp_refused", 403, "cdp_refused"],
    ["bad_url", 400, "invalid_url"],
    ["'Page.getLayoutMetrics' wasn't found", 422, "cdp_error"],
  ])("answers the extension's refusal %s with %i %s", async (refusal, status, code) => {
    const h = mount();
    const chrome = await h.connect();
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    chrome.cdp = () => {
      throw new Error(refusal);
    };
    const res = await h.call("POST", `/tabs/${tab.id}/cdp`, { method: "Page.getLayoutMetrics" });
    expect(res.status).toBe(status);
    expect((await errorOf(res)).error.code).toBe(code);
  });

  it("passes a page-level method through", async () => {
    const h = mount();
    const chrome = await h.connect();
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    chrome.cdp = (_tabId, method) => (method === "Page.getLayoutMetrics" ? { ok: 1 } : {});
    const res = await h.call("POST", `/tabs/${tab.id}/cdp`, { method: "Page.getLayoutMetrics" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ result: { ok: 1 } });
  });
});

/**
 * A page in Chrome that knows its size: its window's content area (what `set-window-size` gave),
 * unless a device-metrics override emulates another; the override's pixel ratio over the
 * screen's 1.
 */
function sizedPage(chrome: FakeChrome) {
  const window = { width: 1280, height: 720 };
  let override: { width: number; height: number; scale: number } | null = null;
  const sizes = chrome.windowGives;
  chrome.windowGives = (width, height) => {
    const given = sizes === null ? { width, height } : sizes(width, height);
    Object.assign(window, given);
    return given;
  };
  const overrides: unknown[] = [];
  chrome.cdp = (tabId, method, params) => {
    if (method === "Emulation.setDeviceMetricsOverride") {
      overrides.push(params);
      const p = params as { width: number; height: number; deviceScaleFactor: number };
      override = { width: p.width, height: p.height, scale: p.deviceScaleFactor };
      return {};
    }
    if (method === "Emulation.clearDeviceMetricsOverride") {
      overrides.push(null);
      override = null;
      return {};
    }
    if (method === "Page.captureScreenshot") return { data: "iVBORw0KGgo=" };
    if (method !== "Runtime.evaluate") return {};
    if (expressionOf(params).includes("innerWidth, innerHeight, devicePixelRatio")) {
      const emulated = override !== null && override.width > 0;
      return evaluated([
        emulated ? override!.width : window.width,
        emulated ? override!.height : window.height,
        override !== null && override.scale > 0 ? override.scale : 1,
      ]);
    }
    return page(tabId, method, params);
  };
  return { window, overrides };
}

describe("a page size in the user's Chrome", () => {
  it("sizes a window of the tab's own to it, and emulates nothing when Chrome gives that size", async () => {
    const h = mount();
    const chrome = await h.connect();
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    const { overrides } = sizedPage(chrome);

    const res = await h.call("POST", `/tabs/${tab.id}/viewport`, { width: 1200, height: 660 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      tab: { id: tab.id, viewport: { width: 1200, height: 660 } },
      width: 1200,
      height: 660,
      scale: 1,
    });
    expect(chrome.commands).toContainEqual({
      op: "set-window-size",
      tabId: tab.id,
      width: 1200,
      height: 660,
    });
    // The window itself is that size: nothing is emulated over it.
    expect(overrides).toEqual([null]);
    await h.call("POST", `/tabs/${tab.id}/screenshot`, {});
    expect(overrides).toEqual([null]);
  });

  it("emulates the size when Chrome gives the window another, again before each later action", async () => {
    const h = mount();
    const chrome = await h.connect();
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    // The screen holds no window that tall.
    chrome.windowGives = (width, height) => ({ width, height: Math.min(height, 900) });
    const { overrides } = sizedPage(chrome);

    const res = await h.call("POST", `/tabs/${tab.id}/viewport`, { width: 1920, height: 1080 });
    expect(await res.json()).toMatchObject({
      tab: { viewport: { width: 1920, height: 1080, emulated: true } },
      width: 1920,
      height: 1080,
    });
    const emulation = { width: 1920, height: 1080, deviceScaleFactor: 0, mobile: false };
    expect(overrides).toEqual([emulation]);
    // The extension detaches after a minute of quiet, which drops the override: every action
    // sends it again first.
    await h.call("POST", `/tabs/${tab.id}/screenshot`, {});
    expect(overrides).toEqual([emulation, emulation]);

    // Fitting again clears it, and the window stays as it is.
    const fit = await h.call("POST", `/tabs/${tab.id}/viewport`, { fit: true });
    const fitted = await json<{ tab: BuiltinBrowserTab; width: number }>(fit);
    expect(fitted.tab.viewport).toBeUndefined();
    expect(fitted.width).toBe(1920);
    expect(overrides.at(-1)).toBeNull();
    expect(chrome.commands.filter((c) => c.op === "set-window-size")).toHaveLength(1);
  });

  it("emulates the size with an extension too old to size windows", async () => {
    const h = mount();
    const chrome = await h.connect();
    const { tab } = await json<{ tab: BuiltinBrowserTab }>(await h.call("POST", "/tabs", {}));
    const { overrides } = sizedPage(chrome);
    chrome.windowGives = null;

    const res = await h.call("POST", `/tabs/${tab.id}/viewport`, {
      width: 390,
      height: 844,
      scale: 3,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      tab: { viewport: { width: 390, height: 844, scale: 3, emulated: true } },
      width: 390,
      height: 844,
      scale: 3,
    });
    expect(overrides).toEqual([{ width: 390, height: 844, deviceScaleFactor: 3, mobile: false }]);
  });
});
