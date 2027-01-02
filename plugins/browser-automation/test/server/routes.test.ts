/**
 * /api/builtin-browser over a fake shell, with the browser mounted directly (short timings,
 * an injected importer): availability and its 503 reasons, the admin gate, opening a tab
 * through a window's claim, the shape of what each agent action answers, and the homepage.
 *
 * When a script opens one popup, the action reports the single tab claimed by the window.
 *
 * Session isolation: lists, status and active targets stay within the caller's Session;
 * explicit foreign targets are refused; a new Session navigates its own fresh tab. Popups
 * inherit the opener's Session and Project storage after an action has finished. Sessions in
 * one Project share a partition; another Project has a different one. Draft adoption moves
 * claimed and pending pages without changing storage. Cookie import/clear select that Project.
 *
 * module.test.ts covers the same routes assembled in the real platform tree.
 */
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BrowserLinks,
  BuiltinBrowserExecResult,
  BuiltinBrowserImportResult,
  BuiltinBrowserImportSource,
  BuiltinBrowserScanResult,
  BuiltinBrowserServerEvent,
  BuiltinBrowserSettings,
  BuiltinBrowserStatus,
  BuiltinBrowserTab,
  BuiltinBrowserWaitResult,
} from "@prismshadow/penguin-server/api";
import { Amr } from "@prismshadow/penguin-server/plugin";
import type { AppEnv } from "@prismshadow/penguin-server/plugin";
import type { UserRow } from "@prismshadow/penguin-library-principal";
import { handleError } from "./host.js";
import { ImportSourceNotFoundError } from "../../src/server/import/index.js";
import { builtinBrowserRoutes } from "../../src/server/routes.js";
import { BuiltinBrowser, MAX_TABS, browserUrl, homepageUrl } from "../../src/server/service.js";
import type { Importer } from "../../src/server/service.js";
import {
  FakeShell,
  clickable,
  evaluated,
  expressionOf,
  isFieldRead,
  isFocus,
  isLocate,
  page,
  tab,
} from "./fake-shell.js";
import type { StartPageSite } from "../../src/start-sites.js";
import type { CdpHandler } from "./fake-shell.js";

const FAST = {
  helloTimeoutMs: 50,
  helloRetryMs: 60_000,
  quietMs: 0,
  inputPace: 0,
  reloadWaitMs: 200,
  loadWaitMs: 500,
  popupClaimMs: 200,
  openClaimMs: 300,
  closeWaitMs: 200,
  publishDelayMs: 0,
};

let root: string;
const browsers: BuiltinBrowser[] = [];
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-bb-routes-"));
});
afterEach(async () => {
  for (const b of browsers.splice(0)) {
    b.dispose();
    // The history's last write is under way; the directory goes after it.
    await b.history.flush();
  }
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

interface Harness {
  shell: FakeShell;
  browser: BuiltinBrowser;
  events: BuiltinBrowserServerEvent[];
  nextOpen(): Promise<Extract<BuiltinBrowserServerEvent, { type: "builtin_browser_open" }>>;
  call(method: string, url: string, body?: unknown): Promise<Response>;
}

function mount(
  opts: {
    shell?: FakeShell | null;
    maxOpen?: () => number;
    admin?: boolean;
    human?: boolean;
    resourceAccess?: import("@prismshadow/penguin-server/plugin").SessionResourceAccess;
    projectOf?: (sessionId: string) => string | null;
    importer?: Importer;
    now?: () => number;
    log?: (line: string) => void;
    /** This server runs as another one's machine (PENGUIN_MACHINE=1). */
    machine?: boolean;
    /** The start page's sites, for its icons. */
    startSites?: StartPageSite[];
    /** Where the users' link clicks open (ui_prefs.browserLinks), kept in memory. */
    linkPrefs?: Map<string, BrowserLinks>;
  } = {},
): Harness {
  const shell = opts.shell === undefined ? new FakeShell() : opts.shell;
  const events: BuiltinBrowserServerEvent[] = [];
  let opened:
    | ((event: Extract<BuiltinBrowserServerEvent, { type: "builtin_browser_open" }>) => void)
    | undefined;
  const browser = new BuiltinBrowser({
    port: shell?.port ?? null,
    root,
    ...(opts.maxOpen ? { maxOpen: opts.maxOpen } : {}),
    publish: (event) => {
      events.push(event);
      if (event.type === "builtin_browser_open") {
        const next = opened;
        opened = undefined;
        next?.(event);
      }
    },
    ...(opts.projectOf ? { projectOf: opts.projectOf } : {}),
    log: opts.log ?? (() => {}),
    sleep: async () => {},
    timing: FAST,
    ...(opts.importer ? { importer: opts.importer } : {}),
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.machine ? { machine: true } : {}),
    ...(opts.startSites ? { startSites: opts.startSites } : {}),
    ...(opts.linkPrefs
      ? {
          linkPrefs: {
            get: (userId: string) => opts.linkPrefs?.get(userId) ?? null,
            set: (userId: string, links: BrowserLinks) => void opts.linkPrefs?.set(userId, links),
          },
        }
      : {}),
  });
  browsers.push(browser);
  const app = new Hono<AppEnv>();
  app.onError((err, c) => handleError(err, c));
  app.use("*", async (c, next) => {
    const isAdmin = opts.admin !== false;
    const userId = isAdmin ? "admin" : "bob";
    c.set("user", { userId, isAdmin } as UserRow);
    const amr = opts.human ? Amr.DESKTOP : Amr.TOKEN;
    c.set("authContext", {
      principalId: userId,
      isAdmin,
      amr: amr.values,
    });
    c.set("amr", amr);
    await next();
  });
  app.route(
    "/api/builtin-browser",
    builtinBrowserRoutes(
      browser,
      opts.resourceAccess ? { resourceAccess: opts.resourceAccess } : {},
    ),
  );
  return {
    shell: shell ?? new FakeShell(),
    browser,
    events,
    nextOpen: () =>
      new Promise((resolve) => {
        opened = resolve;
      }),
    call: async (method, url, body) =>
      app.request(`/api/builtin-browser${url}`, {
        method,
        headers: body !== undefined ? { "content-type": "application/json" } : {},
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
  };
}

const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const errorOf = async (res: Response) =>
  (await res.json()) as { error: { code: string; message: string; reason?: string } };
const flush = () => new Promise((resolve) => setImmediate(resolve));
/** Lets the fake shell's replies and the browser's timers run until `ready()` holds. */
async function until(ready: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  throw new Error(`timed out waiting for ${what}`);
}
function openEvent(events: BuiltinBrowserServerEvent[]) {
  const open = events.find((e) => e.type === "builtin_browser_open");
  if (open?.type !== "builtin_browser_open") throw new Error("no open event");
  return open;
}

/** Create an owned page through the same open/claim exchange as a real window. */
async function openOwned(h: Harness, id: number, sessionId: string, projectId?: string) {
  const announced = h.nextOpen();
  const response = h.call("POST", "/tabs", {
    url: "about:blank",
    sessionId,
    ...(projectId ? { projectId } : {}),
  });
  const event = await announced;
  h.shell.show(tab(id));
  expect(
    (await h.call("POST", "/tabs/claim", { requestId: event.requestId, tabId: id })).status,
  ).toBe(204);
  expect((await response).status).toBe(200);
  return event;
}

describe("availability", () => {
  it("is not_desktop without a shell port, and says so with a reason on every action", async () => {
    const h = mount({ shell: null });
    const status = await json<BuiltinBrowserStatus>(await h.call("GET", "/status"));
    expect(status).toEqual({
      available: false,
      reason: "not_desktop",
      backend: "builtin",
      backends: [{ backend: "builtin", available: false, reason: "not_desktop" }],
      tabs: [],
      activeTabId: null,
    });
    const res = await h.call("POST", "/tabs/active/scan", {});
    expect(res.status).toBe(503);
    expect((await errorOf(res)).error).toMatchObject({
      code: "browser_unavailable",
      reason: "not_desktop",
    });
  });

  it("is shell_unsupported when the shell never answers hello", async () => {
    const shell = new FakeShell();
    shell.speaksBrowser = false;
    const h = mount({ shell });
    const status = await json<BuiltinBrowserStatus>(await h.call("GET", "/status"));
    expect(status).toMatchObject({ available: false, reason: "shell_unsupported" });
    const res = await h.call("GET", "/tabs");
    expect(res.status).toBe(503);
    expect((await errorOf(res)).error.reason).toBe("shell_unsupported");
  });

  it("is available once the shell answers, with the tabs it already hosts", async () => {
    const shell = new FakeShell();
    shell.guests.set(4, tab(4));
    shell.guests.set(7, tab(7));
    const h = mount({ shell });
    const status = await json<BuiltinBrowserStatus>(await h.call("GET", "/status"));
    expect(status).toEqual({
      available: true,
      backend: "builtin",
      backends: [{ backend: "builtin", available: true }],
      tabs: [tab(4), tab(7)],
      activeTabId: 7,
      // No agent's turn holds the browser.
      leases: [],
    });
  });

  it("is for admins only, status included", async () => {
    const h = mount({ admin: false });
    for (const [method, url] of [
      ["GET", "/status"],
      ["GET", "/history"],
      ["POST", "/tabs/active/exec"],
    ] as const) {
      const res = await h.call(method, url, method === "POST" ? { script: "1" } : undefined);
      expect(res.status).toBe(403);
      expect((await errorOf(res)).error.code).toBe("admin_required");
    }
  });
});

describe("tabs", () => {
  it("opens a tab through a window's claim, then waits for the page to load", async () => {
    const h = mount();
    h.shell.cdp = page(() => ({}));
    const opening = h.call("POST", "/tabs", { url: "example.test/start", sessionId: "s1" });
    await until(() => h.events.some((e) => e.type === "builtin_browser_open"), "the open event");
    const open = openEvent(h.events);
    expect(open).toMatchObject({
      url: "https://example.test/start",
      activate: true,
      sessionId: "s1",
    });
    // The window creates the <webview>, the shell reports it, the window claims it.
    h.shell.show(tab(21, { url: "https://example.test/start", title: "Start" }));
    const claim = await h.call("POST", "/tabs/claim", { requestId: open.requestId, tabId: 21 });
    expect(claim.status).toBe(204);
    // A second window's claim of the same request is a duplicate it should remove.
    const again = await h.call("POST", "/tabs/claim", { requestId: open.requestId, tabId: 22 });
    expect(again.status).toBe(409);
    expect((await errorOf(again)).error.code).toBe("already_claimed");
    const res = await opening;
    expect(res.status).toBe(200);
    expect((await json<{ tab: BuiltinBrowserTab }>(res)).tab).toMatchObject({
      id: 21,
      title: "Start",
    });
    expect(h.browser.tabs.activeTabId).toBe(21);
    await until(
      () =>
        h.events.some(
          (e) =>
            e.type === "builtin_browser_tabs" && e.backend === "builtin" && e.activeTabId === 21,
        ),
      "the tabs event",
    );
  });

  it("waits for a new tab's page, not the empty document a quick claim finds", async () => {
    const h = mount();
    // The initial empty document reads as loaded, as it does in Chromium.
    h.shell.cdp = page(() => ({}));
    let answered = false;
    const opening = h.call("POST", "/tabs", { url: "https://example.test/slow" }).then((res) => {
      answered = true;
      return res;
    });
    await until(() => h.events.some((e) => e.type === "builtin_browser_open"), "the open event");
    const open = openEvent(h.events);
    // The window claims the tab while its first page is still on its way.
    h.shell.show(tab(21, { url: "", title: "", loading: true }));
    await h.call("POST", "/tabs/claim", { requestId: open.requestId, tabId: 21 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(answered).toBe(false);
    h.shell.show(tab(21, { url: "https://example.test/slow", title: "Slow", loading: false }));
    const res = await opening;
    expect(res.status).toBe(200);
    expect((await json<{ tab: BuiltinBrowserTab }>(res)).tab).toMatchObject({
      id: 21,
      url: "https://example.test/slow",
    });
  });

  it("releases the slot and rejects the late guest when no window claims the tab", async () => {
    const h = mount({ maxOpen: () => 1 });
    const res = await h.call("POST", "/tabs", {});
    expect(res.status).toBe(503);
    expect((await errorOf(res)).error).toMatchObject({
      code: "browser_unavailable",
      reason: "no_window",
    });
    const open = h.events.find((e) => e.type === "builtin_browser_open");
    expect(open).toMatchObject({ url: "about:blank" });
    const late = await h.call("POST", "/tabs/claim", { requestId: open!.requestId, tabId: 3 });
    expect((await errorOf(late)).error.code).toBe("unknown_request");
    expect((await openOwned(h, 4, "retry")).sessionId).toBe("retry");
  });

  it("refuses a page the browser cannot open", async () => {
    const h = mount();
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "mailto:a@b.test"]) {
      const res = await h.call("POST", "/tabs", { url });
      expect(res.status).toBe(400);
      expect((await errorOf(res)).error.code).toBe("invalid_url");
    }
  });

  it("lets a page open at most 3 tabs in 5 seconds, and drops the rest", async () => {
    let clock = 1_000_000;
    const logs: string[] = [];
    const h = mount({ now: () => clock, log: (line) => logs.push(line) });
    h.shell.show(tab(2));
    const popup = (n: number) =>
      h.shell.event({ kind: "open-request", url: `https://popup.test/${n}`, openerTabId: 2 });
    const opens = () => h.events.filter((e) => e.type === "builtin_browser_open").length;
    for (let n = 0; n < 5; n++) popup(n);
    await flush();
    expect(opens()).toBe(3);
    expect(logs.filter((line) => line.includes("dropped a popup of tab 2"))).toHaveLength(2);
    clock += 5_000;
    popup(5);
    await flush();
    expect(opens()).toBe(4);
  });

  it("holds no more than its tab limit: an agent's new tab is refused, a page's popup dropped", async () => {
    const h = mount();
    for (let id = 1; id <= MAX_TABS; id++) h.shell.show(tab(id));
    const res = await h.call("POST", "/tabs", { url: "https://example.test/" });
    expect(res.status).toBe(409);
    expect((await errorOf(res)).error.code).toBe("too_many_tabs");
    h.shell.event({ kind: "open-request", url: "https://popup.test/", openerTabId: 1 });
    await flush();
    expect(h.events.some((e) => e.type === "builtin_browser_open")).toBe(false);
  });

  it("activates, closes through the window, and resolves `active`", async () => {
    const h = mount();
    h.shell.show(tab(1));
    h.shell.show(tab(2));
    await flush();
    const activated = await h.call("POST", "/tabs/1/activate");
    expect((await json<{ tab: BuiltinBrowserTab }>(activated)).tab.id).toBe(1);
    expect((await json<{ activeTabId: number }>(await h.call("GET", "/tabs"))).activeTabId).toBe(1);

    const closing = h.call("DELETE", "/tabs/active");
    await until(() => h.events.some((e) => e.type === "builtin_browser_close"), "the close event");
    expect(h.events).toContainEqual({ type: "builtin_browser_close", tabId: 1 });
    h.shell.close(1);
    expect((await closing).status).toBe(204);
    expect(h.browser.tabs.ids()).toEqual([2]);

    // A window that does not remove the tab leaves it open: no_window.
    const stuck = await h.call("DELETE", "/tabs/2");
    expect((await errorOf(stuck)).error.reason).toBe("no_window");
    expect((await errorOf(await h.call("POST", "/tabs/99/activate"))).error.code).toBe(
      "no_such_tab",
    );
  });

  it("answers no_tab for `active` when nothing is open", async () => {
    const h = mount();
    const res = await h.call("POST", "/tabs/active/scan", {});
    expect(res.status).toBe(404);
    expect((await errorOf(res)).error.code).toBe("no_tab");
  });
});

describe("agent actions", () => {
  it("navigates an open tab and returns it loaded", async () => {
    const h = mount();
    await openOwned(h, 3, "s9");
    h.shell.show(tab(3, { url: "https://before.test/" }));
    h.shell.cdp = page((tabId, method, params) => {
      if (method === "Page.navigate") {
        h.shell.show(tab(tabId, { url: String(params?.url), title: "After" }));
        return { frameId: "f" };
      }
      return {};
    });
    const res = await h.call("POST", "/tabs/3/navigate", {
      url: "https://after.test/x",
      sessionId: "s9",
    });
    expect(res.status).toBe(200);
    expect((await json<{ tab: BuiltinBrowserTab }>(res)).tab).toMatchObject({
      id: 3,
      url: "https://after.test/x",
    });
    const activity = h.events.filter((e) => e.type === "builtin_browser_activity");
    expect(activity).toEqual([
      {
        type: "builtin_browser_activity",
        tabId: 3,
        busy: true,
        action: "navigate",
        sessionId: "s9",
      },
      {
        type: "builtin_browser_activity",
        tabId: 3,
        busy: false,
        action: "navigate",
        sessionId: "s9",
      },
    ]);
  });

  it("reports a page that cannot be reached", async () => {
    const h = mount();
    h.shell.show(tab(3));
    h.shell.cdp = page(() => ({ frameId: "f", errorText: "net::ERR_NAME_NOT_RESOLVED" }));
    const res = await h.call("POST", "/tabs/3/navigate", { url: "https://nowhere.invalid/" });
    expect(res.status).toBe(502);
    expect((await errorOf(res)).error.code).toBe("navigation_failed");
  });

  it("opens a tab to navigate `active` when none is open", async () => {
    const h = mount();
    h.shell.cdp = page(() => ({}));
    const pending = h.call("POST", "/tabs/active/navigate", { url: "https://first.test/" });
    await until(() => h.events.some((e) => e.type === "builtin_browser_open"), "the open event");
    const open = openEvent(h.events);
    h.shell.show(tab(8, { url: "https://first.test/" }));
    await h.call("POST", "/tabs/claim", { requestId: open.requestId, tabId: 8 });
    expect((await json<{ tab: BuiltinBrowserTab }>(await pending)).tab.id).toBe(8);
  });

  it("scans with the tab list beside the content", async () => {
    const h = mount();
    h.shell.show(tab(5));
    h.shell.show(tab(6));
    let expression = "";
    h.shell.cdp = (_tabId, _method, params) => {
      expression = expressionOf(params);
      return evaluated({ content: "<main>hi</main>", truncated: true });
    };
    const res = await h.call("POST", "/tabs/5/scan", {
      textOnly: false,
      maxChars: 1000,
      instruction: "Order",
    });
    const scan = await json<BuiltinBrowserScanResult>(res);
    expect(scan).toEqual({
      tab: tab(5),
      tabs: [tab(5), tab(6)],
      activeTabId: 5,
      content: "<main>hi</main>",
      truncated: true,
    });
    expect(expression).toContain(
      '__penguinScan({"textOnly":false,"maxChars":1000,"instruction":"Order"',
    );
  });

  it("gives the text scan a third of the budget, as GenericAgent's web_scan does", async () => {
    const h = mount();
    h.shell.show(tab(5));
    const seen: string[] = [];
    h.shell.cdp = (_t, _m, params) => {
      seen.push(expressionOf(params));
      return evaluated({ content: "text", truncated: false });
    };
    await h.call("POST", "/tabs/5/scan", { textOnly: true });
    await h.call("POST", "/tabs/5/scan", { textOnly: true, maxChars: 5000 });
    await h.call("POST", "/tabs/5/scan", { textOnly: true, full: true });
    // The viewport's budget is 12000, the whole page's 35000.
    expect(seen[0]).toContain('"maxChars":4000');
    expect(seen[1]).toContain('"maxChars":1666');
    expect(seen[2]).toContain('"maxChars":11666');
  });

  it("reads the viewport by default and says how many interactive elements lie beyond it", async () => {
    const h = mount();
    h.shell.show(tab(5));
    h.shell.cdp = () =>
      evaluated({
        content: "<main>[@1]hi</main>",
        truncated: false,
        offscreen: { above: 2, below: 40 },
        lastRef: 1,
      });
    const scan = await json<BuiltinBrowserScanResult>(await h.call("POST", "/tabs/5/scan", {}));
    expect(scan.content).toBe("<main>[@1]hi</main>");
    expect(scan.offscreen).toEqual({ above: 2, below: 40 });
  });

  it("continues each scan's refs above the highest one given before, so a ref is never reused", async () => {
    const h = mount();
    h.shell.show(tab(5));
    h.shell.show(tab(6));
    const seen: string[] = [];
    let lastRef = 0;
    h.shell.cdp = (_t, _m, params) => {
      seen.push(expressionOf(params));
      lastRef += 7;
      return evaluated({ content: "x", truncated: false, lastRef });
    };
    await h.call("POST", "/tabs/5/scan", {});
    await h.call("POST", "/tabs/6/scan", {});
    expect(seen[0]).toContain('"refFloor":0');
    expect(seen[1]).toContain('"refFloor":7');
  });

  it("narrows a scan to an element, and fails it as a click would when the element is gone", async () => {
    const h = mount();
    h.shell.show(tab(5));
    const seen: string[] = [];
    h.shell.cdp = (_t, _m, params) => {
      seen.push(expressionOf(params));
      return evaluated({
        error: "ref_stale",
        message: "@12 no longer names an element on this page.",
      });
    };
    const res = await h.call("POST", "/tabs/5/scan", { within: "@12" });
    expect(res.status).toBe(422);
    expect((await errorOf(res)).error.code).toBe("ref_stale");
    expect(seen[0]).toContain('"within":{"ref":"12"}');
  });

  it("answers exec with the value, the transients and the diff", async () => {
    const h = mount();
    await openOwned(h, 2, "s1");
    let script = "";
    h.shell.cdp = page(
      (_t, method, params) => {
        if (method === "Runtime.evaluate") script = expressionOf(params);
        return evaluated({ ok: true, data: { rows: 3 } });
      },
      { transients: ["Added to cart"], changed: 14, topChange: "<div>Cart (1)</div>" },
    );
    const res = await h.call("POST", "/tabs/2/exec", {
      script: "return {rows: 3}",
      sessionId: "s1",
    });
    const result = await json<BuiltinBrowserExecResult>(res);
    expect(result).toEqual({
      status: "success",
      tabId: 2,
      value: { rows: 3 },
      transients: ["Added to cart"],
      diff: { changed: 14, topChange: "<div>Cart (1)</div>" },
    });
    // The script travels to the page inside GenericAgent's executor, as a JSON string.
    expect(script).toContain('const jsCode = "return {rows: 3}".trim();');
  });

  /** The shell relaying a dialog the page opened; the page is blocked until it is answered. */
  async function openDialog(
    h: Harness,
    answers: unknown[],
    params: { type: string; message: string; defaultPrompt?: string },
  ): Promise<void> {
    const count = answers.length;
    h.shell.event({
      kind: "cdp-event",
      tabId: 2,
      method: "Page.javascriptDialogOpening",
      params: { url: "https://example.test/2", hasBrowserHandler: true, ...params },
    });
    await until(() => answers.length > count, `the ${params.type} answered`);
  }

  it("answers the page's dialogs during an action: alerts accepted, the rest dismissed", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const answers: unknown[] = [];
    h.shell.cdp = page(async (_t, method, params) => {
      if (method === "Page.handleJavaScriptDialog") {
        answers.push(params);
        return {};
      }
      if (method !== "Runtime.evaluate") return {};
      await openDialog(h, answers, { type: "alert", message: "Saved" });
      await openDialog(h, answers, { type: "confirm", message: "Delete this item?" });
      return evaluated({ ok: true, data: "done" });
    });
    const result = await json<BuiltinBrowserExecResult>(
      await h.call("POST", "/tabs/2/exec", { script: "go()" }),
    );
    expect(result.value).toBe("done");
    expect(result.dialogs).toEqual([
      { type: "alert", message: "Saved", accepted: true },
      { type: "confirm", message: "Delete this item?", accepted: false },
    ]);
    expect(answers).toEqual([{ accept: true }, { accept: false }]);
    // Page events are on for the span of the action, the dialog's relayed, and off again after.
    const switches = h.shell.commands.filter(
      (c) => c.op === "cdp" && (c.method === "Page.enable" || c.method === "Page.disable"),
    );
    expect(switches).toEqual([
      {
        op: "cdp",
        tabId: 2,
        method: "Page.enable",
        params: {},
        events: [
          "Page.javascriptDialogOpening",
          "Page.frameStartedLoading",
          "Page.frameStoppedLoading",
        ],
      },
      { op: "cdp", tabId: 2, method: "Page.disable", params: {}, events: [] },
    ]);
  });

  it("accepts every dialog with acceptDialogs, a prompt with its default text", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const answers: unknown[] = [];
    h.shell.cdp = page(async (_t, method, params) => {
      if (method === "Page.handleJavaScriptDialog") {
        answers.push(params);
        return {};
      }
      const check = clickable(params, { x: 10, y: 10, tag: "button", text: "Ask" });
      if (check !== undefined) return check;
      if (method === "Input.dispatchMouseEvent" && params?.type === "mouseReleased") {
        await openDialog(h, answers, { type: "prompt", message: "How many?", defaultPrompt: "3" });
      }
      return {};
    });
    const result = await json<BuiltinBrowserExecResult>(
      await h.call("POST", "/tabs/2/click", { selector: "#ask", acceptDialogs: true }),
    );
    expect(result.dialogs).toEqual([{ type: "prompt", message: "How many?", accepted: true }]);
    expect(answers).toEqual([{ accept: true, promptText: "3" }]);
  });

  it("runs one action at a time on a tab, so their measurements never overlap", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const order: string[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = () => resolve();
    });
    h.shell.cdp = async (_t, method, params) => {
      const expression = expressionOf(params);
      if (method !== "Runtime.evaluate") return {};
      if (expression.includes("startStrMonitor(450);")) {
        order.push("begin");
        return evaluated(true);
      }
      if (expression.includes("findChangedElements(snap,")) {
        order.push("end");
        return evaluated({ transients: [], changed: 0 });
      }
      if (expression.includes("'first'")) {
        order.push("first");
        await gate;
        return evaluated({ ok: true, data: 1 });
      }
      if (expression.includes("'second'")) {
        order.push("second");
        return evaluated({ ok: true, data: 2 });
      }
      return evaluated("complete");
    };
    const first = h.call("POST", "/tabs/2/exec", { script: "return 'first'" });
    await until(() => order.includes("first"), "the first script");
    const second = h.call("POST", "/tabs/2/exec", { script: "return 'second'" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(order).toEqual(["begin", "first"]);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(["begin", "first", "end", "begin", "second", "end"]);
  });

  it("keeps the keys of a returned object in the order the page built them", async () => {
    const h = mount();
    h.shell.show(tab(2));
    // The page's executor answers with JSON text, which crosses the shell unsorted.
    h.shell.cdp = page(() =>
      evaluated(JSON.stringify({ ok: true, data: { total: "$19.99", date: "2026-09-20" } })),
    );
    const res = await h.call("POST", "/tabs/2/exec", { script: "return row", noMonitor: true });
    expect(await res.text()).toContain('"value":{"total":"$19.99","date":"2026-09-20"}');
  });

  it("notes when nothing visible happened, and skips measuring with noMonitor", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const methods: string[] = [];
    h.shell.cdp = page((_t, method) => {
      methods.push(method);
      return evaluated({ ok: true, data: "x" });
    });
    const quiet = await json<BuiltinBrowserExecResult>(
      await h.call("POST", "/tabs/2/exec", { script: "1" }),
    );
    expect(quiet).toMatchObject({
      status: "success",
      diff: { changed: 0 },
      transients: [],
      suggestion: expect.stringMatching(/^No visible change on the page\./),
    });
    const bare = await json<BuiltinBrowserExecResult>(
      await h.call("POST", "/tabs/2/exec", { script: "document.title", noMonitor: true }),
    );
    expect(bare).toEqual({ status: "success", tabId: 2, value: "x" });
  });

  it("reports the script's own failure in band", async () => {
    const h = mount();
    h.shell.show(tab(2));
    h.shell.cdp = page(() =>
      evaluated({ ok: false, error: { name: "TypeError", message: "x is not a function" } }),
    );
    const result = await json<BuiltinBrowserExecResult>(
      await h.call("POST", "/tabs/2/exec", { script: "x()" }),
    );
    expect(result).toMatchObject({
      status: "failed",
      tabId: 2,
      error: "TypeError: x is not a function",
    });
  });

  it("reports a navigation the script caused as reloaded", async () => {
    const h = mount();
    h.shell.show(tab(2));
    h.shell.cdp = page(() => {
      throw new Error("Inspected target navigated or closed");
    });
    const result = await json<BuiltinBrowserExecResult>(
      await h.call("POST", "/tabs/2/exec", { script: "location.href = 'https://next.test/'" }),
    );
    expect(result).toEqual({ status: "success", tabId: 2, reloaded: true });

    // A navigation the page started after the script returned is found by the end measure.
    const late = mount();
    late.shell.show(tab(2));
    late.shell.cdp = page(() => evaluated({ ok: true }), { lost: true });
    const after = await json<BuiltinBrowserExecResult>(
      await late.call("POST", "/tabs/2/exec", { script: "go()" }),
    );
    expect(after).toEqual({ status: "success", tabId: 2, reloaded: true });
  });

  it("lists the popup a script opened as a new tab", async () => {
    const h = mount();
    await openOwned(h, 2, "s4");
    h.events.length = 0;
    const script = "window.open('https://popup.test/')";
    h.shell.cdp = page((_tabId, method, params) => {
      if (method !== "Runtime.evaluate" || !expressionOf(params).includes(script)) return {};
      // The page calls window.open: the shell denies it and asks for a tab instead.
      h.shell.event({ kind: "open-request", url: "https://popup.test/", openerTabId: 2 });
      return evaluated({ ok: true });
    });
    const announced = h.nextOpen();
    const exec = h.call("POST", "/tabs/2/exec", { script, sessionId: "s4" });
    // The window creates the popup's tab and claims it.
    const open = await announced;
    expect(open).toMatchObject({
      url: "https://popup.test/",
      openerTabId: 2,
      activate: true,
      sessionId: "s4",
    });
    h.shell.show(tab(30, { url: "https://popup.test/" }));
    await h.call("POST", "/tabs/claim", { requestId: open.requestId, tabId: 30 });
    const result = await json<BuiltinBrowserExecResult>(await exec);
    expect(h.events.filter((e) => e.type === "builtin_browser_open")).toHaveLength(1);
    expect(result.newTabs).toEqual([{ id: 30, url: "https://popup.test/" }]);
    expect(result.diff).toBeUndefined();
    expect(result.suggestion).toMatch(/New tabs opened/);
  });

  it("clicks by moving the pointer onto the element, then pressing and releasing there", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const mouse: { type: string; x: number; y: number; button?: string }[] = [];
    const pointer: unknown[] = [];
    h.shell.cdp = page(
      (_t, method, params) => {
        if (method === "Input.dispatchMouseEvent") {
          mouse.push(params as (typeof mouse)[number]);
          return {};
        }
        return clickable(params, { x: 120, y: 48, tag: "button", text: "Search" }) ?? {};
      },
      { changed: 3 },
    );
    const res = await h.call("POST", "/tabs/2/click", { selector: "button.go", index: 0 });
    const result = await json<BuiltinBrowserExecResult>(res);
    expect(result).toMatchObject({
      status: "success",
      clicked: { x: 120, y: 48, tag: "button", text: "Search" },
      diff: { changed: 3 },
    });
    // A path of moves ending on the point, then the press and the release at it.
    const types = mouse.map((p) => p.type);
    expect(types.slice(-2)).toEqual(["mousePressed", "mouseReleased"]);
    const moves = mouse.slice(0, -2);
    expect(moves.length).toBeGreaterThanOrEqual(8);
    expect(moves.every((p) => p.type === "mouseMoved")).toBe(true);
    expect(moves.at(-1)).toMatchObject({ x: 120, y: 48 });
    expect(mouse.at(-2)).toMatchObject({ x: 120, y: 48, button: "left", clickCount: 1 });
    // The window hears the gestures, to draw the agent's cursor.
    for (const event of h.events) {
      if (event.type === "builtin_browser_activity" && event.pointer !== undefined)
        pointer.push(event);
    }
    expect(pointer).toEqual([
      expect.objectContaining({
        tabId: 2,
        busy: true,
        action: "click",
        pointer: expect.objectContaining({ kind: "move" }),
      }),
      expect.objectContaining({
        tabId: 2,
        busy: true,
        action: "click",
        pointer: { kind: "click", points: [{ x: 120, y: 48, at: 0 }] },
      }),
    ]);
  });

  /** The pointer gestures the window heard, in order. */
  const gestures = (h: ReturnType<typeof mount>) =>
    h.events.flatMap((event) =>
      event.type === "builtin_browser_activity" && event.pointer !== undefined
        ? [event.pointer]
        : [],
    );
  /** A gesture's points come in their order, each after the one before, ending at `end`. */
  const glides = (
    points: { x: number; y: number; at: number }[],
    end: { x: number; y: number },
  ) => {
    expect(points.length).toBeGreaterThanOrEqual(8);
    for (let i = 1; i < points.length; i++)
      expect(points[i]!.at).toBeGreaterThan(points[i - 1]!.at);
    expect(points.at(-1)).toMatchObject(end);
  };

  it("tells the window the whole path a click's pointer takes, not only where it lands", async () => {
    const h = mount();
    h.shell.show(tab(2));
    h.shell.cdp = page((_t, method, params) =>
      method === "Input.dispatchMouseEvent"
        ? {}
        : (clickable(params, { x: 420, y: 300, tag: "a", text: "Orders" }) ?? {}),
    );
    await json<BuiltinBrowserExecResult>(
      await h.call("POST", "/tabs/2/click", { selector: "a", index: 0 }),
    );
    const [move] = gestures(h);
    expect(move?.kind).toBe("move");
    glides(move!.points, { x: 420, y: 300 });
  });

  it("moves the pointer onto a field before typing into it, and the window sees it glide there", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const order: string[] = [];
    let last: { x: number; y: number } | undefined;
    h.shell.cdp = page((_t, method, params) => {
      const expression = expressionOf(params);
      if (isFocus(expression)) return evaluated({ ok: true, before: "", secret: false });
      if (isFieldRead(expression)) return evaluated({ value: "cable", secret: false });
      if (method === "Input.dispatchMouseEvent") {
        if (order.at(-1) !== "move") order.push("move");
        last = { x: Number(params?.x), y: Number(params?.y) };
        return {};
      }
      if (method === "Input.dispatchKeyEvent") {
        if (order.at(-1) !== "keys") order.push("keys");
        return {};
      }
      return clickable(params, { x: 200, y: 120, tag: "input", text: "" }) ?? evaluated(true);
    });
    const res = await h.call("POST", "/tabs/2/type", { text: "cable", selector: "#search" });
    expect((await json<BuiltinBrowserExecResult>(res)).status).toBe("success");
    expect(order).toEqual(["move", "keys"]);
    expect(last).toEqual({ x: 200, y: 120 });
    const [move] = gestures(h);
    expect(move?.kind).toBe("move");
    glides(move!.points, { x: 200, y: 120 });
  });

  it("types into a field the pointer cannot reach all the same, without moving it", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const mouse: unknown[] = [];
    h.shell.cdp = page((_t, method, params) => {
      const expression = expressionOf(params);
      if (isFocus(expression)) return evaluated({ ok: true, before: "", secret: false });
      if (isFieldRead(expression)) return evaluated({ value: "cable", secret: false });
      if (isLocate(expression))
        return evaluated({ error: "target_covered", element: "label.cover" });
      if (method === "Input.dispatchMouseEvent") mouse.push(params);
      return evaluated(true);
    });
    const res = await h.call("POST", "/tabs/2/type", { text: "cable", selector: "#search" });
    expect((await json<BuiltinBrowserExecResult>(res)).status).toBe("success");
    expect(mouse).toEqual([]);
  });

  it("draws mouse input the agent sends itself over raw CDP, gliding to each new point", async () => {
    const h = mount();
    h.shell.show(tab(2));
    h.shell.cdp = page(() => ({}));
    const mouse = (type: string, x: number, y: number) =>
      h.call("POST", "/tabs/2/cdp", {
        method: "Input.dispatchMouseEvent",
        params: { type, x, y, button: type === "mouseMoved" ? "none" : "left" },
      });
    await mouse("mouseMoved", 100, 100);
    await mouse("mouseMoved", 600, 380);
    await mouse("mousePressed", 600, 380);
    await mouse("mouseReleased", 600, 380);
    const told = gestures(h);
    expect(told.map((g) => g.kind)).toEqual(["move", "move", "click"]);
    glides(told[1]!.points, { x: 600, y: 380 });
    expect(told[1]!.points[0]).toMatchObject({ x: 100, y: 100, at: 0 });
    expect(told[2]!.points).toEqual([{ x: 600, y: 380, at: 0 }]);
  });

  it("presses nothing when something covers the element, and names what does", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const mouse: string[] = [];
    h.shell.cdp = page((_t, method, params) => {
      if (method === "Input.dispatchMouseEvent") {
        mouse.push(String(params?.type));
        return {};
      }
      if (isLocate(expressionOf(params))) {
        return evaluated({
          error: "target_covered",
          element: 'button#go "Search"',
          covering: 'div.cookie-banner "We use cookies"',
          point: { x: 640, y: 400 },
        });
      }
      return {};
    });
    const res = await h.call("POST", "/tabs/2/click", { selector: "#go" });
    expect(res.status).toBe(422);
    const { error } = await errorOf(res);
    expect(error.code).toBe("target_covered");
    expect(error.message).toContain('div.cookie-banner "We use cookies" at 640,400');
    expect(mouse).toEqual([]);
  });

  it("answers target_missing when the element is not there, script_error when the page script throws", async () => {
    const h = mount();
    h.shell.show(tab(2));
    h.shell.cdp = page(() =>
      evaluated({ error: "target_missing", message: "No element matches #nope." }),
    );
    const res = await h.call("POST", "/tabs/2/click", { selector: "#nope" });
    expect(res.status).toBe(422);
    const missing = (await errorOf(res)).error;
    expect(missing.code).toBe("target_missing");
    expect(missing.message).toMatch(/^No element matches #nope\. .*penguin browser wait '#nope'/);
    h.shell.cdp = page(() => ({
      result: { type: "object" },
      exceptionDetails: {
        text: "Uncaught",
        exception: { description: "Error: something broke" },
      },
    }));
    const broken = await h.call("POST", "/tabs/2/click", { selector: "#nope" });
    expect((await errorOf(broken)).error).toEqual({
      code: "script_error",
      message: "Error: something broke",
    });
    const bad = await h.call("POST", "/tabs/2/click", {});
    expect(bad.status).toBe(400);
  });

  it("fails a click on a ref whose element is gone as ref_stale, and presses nothing", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const methods: string[] = [];
    const scripts: string[] = [];
    h.shell.cdp = page((_t, method, params) => {
      methods.push(method);
      if (method === "Runtime.evaluate") scripts.push(expressionOf(params));
      return evaluated({
        error: "ref_stale",
        message: "@12 no longer names an element on this page.",
      });
    });
    for (const body of [{ selector: "@12" }, { ref: "12" }]) {
      const res = await h.call("POST", "/tabs/2/click", body);
      expect(res.status).toBe(422);
      expect((await errorOf(res)).error.code).toBe("ref_stale");
    }
    expect(scripts.some((s) => s.includes('{"ref":"12"}'))).toBe(true);
    expect(methods.filter((m) => m.startsWith("Input."))).toEqual([]);
  });

  it("types short plain text key by key, reads the field back, and submits with Enter", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const calls: string[] = [];
    let typed = "";
    h.shell.cdp = page((_t, method, params) => {
      const expression = expressionOf(params);
      if (isFocus(expression)) {
        calls.push("focus");
        return evaluated({ ok: true, tag: "input", before: "old", secret: false });
      }
      if (isFieldRead(expression)) {
        calls.push("read");
        return evaluated({ value: typed, secret: false });
      }
      if (expression.includes("new Event('input'")) calls.push("events");
      else if (method === "Input.insertText") calls.push("insert");
      else if (method === "Input.dispatchKeyEvent") {
        if (params?.key === "Enter") calls.push(`enter:${String(params.type)}`);
        else if (params?.type === "keyDown") typed += String(params.text);
      }
      return evaluated(true);
    });
    const res = await h.call("POST", "/tabs/2/type", {
      text: "Head phones!",
      selector: "#search",
      submit: true,
    });
    const result = await json<BuiltinBrowserExecResult>(res);
    expect(result).toMatchObject({
      status: "success",
      typed: { match: "exact", value: "Head phones!" },
    });
    expect(typed).toBe("Head phones!");
    // No insertText and no synthetic events: the key events are the input.
    expect(calls).toEqual(["focus", "read", "enter:keyDown", "enter:keyUp"]);
  });

  it("inserts long or non-keyboard text at once, with input and change events after it", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const calls: string[] = [];
    h.shell.cdp = page((_t, method, params) => {
      const expression = expressionOf(params);
      if (isFocus(expression)) return evaluated({ ok: true, before: "", secret: false });
      if (isFieldRead(expression))
        return evaluated({ value: String(params?.text ?? "耳机"), secret: false });
      if (expression.includes("new Event('input'")) calls.push("events");
      else if (method === "Input.insertText") calls.push(`insert:${String(params?.text)}`);
      else if (method === "Input.dispatchKeyEvent") calls.push("key");
      return evaluated(true);
    });
    const res = await h.call("POST", "/tabs/2/type", { text: "耳机", selector: "#search" });
    expect((await json<BuiltinBrowserExecResult>(res)).typed).toEqual({
      match: "exact",
      value: "耳机",
    });
    expect(calls).toEqual(["insert:耳机", "events"]);
  });

  it("fails a type the field did not take, says so when the page changed it, and never echoes a password", async () => {
    const h = mount();
    h.shell.show(tab(2));
    let field = { before: "", after: "", secret: false };
    h.shell.cdp = page((_t, _method, params) => {
      const expression = expressionOf(params);
      if (isFocus(expression))
        return evaluated({ ok: true, before: field.before, secret: field.secret });
      if (isFieldRead(expression)) return evaluated({ value: field.after, secret: field.secret });
      return evaluated(true);
    });
    const type = async (text: string) =>
      json<BuiltinBrowserExecResult>(
        await h.call("POST", "/tabs/2/type", { text, selector: "#f" }),
      );

    field = { before: "", after: "", secret: false };
    const refused = await type("abc");
    expect(refused.status).toBe("failed");
    expect(refused.error).toMatch(/did not take the text/);

    field = { before: "", after: "(555) 010-2030", secret: false };
    expect((await type("5550102030")).typed).toEqual({ match: "changed", value: "(555) 010-2030" });

    field = { before: "", after: "hunter2", secret: true };
    expect((await type("hunter2")).typed).toEqual({ match: "exact" });
  });

  it("stops typing when the shell cannot give the tab keyboard focus, and says so", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const typing: string[] = [];
    h.shell.cdp = page((_t, method, params) => {
      if (method === "Input.insertText" || method === "Input.dispatchKeyEvent") {
        typing.push(method);
        throw new Error("keyboard_focus_failed");
      }
      if (isFocus(expressionOf(params))) return evaluated({ ok: true, before: "", secret: false });
      return evaluated(true);
    });
    const res = await h.call("POST", "/tabs/2/type", {
      text: "headphones",
      selector: "#search",
      submit: true,
    });
    const result = await json<BuiltinBrowserExecResult>(res);
    expect(result.status).toBe("failed");
    expect(result.error).toContain("could not take keyboard focus");
    // The refused keystroke is not followed by more, nor by an Enter.
    expect(typing).toEqual(["Input.dispatchKeyEvent"]);

    const raw = await h.call("POST", "/tabs/2/cdp", {
      method: "Input.dispatchKeyEvent",
      params: { type: "keyDown", key: "Enter" },
    });
    expect(raw.status).toBe(409);
    expect((await errorOf(raw)).error.code).toBe("keyboard_focus_failed");
  });

  it("waits for an element, a text or a disappearance, and fails in band when time runs out", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const conditions: unknown[] = [];
    let met = true;
    h.shell.cdp = page((_t, _method, params) => {
      const expression = expressionOf(params);
      const condition = /const condition = (.*);\n/.exec(expression)?.[1];
      if (condition === undefined) return {};
      conditions.push(JSON.parse(condition));
      return evaluated(met ? { met: true, tag: "div", text: "Results" } : { met: false });
    });
    const shown = await json<BuiltinBrowserWaitResult>(
      await h.call("POST", "/tabs/2/wait", { selector: ".results", index: 1 }),
    );
    expect(shown).toMatchObject({
      status: "success",
      tabId: 2,
      matched: { tag: "div", text: "Results" },
    });
    await h.call("POST", "/tabs/2/wait", { text: "Order placed" });
    await h.call("POST", "/tabs/2/wait", { selector: ".spinner", gone: true });
    expect(conditions).toEqual([
      { kind: "visible", target: { selector: ".results", index: 1 } },
      { kind: "text", text: "Order placed" },
      { kind: "gone", target: { selector: ".spinner" } },
    ]);
    met = false;
    const late = await json<BuiltinBrowserWaitResult>(
      await h.call("POST", "/tabs/2/wait", { selector: ".results", timeoutMs: 0 }),
    );
    expect(late).toMatchObject({ status: "failed", error: ".results did not appear within 0s." });
    expect((await h.call("POST", "/tabs/2/wait", {})).status).toBe(400);
    expect((await h.call("POST", "/tabs/2/wait", { text: "x", gone: true })).status).toBe(400);
  });

  it("takes a screenshot, of the viewport or the whole page", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const shots: unknown[] = [];
    h.shell.cdp = (_t, method, params) => {
      if (method === "Page.getLayoutMetrics")
        return { cssContentSize: { width: 1280.4, height: 4000 } };
      shots.push(params);
      return { data: "iVBORw0KGgo=" };
    };
    const view = await h.call("POST", "/tabs/2/screenshot", {});
    expect(await view.json()).toEqual({ mime: "image/png", data: "iVBORw0KGgo=" });
    await h.call("POST", "/tabs/2/screenshot", { fullPage: true });
    expect(shots).toEqual([
      { format: "png" },
      {
        format: "png",
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 1281, height: 4000, scale: 1 },
      },
    ]);
  });

  it("passes raw CDP through", async () => {
    const h = mount();
    h.shell.show(tab(2));
    h.shell.cdp = (_t, method, params) => ({ method, params });
    const res = await h.call("POST", "/tabs/2/cdp", {
      method: "DOM.getDocument",
      params: { depth: 1 },
    });
    expect(await res.json()).toEqual({
      result: { method: "DOM.getDocument", params: { depth: 1 } },
    });
    const bad = await h.call("POST", "/tabs/2/cdp", { method: "not a method" });
    expect(bad.status).toBe(400);
  });

  it("keeps raw CDP within the browser: no Target domain, no navigation off the web", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const sent: string[] = [];
    h.shell.cdp = (_t, method) => {
      sent.push(method);
      return {};
    };
    const target = await h.call("POST", "/tabs/2/cdp", {
      method: "Target.createTarget",
      params: { url: "https://example.test/" },
    });
    expect(target.status).toBe(403);
    expect((await errorOf(target)).error.code).toBe("cdp_refused");
    for (const url of ["file:///etc/passwd", "chrome://settings", "javascript:alert(1)"]) {
      const res = await h.call("POST", "/tabs/2/cdp", { method: "Page.navigate", params: { url } });
      expect(res.status).toBe(400);
      expect((await errorOf(res)).error.code).toBe("invalid_url");
    }
    const web = await h.call("POST", "/tabs/2/cdp", {
      method: "Page.navigate",
      params: { url: "https://example.test/next" },
    });
    expect(web.status).toBe(200);
    expect(sent).toEqual(["Page.navigate"]);
  });

  it("refuses raw CDP that would show the page it is automated", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const sent: string[] = [];
    h.shell.cdp = (_t, method) => {
      sent.push(method);
      return {};
    };
    for (const method of [
      "Runtime.enable",
      "Runtime.addBinding",
      "Console.enable",
      "Log.enable",
      "Debugger.enable",
    ]) {
      const res = await h.call("POST", "/tabs/2/cdp", { method, params: { name: "x" } });
      expect(res.status).toBe(403);
      const { error } = await errorOf(res);
      expect(error.code).toBe("cdp_refused");
      expect(error.message).toContain("the page can tell it is being automated");
    }
    expect(sent).toEqual([]);
    // Evaluating without the domain on is how a script reads the page, and goes through.
    const evaluated = await h.call("POST", "/tabs/2/cdp", {
      method: "Runtime.evaluate",
      params: { expression: "1" },
    });
    expect(evaluated.status).toBe(200);
    expect(sent).toEqual(["Runtime.evaluate"]);
  });

  it("drops a tab the shell no longer has", async () => {
    const h = mount();
    h.shell.show(tab(2));
    await flush();
    h.shell.guests.delete(2);
    const res = await h.call("POST", "/tabs/2/screenshot", {});
    expect(res.status).toBe(404);
    expect((await errorOf(res)).error.code).toBe("no_such_tab");
    expect(h.browser.tabs.has(2)).toBe(false);
  });
});

describe("import, history and data", () => {
  const chrome: BuiltinBrowserImportSource = {
    id: "chrome:Default",
    browser: "chrome",
    browserName: "Google Chrome",
    profile: "Default",
    profileName: "Person 1",
    hasCookies: true,
    hasHistory: true,
  };
  /** The sites the last cookie read was asked for. */
  let askedDomains: string[] | undefined;
  const importer: Importer = {
    listImportSources: async () => [chrome],
    readCookies: async (_source, opts) => {
      askedDomains = opts.domains;
      return {
        cookies: [
          {
            url: "https://www.amazon.com/",
            name: "session-id",
            value: "v",
            domain: ".amazon.com",
            secure: true,
          },
        ],
        found: 5,
        skips: [
          { reason: "app_bound", count: 3 },
          { reason: "expired", count: 1 },
        ],
        notes: [],
      };
    },
    readHistory: async () => ({
      entries: [
        {
          url: "https://www.amazon.com/",
          title: "Amazon",
          visitCount: 3,
          lastVisitAt: 5,
          source: "chrome",
        },
      ],
      notes: [],
    }),
  };

  it("imports cookies through the shell and history into the store", async () => {
    const h = mount({ importer });
    const sources = await json<{ sources: BuiltinBrowserImportSource[] }>(
      await h.call("GET", "/import/sources"),
    );
    expect(sources.sources).toEqual([chrome]);
    const res = await h.call("POST", "/import", { sourceId: "chrome", domains: ["amazon.com"] });
    const result = await json<BuiltinBrowserImportResult>(res);
    expect(askedDomains).toEqual(["amazon.com"]);
    // Every skip keeps its reason, and the reasons add up to the skipped count.
    expect(result).toEqual({
      sourceId: "chrome:Default",
      browserName: "Google Chrome",
      cookies: {
        found: 5,
        imported: 1,
        skipped: 4,
        failed: 0,
        skips: [
          { reason: "app_bound", count: 3 },
          { reason: "expired", count: 1 },
        ],
      },
      history: { found: 1, imported: 1 },
      notes: [],
    });
    expect(h.shell.cookies.map((c) => c.name)).toEqual(["session-id"]);
    const history = await json<{ entries: unknown[] }>(
      await h.call("GET", "/history?q=amazon&limit=5"),
    );
    expect(history.entries).toEqual([
      {
        url: "https://www.amazon.com/",
        title: "Amazon",
        visitCount: 3,
        lastVisitAt: 5,
        source: "chrome",
      },
    ]);
    expect((await h.call("DELETE", "/history")).status).toBe(204);
    expect((await json<{ entries: unknown[] }>(await h.call("GET", "/history"))).entries).toEqual(
      [],
    );
  });

  it("imports and clears cookies only in the Session's Project, ignoring another Project hint", async () => {
    const h = mount({ importer, projectOf: () => "project-a" });
    const page = await openOwned(h, 1, "session-a");
    await h.call("POST", "/import", {
      sourceId: "chrome",
      cookies: true,
      history: false,
      sessionId: "session-a",
      projectId: "project-b",
    });
    expect(h.shell.commands.find((command) => command.op === "set-cookies")).toMatchObject({
      partition: page.partition,
    });
    await h.call("POST", "/clear-data", {
      storages: ["cookies"],
      sessionId: "session-a",
      projectId: "project-b",
    });
    expect(h.shell.commands.at(-1)).toMatchObject({ op: "clear-data", partition: page.partition });
  });

  it("imports only what is asked for, and names a missing source", async () => {
    const h = mount({ importer });
    const history = await json<BuiltinBrowserImportResult>(
      await h.call("POST", "/import", { sourceId: "chrome:Default", history: true }),
    );
    expect(history.cookies).toBeUndefined();
    expect(history.history).toEqual({ found: 1, imported: 1 });
    const missing = await h.call("POST", "/import", { sourceId: "firefox" });
    expect(missing.status).toBe(404);
    expect((await errorOf(missing)).error.code).toBe("source_not_found");
    const failing = mount({
      importer: {
        ...importer,
        readCookies: async () => Promise.reject(new Error("keychain denied")),
      },
    });
    const failed = await failing.call("POST", "/import", { sourceId: "chrome", cookies: true });
    expect(failed.status).toBe(422);
    expect((await errorOf(failed)).error).toMatchObject({ code: "import_failed" });
  });

  it("keeps serving settings while import source discovery is still reading", async () => {
    let releaseDiscovery!: () => void;
    let markDiscoveryStarted!: () => void;
    const discoveryStarted = new Promise<void>((resolve) => {
      markDiscoveryStarted = resolve;
    });
    const discoveryPending = new Promise<void>((resolve) => {
      releaseDiscovery = resolve;
    });
    const h = mount({
      importer: {
        ...importer,
        listImportSources: async () => {
          markDiscoveryStarted();
          await discoveryPending;
          return [chrome];
        },
      },
    });

    const importing = h.call("POST", "/import", { sourceId: "chrome" });
    await discoveryStarted;
    expect((await h.call("GET", "/settings")).status).toBe(200);

    releaseDiscovery();
    expect((await importing).status).toBe(200);
  });

  it("answers source_not_found for a profile gone since it was listed", async () => {
    const gone = mount({
      importer: {
        ...importer,
        readHistory: async (source) => Promise.reject(new ImportSourceNotFoundError(source.id)),
      },
    });
    const res = await gone.call("POST", "/import", { sourceId: "chrome", history: true });
    expect(res.status).toBe(404);
    expect((await errorOf(res)).error.code).toBe("source_not_found");
  });

  it("imports history without the desktop shell; cookies still need it", async () => {
    const h = mount({ shell: null, importer });
    const history = await h.call("POST", "/import", { sourceId: "chrome", history: true });
    expect(history.status).toBe(200);
    expect((await json<BuiltinBrowserImportResult>(history)).history).toEqual({
      found: 1,
      imported: 1,
    });
    const cookies = await h.call("POST", "/import", { sourceId: "chrome", cookies: true });
    expect(cookies.status).toBe(503);
    expect((await errorOf(cookies)).error.reason).toBe("not_desktop");
  });

  it("clears the browser's data through the shell", async () => {
    const h = mount();
    expect((await h.call("POST", "/clear-data", { storages: ["cookies", "cache"] })).status).toBe(
      204,
    );
    expect(h.shell.commands.at(-1)).toEqual({
      op: "clear-data",
      storages: ["cookies", "cache"],
      partition: "persist:penguin-browser",
    });
    expect((await h.call("POST", "/clear-data", { storages: ["everything"] })).status).toBe(400);
  });

  it("records the pages tabs visit", async () => {
    const h = mount();
    h.shell.show(
      tab(1, { url: "https://www.amazon.com/your-orders/orders", title: "Your Orders" }),
    );
    const res = await h.call("GET", "/history?q=orders");
    expect((await json<{ entries: { url: string }[] }>(res)).entries.map((e) => e.url)).toEqual([
      "https://www.amazon.com/your-orders/orders",
    ]);
  });
});

describe("settings", () => {
  it("has no homepage until one is set, and keeps it in the data root without the shell", async () => {
    const h = mount({ shell: null });
    expect(await json<BuiltinBrowserSettings>(await h.call("GET", "/settings"))).toEqual({
      homepage: null,
    });
    const put = await h.call("PUT", "/settings", { homepage: "home.test/start" });
    expect(put.status).toBe(200);
    // A bare host is read as the address bar reads it.
    expect(await json<BuiltinBrowserSettings>(put)).toEqual({
      homepage: "https://home.test/start",
    });
    expect(await json<BuiltinBrowserSettings>(await h.call("GET", "/settings"))).toEqual({
      homepage: "https://home.test/start",
    });
    const file = path.join(root, "builtin-browser", "settings.json");
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({
      homepage: "https://home.test/start",
    });
    const cleared = await h.call("PUT", "/settings", { homepage: null });
    expect(await json<BuiltinBrowserSettings>(cleared)).toEqual({ homepage: null });
  });

  it("takes a web address or null, and nothing else", async () => {
    const h = mount({ shell: null });
    for (const homepage of [
      "about:blank",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "mailto:a@b.test",
      "",
      "   ",
      42,
      {},
    ]) {
      const res = await h.call("PUT", "/settings", { homepage });
      expect(res.status).toBe(400);
      expect((await errorOf(res)).error.code).toBe("invalid_url");
    }
    const missing = await h.call("PUT", "/settings", {});
    expect(missing.status).toBe(400);
    expect((await errorOf(missing)).error.message).toMatch(/homepage is required/);
    expect(await json<BuiltinBrowserSettings>(await h.call("GET", "/settings"))).toEqual({
      homepage: null,
    });
  });

  it("is for admins only", async () => {
    const h = mount({ admin: false });
    for (const [method, body] of [
      ["GET", undefined],
      ["PUT", { homepage: "https://home.test/" }],
    ] as const) {
      const res = await h.call(method, "/settings", body);
      expect(res.status).toBe(403);
      expect((await errorOf(res)).error.code).toBe("admin_required");
    }
  });

  it("opens the homepage in a new tab given no address, and an address given as given", async () => {
    const h = mount();
    h.shell.cdp = page(() => ({}));
    await h.call("PUT", "/settings", { homepage: "https://home.test/" });
    const opening = h.call("POST", "/tabs", {});
    await until(() => h.events.some((e) => e.type === "builtin_browser_open"), "the open event");
    const open = openEvent(h.events);
    expect(open.url).toBe("https://home.test/");
    h.shell.show(tab(5, { url: "https://home.test/", title: "Home" }));
    await h.call("POST", "/tabs/claim", { requestId: open.requestId, tabId: 5 });
    const res = await opening;
    expect(res.status).toBe(200);
    expect((await json<{ tab: BuiltinBrowserTab }>(res)).tab).toMatchObject({
      id: 5,
      url: "https://home.test/",
    });

    // Nobody claims these two; only the address each asked the windows for matters here.
    const opens = () => h.events.flatMap((e) => (e.type === "builtin_browser_open" ? [e.url] : []));
    await h.call("POST", "/tabs", { url: "https://other.test/" });
    await h.call("POST", "/tabs", { url: "about:blank" });
    expect(opens()).toEqual(["https://home.test/", "https://other.test/", "about:blank"]);

    // Without a homepage a new tab is blank again.
    await h.call("PUT", "/settings", { homepage: null });
    await h.call("POST", "/tabs", {});
    expect(opens().at(-1)).toBe("about:blank");
  });
});

describe("browserUrl", () => {
  it("gives a bare host a scheme and refuses anything that is not a web page", () => {
    expect(browserUrl("amazon.com/orders", false)).toBe("https://amazon.com/orders");
    expect(browserUrl("localhost:5173", false)).toBe("http://localhost:5173/");
    expect(browserUrl(" https://A.test/x ", false)).toBe("https://a.test/x");
    expect(browserUrl("http:example.test", false)).toBe("http://example.test/");
    expect(browserUrl(undefined, true)).toBe("about:blank");
    expect(browserUrl("about:blank", false)).toBe("about:blank");
    for (const bad of [
      undefined,
      "",
      "file:///x",
      "chrome://gpu",
      "ftp://a.test/",
      "javascript:alert(1)",
      "mailto:a@b.test",
      "data:text/html,x",
      42,
    ]) {
      expect(() => browserUrl(bad, false)).toThrow(/not a web address/);
    }
  });

  it("reads a homepage the same way, with null for none and never the blank page", () => {
    expect(homepageUrl("home.test")).toBe("https://home.test/");
    expect(homepageUrl("localhost:5173/app")).toBe("http://localhost:5173/app");
    expect(homepageUrl(null)).toBeNull();
    for (const bad of [undefined, "", "about:blank", "chrome://gpu", 7]) {
      expect(() => homepageUrl(bad)).toThrow(/not a web address a homepage can be/);
    }
  });
});

describe("Session and Project isolation", () => {
  it("keeps lists, status, active targets and all explicit commands inside the Session", async () => {
    const h = mount({ projectOf: () => "project-a" });
    await openOwned(h, 11, "session-a");
    await openOwned(h, 12, "session-b");
    for (const path of ["/tabs", "/status"]) {
      const result = await json<BuiltinBrowserStatus>(
        await h.call("GET", `${path}?sessionId=session-a`),
      );
      expect(result.tabs.map((tab) => tab.id)).toEqual([11]);
      expect(result.activeTabId).toBe(11);
    }
    expect(
      (
        await json<{ tab: BuiltinBrowserTab }>(
          await h.call("POST", "/tabs/active/activate", { sessionId: "session-a" }),
        )
      ).tab.id,
    ).toBe(11);
    for (const [action, body] of [
      ["activate", {}],
      ["navigate", { url: "https://example.test" }],
      ["scan", {}],
      ["exec", { script: "return 1" }],
      ["click", { selector: "button" }],
      ["type", { selector: "input", text: "hello" }],
      ["screenshot", {}],
      ["cdp", { method: "Runtime.evaluate", params: { expression: "1" } }],
    ] as const) {
      const response = await h.call("POST", `/tabs/12/${action}`, {
        ...body,
        sessionId: "session-a",
      });
      expect(response.status, action).toBe(404);
      expect((await errorOf(response)).error.code).toBe("no_such_tab");
    }
    expect((await h.call("DELETE", "/tabs/12?sessionId=session-a")).status).toBe(404);
    expect((await h.call("POST", "/tabs/active/activate", { sessionId: "empty" })).status).toBe(
      404,
    );
    // Target-free CDP domains must not escape the selected guest's Project context.
    expect(
      (
        await h.call("POST", "/tabs/11/cdp", {
          sessionId: "session-a",
          method: "Storage.getCookies",
        })
      ).status,
    ).toBe(403);
  });

  it("does not report another Session's concurrent open as its own script result", async () => {
    const h = mount();
    await openOwned(h, 11, "session-a");
    h.shell.cdp = page(async () => {
      await openOwned(h, 12, "session-b");
      return evaluated({ ok: true, data: 1 });
    });
    const response = await h.call("POST", "/tabs/active/exec", {
      sessionId: "session-a",
      script: "return 1",
      noMonitor: true,
    });
    const result = await json<BuiltinBrowserExecResult>(response);
    expect(response.status).toBe(200);
    expect(result.tabId).toBe(11);
    expect(result.newTabs).toBeUndefined();
  });

  it("lists zero Project browser resources on a standalone server while opening a page still requires a desktop", async () => {
    const allowed = vi.fn();
    const h = mount({
      shell: null,
      human: true,
      resourceAccess: {
        access: { requireProjectAccess: allowed },
        sessions: {
          findById: (id) =>
            ({ sessionId: id, projectId: "work" }) as NonNullable<
              ReturnType<import("@prismshadow/penguin-server/plugin").SessionIndex["findById"]>
            >,
        },
      },
    });
    const group = "/projects/work/session-resources";
    const response = await h.call("GET", group);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ counts: {} });
    expect(allowed).toHaveBeenCalled();
    const open = await h.call("POST", group + "/s/tabs", {});
    expect(open.status).toBe(503);
    expect((await errorOf(open)).error.reason).toBe("not_desktop");
  });

  it("keeps child pages in their own group and closes only the selected group's guests", async () => {
    const row = (id: string) =>
      id === "parent" || id === "child" ? { sessionId: id, projectId: "project" } : null;
    const h = mount({
      human: true,
      resourceAccess: {
        access: { requireProjectAccess: vi.fn() },
        sessions: {
          findById: (id) =>
            row(id) as ReturnType<
              import("@prismshadow/penguin-server/plugin").SessionIndex["findById"]
            >,
        },
      },
    });
    const path = "/projects/project/session-resources";
    expect(await (await h.call("GET", path)).json()).toEqual({ counts: {} });
    await openOwned(h, 1, "parent");
    const childTabs = `${path}/child/tabs`;
    expect(await (await h.call("GET", childTabs)).json()).toEqual({ tabs: [] });
    expect((await h.call("GET", "/projects/elsewhere/session-resources/child/tabs")).status).toBe(
      404,
    );
    const next = h.nextOpen();
    const creating = h.call("POST", childTabs, { url: "about:blank" });
    const opening = await next;
    expect(opening.sessionId).toBe("child");
    h.shell.show(tab(2));
    await h.call("POST", "/tabs/claim", { requestId: opening.requestId, tabId: 2 });
    expect((await creating).status).toBe(201);
    expect(await (await h.call("GET", childTabs)).json()).toMatchObject({
      tabs: [{ id: 2, sessionId: "child" }],
    });
    expect((await h.call("POST", childTabs + "/2/activate")).status).toBe(204);
    expect((await h.call("DELETE", `${path}/parent/tabs/2`)).status).toBe(404);
    h.shell.show(tab(3)); // A guest without a Session never enters a managed group.
    expect(await (await h.call("GET", path)).json()).toEqual({ counts: { parent: 1, child: 1 } });
    const closing = h.call("POST", path + "/close", { sessionIds: ["child", "unknown"] });
    await until(() => h.events.some((e) => e.type === "builtin_browser_close"), "close request");
    expect(h.events.filter((e) => e.type === "builtin_browser_close")).toEqual([
      { type: "builtin_browser_close", tabId: 2 },
    ]);
    h.shell.close(2);
    expect(await (await closing).json()).toEqual({
      results: [
        { sessionId: "child", closed: 1 },
        { sessionId: "unknown", closed: 0, error: "session_not_found" },
      ],
    });
    expect(await (await h.call("GET", path)).json()).toEqual({ counts: { parent: 1 } });
    expect(h.browser.tabs.list().map((t) => t.id)).toEqual([1, 3]);
  });

  it("navigates a fresh page for an empty Session while another Session has tabs", async () => {
    const h = mount();
    await openOwned(h, 11, "session-a");
    const announced = h.nextOpen();
    const navigation = h.call("POST", "/tabs/active/navigate", {
      sessionId: "session-b",
      url: "about:blank",
    });
    const opening = await announced;
    h.shell.show(tab(12));
    await h.call("POST", "/tabs/claim", { requestId: opening.requestId, tabId: 12 });
    expect((await json<{ tab: BuiltinBrowserTab }>(await navigation)).tab).toMatchObject({
      id: 12,
      sessionId: "session-b",
    });
    expect(
      (await json<BuiltinBrowserStatus>(await h.call("GET", "/tabs?sessionId=session-a"))).tabs.map(
        (tab) => tab.id,
      ),
    ).toEqual([11]);
  });

  it("shares Project storage and lets idle popups inherit their opener's ownership", async () => {
    const h = mount({ projectOf: (id) => (id === "session-c" ? "project-b" : "project-a") });
    const a = await openOwned(h, 11, "session-a");
    const b = await openOwned(h, 12, "session-b");
    const c = await openOwned(h, 13, "session-c");
    expect(a.partition).toBe(b.partition);
    expect(a.partition).not.toBe(c.partition);
    const announced = h.nextOpen();
    h.shell.event({ kind: "open-request", openerTabId: 11, url: "https://example.test" });
    const popup = await announced;
    expect(popup).toMatchObject({ sessionId: "session-a", partition: a.partition });
    h.shell.show(tab(14));
    await h.call("POST", "/tabs/claim", { requestId: popup.requestId, tabId: 14 });
    expect(
      (await json<BuiltinBrowserStatus>(await h.call("GET", "/tabs?sessionId=session-a"))).tabs.map(
        (tab) => tab.id,
      ),
    ).toEqual([11, 14]);
  });

  it("reserves a managed page before the native window claims it and frees the slot on close", async () => {
    let limit = 1;
    const h = mount({ maxOpen: () => limit });
    const opening = h.nextOpen();
    const first = h.call("POST", "/tabs", { sessionId: "parent" });
    const request = await opening;
    expect((await h.call("POST", "/tabs", { sessionId: "child" })).status).toBe(409);
    // The renderer's claim and the desktop's first tab event arrive on independent transports.
    const claim = h.call("POST", "/tabs/claim", { requestId: request.requestId, tabId: 11 });
    await until(() => h.browser.tabs.openRequest(request.requestId)?.claimedTabId === 11, "claim");
    expect((await h.call("POST", "/tabs", { sessionId: "child" })).status).toBe(409);
    h.shell.show(tab(11));
    await claim;
    expect((await first).ok).toBe(true);
    limit = 2;
    await openOwned(h, 12, "child");
    limit = 1;
    expect((await h.call("POST", "/tabs", { sessionId: "child" })).status).toBe(409);
    h.shell.close(12);
    expect((await h.call("POST", "/tabs", { sessionId: "child" })).status).toBe(409);
    h.shell.close(11);
    expect((await openOwned(h, 13, "child")).sessionId).toBe("child");
  });

  it("releases a guest claimed before it closes without joining the tab list", async () => {
    const h = mount({ maxOpen: () => 1 });
    const announced = h.nextOpen();
    const first = h.call("POST", "/tabs", { sessionId: "first" });
    const { requestId } = await announced;
    const claim = h.call("POST", "/tabs/claim", { requestId, tabId: 11 });
    await until(() => h.browser.tabs.openRequest(requestId)?.claimedTabId === 11, "claim");
    expect((await h.call("POST", "/tabs", { sessionId: "another" })).status).toBe(409);
    h.shell.event({ kind: "tab-closed", tabId: 11 });
    expect((await first).status).toBe(503);
    await claim;
    expect((await openOwned(h, 12, "another")).sessionId).toBe("another");
  });

  it("adopts a draft and its pending popup without moving its storage", async () => {
    const h = mount({ human: true, projectOf: (id) => (id === "session-a" ? "project-a" : null) });
    const draft = await openOwned(h, 11, "draft-a", "project-a");
    const announced = h.nextOpen();
    h.shell.event({ kind: "open-request", openerTabId: 11, url: "https://example.test" });
    const popup = await announced;
    expect(
      (await h.call("POST", "/tabs/session", { fromSessionId: "draft-a", sessionId: "session-a" }))
        .status,
    ).toBe(204);
    h.shell.show(tab(12));
    await h.call("POST", "/tabs/claim", { requestId: popup.requestId, tabId: 12 });
    const adopted = await json<BuiltinBrowserStatus>(
      await h.call("GET", "/tabs?sessionId=session-a"),
    );
    expect(adopted.tabs.map((tab) => [tab.id, tab.partition])).toEqual([
      [11, draft.partition],
      [12, draft.partition],
    ]);
    expect(
      (await json<BuiltinBrowserStatus>(await h.call("GET", "/tabs?sessionId=draft-a"))).tabs,
    ).toEqual([]);
  });
});

describe("a Session on a machine", () => {
  const sessionsOn = (projectId: string) => ({
    access: { requireProjectAccess: vi.fn() },
    sessions: {
      findById: (id: string) =>
        ({ sessionId: id, projectId }) as NonNullable<
          ReturnType<import("@prismshadow/penguin-server/plugin").SessionIndex["findById"]>
        >,
    },
  });

  it("tells the agent the person's browser is out of reach, not that a desktop app or a Chrome is missing", async () => {
    const h = mount({ shell: null, machine: true });
    const status = await json<BuiltinBrowserStatus>(
      await h.call("GET", "/status?sessionId=session-m"),
    );
    expect(status).toMatchObject({ available: false, reason: "hub_disconnected", tabs: [] });
    expect(status.backends.map((info) => info.reason)).toEqual(["hub_disconnected"]);
    const open = await h.call("POST", "/tabs", {
      url: "https://example.com",
      sessionId: "session-m",
    });
    expect(open.status).toBe(503);
    expect((await errorOf(open)).error.reason).toBe("hub_disconnected");
    const scan = await h.call("POST", "/tabs/active/scan", { sessionId: "session-m" });
    expect((await errorOf(scan)).error.reason).toBe("hub_disconnected");
  });

  it("offers no Chrome pairing and no switch of its own", async () => {
    const h = mount({ shell: null, machine: true, human: true });
    expect((await h.call("POST", "/extension/pairings")).status).toBe(404);
    expect(await json(await h.call("GET", "/backend"))).toMatchObject({ choices: [] });
    expect((await h.call("PUT", "/backend", { backend: "chrome" })).status).toBe(405);
  });

  it("answers the same for the Session's pages opened from another window", async () => {
    const h = mount({
      shell: null,
      machine: true,
      human: true,
      resourceAccess: sessionsOn("work"),
    });
    expect(await json(await h.call("GET", "/projects/work/session-resources"))).toEqual({
      counts: {},
    });
    const open = await h.call("POST", "/projects/work/session-resources/session-m/tabs", {});
    expect(open.status).toBe(503);
    expect((await errorOf(open)).error.reason).toBe("hub_disconnected");
  });

  it("leaves import and clearing data to the server the machine was added from", async () => {
    const h = mount({ shell: null, machine: true, human: true });
    const cleared = await h.call("POST", "/clear-data", { storages: ["cookies"] });
    expect(cleared.status).toBe(405);
    expect((await errorOf(cleared)).error.code).toBe("not_supported");
  });

  it("is still for admins only", async () => {
    const h = mount({ shell: null, machine: true, admin: false });
    expect((await h.call("GET", "/status")).status).toBe(403);
  });
});

describe("a start page site's icon", () => {
  const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from("site"),
  ]);
  let server: http.Server | null = null;
  afterEach(async () => {
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
    server = null;
  });

  /** A start page site on loopback, giving `favicon` (or nothing) as its /favicon.ico. */
  async function startSite(favicon: Buffer | null): Promise<StartPageSite> {
    server = http.createServer((req, res) => {
      if (req.url === "/favicon.ico" && favicon !== null) {
        res.writeHead(200, { "content-type": "image/png" }).end(favicon);
      } else if (req.url === "/") {
        res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>s</title>");
      } else {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    return { id: "fixture", url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` };
  }

  it("answers the image itself, kept by the page a day and never run as a page", async () => {
    const h = mount({ shell: null, startSites: [await startSite(PNG)] });
    const res = await h.call("GET", "/site-icons/fixture");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG);
  });

  it("answers 404 no_icon when the site gives no icon", async () => {
    const h = mount({ shell: null, startSites: [await startSite(null)] });
    const res = await h.call("GET", "/site-icons/fixture");
    expect(res.status).toBe(404);
    expect((await errorOf(res)).error.code).toBe("no_icon");
  });

  it("asks no site that is not on the start page", async () => {
    const site = await startSite(PNG);
    let asked = 0;
    server!.on("request", () => (asked += 1));
    const h = mount({ shell: null, startSites: [site] });
    const res = await h.call("GET", "/site-icons/elsewhere");
    expect(res.status).toBe(404);
    expect((await errorOf(res)).error.code).toBe("not_found");
    expect(asked).toBe(0);
  });

  it("is for admins only", async () => {
    const h = mount({ shell: null, admin: false, startSites: [await startSite(PNG)] });
    expect((await h.call("GET", "/site-icons/fixture")).status).toBe(403);
  });
});

/** The routes over an existing browser, called with an agent's token (`sessionVia: "token"`). */
function asAgent(browser: BuiltinBrowser) {
  const app = new Hono<AppEnv>();
  app.onError((err, c) => handleError(err, c));
  app.use("*", async (c, next) => {
    c.set("user", { userId: "admin", isAdmin: true } as UserRow);
    const amr = Amr.TOKEN;
    c.set("authContext", { principalId: "admin", isAdmin: true, amr: amr.values });
    c.set("amr", amr);
    await next();
  });
  app.route("/api/builtin-browser", builtinBrowserRoutes(browser, {}));
  return (method: string, url: string, body?: unknown) =>
    app.request(`/api/builtin-browser${url}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : {},
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
}

describe("links the user opens from a conversation", () => {
  /** The user's click on a link: a new tab of Session `s` asked for as their page, then claimed. */
  async function openUserPage(h: Harness, id: number): Promise<BuiltinBrowserTab> {
    const announced = h.nextOpen();
    const response = h.call("POST", "/tabs", {
      url: "about:blank",
      sessionId: "s",
      activate: true,
      userPage: true,
    });
    const event = await announced;
    h.shell.show(tab(id));
    await h.call("POST", "/tabs/claim", { requestId: event.requestId, tabId: id });
    return (await json<{ tab: BuiltinBrowserTab }>(await response)).tab;
  }

  it("opens the user's page on screen, while the agent's commands keep to the agent's own tab", async () => {
    const h = mount({ human: true });
    await openOwned(h, 11, "s");
    expect(await openUserPage(h, 12)).toMatchObject({ id: 12, userPage: true });
    // The window brings the new page to the front, as it does for every tab it opens.
    await h.call("POST", "/tabs/12/activate", {});
    const listed = await json<{ tabs: BuiltinBrowserTab[]; activeTabId: number | null }>(
      await h.call("GET", "/tabs?sessionId=s"),
    );
    expect(listed.tabs.map((t) => [t.id, t.userPage ?? false])).toEqual([
      [11, false],
      [12, true],
    ]);
    expect(listed.activeTabId).toBe(11);
  });

  it("gives an agent whose Session holds only the user's page a fresh tab of its own", async () => {
    const h = mount({ human: true });
    await openUserPage(h, 12);
    const announced = h.nextOpen();
    const navigation = h.call("POST", "/tabs/active/navigate", {
      sessionId: "s",
      url: "about:blank",
    });
    const opening = await announced;
    h.shell.show(tab(13));
    await h.call("POST", "/tabs/claim", { requestId: opening.requestId, tabId: 13 });
    expect((await json<{ tab: BuiltinBrowserTab }>(await navigation)).tab.id).toBe(13);
  });

  it("makes the page the agent's once an agent switches to it by its id", async () => {
    const h = mount({ human: true });
    await openOwned(h, 11, "s");
    await openUserPage(h, 12);
    // The same browser, called with the agent's token: a switch by id takes the page up.
    expect((await asAgent(h.browser)("POST", "/tabs/12/activate", { sessionId: "s" })).ok).toBe(
      true,
    );
    const listed = await json<{ tabs: BuiltinBrowserTab[]; activeTabId: number | null }>(
      await h.call("GET", "/tabs?sessionId=s"),
    );
    expect(listed.activeTabId).toBe(12);
    expect(listed.tabs.find((t) => t.id === 12)?.userPage).toBeUndefined();
  });

  it("never lets an agent's own new tab pass for the user's page", async () => {
    const h = mount();
    const announced = h.nextOpen();
    const response = h.call("POST", "/tabs", {
      url: "about:blank",
      sessionId: "s",
      userPage: true,
    });
    const event = await announced;
    h.shell.show(tab(12));
    await h.call("POST", "/tabs/claim", { requestId: event.requestId, tabId: 12 });
    expect((await json<{ tab: BuiltinBrowserTab }>(await response)).tab.userPage).toBeUndefined();
  });
});

describe("where link clicks open", () => {
  it("is the built-in browser until the user chooses, and the status says which", async () => {
    const prefs = new Map<string, BrowserLinks>();
    const h = mount({ human: true, linkPrefs: prefs });
    expect((await json<BuiltinBrowserStatus>(await h.call("GET", "/status"))).links).toBe(
      "builtin",
    );
    const put = await h.call("PUT", "/links", { links: "system" });
    expect(await json(put)).toEqual({ links: "system" });
    expect(prefs.get("admin")).toBe("system");
    expect((await json<BuiltinBrowserStatus>(await h.call("GET", "/status"))).links).toBe("system");
  });

  it("takes builtin or system from the person, and nothing from an agent's token", async () => {
    const prefs = new Map<string, BrowserLinks>();
    const h = mount({ human: true, linkPrefs: prefs });
    expect((await h.call("PUT", "/links", { links: "chrome" })).status).toBe(400);
    expect((await h.call("PUT", "/links", {})).status).toBe(400);
    const agent = mount({ linkPrefs: prefs });
    const refused = await agent.call("PUT", "/links", { links: "system" });
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).error.code).toBe("human_required");
    expect(prefs.size).toBe(0);
  });

  it("classifies token calls via authContext.amr on an older host without c.var.amr and rejects missing auth context", async () => {
    const h = mount({ human: true });
    // Build a route mount simulating an older host that populates authContext.amr but not c.var.amr.
    const legacyApp = new Hono<AppEnv>();
    legacyApp.onError((err, c) => handleError(err, c));
    legacyApp.use("*", async (c, next) => {
      c.set("user", { userId: "admin", isAdmin: true } as UserRow);
      c.set("authContext", { principalId: "admin", isAdmin: true, amr: ["token"] });
      await next();
    });
    legacyApp.route("/api/builtin-browser", builtinBrowserRoutes(h.browser));
    const legacyPut = await legacyApp.request("/api/builtin-browser/links", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ links: "system" }),
    });
    expect(legacyPut.status).toBe(403);
    expect((await errorOf(legacyPut)).error.code).toBe("human_required");

    // When neither amr nor authContext is set (with or without user), fail closed with 401.
    const userOnlyApp = new Hono<AppEnv>();
    userOnlyApp.onError((err, c) => handleError(err, c));
    userOnlyApp.use("*", async (c, next) => {
      c.set("user", { userId: "admin", isAdmin: true } as UserRow);
      await next();
    });
    userOnlyApp.route("/api/builtin-browser", builtinBrowserRoutes(h.browser));
    expect((await userOnlyApp.request("/api/builtin-browser/tabs")).status).toBe(401);

    const emptyApp = new Hono<AppEnv>();
    emptyApp.onError((err, c) => handleError(err, c));
    emptyApp.route("/api/builtin-browser", builtinBrowserRoutes(h.browser));
    expect((await emptyApp.request("/api/builtin-browser/tabs")).status).toBe(401);
    expect((await emptyApp.request("/api/builtin-browser/settings")).status).toBe(401);
  });
});
