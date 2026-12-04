/**
 * /api/builtin-browser over a fake shell, with the browser mounted directly (short timings,
 * an injected importer): availability and its 503 reasons, the admin gate, opening a tab
 * through a window's claim, the shape of what each agent action answers, and the homepage.
 *
 * Session isolation: lists, status and active targets stay within the caller's Session;
 * explicit foreign targets are refused; a new Session navigates its own fresh tab. Popups
 * inherit the opener's Session and Project storage after an action has finished. Sessions in
 * one Project share a partition; another Project has a different one. Draft adoption moves
 * claimed and pending pages without changing storage. Cookie import/clear select that Project.
 *
 * module.test.ts covers the same routes assembled in the real platform tree.
 *
 * And over a fake Chrome (fake-cdp.ts), the hosted backend's own two routes: a tab's picture as
 * an event stream and a viewer's input — for admins, on hosted only (405 elsewhere).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  BuiltinBrowserExecResult,
  BuiltinBrowserImportResult,
  BuiltinBrowserImportSource,
  BuiltinBrowserScanResult,
  BuiltinBrowserServerEvent,
  BuiltinBrowserSettings,
  BuiltinBrowserStatus,
  BuiltinBrowserTab,
} from "../../src/api/types.js";
import type { AppEnv } from "../../src/auth/middleware.js";
import type { UserRow } from "@prismshadow/penguin-library-auth/repos/users";
import { handleError } from "../../src/http/errors.js";
import { ImportSourceNotFoundError } from "../../src/builtin-browser/import/index.js";
import { builtinBrowserRoutes } from "../../src/builtin-browser/routes.js";
import {
  BuiltinBrowser,
  MAX_TABS,
  browserUrl,
  homepageUrl,
} from "../../src/builtin-browser/service.js";
import type { Importer } from "../../src/builtin-browser/service.js";
import { FakeChromeHost, jpeg } from "./fake-cdp.js";
import { FakeShell, evaluated, expressionOf, tab } from "./fake-shell.js";
import type { CdpHandler } from "./fake-shell.js";

const FAST = {
  helloTimeoutMs: 50,
  helloRetryMs: 60_000,
  settleMs: 0,
  reloadWaitMs: 200,
  loadWaitMs: 500,
  popupClaimMs: 200,
  clickGapMs: 0,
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
    admin?: boolean;
    human?: boolean;
    projectOf?: (sessionId: string) => string | null;
    importer?: Importer;
    now?: () => number;
    log?: (line: string) => void;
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
  });
  browsers.push(browser);
  const app = new Hono<AppEnv>();
  app.onError((err, c) => handleError(err, c));
  app.use("*", async (c, next) => {
    const isAdmin = opts.admin !== false;
    c.set("user", { userId: isAdmin ? "admin" : "bob", isAdmin } as UserRow);
    c.set("sessionVia", opts.human ? "desktop" : "token");
    await next();
  });
  app.route("/api/builtin-browser", builtinBrowserRoutes(browser));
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

/**
 * A page for the fake shell: answers readyState, the monitor's begin and end, and hands the
 * exec script (and anything else) to `rest`.
 */
function page(
  rest: CdpHandler,
  monitor: { transients?: string[]; changed?: number; topChange?: string; lost?: boolean } = {},
): CdpHandler {
  return (tabId, method, params) => {
    const expression = expressionOf(params);
    if (method === "Runtime.evaluate") {
      if (expression.includes("return document.readyState;")) return evaluated("complete");
      if (expression.includes("startStrMonitor(450);")) return evaluated(true);
      if (expression.includes("findChangedElements(snap,")) {
        return evaluated(
          monitor.lost
            ? { lost: true }
            : {
                transients: monitor.transients ?? [],
                changed: monitor.changed ?? 0,
                ...(monitor.topChange ? { topChange: monitor.topChange } : {}),
              },
        );
      }
    }
    return rest(tabId, method, params);
  };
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

  it("answers no_window when no window claims the tab", async () => {
    const h = mount();
    const res = await h.call("POST", "/tabs", {});
    expect(res.status).toBe(503);
    expect((await errorOf(res)).error).toMatchObject({
      code: "browser_unavailable",
      reason: "no_window",
    });
    const open = h.events.find((e) => e.type === "builtin_browser_open");
    expect(open).toMatchObject({ url: "about:blank" });
    const late = await h.call("POST", "/tabs/claim", { requestId: "gone", tabId: 3 });
    expect((await errorOf(late)).error.code).toBe("unknown_request");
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
      '__penguinScan({"textOnly":false,"maxChars":1000,"instruction":"Order"})',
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
    expect(seen[0]).toContain('"maxChars":11666');
    expect(seen[1]).toContain('"maxChars":1666');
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
        events: ["Page.javascriptDialogOpening"],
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
      if (expressionOf(params).includes("document.querySelectorAll(sel)")) {
        return evaluated({ x: 10, y: 10, tag: "button", text: "Ask" });
      }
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
      suggestion: "No visible change on the page.",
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
    h.shell.cdp = page(() => {
      // The page calls window.open: the shell denies it and asks for a tab instead.
      h.shell.event({ kind: "open-request", url: "https://popup.test/", openerTabId: 2 });
      return evaluated({ ok: true });
    });
    const exec = h.call("POST", "/tabs/2/exec", {
      script: "window.open('https://popup.test/')",
      sessionId: "s4",
    });
    // The window creates the popup's tab and claims it.
    await until(() => h.events.some((e) => e.type === "builtin_browser_open"), "the open event");
    const open = openEvent(h.events);
    expect(open).toMatchObject({
      url: "https://popup.test/",
      openerTabId: 2,
      activate: true,
      sessionId: "s4",
    });
    h.shell.show(tab(30, { url: "https://popup.test/" }));
    await h.call("POST", "/tabs/claim", { requestId: open.requestId, tabId: 30 });
    const result = await json<BuiltinBrowserExecResult>(await exec);
    expect(result.newTabs).toEqual([{ id: 30, url: "https://popup.test/" }]);
    expect(result.diff).toBeUndefined();
    expect(result.suggestion).toMatch(/New tabs opened/);
  });

  it("clicks with the full trusted mouse sequence at the element's centre", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const mouse: unknown[] = [];
    h.shell.cdp = page(
      (_t, method, params) => {
        if (method === "Input.dispatchMouseEvent") {
          mouse.push(params);
          return {};
        }
        if (expressionOf(params).includes("document.querySelectorAll(sel)")) {
          return evaluated({ x: 120, y: 48, tag: "button", text: "Search" });
        }
        return {};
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
    expect(mouse.map((p) => (p as { type: string }).type)).toEqual([
      "mouseMoved",
      "mousePressed",
      "mouseReleased",
    ]);
    expect(mouse[1]).toMatchObject({ x: 120, y: 48, button: "left", clickCount: 1 });
  });

  it("answers script_error when the element is not there", async () => {
    const h = mount();
    h.shell.show(tab(2));
    h.shell.cdp = page(() => ({
      result: { type: "object" },
      exceptionDetails: {
        text: "Uncaught",
        exception: { description: "Error: No element matches #nope" },
      },
    }));
    const res = await h.call("POST", "/tabs/2/click", { selector: "#nope" });
    expect(res.status).toBe(422);
    expect((await errorOf(res)).error).toEqual({
      code: "script_error",
      message: "Error: No element matches #nope",
    });
    const bad = await h.call("POST", "/tabs/2/click", {});
    expect(bad.status).toBe(400);
  });

  it("types by insertText, fires input and change, and submits with Enter", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const calls: string[] = [];
    h.shell.cdp = page((_t, method, params) => {
      const expression = expressionOf(params);
      if (expression.includes("document.querySelector(sel)")) calls.push("focus");
      else if (expression.includes("new Event('input'")) calls.push("events");
      else if (method === "Input.insertText") calls.push(`insert:${String(params?.text)}`);
      else if (method === "Input.dispatchKeyEvent")
        calls.push(`key:${String(params?.type)}:${String(params?.key)}`);
      return evaluated(true);
    });
    const res = await h.call("POST", "/tabs/2/type", {
      text: "headphones",
      selector: "#search",
      submit: true,
    });
    expect((await json<BuiltinBrowserExecResult>(res)).status).toBe("success");
    expect(calls).toEqual([
      "focus",
      "insert:headphones",
      "events",
      "key:keyDown:Enter",
      "key:keyUp:Enter",
    ]);
  });

  it("stops typing when the shell cannot give the tab keyboard focus, and says so", async () => {
    const h = mount();
    h.shell.show(tab(2));
    const typing: string[] = [];
    h.shell.cdp = page((_t, method) => {
      if (method === "Input.insertText" || method === "Input.dispatchKeyEvent") {
        typing.push(method);
        throw new Error("keyboard_focus_failed");
      }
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
    // The refused text is not followed by an Enter.
    expect(typing).toEqual(["Input.insertText"]);

    const raw = await h.call("POST", "/tabs/2/cdp", {
      method: "Input.dispatchKeyEvent",
      params: { type: "keyDown", key: "Enter" },
    });
    expect(raw.status).toBe(409);
    expect((await errorOf(raw)).error.code).toBe("keyboard_focus_failed");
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

describe("the hosted backend", () => {
  /** A server outside the desktop whose machine has a (fake) Chrome: hosted is its one backend. */
  function mountHosted(opts: { admin?: boolean; shell?: FakeShell } = {}) {
    const host = new FakeChromeHost();
    const events: BuiltinBrowserServerEvent[] = [];
    const browser = new BuiltinBrowser({
      port: opts.shell?.port ?? null,
      root,
      publish: (event) => events.push(event),
      log: () => {},
      sleep: async () => {},
      timing: FAST,
      hosted: { host },
    });
    browsers.push(browser);
    const app = new Hono<AppEnv>();
    app.onError((err, c) => handleError(err, c));
    app.use("*", async (c, next) => {
      const isAdmin = opts.admin !== false;
      c.set("user", { userId: isAdmin ? "admin" : "bob", isAdmin } as UserRow);
      c.set("sessionVia", "token");
      await next();
    });
    app.route("/api/builtin-browser", builtinBrowserRoutes(browser));
    const call = (method: string, url: string, body?: unknown) =>
      app.request(`/api/builtin-browser${url}`, {
        method,
        headers: body !== undefined ? { "content-type": "application/json" } : {},
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    const open = async () =>
      (await json<{ tab: BuiltinBrowserTab }>(await call("POST", "/tabs", { url: "about:blank" })))
        .tab;
    return { host, browser, events, call, open };
  }

  /** The next event of an event stream, as its name and parsed data. */
  async function nextEvent(reader: ReadableStreamDefaultReader<Uint8Array>) {
    let text = "";
    while (!text.includes("\n\n")) {
      const { value, done } = await reader.read();
      if (done) throw new Error("the stream ended");
      text += new TextDecoder().decode(value);
    }
    const lines = text.split("\n");
    return {
      event: lines.find((line) => line.startsWith("event: "))?.slice(7),
      data: JSON.parse(lines.find((line) => line.startsWith("data: "))?.slice(6) ?? "null"),
    };
  }

  it("lists no tabs and reports its status without starting Chrome", async () => {
    const h = mountHosted();
    expect(await json(await h.call("GET", "/tabs"))).toEqual({ tabs: [], activeTabId: null });
    expect(await json<BuiltinBrowserStatus>(await h.call("GET", "/status"))).toEqual({
      available: true,
      backend: "hosted",
      backends: [
        {
          backend: "hosted",
          available: true,
          chrome: { path: "/fake/bin/chrome", running: false },
        },
      ],
      tabs: [],
      activeTabId: null,
    });
    expect(h.host.launched).toHaveLength(0);
  });

  it("opens and closes its own tabs, and tells the admins' windows whose they are", async () => {
    const h = mountHosted();
    const tab = await h.open();
    expect(tab).toMatchObject({ id: 1, url: "about:blank" });
    expect(h.host.launched).toHaveLength(1);
    await until(() => h.events.some((e) => e.type === "builtin_browser_tabs"), "the tabs event");
    expect(h.events.find((e) => e.type === "builtin_browser_tabs")).toMatchObject({
      backend: "hosted",
      tabs: [{ id: 1 }],
    });
    expect((await h.call("DELETE", "/tabs/1")).status).toBe(204);
    expect(h.host.chrome.methods()).toContain("Target.closeTarget");
    expect(await json(await h.call("GET", "/tabs"))).toEqual({ tabs: [], activeTabId: null });
  });

  it("says why Chrome did not start, with what it printed beside the reason", async () => {
    const h = mountHosted();
    h.host.prepare = (chrome) => {
      chrome.startup = "exit";
      chrome.printed =
        "[1:1:1004/1.1:ERROR:zygote.cc(1)] Running as root without --no-sandbox is not supported.\n";
    };
    const res = await h.call("POST", "/tabs", { url: "about:blank" });
    expect(res.status).toBe(503);
    expect((await res.json()) as unknown).toEqual({
      error: {
        code: "browser_unavailable",
        message:
          "The Chrome on this server's machine did not start. Chrome said: Running as root without --no-sandbox is not supported.",
        reason: "hosted_launch_failed",
        detail: "Running as root without --no-sandbox is not supported.",
      },
    });
    expect(await json<BuiltinBrowserStatus>(await h.call("GET", "/status"))).toMatchObject({
      available: false,
      reason: "hosted_launch_failed",
      detail: "Running as root without --no-sandbox is not supported.",
    });
  });

  it("empties the tab list when Chrome exits, and starts it again with the next command", async () => {
    const h = mountHosted();
    await h.open();
    h.host.chrome.exit(null, "SIGKILL");
    expect(await json(await h.call("GET", "/tabs"))).toEqual({ tabs: [], activeTabId: null });
    expect((await h.open()).id).toBe(2);
    expect(h.host.launched).toHaveLength(2);
  });

  it("streams a tab's picture as frame events, and stops the screencast when the viewer leaves", async () => {
    const h = mountHosted();
    const tab = await h.open();
    const res = await h.call("GET", `/tabs/${tab.id}/view?width=900&height=500`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    const chrome = h.host.chrome;
    await until(() => chrome.methods().includes("Page.startScreencast"), "the screencast");
    expect(
      chrome.sent.find((c) => c.method === "Emulation.setDeviceMetricsOverride"),
    ).toMatchObject({ params: { width: 900, height: 500 }, sessionId: "S-T1" });

    const reader = res.body!.getReader();
    chrome.emit(
      "Page.screencastFrame",
      { data: jpeg(900, 500), sessionId: 1, metadata: { deviceWidth: 900, deviceHeight: 500 } },
      "S-T1",
    );
    expect(await nextEvent(reader)).toEqual({
      event: "frame",
      data: { data: jpeg(900, 500), width: 900, height: 500 },
    });
    await reader.cancel();
    await until(() => chrome.methods().includes("Page.stopScreencast"), "the screencast to stop");
  });

  it("ends a viewer's stream when its tab closes", async () => {
    const h = mountHosted();
    const tab = await h.open();
    const res = await h.call("GET", `/tabs/${tab.id}/view`);
    const reader = res.body!.getReader();
    await h.call("DELETE", `/tabs/${tab.id}`);
    let ended = false;
    for (let i = 0; i < 50 && !ended; i++) ended = (await reader.read()).done;
    expect(ended).toBe(true);
  });

  it("turns a viewer's input into CDP input on the tab, laid out to the panel first", async () => {
    const h = mountHosted();
    const tab = await h.open();
    const res = await h.call("POST", `/tabs/${tab.id}/input`, {
      viewport: { width: 800, height: 600 },
      events: [
        { type: "mouse", action: "down", x: 10, y: 20, buttons: 1 },
        { type: "mouse", action: "up", x: 10, y: 20 },
        { type: "key", action: "down", key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
        { type: "text", text: "hello" },
      ],
    });
    expect(res.status).toBe(204);
    const input = h.host.chrome.sent.filter(
      (c) => c.method.startsWith("Input.") || c.method.startsWith("Emulation."),
    );
    expect(input.map((c) => [c.method, c.sessionId])).toEqual([
      ["Emulation.setDeviceMetricsOverride", "S-T1"],
      ["Input.dispatchMouseEvent", "S-T1"],
      ["Input.dispatchMouseEvent", "S-T1"],
      ["Input.dispatchKeyEvent", "S-T1"],
      ["Input.insertText", "S-T1"],
    ]);
    expect(input[1]?.params).toMatchObject({ type: "mousePressed", x: 10, y: 20, button: "left" });
    // An agent's activity is not announced for a person's own input.
    expect(h.events.some((e) => e.type === "builtin_browser_activity")).toBe(false);
  });

  it("refuses input that is not an input batch, and a tab that is not open", async () => {
    const h = mountHosted();
    // Chrome is not running: no tab is open, and asking does not start it.
    for (const res of [
      await h.call("GET", "/tabs/1/view"),
      await h.call("POST", "/tabs/1/input", { events: [] }),
    ]) {
      expect(res.status).toBe(404);
      expect((await errorOf(res)).error.code).toBe("no_such_tab");
    }
    expect(h.host.launched).toHaveLength(0);

    const tab = await h.open();
    for (const body of [
      { events: "click" },
      { events: [{ type: "mouse", action: "press", x: 1, y: 1 }] },
      { events: [{ type: "mouse", action: "down", x: "1", y: 1 }] },
      { events: [{ type: "key", action: "down", key: "a" }] },
      { events: [{ type: "teleport" }] },
      { events: Array.from({ length: 201 }, () => ({ type: "text", text: "a" })) },
      { events: [], viewport: { width: 0, height: 600 } },
    ]) {
      const res = await h.call("POST", `/tabs/${tab.id}/input`, body);
      expect(res.status).toBe(400);
    }
    expect((await h.call("GET", `/tabs/${tab.id}/view?width=wide&height=500`)).status).toBe(400);
    expect((await h.call("GET", "/tabs/active/view")).status).toBe(404);
  });

  it("keeps the picture and the input to admins, and to the hosted backend", async () => {
    const member = mountHosted({ admin: false });
    for (const res of [
      await member.call("GET", "/tabs/1/view"),
      await member.call("POST", "/tabs/1/input", { events: [] }),
      await member.call("GET", "/status"),
      await member.call("POST", "/tabs", {}),
    ]) {
      expect(res.status).toBe(403);
      expect((await errorOf(res)).error.code).toBe("admin_required");
    }
    expect(member.host.launched).toHaveLength(0);

    // The built-in browser — with or without a Chrome on the machine — shows its tabs itself.
    const shell = new FakeShell();
    shell.guests.set(7, tab(7));
    for (const h of [mount({ shell }), mountHosted({ shell: new FakeShell() })]) {
      for (const res of [
        await h.call("GET", "/tabs/7/view"),
        await h.call("POST", "/tabs/7/input", { events: [] }),
      ]) {
        expect(res.status).toBe(405);
        expect((await errorOf(res)).error.code).toBe("not_supported");
      }
    }
  });

  it("has no import, history or data to clear, and keeps raw CDP to the tab", async () => {
    const h = mountHosted();
    for (const res of [
      await h.call("GET", "/history"),
      await h.call("GET", "/import/sources"),
      await h.call("POST", "/import", { sourceId: "chrome" }),
      await h.call("POST", "/clear-data", { storages: ["cookies"] }),
    ]) {
      expect(res.status).toBe(405);
      expect((await errorOf(res)).error.code).toBe("not_supported");
    }
    const tab = await h.open();
    h.host.chrome.cdp = (method) =>
      method === "Network.getAllCookies" ? { cookies: [] } : undefined;
    // Its profile is its own: nothing in it is refused, as on the built-in browser.
    const cookies = await h.call("POST", `/tabs/${tab.id}/cdp`, {
      method: "Network.getAllCookies",
    });
    expect(await json(cookies)).toEqual({ result: { cookies: [] } });
    const refused = await h.call("POST", `/tabs/${tab.id}/cdp`, { method: "Target.createTarget" });
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).error.message).toMatch(/the Chrome on this machine/);
  });

  it("launches the Chrome an admin named, and takes nothing but a file's absolute path", async () => {
    const h = mountHosted();
    const chosen = path.join(root, "my-chrome");
    await fs.writeFile(chosen, "");
    const put = await h.call("PUT", "/settings", { homepage: null, chromePath: chosen });
    expect(await json<BuiltinBrowserSettings>(put)).toEqual({ homepage: null, chromePath: chosen });
    const status = await json<BuiltinBrowserStatus>(await h.call("GET", "/status"));
    expect(status.backends[0]?.chrome?.path).toBe(chosen);
    // A homepage change leaves it alone.
    const kept = await h.call("PUT", "/settings", { homepage: "https://home.test/" });
    expect(await json<BuiltinBrowserSettings>(kept)).toEqual({
      homepage: "https://home.test/",
      chromePath: chosen,
    });

    // The path alone is a change too, and the homepage stays.
    const moved = await h.call("PUT", "/settings", { chromePath: chosen });
    expect(await json<BuiltinBrowserSettings>(moved)).toEqual({
      homepage: "https://home.test/",
      chromePath: chosen,
    });

    for (const chromePath of ["chrome", path.join(root, "missing"), root, 42]) {
      const res = await h.call("PUT", "/settings", { homepage: null, chromePath });
      expect(res.status).toBe(400);
      expect((await errorOf(res)).error.code).toBe("invalid_path");
    }
    const cleared = await h.call("PUT", "/settings", { homepage: null, chromePath: null });
    expect(await json<BuiltinBrowserSettings>(cleared)).toEqual({ homepage: null });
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
