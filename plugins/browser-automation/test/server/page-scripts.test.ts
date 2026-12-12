/**
 * The page scripts: the half of the built-in browser that runs inside the page.
 *
 * - Every script parses as the driver wraps it, always; exec's rules that need no page run in
 *   Node: the outcome as JSON text, the explicit return or else the last expression, a last
 *   line that returns after a statement, a return inside a callback, a string or a comment.
 * - Given a Chromium (a Playwright download, or PENGUIN_TEST_CHROMIUM) they run for real, over
 *   its DevTools socket through the same link, driver and actions the routes use, a small fake
 *   shell forwarding `cdp` to the page: a scan keeps the visible page, folds the long list to a
 *   `[FAKE ELEMENT]` hint (keeping the items that match the instruction), drops what is hidden,
 *   truncates to the budget and never makes the page load a shortened address; scripts run
 *   GenericAgent's way; a script's change and a toast that came and went are reported; typing
 *   and a trusted click land; dialogs are answered; a navigation is a reload; a page that
 *   enforces Trusted Types and forbids eval still works; screenshots are taken; and none of it
 *   leaves a trace the page could see — no global of ours, no attribute written, no console
 *   serialization, no user activation from a read.
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DesktopBrowserCommandMessage } from "@prismshadow/penguin-server/api";
import { BrowserActions } from "../../src/server/actions.js";
import { BrowserDriver } from "../../src/server/driver.js";
import { execExpression } from "../../src/server/page-scripts/exec.js";
import {
  DISPATCH_INPUT_EVENTS_SCRIPT,
  clickTargetScript,
  focusScript,
  pointTargetScript,
} from "../../src/server/page-scripts/input.js";
import {
  MONITOR_BEGIN_SCRIPT,
  MONITOR_END_SCRIPT,
  MONITOR_STOP_SCRIPT,
} from "../../src/server/page-scripts/monitor.js";
import { scanScript } from "../../src/server/page-scripts/simplify.js";
import { ShellLink } from "../../src/server/shell-link.js";
import type { BrowserShellPort } from "../../src/server/shell-link.js";
import { TabRegistry } from "../../src/server/tabs.js";

/** Compiles `code` the way the driver wraps it, without running it. */
function compiles(code: string): void {
  const outer = new Function(`return (async () => {\n${code}\n});`) as () => unknown;
  expect(typeof outer()).toBe("function");
}

describe("page scripts parse", () => {
  it("as the driver runs them", () => {
    for (const code of [
      scanScript({ textOnly: false, maxChars: 35_000, instruction: 'say "hi"\n' }),
      scanScript({ textOnly: true, maxChars: 11_666 }),
      MONITOR_BEGIN_SCRIPT,
      MONITOR_END_SCRIPT,
      MONITOR_STOP_SCRIPT,
      clickTargetScript("a[href*='x']", 2),
      pointTargetScript(10.5, 20),
      focusScript("#q"),
      DISPATCH_INPUT_EVENTS_SCRIPT,
      `return ${execExpression("return document.title\n// a trailing comment")};`,
    ]) {
      compiles(code);
    }
  });
});

describe("exec's rules, run in Node (the parts that need no page)", () => {
  const run = async (code: string) =>
    JSON.parse(
      await (new Function(`return ${execExpression(code)};`) as () => Promise<string>)(),
    ) as unknown;

  it("hands back its outcome as JSON text", async () => {
    const text = await (
      new Function(`return ${execExpression("return 'x'")};`) as () => Promise<string>
    )();
    expect(text).toBe('{"ok":true,"data":"x"}');
    expect(await run("throw new TypeError('no')")).toEqual({
      ok: false,
      error: { name: "TypeError", message: "no" },
    });
    expect(await run("return 10n")).toEqual({
      ok: true,
      data: "[unserializable: Do not know how to serialize a BigInt]",
    });
  });

  it("hands back the explicit return, or else the last expression", async () => {
    expect(await run("1 + 1")).toEqual({ ok: true, data: 2 });
    expect(await run("const x = 3;\nx * 2")).toEqual({ ok: true, data: 6 });
    expect(await run("return 'early'")).toEqual({ ok: true, data: "early" });
    expect(await run("await null;\n'after await'")).toEqual({ ok: true, data: "after await" });
  });

  it("runs a last line that returns after a statement as it is written", async () => {
    expect(await run("globalThis.__bbSide = 1; return 2")).toEqual({ ok: true, data: 2 });
    expect(await run("if (true) return 'yes'")).toEqual({ ok: true, data: "yes" });
    expect(await run("await null; return 'awaited'")).toEqual({ ok: true, data: "awaited" });
  });

  it("still returns the last line when its return is in a callback, a string or a comment", async () => {
    expect(await run("await Promise.resolve(2).then((v) => { return v * 2 })")).toEqual({
      ok: true,
      data: 4,
    });
    expect(await run("await 'x; return y'")).toEqual({ ok: true, data: "x; return y" });
    expect(await run("await 5 // return 6")).toEqual({ ok: true, data: 5 });
  });
});

// --- a real Chromium -------------------------------------------------------

function findChromium(): string | null {
  const fromEnv = process.env.PENGUIN_TEST_CHROMIUM;
  if (fromEnv !== undefined && fromEnv !== "" && fs.existsSync(fromEnv)) return fromEnv;
  const cache =
    process.platform === "darwin"
      ? path.join(os.homedir(), "Library", "Caches", "ms-playwright")
      : process.platform === "win32"
        ? path.join(process.env.LOCALAPPDATA ?? "", "ms-playwright")
        : path.join(os.homedir(), ".cache", "ms-playwright");
  let dirs: string[];
  try {
    dirs = fs.readdirSync(cache).sort().reverse();
  } catch {
    return null;
  }
  const inside: Record<string, string[]> = {
    chromium_headless_shell: [
      "chrome-headless-shell-linux64/chrome-headless-shell",
      "chrome-linux/headless_shell",
      "chrome-headless-shell-mac-arm64/chrome-headless-shell",
      "chrome-headless-shell-mac-x64/chrome-headless-shell",
      "chrome-headless-shell-win64/chrome-headless-shell.exe",
    ],
    chromium: ["chrome-linux64/chrome", "chrome-linux/chrome", "chrome-win/chrome.exe"],
  };
  for (const [prefix, rels] of Object.entries(inside)) {
    for (const dir of dirs.filter((d) => d.startsWith(`${prefix}-`))) {
      for (const rel of rels) {
        const bin = path.join(cache, dir, rel);
        if (fs.existsSync(bin)) return bin;
      }
    }
  }
  return null;
}

const CHROMIUM = findChromium();

/**
 * The pause after an action before the page is measured. The product waits a second
 * (GenericAgent's sleep(1)) for a real site to react; these fixture pages react at once, so a
 * shorter window measures the same diff. Transients are the exception: the monitor samples the
 * page's text every 450 ms, so a toast has to outlive one sample and be gone before the
 * product's own second is up, and that case runs on the product's timing.
 */
const SETTLE_MS = 300;
const TOAST_MS = 700;

type CdpEventListener = (
  method: string,
  params: Record<string, unknown>,
  sessionId?: string,
) => void;

/** A DevTools socket: one command at a time per id, flat sessions, events to listeners. */
class Cdp {
  private seq = 0;
  private readonly pending = new Map<
    number,
    { resolve(v: unknown): void; reject(e: Error): void }
  >();
  private readonly eventListeners = new Set<CdpEventListener>();

  private constructor(private readonly ws: WebSocket) {
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data)) as {
        id?: number;
        result?: unknown;
        error?: { message: string };
        method?: string;
        params?: Record<string, unknown>;
        sessionId?: string;
      };
      if (msg.id === undefined) {
        if (msg.method === undefined) return;
        for (const listener of this.eventListeners) {
          listener(msg.method, msg.params ?? {}, msg.sessionId);
        }
        return;
      }
      const pending = this.pending.get(msg.id);
      if (pending === undefined) return;
      this.pending.delete(msg.id);
      if (msg.error !== undefined) pending.reject(new Error(msg.error.message));
      else pending.resolve(msg.result);
    });
  }

  static connect(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.addEventListener("open", () => resolve(new Cdp(ws)));
      ws.addEventListener("error", () => reject(new Error(`cannot connect to ${url}`)));
    });
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<unknown> {
    this.seq += 1;
    const id = this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  onEvent(listener: CdpEventListener): void {
    this.eventListeners.add(listener);
  }

  close(): void {
    this.ws.close();
  }
}

/**
 * The shell, played by a forwarder: `cdp` goes to the page's session, as a guest's debugger
 * would, and the page's events that a command's `events` named come back as `cdp-event`s.
 */
class ForwardingPort implements BrowserShellPort {
  private readonly listeners = new Set<(e: { data: unknown }) => void>();
  private relayed = new Set<string>();
  private tabId = 0;

  constructor(
    private readonly cdp: Cdp,
    private readonly sessionId: string,
  ) {
    cdp.onEvent((method, params, sessionId) => {
      if (sessionId !== this.sessionId || !this.relayed.has(method)) return;
      const event = { kind: "cdp-event", tabId: this.tabId, method, params };
      for (const listener of this.listeners) {
        listener({ data: { type: "desktop-browser-event", event } });
      }
    });
  }

  on(_event: "message", listener: (e: { data: unknown }) => void): void {
    this.listeners.add(listener);
  }

  off(_event: "message", listener: (e: { data: unknown }) => void): void {
    this.listeners.delete(listener);
  }

  postMessage(message: unknown): void {
    const msg = message as DesktopBrowserCommandMessage;
    const answer = (frame: Record<string, unknown>) => {
      for (const listener of this.listeners) {
        listener({ data: { type: "desktop-browser-reply", id: msg.id, ...frame } });
      }
    };
    const command = msg.command;
    if (command.op !== "cdp") {
      answer({ ok: true, result: command.op === "tabs" ? { tabs: [] } : { version: 1 } });
      return;
    }
    if (command.events !== undefined) {
      this.relayed = new Set(command.events);
      this.tabId = command.tabId;
    }
    this.cdp.send(command.method, command.params ?? {}, this.sessionId).then(
      (result) => answer({ ok: true, result }),
      (err: Error) => answer({ ok: false, error: err.message }),
    );
  }
}

const ORDER_COUNT = 40;

const FIXTURE = `<!doctype html>
<html><head><title>Fixture</title><style>.hidden{display:none} li{margin:4px 0}</style></head>
<body>
<header class="nav"><a href="/">Home</a> <button id="menu">Menu</button></header>
<main id="main">
  <h1>Your Orders</h1>
  <p class="intro">Welcome back. These are the orders you placed at the store this year.</p>
  <div class="hidden" id="secret">This text is hidden and must never reach the reader</div>
  <ul id="orders">
${Array.from(
  { length: ORDER_COUNT },
  (_, i) =>
    `    <li class="order"><span class="date">2026-0${1 + (i % 9)}-1${i % 9}</span> <span class="total">$${(i * 3.5).toFixed(2)}</span> <a href="/o/${i}">Order #${1000 + i}: wireless headphones, model ${i}, with a description long enough to make each list item well over two hundred characters of HTML</a></li>`,
).join("\n")}
  </ul>
  <input id="q" name="q" placeholder="Search orders">
  <button id="go">Search</button>
  <div id="result"></div>
  <button id="toast">Add to cart</button>
  <form id="f"><input id="q2" name="q2"></form>
  <div id="submitted"></div>
</main>
<script>
  document.getElementById('go').addEventListener('click', (event) => {
    document.getElementById('go').dataset.trusted = String(event.isTrusted);
    document.getElementById('result').textContent =
      'Searched: ' + document.getElementById('q').value + '. Showing every order that mentions it, newest first.';
  });
  document.getElementById('toast').addEventListener('click', () => {
    const t = document.createElement('div');
    t.textContent = 'Added to cart successfully';
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ${TOAST_MS});
  });
  document.getElementById('f').addEventListener('submit', (event) => {
    event.preventDefault();
    document.getElementById('submitted').textContent = 'Submitted: ' + new FormData(event.target).get('q2');
  });
</script>
</body></html>`;

/** Buttons that open dialogs, and where the page writes what the dialog answered. */
const DIALOGS = `<!doctype html><html><head><title>Dialogs</title></head><body>
<button id="save" onclick="alert('Saved'); document.getElementById('answer').textContent = 'after the alert'">Save</button>
<button id="delete" onclick="document.getElementById('answer').textContent = String(confirm('Delete this item?'))">Delete</button>
<div id="answer"></div>
</body></html>`;

/**
 * A page that watches for automation: the globals it started with, any attribute written into
 * its DOM, and a console message whose serialization calls a getter one time more than usual —
 * which happens only while a DevTools client has the Runtime domain on. The list has no id, so the scan
 * has to name it some other way than by writing one.
 */
const FOOTPRINT = `<!doctype html><html><head><title>Footprint</title></head><body>
<h1>Footprint</h1>
<input id="field" name="field">
<button id="press" onclick="document.getElementById('out').textContent = 'Pressed with ' + document.getElementById('field').value">Press</button>
<div id="out"></div>
<section><ul>
${Array.from(
  { length: 12 },
  (_, i) =>
    `  <li class="row"><b>Row ${i}</b> <span>${"some words to make the row long enough to fold ".repeat(5)}</span></li>`,
).join("\n")}
</ul></section>
<script>
  window.__footprint = { baseline: Object.getOwnPropertyNames(window), trapped: [], written: [] };
  // Blink reads a logged error's name once to word the console message; a DevTools client with
  // the Runtime domain on has it read again to describe the error to the client.
  setInterval(() => {
    let reads = 0;
    const error = new Error('probe');
    Object.defineProperty(error, 'name', { configurable: true, get() { reads++; return 'Error'; } });
    console.debug(error);
    if (reads > 1) __footprint.trapped.push(reads);
  }, 20);
  new MutationObserver((records) => {
    for (const r of records) __footprint.written.push(r.target.localName + '[' + r.attributeName + ']');
  }).observe(document.documentElement, { attributes: true, subtree: true });
</script>
</body></html>`;

/** Images whose addresses the scan shortens: a long file name, and a data: URL. */
const IMAGES = `<!doctype html><html><head><title>Images</title></head><body><main>
<h1>Pictures</h1>
<img src="/img/a-product-photo-with-a-file-name-long-enough.png" width="40" height="40" alt="photo">
<img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" width="40" height="40" alt="pixel">
<p id="note">Two pictures.</p>
</main></body></html>`;

const STRICT = `<!doctype html><html><head><title>Strict</title></head><body>
<h1>Strict page</h1>
<ul id="items">
${Array.from(
  { length: 30 },
  (_, i) =>
    `  <li class="item"><b>Item ${i}</b> <span>${"a sentence of filler text ".repeat(9)}</span> <a href="/i/${i}">more</a></li>`,
).join("\n")}
</ul>
<div id="out"></div>
</body></html>`;

describe.skipIf(CHROMIUM === null)("page scripts in a real Chromium", () => {
  let browserProcess: ChildProcess | undefined;
  let profileDir = "";
  let server: http.Server | undefined;
  let origin = "";
  let cdp: Cdp | undefined;
  let link: ShellLink | undefined;
  let actions: BrowserActions;
  let driver: BrowserDriver;
  const TAB = 1;
  /** Requests for the placeholders the scan writes into a copy's addresses. */
  const placeholderRequests: string[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (/__(url|img|link|data)__/.test(req.url ?? "")) placeholderRequests.push(req.url!);
      res.setHeader("content-type", "text/html; charset=utf-8");
      if (req.url === "/images") return res.end(IMAGES);
      if (req.url === "/dialogs") return res.end(DIALOGS);
      if (req.url === "/footprint") return res.end(FOOTPRINT);
      if (req.url === "/strict") {
        // No script of its own, no eval, and Trusted Types enforced with no policy allowed.
        res.setHeader(
          "content-security-policy",
          "script-src 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
        );
        return res.end(STRICT);
      }
      res.end(req.url === "/other" ? "<title>Other</title><p>Another page entirely</p>" : FIXTURE);
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-bb-chromium-"));
    const child = spawn(
      CHROMIUM!,
      [
        "--headless",
        "--no-sandbox",
        "--disable-gpu",
        "--no-first-run",
        "--window-size=1280,800",
        "--remote-debugging-port=0",
        // Cookies are encrypted with a key from the desktop's keyring, asked for over D-Bus on
        // the first HTTP request: on a machine whose session bus has no keyring that answers
        // (a server, a CI runner), the request — and every command behind it — waits forever.
        "--password-store=basic",
        `--user-data-dir=${profileDir}`,
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    browserProcess = child;
    const endpoint = await new Promise<string>((resolve, reject) => {
      let text = "";
      const timer = setTimeout(() => reject(new Error(`Chromium did not start: ${text}`)), 20_000);
      child.stderr!.on("data", (chunk: Buffer) => {
        text += String(chunk);
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(text);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]!);
        }
      });
      child.once("exit", (code) => reject(new Error(`Chromium exited (${code}): ${text}`)));
    });
    cdp = await Cdp.connect(endpoint);
    const { targetId } = (await cdp.send("Target.createTarget", { url: "about:blank" })) as {
      targetId: string;
    };
    const { sessionId } = (await cdp.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    })) as {
      sessionId: string;
    };
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );
    link = new ShellLink(new ForwardingPort(cdp, sessionId));
    driver = new BrowserDriver(link);
    actions = new BrowserActions({
      driver,
      tabs: new TabRegistry(),
      timing: { popupClaimMs: 0, settleMs: SETTLE_MS },
    });
  }, 60_000);

  afterAll(async () => {
    link?.dispose();
    cdp?.close();
    // Chromium writes into its profile while it shuts down: remove the profile once it has exited.
    const exited =
      browserProcess === undefined || browserProcess.exitCode !== null
        ? Promise.resolve()
        : new Promise<void>((resolve) => browserProcess!.once("exit", () => resolve()));
    browserProcess?.kill();
    await exited;
    await new Promise<void>((resolve) => server?.close(() => resolve()) ?? resolve());
    if (profileDir !== "") fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5 });
  });

  const load = async () => {
    await actions.navigate(TAB, `${origin}/`);
  };

  it("scans the visible page, folds the long list and drops what is hidden", async () => {
    await load();
    const { content, truncated } = await actions.scan(TAB, {});
    expect(truncated).toBe(false);
    expect(content).toContain("Your Orders");
    expect(content).toContain("Welcome back.");
    expect(content).not.toContain("must never reach the reader");
    expect(content).not.toContain("<script");
    expect(content).not.toContain("style=");
    // Three items stay; the rest is one hint naming the selector that finds them.
    expect(content).toContain("Order #1000");
    expect(content).toContain("Order #1002");
    expect(content).not.toContain(`Order #${1000 + ORDER_COUNT - 1}:`);
    const hint = /\[FAKE ELEMENT\] (\d+) more items hidden, selector: "([^"]+)"/.exec(content);
    expect(hint).not.toBeNull();
    expect(Number(hint![1])).toBe(ORDER_COUNT - 3);
    const selector = hint![2]!;
    expect(selector.startsWith("#orders > ")).toBe(true);
    // The selector really finds the hidden items on the live page.
    const counted = await actions.exec(
      TAB,
      `return document.querySelectorAll(${JSON.stringify(selector)}).length`,
      {
        noMonitor: true,
      },
    );
    expect(counted.value).toBe(ORDER_COUNT);
  }, 60_000);

  it("reads a page without making it load anything: shortened addresses are never requested", async () => {
    await actions.navigate(TAB, `${origin}/images`);
    placeholderRequests.length = 0;
    const { content } = await actions.scan(TAB, {});
    expect(content).toContain('src="__url__"');
    expect(content).toContain('src="__img__"');
    // exec takes the same simplified copy twice, for its diff.
    const changed = await actions.exec(
      TAB,
      "document.getElementById('note').textContent = 'Two pictures, one changed.'\nreturn 1",
    );
    expect(changed.diff?.topChange).toContain("one changed");
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(placeholderRequests).toEqual([]);
  }, 60_000);

  it("keeps the items that match the instruction when it folds the list", async () => {
    await load();
    const { content } = await actions.scan(TAB, { instruction: "Order #1020" });
    expect(content).toContain("Order #1020");
    expect(content).toMatch(new RegExp(`\\[FAKE ELEMENT\\] ${ORDER_COUNT - 1} more items hidden`));
  }, 60_000);

  it("truncates to the budget, and reads as text with fields marked", async () => {
    await load();
    const small = await actions.scan(TAB, { maxChars: 800 });
    expect(small.truncated).toBe(true);
    expect(small.content.length).toBeLessThanOrEqual(1_600);
    expect(small.content.length).toBeGreaterThan(0);

    const text = await actions.scan(TAB, { textOnly: true });
    expect(text.content).toContain("Your Orders");
    expect(text.content).toContain('[INPUT #q name=q type=text "Search orders"]');
    expect(text.content).not.toContain("must never reach the reader");
    expect(text.content).not.toContain("<");
  }, 60_000);

  it("runs scripts GenericAgent's way: last expression, await, DOM results, errors", async () => {
    await load();
    const run = (script: string) => actions.exec(TAB, script, { noMonitor: true });
    expect((await run("return document.title")).value).toBe("Fixture");
    expect((await run("document.querySelectorAll('li.order').length")).value).toBe(ORDER_COUNT);
    expect((await run("await new Promise((r) => setTimeout(r, 10));\ndocument.title")).value).toBe(
      "Fixture",
    );
    expect((await run("document.querySelector('h1')")).value).toBe("<h1>Your Orders</h1>");
    expect((await run("document.title; return 'explicit'")).value).toBe("explicit");
    // An object keeps its keys in the order the script built them.
    const row = (await run("return { total: '$1', date: '2026-09-20', items: ['a'] }")).value;
    expect(Object.keys(row as object)).toEqual(["total", "date", "items"]);
    const failed = await run("null.foo");
    expect(failed.status).toBe("failed");
    expect(failed.error).toMatch(/^TypeError: /);
  }, 60_000);

  it("reports the change a script made, and a toast that came and went", async () => {
    await load();
    const changed = await actions.exec(
      TAB,
      "document.getElementById('result').textContent = 'Changed by the script'; return 1",
    );
    expect(changed.status).toBe("success");
    expect(changed.diff?.changed).toBeGreaterThan(0);
    expect(changed.diff?.topChange).toContain("Changed by the script");

    // The product's own settle, so the monitor's sampling catches the toast in between.
    const monitored = new BrowserActions({
      driver,
      tabs: new TabRegistry(),
      timing: { popupClaimMs: 0 },
    });
    const toast = await monitored.exec(TAB, "document.getElementById('toast').click()");
    expect(toast.transients).toContain("Added to cart successfully");
    // A longer message is reported with its first 80 characters.
    const message =
      "Your order of wireless headphones has shipped and should arrive by Thursday, 2 October, at your door";
    const shipped = await monitored.exec(
      TAB,
      `const t = document.createElement('div');\nt.textContent = ${JSON.stringify(message)};\ndocument.body.appendChild(t);\nsetTimeout(() => t.remove(), ${TOAST_MS});\nreturn 1`,
    );
    expect(shipped.transients).toContain(message.slice(0, 80));

    const quiet = await actions.exec(TAB, "return 1 + 1");
    expect(quiet.value).toBe(2);
    expect(quiet.diff).toEqual({ changed: 0 });
    expect(quiet.suggestion).toBe("No visible change on the page.");
  }, 60_000);

  it("types into a field and clicks with a trusted event", async () => {
    await load();
    const typed = await actions.type(TAB, { text: "headphones", selector: "#q" });
    expect(typed.status).toBe("success");
    const clicked = await actions.click(TAB, { selector: "#go" });
    expect(clicked.status).toBe("success");
    expect(clicked.clicked).toMatchObject({ tag: "button", text: "Search" });
    expect(clicked.diff?.topChange).toContain("Searched: headphones");
    const trusted = await actions.exec(
      TAB,
      "return document.getElementById('go').dataset.trusted",
      {
        noMonitor: true,
      },
    );
    expect(trusted.value).toBe("true");

    const submitted = await actions.type(TAB, { text: "abc", selector: "#q2", submit: true });
    expect(submitted.status).toBe("success");
    const read = await actions.exec(
      TAB,
      "return document.getElementById('submitted').textContent",
      {
        noMonitor: true,
      },
    );
    expect(read.value).toBe("Submitted: abc");
  }, 60_000);

  it("answers the page's dialogs: an alert accepted, a confirm dismissed unless told", async () => {
    await actions.navigate(TAB, `${origin}/dialogs`);
    const answer = async () =>
      (
        await actions.exec(TAB, "return document.getElementById('answer').textContent", {
          noMonitor: true,
        })
      ).value;
    const saved = await actions.click(TAB, { selector: "#save" });
    expect(saved.dialogs).toEqual([{ type: "alert", message: "Saved", accepted: true }]);
    expect(await answer()).toBe("after the alert");
    const kept = await actions.click(TAB, { selector: "#delete" });
    expect(kept.dialogs).toEqual([
      { type: "confirm", message: "Delete this item?", accepted: false },
    ]);
    expect(await answer()).toBe("false");
    const deleted = await actions.exec(TAB, "document.getElementById('delete').click()\nreturn 1", {
      acceptDialogs: true,
    });
    expect(deleted.dialogs).toEqual([
      { type: "confirm", message: "Delete this item?", accepted: true },
    ]);
    expect(await answer()).toBe("true");
  }, 60_000);

  it("reports a navigation the script caused as a reload", async () => {
    await load();
    const result = await actions.exec(TAB, `location.href = '${origin}/other'`);
    expect(result.reloaded).toBe(true);
    const title = await actions.exec(TAB, "return document.title", { noMonitor: true });
    expect(title.value).toBe("Other");
  }, 60_000);

  it("works on a page that enforces Trusted Types and forbids eval", async () => {
    await actions.navigate(TAB, `${origin}/strict`);
    const scan = await actions.scan(TAB, {});
    expect(scan.content).toContain("Strict page");
    expect(scan.content).toMatch(/\[FAKE ELEMENT\] 27 more items hidden, selector: "#items > /);
    const small = await actions.scan(TAB, { maxChars: 700 });
    expect(small.truncated).toBe(true);
    expect(small.content.length).toBeLessThanOrEqual(1_400);
    const run = (script: string) => actions.exec(TAB, script, { noMonitor: true });
    expect((await run("document.title")).value).toBe("Strict");
    expect((await run("await Promise.resolve(1);\ndocument.title")).value).toBe("Strict");
    const changed = await actions.exec(
      TAB,
      "document.getElementById('out').textContent = 'Changed on the strict page'; return 1",
    );
    expect(changed.diff?.topChange).toContain("Changed on the strict page");
  }, 60_000);

  it("leaves no trace the page can see: no globals, no attributes, no console serialization", async () => {
    await actions.navigate(TAB, `${origin}/footprint`);
    // Read without a user gesture, so the reading itself activates nothing.
    const seen = async () => {
      const outcome = await driver.evaluateMain(
        TAB,
        `const f = window.__footprint;
const before = new Set(f.baseline);
return JSON.stringify({
  added: Object.getOwnPropertyNames(window).filter((n) => !before.has(n) && n !== '__footprint'),
  trapped: f.trapped.length,
  written: f.written,
  activated: navigator.userActivation.hasBeenActive,
  out: document.getElementById('out').textContent,
});`,
        { userGesture: false },
      );
      expect("value" in outcome).toBe(true);
      return JSON.parse((outcome as { value: string }).value) as {
        added: string[];
        trapped: number;
        written: string[];
        activated: boolean;
        out: string;
      };
    };

    // Reading the page: twice over (the second scan runs in the world the first one made).
    const scan = await actions.scan(TAB, {});
    expect(scan.content).toMatch(/\[FAKE ELEMENT\] 9 more items hidden, selector: "([^"]+)"/);
    const selector = /selector: "([^"]+)"/.exec(scan.content)![1]!;
    await actions.scan(TAB, { textOnly: true });
    expect(await seen()).toEqual({ added: [], trapped: 0, written: [], activated: false, out: "" });

    // Acting on it: trusted typing and a click, each measured by the monitor.
    expect((await actions.type(TAB, { text: "quietly", selector: "#field" })).status).toBe(
      "success",
    );
    const pressed = await actions.click(TAB, { selector: "#press" });
    expect(pressed.diff?.topChange).toContain("Pressed with quietly");
    // The agent's own script: its declarations stay inside it, and the list's selector, named
    // without touching the page, finds every row.
    const exec = await actions.exec(
      TAB,
      `var leaked = 1;\nfunction leakedFn() {}\ndocument.querySelectorAll(${JSON.stringify(selector)}).length`,
    );
    expect(exec.value).toBe(12);
    const after = await seen();
    expect(after).toMatchObject({
      added: [],
      trapped: 0,
      written: [],
      out: "Pressed with quietly",
    });

    // The trap is live: an enabled Runtime domain springs it.
    await driver.cdp(TAB, "Runtime.enable");
    await new Promise((resolve) => setTimeout(resolve, 200));
    await driver.cdp(TAB, "Runtime.disable");
    expect((await seen()).trapped).toBeGreaterThan(0);
  }, 60_000);

  it("takes screenshots", async () => {
    await load();
    const view = await actions.screenshot(TAB, {});
    expect(view.mime).toBe("image/png");
    expect(Buffer.from(view.data, "base64").subarray(1, 4).toString()).toBe("PNG");
    const full = await actions.screenshot(TAB, { fullPage: true });
    expect(Buffer.from(full.data, "base64").length).toBeGreaterThan(
      Buffer.from(view.data, "base64").length,
    );
  }, 60_000);
});
