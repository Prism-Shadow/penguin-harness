/**
 * The page scripts: the half of the built-in browser that runs inside the page.
 *
 * - Every script parses as the driver wraps it, always; exec's rules that need no page run in
 *   Node: the outcome as JSON text, the explicit return or else the last expression, a last
 *   line that returns after a statement, a return inside a callback, a string or a comment.
 * - Given a Chromium (a Playwright download, or PENGUIN_TEST_CHROMIUM; without one they skip,
 *   unless PENGUIN_MUST_RUN names browser-automation) they run for real, over
 *   its DevTools socket through the same link, driver and actions the routes use, a small fake
 *   shell forwarding `cdp` to the page: a scan keeps the visible page, folds the long list to a
 *   `[FAKE ELEMENT]` hint (keeping the items that match the instruction), drops what is hidden,
 *   truncates to the budget and never makes the page load a shortened address; scripts run
 *   GenericAgent's way; a script's change and a toast that came and went are reported; typing
 *   and a trusted click land; dialogs are answered; a navigation is a reload; a page that
 *   enforces Trusted Types and forbids eval still works; screenshots are taken; and none of it
 *   leaves a trace the page could see — no global of ours, no attribute written, no console
 *   serialization, no user activation from a read.
 * - Element refs: a scan marks interactive elements `[@N]`; a ref stays with its element across
 *   re-renders, goes stale when the element leaves the page (and its number is never reused, not
 *   even by the next document), reaches into open shadow roots and same-origin frames, and drives
 *   click, type and wait. The default scan reads the viewport and counts what lies beyond it; a
 *   scan can be narrowed to one element; a closed menu stays as one `hidden` line.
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
  fieldValueScript,
  focusTargetScript,
  hitCheckScript,
  locateScript,
  pointScript,
  scrollIntoViewScript,
} from "../../src/server/page-scripts/actionability.js";
import { DISPATCH_INPUT_EVENTS_SCRIPT } from "../../src/server/page-scripts/input.js";
import {
  MONITOR_BEGIN_SCRIPT,
  MONITOR_END_SCRIPT,
  MONITOR_STOP_SCRIPT,
} from "../../src/server/page-scripts/monitor.js";
import { scanScript } from "../../src/server/page-scripts/simplify.js";
import { quietScript, waitScript } from "../../src/server/page-scripts/wait.js";
import { seededRng } from "../../src/server/pointer-path.js";
import { resolveTargetScript } from "../../src/server/target.js";
import { ShellLink } from "../../src/server/shell-link.js";
import type { BrowserShellPort } from "../../src/server/shell-link.js";
import { TabRegistry } from "../../src/server/tabs.js";
import { mustRun } from "../../../../scripts/must-run.mjs";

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
      scanScript({ textOnly: false, maxChars: 12_000, full: true, refFloor: 40 }),
      scanScript({ textOnly: false, maxChars: 12_000, within: { ref: "12" } }),
      MONITOR_BEGIN_SCRIPT,
      MONITOR_END_SCRIPT,
      MONITOR_STOP_SCRIPT,
      locateScript(
        { selector: "a[href*='x']", index: 2 },
        { u: 0.3, v: 0.7, timeoutMs: 3000, idleMs: 500 },
      ),
      locateScript({ ref: "12" }, { u: 0.5, v: 0.5, timeoutMs: 0, idleMs: 0 }),
      hitCheckScript({ selector: "#q" }, { x: 10, y: 20 }),
      pointScript({ x: 10.5, y: 20 }),
      scrollIntoViewScript({ selector: "#q" }),
      focusTargetScript({ selector: "#q" }, { timeoutMs: 3000, idleMs: 500 }),
      fieldValueScript({ selector: "#q" }),
      fieldValueScript(undefined),
      resolveTargetScript({ x: 1, y: 2 }),
      quietScript({ quietMs: 250, capMs: 3000 }),
      waitScript({ kind: "visible", target: { selector: "#q" } }, 1000),
      waitScript({ kind: "text", text: 'say "hi"\n' }, 1000),
      waitScript({ kind: "gone", target: { selector: "#q", index: 1 } }, 1000),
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

/** How long the fixture's toast stays: longer than the wait for the page to go quiet. */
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

/**
 * Clicks that can go wrong: a banner over a button, a sticky header over the top of one, a button
 * that jumps when the pointer starts moving, a button far down an inner scrolling list. Each button
 * records the trusted clicks it took in `data-clicks`.
 */
const ACTIONABLE = `<!doctype html><html><head><title>Actionable</title><style>
body { margin: 0; font: 16px sans-serif; }
header { position: fixed; top: 0; left: 0; right: 0; height: 60px; background: #eee; z-index: 5; }
.cookie-banner { position: fixed; left: 0; right: 0; bottom: 0; height: 120px; background: #333; color: #fff; z-index: 9; }
button { width: 160px; height: 60px; }
#under-header { position: absolute; top: 40px; left: 400px; }
#covered { position: absolute; bottom: 30px; left: 40px; }
#jumper { position: absolute; top: 200px; left: 40px; }
#list { position: absolute; top: 300px; left: 600px; width: 300px; height: 200px; overflow-y: auto; border: 1px solid #999; }
#list div { height: 40px; }
#off { display: none; }
</style></head><body>
<header>Site header</header>
<button id="under-header">Half under the header</button>
<button id="covered">Covered</button>
<div class="cookie-banner">We use cookies to improve your experience</div>
<button id="jumper">Jumper</button>
<div id="list">${Array.from({ length: 40 }, (_, i) => `<div>Row ${i}</div>`).join("")}<button id="deep">Deep in the list</button></div>
<button id="off">Hidden</button>
<button id="disabled" disabled style="position:absolute;top:560px;left:40px">Disabled</button>
<script>
  for (const b of document.querySelectorAll('button')) {
    b.dataset.clicks = '0';
    b.addEventListener('click', (e) => { if (e.isTrusted) b.dataset.clicks = String(Number(b.dataset.clicks) + 1); });
  }
  const list = document.getElementById('list');
  list.dataset.wheels = '0';
  list.addEventListener('wheel', (e) => { if (e.isTrusted) list.dataset.wheels = String(Number(list.dataset.wheels) + 1); });
  let jumped = false;
  document.addEventListener('mousemove', () => {
    if (jumped) return;
    jumped = true;
    document.getElementById('jumper').style.left = '240px';
  });
</script>
</body></html>`;

/** Targets inside an open shadow root and a same-origin frame, and fields typing reads back. */
const DEEP = `<!doctype html><html><head><title>Deep</title></head><body>
<div id="host"></div>
<iframe id="frame" style="width:400px;height:200px;border:0" srcdoc="<button id='frame-btn' style='width:120px;height:40px'>In the frame</button><script>document.getElementById('frame-btn').addEventListener('click', (e) => { document.body.dataset.clicked = String(e.isTrusted); });</script>"></iframe>
<input id="phone" placeholder="Phone">
<input id="locked" readonly value="fixed">
<input id="secret" type="password">
<input id="keys">
<div id="editor" contenteditable="true" style="width:300px;min-height:40px;border:1px solid #999">Old note</div>
<script>
  const root = document.getElementById('host').attachShadow({ mode: 'open' });
  root.innerHTML = '<button id="shadow-btn" style="width:120px;height:40px">In the shadow</button><input id="shadow-input">';
  root.getElementById('shadow-btn').addEventListener('click', (e) => { document.body.dataset.shadow = String(e.isTrusted); });
  const phone = document.getElementById('phone');
  phone.addEventListener('input', () => {
    const d = phone.value.replace(/\\D/g, '').slice(0, 10);
    phone.value = d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : d;
  });
  window.keyLog = [];
  const keys = document.getElementById('keys');
  for (const type of ['keydown', 'keypress', 'input', 'keyup']) {
    keys.addEventListener(type, (e) => window.keyLog.push([type, e.isTrusted, e.key || null, e.code || null, e.shiftKey || false].join(':')));
  }
</script>
</body></html>`;

/** A button far down a long page: farther than anyone wheels. */
const LONG = `<!doctype html><html><head><title>Long</title></head><body>
<div style="height:30000px">Top of a long page</div>
<button id="bottom" style="width:160px;height:40px">At the bottom</button>
<script>
  const b = document.getElementById('bottom');
  b.dataset.clicks = '0';
  b.addEventListener('click', (e) => { if (e.isTrusted) b.dataset.clicks = String(Number(b.dataset.clicks) + 1); });
</script>
</body></html>`;

/** Content that comes and goes on timers, for the wait command. */
const LATE = `<!doctype html><html><head><title>Late</title></head><body>
<div id="spinner">Loading…</div>
<script>
  setTimeout(() => {
    const d = document.createElement('div');
    d.id = 'late';
    d.textContent = 'Results are in';
    document.body.appendChild(d);
    document.getElementById('spinner').remove();
  }, 400);
</script>
</body></html>`;

/**
 * A page for element refs: a nav with a closed menu its button opens, two buttons that count
 * clicks, a field, and more far below the viewport.
 */
const REFS = `<!doctype html><html><head><title>Refs</title><style>
body { margin: 0; font: 16px sans-serif; }
#menu { display: none; }
#menu.open { display: block; }
.spacer { height: 2000px; }
</style></head><body>
<nav id="top"><a href="/a">Alpha</a> <a href="/b">Beta</a> <button id="opener" aria-haspopup="menu">Account</button>
<ul id="menu" role="menu"><li><a role="menuitem" href="/profile">Profile</a></li><li><a role="menuitem" href="/settings">Settings</a></li><li><button role="menuitem">Sign out</button></li></ul></nav>
<main>
<div id="list"><button class="item" id="b1">One</button> <button class="item" id="b2">Two</button></div>
<div id="count">0</div>
<input id="name" placeholder="Name">
<div class="spacer"></div>
<div id="bottom"><button id="far">Far below</button> <a href="/c">Gamma</a></div>
</main>
<script>
  document.getElementById('opener').addEventListener('click', () => document.getElementById('menu').classList.add('open'));
  document.getElementById('list').addEventListener('click', (e) => {
    if (!e.isTrusted || !e.target.classList.contains('item')) return;
    const count = document.getElementById('count');
    count.textContent = String(Number(count.textContent) + 1) + ' ' + e.target.textContent;
  });
</script>
</body></html>`;

const canRun = mustRun(
  "browser-automation",
  CHROMIUM === null ? "no Playwright Chromium, nor PENGUIN_TEST_CHROMIUM" : null,
);
describe.runIf(canRun)("page scripts in a real Chromium", () => {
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
      if (req.url === "/actionable") return res.end(ACTIONABLE);
      if (req.url === "/deep") return res.end(DEEP);
      if (req.url === "/late") return res.end(LATE);
      if (req.url === "/long") return res.end(LONG);
      if (req.url === "/refs") return res.end(REFS);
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
        // A fresh profile otherwise asks the desktop keyring for its cookie key, and where the
        // keyring does not answer (a headless Linux box), every network request waits on it.
        "--password-store=basic",
        "--window-size=1280,800",
        "--remote-debugging-port=0",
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
      timing: { popupClaimMs: 0, inputPace: 0 },
      rng: seededRng(7),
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

  it("scans the whole page, folds the long list and drops what is hidden", async () => {
    await load();
    const { content, truncated } = await actions.scan(TAB, { full: true });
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
    const { content } = await actions.scan(TAB, { full: true, instruction: "Order #1020" });
    expect(content).toContain("Order #1020");
    expect(content).toMatch(new RegExp(`\\[FAKE ELEMENT\\] ${ORDER_COUNT - 1} more items hidden`));
  }, 60_000);

  it("truncates to the budget, and reads as text with fields marked", async () => {
    await load();
    const small = await actions.scan(TAB, { full: true, maxChars: 800 });
    expect(small.truncated).toBe(true);
    expect(small.content.length).toBeLessThanOrEqual(1_600);
    expect(small.content.length).toBeGreaterThan(0);

    const text = await actions.scan(TAB, { textOnly: true, full: true });
    expect(text.content).toContain("Your Orders");
    expect(text.content).toMatch(/\[@\d+\] \[INPUT #q name=q type=text "Search orders"\]/);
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

    const toast = await actions.exec(TAB, "document.getElementById('toast').click()");
    expect(toast.transients).toContain("Added to cart successfully");
    // A longer message is reported with its first 80 characters.
    const message =
      "Your order of wireless headphones has shipped and should arrive by Thursday, 2 October, at your door";
    const shipped = await actions.exec(
      TAB,
      `const t = document.createElement('div');\nt.id = 'shipped';\nt.textContent = ${JSON.stringify(message)};\ndocument.body.appendChild(t);\nsetTimeout(() => t.remove(), ${TOAST_MS});\nreturn 1`,
    );
    expect(shipped.transients).toContain(message.slice(0, 80));
    // The action is measured once the page is quiet, before the toast goes; let it go first.
    expect(
      (await actions.wait(TAB, { kind: "gone", target: { selector: "#shipped" } }, 5_000)).status,
    ).toBe("success");

    const quiet = await actions.exec(TAB, "return 1 + 1");
    expect(quiet.value).toBe(2);
    expect(quiet.diff).toEqual({ changed: 0 });
    expect(quiet.suggestion).toMatch(/^No visible change on the page\./);
  }, 60_000);

  it("types into a field and clicks with a trusted event", async () => {
    await load();
    const typed = await actions.type(TAB, { text: "headphones", target: { selector: "#q" } });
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

    const submitted = await actions.type(TAB, {
      text: "abc",
      target: { selector: "#q2" },
      submit: true,
    });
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
    const scan = await actions.scan(TAB, { full: true });
    expect(scan.content).toContain("Strict page");
    expect(scan.content).toMatch(/\[FAKE ELEMENT\] 27 more items hidden, selector: "#items > /);
    const viewport = await actions.scan(TAB, {});
    expect(viewport.content).toMatch(/<a href="\/i\/0">\[@\d+\]more<\/a>/);
    expect(viewport.offscreen!.below).toBeGreaterThan(0);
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
    const scan = await actions.scan(TAB, { full: true });
    expect(scan.content).toMatch(/\[FAKE ELEMENT\] 9 more items hidden, selector: "([^"]+)"/);
    const selector = /selector: "([^"]+)"/.exec(scan.content)![1]!;
    await actions.scan(TAB, { textOnly: true });
    expect(await seen()).toEqual({ added: [], trapped: 0, written: [], activated: false, out: "" });

    // Acting on it: trusted typing and a click, each measured by the monitor.
    expect(
      (await actions.type(TAB, { text: "quietly", target: { selector: "#field" } })).status,
    ).toBe("success");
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

  const read = async (script: string) =>
    (await actions.exec(TAB, script, { noMonitor: true })).value;
  const clicksOf = (id: string) => read(`return document.getElementById('${id}').dataset.clicks`);
  const failure = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (err) {
      return err as { code: string; message: string };
    }
    throw new Error("expected the action to fail");
  };

  it("refuses to click an element under a banner, names the banner, and presses nothing", async () => {
    await actions.navigate(TAB, `${origin}/actionable`);
    const err = await failure(actions.click(TAB, { selector: "#covered" }));
    expect(err.code).toBe("target_covered");
    expect(err.message).toContain('div.cookie-banner "We use cookies');
    expect(await clicksOf("covered")).toBe("0");
  }, 60_000);

  it("clicks a button half under a sticky header where the header does not cover it", async () => {
    await actions.navigate(TAB, `${origin}/actionable`);
    for (let i = 0; i < 4; i++) {
      const result = await actions.click(TAB, { selector: "#under-header" });
      expect(result.clicked).toMatchObject({ tag: "button" });
      expect(result.clicked!.y).toBeGreaterThanOrEqual(60);
    }
    expect(await clicksOf("under-header")).toBe("4");
  }, 60_000);

  it("follows a button that moved as the pointer set off, and clicks it once", async () => {
    await actions.navigate(TAB, `${origin}/actionable`);
    const result = await actions.click(TAB, { selector: "#jumper" });
    expect(result.status).toBe("success");
    // The button jumped from x 40–200 to 240–400 at the pointer's first move.
    expect(result.clicked!.x).toBeGreaterThanOrEqual(240);
    expect(await clicksOf("jumper")).toBe("1");
  }, 60_000);

  it("scrolls an inner list with the wheel to reach a button, then clicks it", async () => {
    await actions.navigate(TAB, `${origin}/actionable`);
    const result = await actions.click(TAB, { selector: "#deep" });
    expect(result.status).toBe("success");
    expect(await clicksOf("deep")).toBe("1");
    expect(await read("return document.getElementById('list').scrollTop")).toBeGreaterThan(1000);
    expect(
      Number(await read("return document.getElementById('list').dataset.wheels")),
    ).toBeGreaterThan(0);
  }, 60_000);

  it("has the browser scroll to an element too far down to wheel to, then clicks it", async () => {
    await actions.navigate(TAB, `${origin}/long`);
    const result = await actions.click(TAB, { selector: "#bottom" });
    expect(result.clicked).toMatchObject({ tag: "button", text: "At the bottom" });
    expect(await clicksOf("bottom")).toBe("1");
  }, 60_000);

  it("fails fast on a missing element of a settled page, and says why for hidden and disabled ones", async () => {
    await actions.navigate(TAB, `${origin}/actionable`);
    const started = Date.now();
    const missing = await failure(actions.click(TAB, { selector: "#nope" }));
    expect(missing.code).toBe("target_missing");
    expect(Date.now() - started).toBeLessThan(2_000);
    expect((await failure(actions.click(TAB, { selector: "#off" }))).code).toBe("target_hidden");
    expect((await failure(actions.click(TAB, { selector: "#disabled" }))).code).toBe(
      "target_disabled",
    );
  }, 60_000);

  it("reaches elements inside an open shadow root and a same-origin frame", async () => {
    await actions.navigate(TAB, `${origin}/deep`);
    const shadow = await actions.click(TAB, { selector: "#shadow-btn" });
    expect(shadow.clicked).toMatchObject({ tag: "button", text: "In the shadow" });
    expect(await read("return document.body.dataset.shadow")).toBe("true");
    const framed = await actions.click(TAB, { selector: "#frame-btn" });
    expect(framed.clicked).toMatchObject({ tag: "button", text: "In the frame" });
    expect(
      await read("return document.getElementById('frame').contentDocument.body.dataset.clicked"),
    ).toBe("true");
    const typed = await actions.type(TAB, {
      text: "inside",
      target: { selector: "#shadow-input" },
    });
    expect(typed.typed).toEqual({ match: "exact", value: "inside" });
  }, 60_000);

  it("types short text key by key with trusted keyboard events", async () => {
    await actions.navigate(TAB, `${origin}/deep`);
    const typed = await actions.type(TAB, { text: "aB!", target: { selector: "#keys" } });
    expect(typed.typed).toEqual({ match: "exact", value: "aB!" });
    const log = (await read("return window.keyLog")) as string[];
    // Shift's own keydown and keyup are in the log too; every event is trusted.
    expect(log.filter((e) => /^(keydown|input):/.test(e) && !e.includes("Shift"))).toEqual([
      "keydown:true:a:KeyA:false",
      "input:true:::false",
      "keydown:true:B:KeyB:true",
      "input:true:::false",
      "keydown:true:!:Digit1:true",
      "input:true:::false",
    ]);
    expect(log.every((e) => e.split(":")[1] === "true")).toBe(true);
  }, 60_000);

  it("reads the field back: reformatted, refused, an editable element's text, and a password never echoed", async () => {
    await actions.navigate(TAB, `${origin}/deep`);
    const phone = await actions.type(TAB, { text: "5550102030", target: { selector: "#phone" } });
    expect(phone.typed).toEqual({ match: "changed", value: "(555) 010-2030" });
    const locked = await actions.type(TAB, { text: "other", target: { selector: "#locked" } });
    expect(locked.status).toBe("failed");
    expect(locked.typed?.match).toBe("unchanged");
    const secret = await actions.type(TAB, { text: "hunter2", target: { selector: "#secret" } });
    expect(secret.typed).toEqual({ match: "exact" });
    const note = await actions.type(TAB, { text: "New note", target: { selector: "#editor" } });
    expect(note.typed).toEqual({ match: "exact", value: "New note" });
  }, 60_000);

  it("waits for an element to appear, a text to show and an element to go, and times out in band", async () => {
    await actions.navigate(TAB, `${origin}/late`);
    const late = await actions.wait(TAB, { kind: "visible", target: { selector: "#late" } }, 5_000);
    expect(late).toMatchObject({
      status: "success",
      matched: { tag: "div", text: "Results are in" },
    });
    expect(late.waitedMs).toBeLessThan(3_000);
    await actions.navigate(TAB, `${origin}/late`);
    expect(
      (await actions.wait(TAB, { kind: "gone", target: { selector: "#spinner" } }, 5_000)).status,
    ).toBe("success");
    expect((await actions.wait(TAB, { kind: "text", text: "Results are in" }, 5_000)).status).toBe(
      "success",
    );
    const never = await actions.wait(TAB, { kind: "visible", target: { selector: "#never" } }, 300);
    expect(never).toMatchObject({ status: "failed", error: "#never did not appear within 0.3s." });
  }, 60_000);
  /** The ref the scan wrote just before `after` (an element's own text, or its markup). */
  const refBefore = (content: string, after: string): string => {
    const escaped = after.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`\\[@(\\d+)\\](?:<[^>]*>)*${escaped}`).exec(content);
    if (match === null) throw new Error(`no ref before ${after} in:\n${content}`);
    return match[1]!;
  };
  const refsIn = (content: string) => [...content.matchAll(/\[@(\d+)\]/g)].map((m) => Number(m[1]));

  it("marks interactive elements with refs that stay with their element across re-renders", async () => {
    await actions.navigate(TAB, `${origin}/refs`);
    const first = (await actions.scan(TAB, {})).content;
    const one = refBefore(first, "One");
    const two = refBefore(first, "Two");
    const name = refBefore(first, '<input id="name"');
    expect(new Set([one, two, name]).size).toBe(3);

    // The page re-renders around the buttons: a new one ahead of them, and the two swapped.
    await read(`const list = document.getElementById('list');
const fresh = document.createElement('button');
fresh.className = 'item';
fresh.textContent = 'Zero';
list.prepend(fresh);
list.insertBefore(document.getElementById('b2'), document.getElementById('b1'));
return true`);
    const second = (await actions.scan(TAB, {})).content;
    expect(refBefore(second, "One")).toBe(one);
    expect(refBefore(second, "Two")).toBe(two);
    expect(Number(refBefore(second, "Zero"))).toBeGreaterThan(Math.max(...refsIn(first)));

    const clicked = await actions.click(TAB, { ref: two });
    expect(clicked.clicked).toMatchObject({ tag: "button", text: "Two" });
    expect(await read("return document.getElementById('count').textContent")).toBe("1 Two");
    const typed = await actions.type(TAB, { text: "Ada", target: { ref: name } });
    expect(typed.typed).toEqual({ match: "exact", value: "Ada" });
    expect(await actions.wait(TAB, { kind: "visible", target: { ref: one } }, 1_000)).toMatchObject(
      {
        status: "success",
        matched: { tag: "button", text: "One" },
      },
    );
  }, 60_000);

  it("fails a ref whose element left the page as stale, and never gives its number to another", async () => {
    await actions.navigate(TAB, `${origin}/refs`);
    const before = (await actions.scan(TAB, {})).content;
    const one = refBefore(before, "One");
    const two = refBefore(before, "Two");
    // Replaced by a copy of itself: the same markup, another node.
    await read(
      "const b = document.getElementById('b1'); b.replaceWith(b.cloneNode(true)); return true",
    );
    const stale = await failure(actions.click(TAB, { ref: one }));
    expect(stale.code).toBe("ref_stale");
    expect(stale.message).toContain("Scan again");
    expect((await actions.wait(TAB, { kind: "gone", target: { ref: one } }, 1_000)).status).toBe(
      "success",
    );
    const after = (await actions.scan(TAB, {})).content;
    expect(refBefore(after, "One")).not.toBe(one);
    expect(refBefore(after, "Two")).toBe(two);

    // A new document: the old page's refs are stale, and the new page's continue above them.
    await actions.navigate(TAB, `${origin}/refs`);
    expect((await failure(actions.click(TAB, { ref: two }))).code).toBe("ref_stale");
    const fresh = refsIn((await actions.scan(TAB, {})).content);
    expect(Math.min(...fresh)).toBeGreaterThan(Math.max(...refsIn(after)));
  }, 60_000);

  it("keeps a closed menu as one hidden line, and reads its items once it opens", async () => {
    await actions.navigate(TAB, `${origin}/refs`);
    const closed = (await actions.scan(TAB, {})).content;
    const menu =
      /<ul id="menu" role="menu" hidden="">\[@(\d+)\]Profile \| Settings \| Sign out<\/ul>/.exec(
        closed,
      );
    expect(menu).not.toBeNull();
    expect(closed).toContain('aria-haspopup="menu"');
    await actions.click(TAB, { ref: refBefore(closed, "Account") });
    expect(
      (await actions.wait(TAB, { kind: "visible", target: { ref: menu![1]! } }, 2_000)).status,
    ).toBe("success");
    const open = (await actions.scan(TAB, {})).content;
    expect(open).not.toContain("hidden=");
    expect(refBefore(open, "Settings")).toMatch(/^\d+$/);
    expect(refBefore(open, "Profile")).toMatch(/^\d+$/);
  }, 60_000);

  it("reads the viewport by default, counts the interactive elements beyond it, and all of it with full", async () => {
    await actions.navigate(TAB, `${origin}/refs`);
    const top = await actions.scan(TAB, {});
    expect(top.content).toContain("One");
    expect(top.content).not.toContain("Far below");
    expect(top.offscreen).toEqual({ above: 0, below: 2 });

    await read("window.scrollTo(0, document.body.scrollHeight); return window.scrollY");
    const bottom = await actions.scan(TAB, {});
    expect(bottom.content).toContain("Far below");
    expect(bottom.content).not.toContain("Alpha");
    // Alpha, Beta, Account, One, Two and the field.
    expect(bottom.offscreen).toEqual({ above: 6, below: 0 });

    const text = await actions.scan(TAB, { textOnly: true });
    expect(text.content).toMatch(/\[@\d+\]Far below/);
    expect(text.content).not.toContain("Alpha");

    const whole = await actions.scan(TAB, { full: true });
    expect(whole.content).toContain("Alpha");
    expect(whole.content).toContain("Far below");
    expect(whole.offscreen).toBeUndefined();
  }, 60_000);

  it("narrows a scan to one element, named by a selector or by its ref", async () => {
    await actions.navigate(TAB, `${origin}/refs`);
    const list = (await actions.scan(TAB, { within: { selector: "#list" } })).content;
    expect(list).toContain("One");
    expect(list).not.toContain("Alpha");
    const nav = refBefore((await actions.scan(TAB, {})).content, '<a href="/a">');
    const scoped = (await actions.scan(TAB, { within: { ref: nav } })).content;
    expect(scoped).toContain("Alpha");
    expect(scoped).toContain("Account");
    expect(scoped).not.toContain("One");
    expect((await failure(actions.scan(TAB, { within: { selector: "#nope" } }))).code).toBe(
      "target_missing",
    );
  }, 60_000);

  it("gives refs to elements in an open shadow root and a same-origin frame, and clicks them", async () => {
    await actions.navigate(TAB, `${origin}/deep`);
    const content = (await actions.scan(TAB, {})).content;
    const shadow = refBefore(content, "In the shadow");
    const framed = refBefore(content, "In the frame");
    expect((await actions.click(TAB, { ref: shadow })).clicked).toMatchObject({
      text: "In the shadow",
    });
    expect(await read("return document.body.dataset.shadow")).toBe("true");
    expect((await actions.click(TAB, { ref: framed })).clicked).toMatchObject({
      text: "In the frame",
    });
    expect(
      await read("return document.getElementById('frame').contentDocument.body.dataset.clicked"),
    ).toBe("true");
  }, 60_000);
});
