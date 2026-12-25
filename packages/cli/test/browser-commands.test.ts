/**
 * `penguin browser`, driven through `cli()` in-process against the fake server's browser
 * handler: each command's request (method, path, body), the three sources of an exec script
 * (argument, --file, stdin), --save, the output contract of status / scan / exec / click /
 * import / history, and the one-line errors with exit code 1, API errors and argument errors
 * alike.
 *
 * - `status` names the backend the user chose — the built-in browser, or their own Chrome with
 *   its name and the extension's version — and, when it cannot be driven, why and what to tell
 *   the user: Chrome not paired, not connected, or switched off by an admin. A server that names
 *   no backend gets the status alone. A server that runs no browser module at all (its plugin's
 *   server module stopped) gets, on any subcommand, one error line saying an administrator turns
 *   it on; a server that predates the browser is told to update instead; a route's own 404 (a tab
 *   the running browser does not know) stays what it is.
 * - Inside a session every call carries PENGUIN_SESSION_ID — in the body, or in the query of a
 *   GET or DELETE — so the server acts for the person driving the session (their Chrome).
 * - What only the built-in browser has (import, history), asked of the user's Chrome, says to
 *   have the user sign in in Chrome instead; an unavailable browser with no reason (the user
 *   paused the extension) prints the server's own words.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuiltinBrowserExecResult, BuiltinBrowserTab } from "@prismshadow/penguin-server/api";
import { cli } from "../src/index.js";
import {
  browserEn,
  browserZh,
  localMinute,
  RETURN_LIMIT,
  renderExec,
} from "@penguinharness/browser-automation/cli";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

// The bundle the browser's commands receive: the host's, with the browser module's own group.
const t = { ...browserEn, ...getMessages("en") };
const SESSION = "session-2026-09-24-10-00-00-b10b0001";

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let stderr: string[];
let scratch: string;
let outSpy: { mockRestore(): void };
let errSpy: { mockRestore(): void };
/** Answers by `METHOD /path` (below /api/builtin-browser); anything else is a 404. */
let routes: Record<
  string,
  (
    body: Record<string, unknown> | undefined,
    query: URLSearchParams,
  ) => {
    status?: number;
    body?: unknown;
  }
>;

const tab = (id: number, title: string, url: string): BuiltinBrowserTab => ({
  id,
  title,
  url,
  loading: false,
  canGoBack: false,
  canGoForward: false,
});
const ORDERS = tab(12, "Your Orders", "https://www.amazon.com/your-orders/orders");
const GOOGLE = tab(15, "Google", "https://www.google.com/");

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  routes = {};
  server.builtinBrowser = ({ method, path: route, query, body }) => {
    const handler = routes[`${method} ${route}`];
    return handler
      ? handler(body, query)
      : { status: 404, body: { error: { code: "not_found", message: `no fake ${route}` } } };
  };
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-browser-cli-"));
  stdout = [];
  stderr = [];
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});
afterEach(() => {
  outSpy.mockRestore();
  errSpy.mockRestore();
  uninstall();
  fs.rmSync(scratch, { recursive: true, force: true });
});

const out = () => stdout.join("");
const err = () => stderr.join("");
const browserRequests = () =>
  server.requests.filter((r) => r.path.startsWith("/api/builtin-browser/"));
const lastBody = () => browserRequests().at(-1)?.body;

/** Runs `penguin browser <args>` with `input` as a non-terminal stdin (a heredoc or a pipe). */
async function withStdin(input: string | null, args: string[]): Promise<number> {
  const stdin = new PassThrough();
  const real = process.stdin;
  Object.defineProperty(process, "stdin", { value: stdin, configurable: true });
  try {
    if (input !== null) stdin.end(input);
    return await cli(["browser", ...args]);
  } finally {
    Object.defineProperty(process, "stdin", { value: real, configurable: true });
  }
}

const execResult = (over: Partial<BuiltinBrowserExecResult> = {}): BuiltinBrowserExecResult => ({
  status: "success",
  tabId: 12,
  ...over,
});

/** The chrome entry of a status's `backends`, with the user's paired Chrome when one is. */
const chromeInfo = (available: boolean, reason?: string, named = true) => ({
  backend: "chrome",
  available,
  ...(reason !== undefined ? { reason } : {}),
  ...(named
    ? {
        extension: {
          id: "ext-1",
          name: "Chrome 130 on macOS",
          version: "0.2.13",
          connected: available,
          lastSeenAt: "2026-10-03T08:00:00.000Z",
        },
      }
    : {}),
});

describe("status and tabs", () => {
  it("status names the built-in browser and prints the tab list, the active tab starred", async () => {
    routes["GET /status"] = () => ({
      body: {
        available: true,
        backend: "builtin",
        backends: [
          { backend: "builtin", available: true },
          chromeInfo(false, "extension_not_paired", false),
        ],
        tabs: [ORDERS, GOOGLE],
        activeTabId: 12,
      },
    });
    expect(await cli(["browser", "status"])).toBe(0);
    expect(out()).toBe("status: available · backend: builtin\ntabs: *12 Your Orders | 15 Google\n");
  });

  it("status names the user's Chrome and its extension when agents drive it", async () => {
    const chromeTab = tab(1203, "Your Orders", "https://www.amazon.com/your-orders/orders");
    routes["GET /status"] = () => ({
      body: {
        available: true,
        backend: "chrome",
        backends: [chromeInfo(true)],
        tabs: [chromeTab],
        activeTabId: 1203,
      },
    });
    expect(await cli(["browser", "status"])).toBe(0);
    expect(out()).toBe(
      "status: available · backend: chrome (Chrome 130 on macOS, extension 0.2.13)\n" +
        "tabs: *1203 Your Orders\n",
    );
  });

  it.each([
    ["extension_not_paired", false, "status: unavailable (extension_not_paired) · backend: chrome"],
    [
      "extension_disconnected",
      true,
      "status: unavailable (extension_disconnected) · backend: chrome (Chrome 130 on macOS, extension 0.2.13)",
    ],
    ["extension_disabled", false, "status: unavailable (extension_disabled) · backend: chrome"],
  ])(
    "status exits 1 when the user's Chrome is %s, saying what to tell the user",
    async (reason, named, statusLine) => {
      routes["GET /status"] = () => ({
        body: {
          available: false,
          reason,
          backend: "chrome",
          backends: [chromeInfo(false, reason, named)],
          tabs: [],
          activeTabId: null,
        },
      });
      expect(await cli(["browser", "status"])).toBe(1);
      expect(out()).toBe(`${statusLine}\nnote: ${t.browser.unavailableHint(reason)}\n`);
    },
  );

  it("status on a machine says where the session's browser is, and asks for no Chrome pairing", async () => {
    routes["GET /status"] = () => ({
      body: {
        available: false,
        reason: "hub_disconnected",
        backend: "builtin",
        backends: [{ backend: "builtin", available: false, reason: "hub_disconnected" }],
        tabs: [],
        activeTabId: null,
      },
    });
    expect(await cli(["browser", "status"])).toBe(1);
    const [statusLine, note] = out().trimEnd().split("\n");
    expect(statusLine).toBe("status: unavailable (hub_disconnected) · backend: builtin");
    expect(note).toBe(`note: ${t.browser.unavailableHint("hub_disconnected")}`);
    expect(note).not.toMatch(/Connect your Chrome|desktop app/);
  });

  it("status prints the browser's memory, and the server's load warning with what to do", async () => {
    const GB = 1024 * 1024;
    routes["GET /status"] = () => ({
      body: {
        available: true,
        tabs: [ORDERS, GOOGLE],
        activeTabId: 12,
        metrics: {
          at: 1,
          tabs: [
            { tabId: 12, memoryKB: 1.4 * GB, cpuPercent: 2 },
            { tabId: 15, memoryKB: 0.7 * GB, cpuPercent: 0 },
          ],
          totalKB: 2.1 * GB,
          system: { freeKB: 3.2 * GB, totalKB: 16 * GB },
          warnings: ["memory"],
          heavyTabIds: [12, 15],
        },
      },
    });
    expect(await cli(["browser", "status"])).toBe(0);
    expect(out()).toBe(
      "status: available\ntabs: *12 Your Orders | 15 Google\n" +
        "memory: 2.1 GB across 2 tabs · this computer: 3.2 GB free of 16.0 GB\n" +
        "warning: The browser holds a lot of memory. Close the tabs you no longer need (penguin browser close <tab-id>).\n",
    );
  });

  it("status shows the memory without the computer's share where the server leaves it out (macOS)", async () => {
    routes["GET /status"] = () => ({
      body: {
        available: true,
        tabs: [ORDERS],
        activeTabId: 12,
        metrics: {
          at: 1,
          tabs: [{ tabId: 12, memoryKB: 300 * 1024, cpuPercent: 0 }],
          totalKB: 300 * 1024,
          warnings: [],
          heavyTabIds: [],
        },
      },
    });
    expect(await cli(["browser", "status"])).toBe(0);
    expect(out()).toBe("status: available\ntabs: *12 Your Orders\nmemory: 300 MB across 1 tab\n");
  });

  it("status exits 1 when the built-in browser is unavailable, saying what is needed (a server naming no backend)", async () => {
    routes["GET /status"] = () => ({
      body: { available: false, reason: "no_window", tabs: [], activeTabId: null },
    });
    expect(await cli(["browser", "status"])).toBe(1);
    expect(out()).toBe(
      `status: unavailable (no_window)\nnote: ${t.browser.unavailableHint("no_window")}\n`,
    );
    expect(out()).toContain("desktop app");
  });

  it.each([["status"], ["tabs"], ["scan"]])(
    "%s exits 1 saying the browser is off when the server runs no browser module (its routes answer 404)",
    async (command) => {
      // No route is set: the fake server answers 404 not_found on every browser path, as a server
      // without the plugin's server module does, and lists the modules it runs (none).
      expect(await cli(["browser", command])).toBe(1);
      expect(out()).toBe("");
      const line = stderr.join("");
      expect(line).toContain("browser_unavailable");
      expect(line).toContain("Settings › Plugins");
    },
  );

  it("says the server predates the browser when it lists no plugin modules at all", async () => {
    server.contributions = {};
    expect(await cli(["browser", "status"])).toBe(1);
    const line = stderr.join("");
    expect(line).toContain("browser_unavailable");
    expect(line).not.toContain("Settings › Plugins");
    expect(line).toContain("update PenguinHarness");
  });

  it("keeps a route's own 404 (a tab it does not know) when the browser is running", async () => {
    routes["GET /status"] = () => ({ body: { available: true, tabs: [], activeTabId: null } });
    expect(await cli(["browser", "scan", "--tab", "99"])).toBe(1);
    expect(stderr.join("")).toContain("not_found");
  });

  it("tabs prints a table, and --json the response", async () => {
    routes["GET /tabs"] = () => ({ body: { tabs: [ORDERS, GOOGLE], activeTabId: 15 } });
    expect(await cli(["browser", "tabs"])).toBe(0);
    expect(out().split("\n")).toEqual([
      "ID   TITLE        URL",
      "12   Your Orders  https://www.amazon.com/your-orders/orders",
      "*15  Google       https://www.google.com/",
      "",
    ]);
    stdout.length = 0;
    expect(await cli(["browser", "tabs", "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual({ tabs: [ORDERS, GOOGLE], activeTabId: 15 });
  });

  it("marks a page the user opened from the conversation, in the table and the status line", async () => {
    const docs = { ...GOOGLE, id: 16, title: "Docs", userPage: true as const };
    routes["GET /tabs"] = () => ({ body: { tabs: [ORDERS, docs], activeTabId: 12 } });
    expect(await cli(["browser", "tabs"])).toBe(0);
    expect(out().split("\n").slice(1, 3)).toEqual([
      `*12        Your Orders  ${ORDERS.url}`,
      `16 [user]  Docs         ${GOOGLE.url}`,
    ]);
    routes["GET /status"] = () => ({
      body: {
        available: true,
        backend: "builtin",
        backends: [{ backend: "builtin", available: true }],
        tabs: [ORDERS, docs],
        activeTabId: 12,
      },
    });
    stdout.length = 0;
    expect(await cli(["browser", "status"])).toBe(0);
    expect(out()).toBe(
      "status: available · backend: builtin\ntabs: *12 Your Orders | 16 [user] Docs\n",
    );
  });

  it("tabs cuts a zh title to the same 60 columns as an English one", async () => {
    const zh = { ...ORDERS, id: 21, title: "我的订单".repeat(10) };
    const en = { ...GOOGLE, id: 22, title: "y".repeat(70) };
    routes["GET /tabs"] = () => ({ body: { tabs: [zh, en], activeTabId: null } });
    expect(await cli(["browser", "tabs"])).toBe(0);
    const [, zhRow, enRow] = out().split("\n");
    // 29 zh characters (58 columns) and the ellipsis, padded to the 60-column title.
    expect(zhRow).toBe(`21  ${"我的订单".repeat(7)}我…   ${ORDERS.url}`);
    expect(enRow).toBe(`22  ${"y".repeat(59)}…  ${GOOGLE.url}`);

    // A title of exactly 60 columns fits whole, with no ellipsis.
    const exact = { ...ORDERS, id: 23, title: "我的订单".repeat(7) + "我的" };
    routes["GET /tabs"] = () => ({ body: { tabs: [exact], activeTabId: null } });
    stdout.length = 0;
    expect(await cli(["browser", "tabs"])).toBe(0);
    expect(out().split("\n")[1]).toBe(`23  ${exact.title}  ${ORDERS.url}`);
  });
});

describe("open, switch, close", () => {
  it("open navigates the active tab, a bare host as typed (the server picks its scheme)", async () => {
    process.env.PENGUIN_SESSION_ID = SESSION;
    routes["POST /tabs/active/navigate"] = () => ({ body: { tab: ORDERS } });
    expect(await cli(["browser", "open", " amazon.com/your-orders/orders "])).toBe(0);
    expect(lastBody()).toEqual({ url: "amazon.com/your-orders/orders", sessionId: SESSION });
    expect(out()).toBe("tab 12 · Your Orders · https://www.amazon.com/your-orders/orders\n");
    // A development server on this machine is http, which only the server's rule knows.
    await cli(["browser", "open", "localhost:5173"]);
    expect(lastBody()).toEqual({ url: "localhost:5173", sessionId: SESSION });
  });

  it("open --new-tab creates an active tab; --tab with it is refused before any request", async () => {
    routes["POST /tabs"] = () => ({ body: { tab: { ...GOOGLE, loading: true } } });
    expect(await cli(["browser", "open", "https://www.google.com/", "--new-tab"])).toBe(0);
    expect(lastBody()).toEqual({ url: "https://www.google.com/", activate: true });
    expect(out()).toBe("tab 15 · Google · https://www.google.com/ · loading\n");

    stdout.length = 0;
    expect(await cli(["browser", "open", "x.com", "--new-tab", "--tab", "3"])).toBe(1);
    expect(err()).toBe(`error: invalid_argument: ${t.browser.newTabWithTab()}\n`);
    expect(browserRequests()).toHaveLength(1);
  });

  it("switch activates a numeric tab and refuses anything else", async () => {
    routes["POST /tabs/15/activate"] = () => ({ body: { tab: GOOGLE } });
    expect(await cli(["browser", "switch", "15"])).toBe(0);
    expect(out()).toBe("tab 15 · Google · https://www.google.com/\n");
    expect(await cli(["browser", "switch", "active"])).toBe(1);
    expect(err()).toContain("error: invalid_argument: <tab-id> takes a positive whole number");
  });

  it("close closes the active tab by default, or the one named", async () => {
    routes["DELETE /tabs/active"] = () => ({ status: 204 });
    routes["DELETE /tabs/15"] = () => ({ status: 204 });
    expect(await cli(["browser", "close"])).toBe(0);
    expect(await cli(["browser", "close", "15", "--json"])).toBe(0);
    expect(out()).toBe(`${t.browser.closedActive()}\n{"closed":15}\n`);
  });
});

describe("scan", () => {
  it("prints the header, the tab list, a rule and the page", async () => {
    routes["POST /tabs/12/scan"] = () => ({
      body: {
        tab: ORDERS,
        tabs: [ORDERS, GOOGLE],
        activeTabId: 12,
        content: '<div id="orders">…</div>\n',
      },
    });
    expect(await cli(["browser", "scan", "--tab", "12", "--text", "--max-chars", "500"])).toBe(0);
    expect(lastBody()).toEqual({ textOnly: true, maxChars: 500 });
    expect(out()).toBe(
      [
        "tab 12 · Your Orders · https://www.amazon.com/your-orders/orders",
        "tabs: *12 Your Orders | 15 Google",
        "---",
        '<div id="orders">…</div>',
        "",
      ].join("\n"),
    );
  });

  it("reads the viewport and counts what lies beyond it; --full and --within widen or narrow it", async () => {
    routes["POST /tabs/active/scan"] = () => ({
      body: {
        tab: ORDERS,
        tabs: [ORDERS],
        activeTabId: 12,
        content: "<main><button>[@3]Search</button></main>",
        offscreen: { above: 4, below: 37 },
      },
    });
    expect(await cli(["browser", "scan"])).toBe(0);
    expect(lastBody()).toEqual({});
    expect(out().split("\n").slice(-3)).toEqual([
      "<main><button>[@3]Search</button></main>",
      "… 37 more interactive elements below the viewport, 4 above: scroll to them, or scan --full",
      "",
    ]);
    await cli(["browser", "scan", "--full"]);
    expect(lastBody()).toEqual({ full: true });
    await cli(["browser", "scan", "--within", "@7"]);
    expect(lastBody()).toEqual({ within: "@7" });
    expect(await cli(["browser", "scan", "--full", "--within", "@7"])).toBe(1);
    expect(err()).toBe(`error: invalid_argument: ${t.browser.scanScope()}\n`);
  });

  it("refuses a bad --max-chars or --tab without a request", async () => {
    expect(await cli(["browser", "scan", "--max-chars", "0"])).toBe(1);
    expect(await cli(["browser", "scan", "--tab", "first"])).toBe(1);
    expect(err().split("\n")).toEqual([
      `error: invalid_argument: ${t.browser.positiveInt("--max-chars", "0")}`,
      `error: invalid_argument: ${t.browser.tabInvalid("first")}`,
      "",
    ]);
    expect(browserRequests()).toEqual([]);
  });
});

describe("exec", () => {
  it("sends the script with its options and prints the labelled lines", async () => {
    process.env.PENGUIN_SESSION_ID = SESSION;
    routes["POST /tabs/active/exec"] = () => ({
      body: execResult({
        value: { added: true },
        diff: { changed: 14, topChange: '<div class="cart">\n  <span>1 item</span>\n</div>' },
        transients: ["Added to cart", "Saved"],
        newTabs: [{ id: 16, url: "https://www.amazon.com/cart" }],
        suggestion: "Check the cart.",
      }),
    });
    const code = await cli([
      "browser",
      "exec",
      "document.querySelector('#add').click(); return {added: true}",
      "--no-monitor",
      "--timeout",
      "30s",
    ]);
    expect(code).toBe(0);
    expect(lastBody()).toEqual({
      script: "document.querySelector('#add').click(); return {added: true}",
      noMonitor: true,
      timeoutMs: 30_000,
      sessionId: SESSION,
    });
    expect(out()).toBe(
      [
        "status: success   tab: 12",
        'return: {"added":true}',
        "diff: 14 elements changed",
        '  <div class="cart">',
        "    <span>1 item</span>",
        "  </div>",
        'transients: "Added to cart" · "Saved"',
        "new tabs: 16 https://www.amazon.com/cart",
        "note: Check the cart.",
        "",
      ].join("\n"),
    );
  });

  it("shows a missing return, a reload, and a multi-line string as an indented block", async () => {
    let answer = execResult({
      reloaded: true,
      diff: { changed: 0 },
      suggestion: "No visible change on the page.",
    });
    routes["POST /tabs/active/exec"] = () => ({ body: answer });
    expect(await cli(["browser", "exec", "location.href = '/next'"])).toBe(0);
    expect(out()).toBe(
      [
        "status: success   tab: 12   page: reloaded",
        "return: undefined",
        "diff: 0 elements changed",
        "note: No visible change on the page.",
        "",
      ].join("\n"),
    );
    stdout.length = 0;
    answer = execResult({ value: "Order #1\nOrder #2" });
    expect(await cli(["browser", "exec", "return document.body.innerText"])).toBe(0);
    expect(out()).toBe("status: success   tab: 12\nreturn:\n  Order #1\n  Order #2\n");
  });

  it("cuts a long return value and points at --save", async () => {
    routes["POST /tabs/active/exec"] = () => ({
      body: execResult({ value: "x".repeat(RETURN_LIMIT + 50) }),
    });
    expect(await cli(["browser", "exec", "return big"])).toBe(0);
    expect(out()).toBe(
      `status: success   tab: 12\nreturn: ${"x".repeat(RETURN_LIMIT)} [truncated — use --save]\n`,
    );
  });

  it("--save writes the whole value and prints its start and the absolute path", async () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({ order: `111-${i}`, total: `$${i}.99` }));
    routes["POST /tabs/active/exec"] = () => ({ body: execResult({ value: rows }) });
    const target = path.join(scratch, "out", "orders.json");
    expect(await cli(["browser", "exec", "return rows", "--save", target])).toBe(0);
    expect(JSON.parse(fs.readFileSync(target, "utf8"))).toEqual(rows);
    const shown = JSON.stringify(rows).slice(0, 170);
    expect(out()).toBe(`status: success   tab: 12\nreturn: ${shown}… [saved to ${target}]\n`);

    stdout.length = 0;
    routes["POST /tabs/active/exec"] = () => ({ body: execResult({ value: "short text" }) });
    const textFile = path.join(scratch, "page.txt");
    expect(await cli(["browser", "exec", "return t", "--save", textFile])).toBe(0);
    expect(fs.readFileSync(textFile, "utf8")).toBe("short text");
    expect(out()).toContain(`return: short text [saved to ${textFile}]`);
  });

  it("a script that failed in the page prints its error and exits 1", async () => {
    routes["POST /tabs/active/exec"] = () => ({
      body: execResult({
        status: "failed",
        error: "TypeError: x is not a function\n    at <anonymous>",
      }),
    });
    expect(await cli(["browser", "exec", "x()"])).toBe(1);
    expect(out()).toBe(
      "status: failed   tab: 12\nerror: TypeError: x is not a function at <anonymous>\n",
    );
  });

  it("reads the script from --file", async () => {
    routes["POST /tabs/active/exec"] = () => ({ body: execResult({ value: 1 }) });
    const file = path.join(scratch, "script.js");
    fs.writeFileSync(file, "return 1;\n");
    expect(await cli(["browser", "exec", "--file", file])).toBe(0);
    expect(lastBody()).toMatchObject({ script: "return 1;\n" });
    expect(await cli(["browser", "exec", "--file", path.join(scratch, "missing.js")])).toBe(1);
    expect(err()).toMatch(/^error: io_error: Cannot read .*missing\.js/);
  });

  it("reads the script from stdin: a heredoc with no argument, or -", async () => {
    routes["POST /tabs/active/exec"] = () => ({ body: execResult({ value: "ok" }) });
    routes["POST /tabs/15/exec"] = () => ({ body: execResult({ tabId: 15, value: 2 }) });
    const heredoc = "const rows = [...document.querySelectorAll('.order')];\nreturn rows.length;\n";
    expect(await withStdin(heredoc, ["exec"])).toBe(0);
    expect(lastBody()).toMatchObject({ script: heredoc });
    expect(await withStdin("return 2", ["exec", "-", "--tab", "15"])).toBe(0);
    expect(browserRequests().at(-1)).toMatchObject({
      path: "/api/builtin-browser/tabs/15/exec",
      body: { script: "return 2" },
    });
  });

  it("refuses two script sources, an empty script, and an idle stdin", async () => {
    expect(await cli(["browser", "exec", "return 1", "--file", "x.js"])).toBe(1);
    expect(await withStdin("", ["exec", "-"])).toBe(1);
    expect(await withStdin(null, ["exec"])).toBe(1);
    expect(err().split("\n")).toEqual([
      `error: invalid_argument: ${t.browser.scriptSources()}`,
      `error: invalid_argument: ${t.browser.scriptEmpty()}`,
      `error: invalid_argument: ${t.browser.scriptMissing()}`,
      "",
    ]);
    expect(browserRequests()).toEqual([]);
  });

  it("refuses a zero or malformed --timeout", async () => {
    expect(await cli(["browser", "exec", "return 1", "--timeout", "0"])).toBe(1);
    expect(await cli(["browser", "exec", "return 1", "--timeout", "soon"])).toBe(1);
    expect(err()).toContain(`error: invalid_argument: ${t.client.timeoutInvalid("0")}`);
    expect(browserRequests()).toEqual([]);
  });
});

describe("click, type, screenshot, cdp", () => {
  it("click sends a selector (with --index) or a point, and prints where it landed", async () => {
    routes["POST /tabs/active/click"] = () => ({
      body: execResult({
        clicked: { x: 512.4, y: 300.6, tag: "button", text: "Add to Cart" },
        diff: { changed: 3 },
      }),
    });
    expect(await cli(["browser", "click", "#add-to-cart-button", "--index", "0"])).toBe(0);
    expect(lastBody()).toEqual({ selector: "#add-to-cart-button", index: 0 });
    expect(out()).toBe(
      'status: success   tab: 12\nclicked: button "Add to Cart" at 512,301\ndiff: 3 elements changed\n',
    );
    expect(await cli(["browser", "click", "--at", "10, 20.5"])).toBe(0);
    expect(lastBody()).toEqual({ x: 10, y: 20.5 });
  });

  it("prints the dialogs a call answered, and --accept-dialogs asks to accept them all", async () => {
    const dialogs = [
      { type: "alert" as const, message: "Saved", accepted: true },
      { type: "confirm" as const, message: "Delete this\nitem?", accepted: false },
    ];
    routes["POST /tabs/active/click"] = () => ({ body: execResult({ dialogs }) });
    routes["POST /tabs/active/exec"] = () => ({ body: execResult({}) });
    routes["POST /tabs/active/type"] = () => ({ body: execResult({}) });
    expect(await cli(["browser", "click", "#delete"])).toBe(0);
    expect(lastBody()).toEqual({ selector: "#delete" });
    expect(out()).toBe(
      [
        "status: success   tab: 12",
        'dialog: alert "Saved" → accepted',
        'dialog: confirm "Delete this item?" → dismissed (rerun with --accept-dialogs to accept)',
        "",
      ].join("\n"),
    );
    await cli(["browser", "click", "#delete", "--accept-dialogs"]);
    expect(lastBody()).toEqual({ selector: "#delete", acceptDialogs: true });
    await cli(["browser", "exec", "go()", "--accept-dialogs"]);
    expect(lastBody()).toEqual({ script: "go()", acceptDialogs: true });
    await cli(["browser", "type", "x", "--accept-dialogs"]);
    expect(lastBody()).toEqual({ text: "x", acceptDialogs: true });
  });

  it("click needs exactly one target", async () => {
    expect(await cli(["browser", "click"])).toBe(1);
    expect(await cli(["browser", "click", "#a", "--at", "1,2"])).toBe(1);
    expect(await cli(["browser", "click", "--at", "1;2"])).toBe(1);
    expect(await cli(["browser", "click", "#a", "--index", "-1"])).toBe(1);
    expect(err().split("\n")).toEqual([
      `error: invalid_argument: ${t.browser.clickTarget()}`,
      `error: invalid_argument: ${t.browser.clickTarget()}`,
      `error: invalid_argument: ${t.browser.atInvalid("1;2")}`,
      `error: invalid_argument: ${t.browser.indexInvalid("-1")}`,
      "",
    ]);
  });

  it("type sends the text, the selector and submit", async () => {
    process.env.PENGUIN_SESSION_ID = SESSION;
    routes["POST /tabs/12/type"] = () => ({ body: execResult({ diff: { changed: 1 } }) });
    expect(
      await cli([
        "browser",
        "type",
        "usb c hub",
        "--selector",
        "#twotabsearchtextbox",
        "--submit",
        "--tab",
        "12",
      ]),
    ).toBe(0);
    expect(lastBody()).toEqual({
      text: "usb c hub",
      selector: "#twotabsearchtextbox",
      submit: true,
      sessionId: SESSION,
    });
    expect(out()).toBe("status: success   tab: 12\ndiff: 1 element changed\n");
  });

  it("type takes the element's ref before the text, and only a ref there", async () => {
    routes["POST /tabs/active/type"] = () => ({ body: execResult({}) });
    expect(await cli(["browser", "type", "@13", "usb c hub", "--submit"])).toBe(0);
    expect(lastBody()).toEqual({ text: "usb c hub", selector: "@13", submit: true });
    expect(await cli(["browser", "type", "#q", "usb c hub"])).toBe(1);
    expect(await cli(["browser", "type", "@13", "usb c hub", "--selector", "#q"])).toBe(1);
    expect(err().split("\n")).toEqual([
      `error: invalid_argument: ${t.browser.typeTarget()}`,
      `error: invalid_argument: ${t.browser.typeTarget()}`,
      "",
    ]);
  });

  it("type says what the field holds when the page changed the text, never a password", async () => {
    routes["POST /tabs/active/type"] = () => ({
      body: execResult({ typed: { match: "changed", value: "(555) 010-2030" } }),
    });
    expect(await cli(["browser", "type", "5550102030", "--selector", "#phone"])).toBe(0);
    expect(out()).toBe(
      'status: success   tab: 12\nfield: holds "(555) 010-2030", not exactly what was typed (the page changed it)\n',
    );
    routes["POST /tabs/active/type"] = () => ({ body: execResult({ typed: { match: "exact" } }) });
    stdout.length = 0;
    await cli(["browser", "type", "hello", "--selector", "#q"]);
    expect(out()).toBe("status: success   tab: 12\n");
  });

  it("wait sends an element, a text or a disappearance, and prints what appeared", async () => {
    routes["POST /tabs/active/wait"] = () => ({
      body: {
        status: "success",
        tabId: 12,
        waitedMs: 1240,
        matched: { tag: "div", text: "Results" },
      },
    });
    expect(await cli(["browser", "wait", ".results", "--index", "1", "--timeout", "30s"])).toBe(0);
    expect(lastBody()).toEqual({ selector: ".results", index: 1, timeoutMs: 30_000 });
    expect(out()).toBe('status: success   tab: 12\nwaited: div "Results" after 1.2s\n');
    await cli(["browser", "wait", "--text", "Order placed"]);
    expect(lastBody()).toEqual({ text: "Order placed" });
    await cli(["browser", "wait", "--gone", ".spinner"]);
    expect(lastBody()).toEqual({ selector: ".spinner", gone: true });
  });

  it("wait that runs out prints the error and exits 1; it needs exactly one thing to wait for", async () => {
    routes["POST /tabs/active/wait"] = () => ({
      body: {
        status: "failed",
        tabId: 12,
        waitedMs: 10_000,
        error: ".results did not appear within 10s.",
      },
    });
    expect(await cli(["browser", "wait", ".results"])).toBe(1);
    expect(out()).toBe("status: failed   tab: 12\nerror: .results did not appear within 10s.\n");
    expect(await cli(["browser", "wait"])).toBe(1);
    expect(await cli(["browser", "wait", "#a", "--text", "b"])).toBe(1);
    expect(err().split("\n")).toEqual([
      `error: invalid_argument: ${t.browser.waitTarget()}`,
      `error: invalid_argument: ${t.browser.waitTarget()}`,
      "",
    ]);
  });

  it("screenshot writes the PNG and prints its path, size and weight", async () => {
    const png = Buffer.concat([
      Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"),
      Buffer.from([0, 0, 5, 0, 0, 0, 3, 32]), // 1280 x 800
      Buffer.alloc(2048),
    ]);
    routes["POST /tabs/active/screenshot"] = () => ({
      body: { mime: "image/png", data: png.toString("base64") },
    });
    const target = path.join(scratch, "shot.png");
    expect(await cli(["browser", "screenshot", "-o", target, "--full-page"])).toBe(0);
    expect(lastBody()).toEqual({ fullPage: true });
    expect(fs.readFileSync(target).equals(png)).toBe(true);
    expect(out()).toBe(`screenshot: ${target} (1280x800, 2 KB)\n`);
  });

  it("cdp passes the method and its params through and prints the result as JSON", async () => {
    routes["POST /tabs/active/cdp"] = (body) => ({
      body: { result: { frameId: "F1", echo: body?.params } },
    });
    expect(
      await cli(["browser", "cdp", "Page.navigate", "--params", '{"url":"https://example.com"}']),
    ).toBe(0);
    expect(lastBody()).toEqual({ method: "Page.navigate", params: { url: "https://example.com" } });
    expect(out()).toBe('{"frameId":"F1","echo":{"url":"https://example.com"}}\n');
    expect(await cli(["browser", "cdp", "navigate"])).toBe(1);
    expect(await cli(["browser", "cdp", "Page.navigate", "--params", "[1]"])).toBe(1);
    expect(err().split("\n")).toEqual([
      `error: invalid_argument: ${t.browser.methodInvalid("navigate")}`,
      `error: invalid_argument: ${t.browser.paramsInvalid()}`,
      "",
    ]);
  });
});

describe("resize", () => {
  const sized = { ...ORDERS, viewport: { width: 1200, height: 660, scale: 2 } };

  it("fixes the page size with its pixel ratio and prints the size the page reports", async () => {
    routes["POST /tabs/active/viewport"] = () => ({
      body: { tab: sized, width: 1200, height: 660, scale: 2 },
    });
    expect(await cli(["browser", "resize", "1200x660", "--scale", "2"])).toBe(0);
    expect(lastBody()).toEqual({ width: 1200, height: 660, scale: 2 });
    expect(out()).toBe(
      `tab 12 · Your Orders · ${ORDERS.url}\nsize: 1200x660 · 2x pixels · fixed\n`,
    );
  });

  it("fits the panel again with --fit, and with no size reads the page's size", async () => {
    routes["POST /tabs/15/viewport"] = () => ({
      body: { tab: GOOGLE, width: 576, height: 702, scale: 1 },
    });
    expect(await cli(["browser", "resize", "--fit", "--tab", "15"])).toBe(0);
    expect(lastBody()).toEqual({ fit: true });
    expect(await cli(["browser", "resize", "--tab", "15"])).toBe(0);
    expect(lastBody()).toEqual({});
    expect(
      out()
        .split("\n")
        .filter((line) => line.startsWith("size:")),
    ).toEqual([
      "size: 576x702 · 1x pixels · fits the Browser panel",
      "size: 576x702 · 1x pixels · fits the Browser panel",
    ]);
  });

  it("says when the size is emulated in the user's Chrome, and when the page did not take it", async () => {
    routes["POST /tabs/active/viewport"] = (body) =>
      body?.width === 1920
        ? {
            body: {
              tab: { ...ORDERS, viewport: { width: 1920, height: 1080, emulated: true } },
              width: 1920,
              height: 1080,
              scale: 1,
            },
          }
        : {
            body: {
              tab: { ...ORDERS, viewport: { width: 1280, height: 800 } },
              width: 576,
              height: 702,
              scale: 1,
            },
          };
    expect(await cli(["browser", "resize", "1920x1080"])).toBe(0);
    expect(out()).toContain(`size: ${t.browser.sizeValue(1920, 1080, 1, "emulated")}\n`);
    expect(await cli(["browser", "resize", "1280x800"])).toBe(0);
    expect(out()).toContain(`note: ${t.browser.sizeNotTaken(1280, 800)}\n`);
  });

  it("refuses a malformed size, a ratio out of range, a size with --fit and --scale alone, without a request", async () => {
    for (const args of [
      ["resize", "1200"],
      ["resize", "100x660"],
      ["resize", "1200x660", "--scale", "9"],
      ["resize", "1200x660", "--fit"],
      ["resize", "--scale", "2"],
    ]) {
      expect(await cli(["browser", ...args]), args.join(" ")).toBe(1);
    }
    expect(browserRequests()).toEqual([]);
    expect(err().split("\n")).toEqual([
      `error: invalid_argument: ${t.browser.sizeInvalid("1200")}`,
      `error: invalid_argument: ${t.browser.sizeInvalid("100x660")}`,
      `error: invalid_argument: ${t.browser.scaleInvalid("9")}`,
      `error: invalid_argument: ${t.browser.sizeAndFit()}`,
      `error: invalid_argument: ${t.browser.scaleWithoutSize()}`,
      "",
    ]);
  });
});

describe("import and history", () => {
  const SOURCES = [
    {
      id: "chrome:Default",
      browser: "chrome",
      browserName: "Chrome",
      profile: "Default",
      profileName: "Work",
      hasCookies: true,
      hasHistory: true,
    },
    {
      id: "chrome:Profile 1",
      browser: "chrome",
      browserName: "Chrome",
      profile: "Profile 1",
      profileName: "Personal",
      hasCookies: true,
      hasHistory: false,
    },
    {
      id: "firefox:ab12.default-release",
      browser: "firefox",
      browserName: "Firefox",
      profile: "ab12.default-release",
      profileName: "default-release",
      hasCookies: false,
      hasHistory: true,
    },
  ];
  beforeEach(() => {
    routes["GET /import/sources"] = () => ({ body: { sources: SOURCES } });
  });

  it("--list prints the profiles", async () => {
    expect(await cli(["browser", "import", "--list"])).toBe(0);
    expect(out().split("\n")).toEqual([
      "ID                            BROWSER  PROFILE          DATA",
      "chrome:Default                Chrome   Work             cookies, history",
      "chrome:Profile 1              Chrome   Personal         cookies",
      "firefox:ab12.default-release  Firefox  default-release  history",
      "",
    ]);
  });

  it("--from a browser imports its Default profile's cookies for the given sites", async () => {
    routes["POST /import"] = (body) => ({
      body: {
        sourceId: body?.sourceId,
        browserName: "Chrome",
        cookies: {
          found: 45,
          imported: 43,
          skipped: 2,
          failed: 0,
          skips: [{ reason: "undecryptable", count: 2 }],
        },
        notes: [{ code: "store_busy", store: "history" }],
      },
    });
    const code = await cli([
      "browser",
      "import",
      "--from",
      "Chrome",
      "--cookies",
      "--domain",
      "amazon.com",
      "--domain",
      "ebay.com, x.com",
    ]);
    expect(code).toBe(0);
    expect(lastBody()).toEqual({
      sourceId: "chrome:Default",
      cookies: true,
      history: false,
      domains: ["amazon.com", "ebay.com", "x.com"],
    });
    expect(out()).toBe(
      [
        "source: chrome:Default",
        "cookies: 43 imported, 2 skipped, 0 failed (45 found)",
        "skipped: 2 that could not be decrypted",
        "warning: Chrome is holding its history open; close Chrome and import again.",
        "",
      ].join("\n"),
    );
  });

  it("--from a source id imports both kinds when neither flag is given, without listing", async () => {
    routes["POST /import"] = () => ({
      body: {
        sourceId: "firefox:ab12.default-release",
        browserName: "Firefox",
        history: { found: 120, imported: 120 },
        notes: [],
      },
    });
    expect(await cli(["browser", "import", "--from", "firefox:ab12.default-release"])).toBe(0);
    expect(lastBody()).toEqual({
      sourceId: "firefox:ab12.default-release",
      cookies: true,
      history: true,
    });
    expect(browserRequests().some((r) => r.path.endsWith("/import/sources"))).toBe(false);
    expect(out()).toBe("source: firefox:ab12.default-release\nhistory: 120 imported (120 found)\n");
  });

  it("--from names the connected Chrome extension by its id; a browser's name never picks it", async () => {
    const extension = {
      id: "chrome-extension",
      browser: "chrome",
      browserName: "Chrome",
      profile: "Chrome 130 on Windows",
      profileName: "Chrome 130 on Windows",
      hasCookies: true,
      hasHistory: false,
      via: "extension",
    };
    routes["GET /import/sources"] = () => ({ body: { sources: [extension, SOURCES[0]] } });
    routes["POST /import"] = (body) => ({
      body: { sourceId: body?.sourceId, browserName: "Chrome", notes: [] },
    });
    expect(await cli(["browser", "import", "--from", "chrome-extension", "--cookies"])).toBe(0);
    expect(lastBody()).toMatchObject({ sourceId: "chrome-extension" });
    expect(await cli(["browser", "import", "--from", "chrome", "--cookies"])).toBe(0);
    expect(lastBody()).toMatchObject({ sourceId: "chrome:Default" });
  });

  it("refuses an unknown browser, a missing mode, and both modes", async () => {
    expect(await cli(["browser", "import", "--from", "safari"])).toBe(1);
    expect(await cli(["browser", "import"])).toBe(1);
    expect(await cli(["browser", "import", "--list", "--from", "chrome"])).toBe(1);
    expect(err().split("\n")).toEqual([
      `error: source_not_found: ${t.browser.sourceNotFound("safari", ["chrome", "firefox"])}`,
      `error: invalid_argument: ${t.browser.importMode()}`,
      `error: invalid_argument: ${t.browser.importMode()}`,
      "",
    ]);
  });

  it("a browser with several profiles and no Default needs a source id", async () => {
    const [work, personal] = [SOURCES[0]!, SOURCES[1]!];
    routes["GET /import/sources"] = () => ({
      body: { sources: [{ ...work, id: "chrome:Profile 2", profile: "Profile 2" }, personal] },
    });
    expect(await cli(["browser", "import", "--from", "chrome", "--cookies"])).toBe(1);
    expect(err()).toBe(
      `error: invalid_argument: ${t.browser.sourceAmbiguous("chrome", ["chrome:Profile 2", "chrome:Profile 1"])}\n`,
    );
    expect(browserRequests().some((r) => r.path.endsWith("/import"))).toBe(false);
  });

  it("history searches with the query and count and prints one line per page", async () => {
    const visited = Date.UTC(2026, 8, 23, 14, 3);
    routes["GET /history"] = (_body, query) => ({
      body: {
        entries: [
          {
            url: "https://www.amazon.com/your-orders/orders",
            title: "Your Orders",
            visitCount: 4,
            lastVisitAt: visited,
            source: "chrome",
          },
          {
            url: "https://www.amazon.com/",
            title: "",
            visitCount: 1,
            lastVisitAt: visited,
            source: "builtin",
          },
        ].slice(0, Number(query.get("limit"))),
      },
    });
    expect(await cli(["browser", "history", "amazon orders", "-n", "5"])).toBe(0);
    expect(browserRequests().at(-1)?.search).toBe("?q=amazon%20orders&limit=5");
    const stamp = localMinute(visited);
    expect(out()).toBe(
      `4 visits · ${stamp} · Your Orders · https://www.amazon.com/your-orders/orders\n1 visit · ${stamp} · https://www.amazon.com/\n`,
    );
  });
});

describe("the calling session", () => {
  it("every call carries PENGUIN_SESSION_ID: in the query of a GET or DELETE, in the body otherwise", async () => {
    process.env.PENGUIN_SESSION_ID = SESSION;
    const scan = { tab: ORDERS, tabs: [ORDERS], activeTabId: 12, content: "" };
    Object.assign(routes, {
      "GET /status": () => ({ body: { available: true, tabs: [], activeTabId: null } }),
      "GET /tabs": () => ({ body: { tabs: [], activeTabId: null } }),
      "DELETE /tabs/active": () => ({ status: 204 }),
      "GET /history": () => ({ body: { entries: [] } }),
      "GET /import/sources": () => ({ body: { sources: [] } }),
      "POST /tabs/15/activate": () => ({ body: { tab: GOOGLE } }),
      "POST /tabs/active/scan": () => ({ body: scan }),
      "POST /tabs/active/cdp": () => ({ body: { result: {} } }),
      "POST /import": () => ({
        body: { sourceId: "chrome:Default", browserName: "Chrome", notes: [] },
      }),
    });
    for (const args of [
      ["status"],
      ["tabs"],
      ["close"],
      ["history", "orders"],
      ["import", "--list"],
      ["switch", "15"],
      ["scan"],
      ["cdp", "DOM.getDocument"],
      ["import", "--from", "chrome:Default"],
    ]) {
      expect(await cli(["browser", ...args]), args.join(" ")).toBe(0);
    }
    const sent = browserRequests().map((r) => ({
      call: `${r.method} ${r.path.slice("/api/builtin-browser".length)}`,
      session: new URLSearchParams(r.search).get("sessionId") ?? r.body?.sessionId,
    }));
    expect(sent).toEqual(
      [
        "GET /status",
        "GET /tabs",
        "DELETE /tabs/active",
        "GET /history",
        "GET /import/sources",
        "POST /tabs/15/activate",
        "POST /tabs/active/scan",
        "POST /tabs/active/cdp",
        "POST /import",
      ].map((call) => ({ call, session: SESSION })),
    );
  });

  it("a screenshot carries it too, beside its own options", async () => {
    process.env.PENGUIN_SESSION_ID = SESSION;
    routes["POST /tabs/active/screenshot"] = () => ({
      body: { mime: "image/png", data: Buffer.from("png").toString("base64") },
    });
    expect(
      await cli(["browser", "screenshot", "-o", path.join(scratch, "s.png"), "--full-page"]),
    ).toBe(0);
    expect(lastBody()).toEqual({ fullPage: true, sessionId: SESSION });
  });

  it("outside a session the calls name none", async () => {
    routes["GET /status"] = () => ({ body: { available: true, tabs: [], activeTabId: null } });
    expect(await cli(["browser", "status"])).toBe(0);
    expect(browserRequests().at(-1)?.search).toBe("");
  });
});

describe("errors", () => {
  it("an unavailable browser explains the desktop app, whatever the command", async () => {
    // The fake's default answer: a server outside the desktop app.
    server.builtinBrowser = () => ({
      status: 503,
      body: {
        error: { code: "browser_unavailable", message: "not here", reason: "shell_unsupported" },
      },
    });
    expect(await cli(["browser", "scan"])).toBe(1);
    expect(err()).toBe(
      `error: browser_unavailable: ${t.browser.unavailableHint("shell_unsupported")}\n`,
    );
    expect(out()).toBe("");
  });

  it("reads the flat error body too: {error: code, reason}", async () => {
    server.builtinBrowser = () => ({
      status: 503,
      body: { error: "browser_unavailable", reason: "no_window" },
    });
    expect(await cli(["browser", "tabs"])).toBe(1);
    expect(err()).toBe(`error: browser_unavailable: ${t.browser.unavailableHint("no_window")}\n`);
  });

  it("an unavailable browser with no reason prints the server's own words (the user paused Chrome)", async () => {
    const paused =
      "The user paused the PenguinHarness Browser extension in Chrome; ask them to resume it.";
    routes["POST /tabs/active/scan"] = () => ({
      status: 503,
      body: { error: { code: "browser_unavailable", message: paused } },
    });
    expect(await cli(["browser", "scan"])).toBe(1);
    expect(err()).toBe(`error: browser_unavailable: ${paused}\n`);
  });

  it("status inside a session says who operates its pages; a command while the user holds them says to wait", async () => {
    process.env.PENGUIN_SESSION_ID = SESSION;
    const leased = (control: "agent" | "user") => ({
      body: {
        available: true,
        backend: "builtin",
        tabs: [ORDERS],
        activeTabId: 12,
        leases: [{ sessionId: SESSION, tabIds: [12], control, allowWhileDriving: false }],
      },
    });
    routes["GET /status"] = () => leased("agent");
    expect(await cli(["browser", "status"])).toBe(0);
    expect(out().split("\n")[1]).toBe(`control: ${t.browser.controlValue("agent")}`);

    stdout.length = 0;
    routes["GET /status"] = () => leased("user");
    expect(await cli(["browser", "status"])).toBe(0);
    expect(out().split("\n")[1]).toBe(`control: ${t.browser.controlValue("user")}`);

    routes["POST /tabs/active/scan"] = () => ({
      status: 409,
      body: { error: { code: "user_in_control", message: "The user took control." } },
    });
    expect(await cli(["browser", "scan"])).toBe(1);
    expect(err()).toBe(`error: user_in_control: ${t.browser.userInControl()}\n`);
  });

  it("import or history asked of the user's Chrome says to sign in there instead", async () => {
    const refused = {
      status: 405,
      body: {
        error: { code: "not_supported", message: "Import belongs to the built-in browser." },
      },
    };
    routes["GET /import/sources"] = () => refused;
    routes["GET /history"] = () => refused;
    expect(await cli(["browser", "import", "--list"])).toBe(1);
    expect(await cli(["browser", "history"])).toBe(1);
    const line = `error: not_supported: ${t.browser.notSupported()}`;
    expect(err().split("\n")).toEqual([line, line, ""]);
  });

  it("any other API error is one line with the server's code and message", async () => {
    routes["POST /tabs/99/exec"] = () => ({
      status: 404,
      body: { error: { code: "no_such_tab", message: "No tab 99." } },
    });
    expect(await cli(["browser", "exec", "return 1", "--tab", "99", "--json"])).toBe(1);
    expect(err()).toBe("error: no_such_tab: No tab 99.\n");
    expect(out()).toBe("");
  });

  it("no server running means the desktop app is not running; nothing is auto-started", async () => {
    delete process.env.PENGUIN_API_URL;
    expect(await cli(["browser", "tabs"])).toBe(1);
    expect(err()).toBe(`error: browser_unavailable: ${t.browser.unavailableHint(undefined)}\n`);
    expect(server.requests).toEqual([]);
  });
});

describe("output in Chinese", () => {
  it("puts every figure of the load into the zh line, and every warning into one sentence", () => {
    const zh = { ...browserZh, ...getMessages("zh") };
    const memory = zh.browser.memoryLine("2.1 GB", 7, { free: "3.2 GB", total: "16.0 GB" });
    for (const figure of ["2.1 GB", "7", "3.2 GB", "16.0 GB"]) expect(memory).toContain(figure);
    // The first sentence (up to the full-width stop) carries each warning's own clause.
    const clause = (warning: string) => zh.browser.loadWarning([warning]).split("。")[0]!;
    const first = zh.browser.loadWarning(["memory", "many_tabs"]).split("。")[0]!;
    expect(first).toContain(clause("memory"));
    expect(first).toContain(clause("many_tabs"));
  });

  it("labels the exec lines in the zh dictionary", () => {
    const zh = { ...browserZh, ...getMessages("zh") };
    expect(
      renderExec(execResult({ value: 3, diff: { changed: 2 }, transients: ["已加入购物车"] }), zh, {
        alwaysReturn: true,
      }),
    ).toBe(
      '状态：success   标签页：12\n返回值：3\n变化：2 个元素有变化\n瞬时提示："已加入购物车"\n',
    );
  });
});
