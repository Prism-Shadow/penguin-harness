// End-to-end against a stub: the built extension (dist/) in a real Chromium, driven over its
// WebSocket link by a stub server (stub-server.mjs), against a local fixture site. Run through
// `run.sh --stub`, which builds and wraps this in xvfb-run; set E2E_SCREENSHOT=<file.png> to keep
// a picture of the window. It needs no server build and pins the link's frames one by one; the
// real chain (CLI, server, extension, Chrome) is run.mjs.
//
// Covers: pairing through the options page (token in the subprotocol, never in a URL); the
// pages and the toolbar title in Chrome's language (Chinese here) until the user picks another,
// which turns both over at once, and the manifest's messages from _locales; the pages following
// the device's dark setting until the user picks a theme; the theme switch's focus ring, for the
// keyboard alone; the hello handshake and pings; open-tab into the "Penguin" group; a scan-like
// Runtime.evaluate;
// a trusted click and typing through Input.*; a relayed CDP event; a screenshot; a page the tab
// opens joining the group; refusals (a cookie method, a tab the server does not drive); all of it
// with no site access, which installing does not grant; a cookie import, whose first Allow on the
// consent page brings Chrome's own prompt for the access (accepted with xdotool: Deny has the
// focus, so Tab, then Return) and whose second finds it granted; set-window-size moving
// the tab into a window of its own, still grouped and driven, and sizing its page; close-tab;
// and a revoke closing the socket for good.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startFixtureSite } from "./fixture-site.mjs";
import { startStubServer } from "./stub-server.mjs";
import { screenshotX } from "./xshot.mjs";

const EXTENSION_ID = "dodgfhpcbmkjfcbgnoidablfgjjhhmgp";
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, "..", "dist");
// What the loaded extension reports as its version: the built manifest, stamped from package.json.
const extensionVersion = JSON.parse(readFileSync(path.join(dist, "manifest.json"), "utf8")).version;

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function eventually(fn, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      // not yet
    }
    if (Date.now() > deadline) return undefined;
    await sleep(200);
  }
}

const fixture = await startFixtureSite();
const stub = await startStubServer({ pingMs: 2_000 });
const userDataDir = mkdtempSync(path.join(tmpdir(), "penguin-ext-e2e-"));
// A Chinese Chrome: the extension's pages open in Chinese, as its listing does. Chrome on Linux
// takes its language from LANGUAGE as well as --lang; on macOS it keeps the system's, and the
// language checks below follow that one.
const headless = process.env.E2E_HEADLESS === "1";
const context = await chromium.launchPersistentContext(userDataDir, {
  headless,
  ...(headless ? { channel: "chromium" } : {}),
  viewport: null,
  env: { ...process.env, LANGUAGE: "zh_CN" },
  args: [
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
    "--silent-debugger-extension-api",
    "--window-position=0,0",
    "--window-size=1280,860",
    "--no-first-run",
    "--lang=zh-CN",
  ],
});
const HAN = /\p{Script=Han}/u;

const cdp = (tabId, method, params = {}, events) =>
  stub.request({ op: "cdp", tabId, method, params, ...(events ? { events } : {}) });

async function evaluate(tabId, expression) {
  const answer = await cdp(tabId, "Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  return answer?.result?.value;
}

async function waitForLoad(tabId) {
  return eventually(async () => (await evaluate(tabId, "document.readyState")) === "complete");
}

async function click(tabId, selector) {
  const point = await evaluate(
    tabId,
    `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
  );
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await cdp(tabId, "Input.dispatchMouseEvent", {
      type,
      x: point.x,
      y: point.y,
      ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }),
    });
  }
}

try {
  let [worker] = context.serviceWorkers();
  worker ??= await context.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).host;
  check("the pinned manifest key gives the stable id", extensionId === EXTENSION_ID, extensionId);
  const access = () =>
    worker.evaluate(async () => ({
      ...(await chrome.permissions.getAll()),
      cookiesApi: typeof chrome.cookies !== "undefined",
    }));
  const installed = await access();
  check(
    "installing grants no site access and no cookie access",
    installed.origins.length === 0 &&
      !installed.permissions.includes("cookies") &&
      !installed.cookiesApi,
    JSON.stringify(installed),
  );

  // --- pairing through the options page ---------------------------------------------------------
  const optionsUrl = `chrome-extension://${extensionId}/pages/pair.html`;
  const opened = await eventually(() => context.pages().find((p) => p.url() === optionsUrl), 5_000);
  check("the options page opens on install", opened !== undefined);
  const options = opened ?? (await context.newPage());
  if (opened === undefined) await options.goto(optionsUrl);
  await options.fill("#server-url", stub.origin);
  await options.fill("#code", stub.mintCode());
  await options.click("#connect");
  const row = await options
    .waitForSelector('[data-origin][data-status="connected"]', { timeout: 15_000 })
    .catch(() => null);
  check("the pair page shows the server connected", row !== null);
  if (process.env.E2E_SCREENSHOT && process.env.DISPLAY) {
    await options.bringToFront();
    await sleep(500);
    screenshotX(process.env.DISPLAY, process.env.E2E_SCREENSHOT.replace(/\.png$/, "-options.png"));
  }

  // --- the pages' language ---------------------------------------------------------------------
  const opening = await options.evaluate(() => ({
    browser: navigator.language,
    page: document.documentElement.lang,
    intro: document.getElementById("intro")?.textContent ?? "",
  }));
  const chinese = process.platform !== "darwin" || opening.browser.startsWith("zh");
  const inChromes = (text) => HAN.test(text) === chinese;
  check(
    `under ${chinese ? "a Chinese" : "an English"} Chrome the options page opens in that language`,
    opening.browser.startsWith("zh") === chinese &&
      opening.page === (chinese ? "zh-CN" : "en") &&
      inChromes(opening.intro),
    JSON.stringify({ browser: opening.browser, page: opening.page }),
  );
  const listing = await worker.evaluate(() => ({
    name: chrome.i18n.getMessage("extName"),
    description: chrome.i18n.getMessage("extDescription"),
  }));
  check(
    "the manifest's name and description come from _locales, in Chrome's language",
    listing.name === "PenguinHarness Browser" && inChromes(listing.description),
    listing.description,
  );
  const toolbarTitle = () => worker.evaluate(() => chrome.action.getTitle({}));
  const chromesTitle = await eventually(async () => {
    const title = await toolbarTitle();
    return inChromes(title) && { title };
  });
  check("so does the toolbar title", chromesTitle !== undefined, chromesTitle?.title);
  const pickLanguage = async (name) => {
    await options.click("#language");
    await options.getByRole("option", { name }).click();
  };
  await pickLanguage("English");
  const english = await eventually(async () => {
    const intro = (await options.textContent("#intro")) ?? "";
    const title = await toolbarTitle();
    return !HAN.test(intro) && !HAN.test(title) && title.includes("connected to") && { title };
  });
  check(
    "picking English turns the options page and the toolbar title English at once",
    english !== undefined &&
      (await worker.evaluate(() => chrome.storage.local.get("uiLanguage"))).uiLanguage === "en",
    english?.title,
  );
  await pickLanguage("System");
  const again = await eventually(async () => {
    const intro = (await options.textContent("#intro")) ?? "";
    return inChromes(intro) && inChromes(await toolbarTitle());
  });
  check("picking System returns both to Chrome's language", again === true);

  // --- the pages' theme ------------------------------------------------------------------------
  const DARK = true;
  const LIGHT = false;
  // A dark page's ground is darker than its ink.
  const dark = () =>
    options.evaluate(() => {
      const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const light = (colour) => {
        probe.fillStyle = colour;
        probe.fillRect(0, 0, 1, 1);
        return probe.getImageData(0, 0, 1, 1).data[1];
      };
      const { backgroundColor, color } = getComputedStyle(document.body);
      return light(backgroundColor) < light(color);
    });
  const becomes = (wanted) => eventually(async () => (await dark()) === wanted);
  const pickTheme = (nth) => options.getByRole("radio").nth(nth).click();
  await options.emulateMedia({ colorScheme: "dark" });
  check("with no theme picked the options page turns dark with the device", await becomes(DARK));
  await pickTheme(0);
  check(
    "picking Light holds it light on a dark device",
    (await becomes(LIGHT)) === true &&
      (await worker.evaluate(() => chrome.storage.local.get("uiTheme"))).uiTheme === "light",
  );
  await pickTheme(1);
  await options.emulateMedia({ colorScheme: "light" });
  check("picking Dark holds it dark on a light device", await becomes(DARK));
  await pickTheme(2);
  check("picking System follows the device again", await becomes(LIGHT));

  // --- the focus ring: a click leaves none, the keyboard draws one -------------------------------
  const ring = () =>
    options.evaluate(() => {
      const { outlineStyle, boxShadow } = getComputedStyle(document.activeElement);
      return outlineStyle !== "none" || /[1-9]\d*px inset/.test(boxShadow);
    });
  const clicked = await ring();
  await options.keyboard.press("ArrowLeft");
  const keyed = await ring();
  check(
    "the theme switch shows its focus ring to the keyboard alone",
    !clicked && keyed,
    JSON.stringify({ clicked, keyed }),
  );
  await options.keyboard.press("ArrowRight");

  const pairRequest = stub.state.pairRequests[0];
  check(
    "pairing posts the code, a device name and the version, without a cookie",
    pairRequest !== undefined &&
      /^Chrome \d+/.test(pairRequest.name) &&
      pairRequest.version === extensionVersion &&
      pairRequest.cookie === null &&
      pairRequest.origin === `chrome-extension://${extensionId}`,
    JSON.stringify({ name: pairRequest?.name, version: pairRequest?.version }),
  );
  const upgrade = stub.state.upgrades.find((u) => u.status === 101);
  check(
    "the socket offers penguin-browser.1 and the token as subprotocols, with no token in the URL",
    upgrade !== undefined &&
      upgrade.url === "/api/builtin-browser/extension/ws" &&
      upgrade.origin === `chrome-extension://${extensionId}` &&
      upgrade.protocols[0] === "penguin-browser.1" &&
      /^token\.[A-Za-z0-9_-]{43}$/.test(upgrade.protocols[1] ?? ""),
    JSON.stringify(upgrade?.protocols.map((p) => p.slice(0, 12))),
  );
  await eventually(() => stub.connected);
  const hello = stub.state.hello;
  check(
    "hello answers version 1, backend chrome, the extension's version",
    hello?.version === 1 &&
      hello?.backend === "chrome" &&
      hello?.extension?.version === extensionVersion &&
      /^\d+\./.test(hello?.extension?.chrome ?? ""),
    JSON.stringify(hello),
  );

  // --- open-tab into the Penguin group ---------------------------------------------------------
  const { tab } = await stub.request({
    op: "open-tab",
    url: `${fixture.origin}/orders`,
    activate: true,
  });
  await stub.waitForEvent((e) => e.kind === "tab" && e.tab.id === tab.id);
  const group = await eventually(() =>
    worker.evaluate(async (tabId) => {
      const t = await chrome.tabs.get(tabId);
      if (t.groupId < 0) return null;
      const g = await chrome.tabGroups.get(t.groupId);
      return { id: g.id, title: g.title, color: g.color };
    }, tab.id),
  );
  check(
    "open-tab puts the tab in the blue Penguin group",
    group?.title === "Penguin" && group?.color === "blue",
    JSON.stringify(group),
  );

  // --- a scan-like Runtime.evaluate -------------------------------------------------------------
  check(
    "the page loads (Runtime.evaluate polling readyState)",
    (await waitForLoad(tab.id)) === true,
  );
  const scan = await evaluate(
    tab.id,
    `({ title: document.title, rows: [...document.querySelectorAll('.order-row')].map((r) => r.querySelector('.item-title').textContent) })`,
  );
  check(
    "a scan reads the page",
    scan?.title === "Your Orders" && scan.rows.length === 10 && scan.rows[0] === "USB-C cable",
    `${scan?.rows.length} rows`,
  );

  const shot = await cdp(tab.id, "Page.captureScreenshot", { format: "png" });
  check(
    "a screenshot through Page.captureScreenshot",
    typeof shot?.data === "string" && shot.data.length > 1000,
    `${shot?.data?.length ?? 0} base64 chars`,
  );

  // --- click and type through Input.* -----------------------------------------------------------
  await click(tab.id, ".order-row .buy-again");
  const toast = await eventually(() =>
    evaluate(tab.id, `document.querySelector('.toast')?.textContent`),
  );
  check(
    "a click through Input.dispatchMouseEvent is trusted",
    toast === "Added to cart: USB-C cable (trusted click)",
    toast,
  );

  await cdp(tab.id, "Page.enable", {}, ["Page.loadEventFired"]);
  await evaluate(tab.id, `document.getElementById('q').focus()`);
  await cdp(tab.id, "Input.insertText", { text: "lamp" });
  for (const type of ["keyDown", "keyUp"]) {
    await cdp(tab.id, "Input.dispatchKeyEvent", {
      type,
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
      ...(type === "keyDown" ? { text: "\r" } : {}),
    });
  }
  const loaded = await stub
    .waitForEvent(
      (e) => e.kind === "cdp-event" && e.tabId === tab.id && e.method === "Page.loadEventFired",
    )
    .catch(() => null);
  check("the CDP event the server asked for is relayed", loaded !== null);
  await waitForLoad(tab.id);
  const count = await evaluate(tab.id, `document.getElementById('count').textContent`);
  check(
    "typing through Input.insertText and Enter submits the search",
    count === "4 orders placed",
    count,
  );
  const unasked = stub.state.events.some(
    (e) => e.kind === "cdp-event" && e.method !== "Page.loadEventFired",
  );
  check("no CDP event the server did not ask for is relayed", !unasked);

  // --- a page the driven tab opens joins the group ------------------------------------------------
  await click(tab.id, "#help");
  const helpEvent = await stub
    .waitForEvent((e) => e.kind === "tab" && e.tab.id !== tab.id && e.tab.url.endsWith("/help"))
    .catch(() => null);
  const helpGroup = helpEvent
    ? await eventually(() =>
        worker.evaluate(async (id) => (await chrome.tabs.get(id)).groupId, helpEvent.tab.id),
      )
    : undefined;
  check(
    "a target=_blank page of a driven tab joins the group",
    helpGroup === group?.id,
    `group ${helpGroup}`,
  );

  // --- refusals -------------------------------------------------------------------------------
  const cookies = await cdp(tab.id, "Network.getAllCookies").then(
    () => "answered",
    (err) => err.message,
  );
  check("a cookie-store CDP method is refused", cookies === "cdp_refused", cookies);
  const optionsTabId = await worker.evaluate(
    async (url) => (await chrome.tabs.query({})).find((t) => t.url === url)?.id,
    optionsUrl,
  );
  const foreign = await cdp(optionsTabId, "Runtime.evaluate", { expression: "1" }).then(
    () => "answered",
    (err) => err.message,
  );
  check("a tab the server does not drive is refused", foreign === "no_such_tab", foreign);
  const listed = await stub.request({ op: "tabs" });
  check(
    "tabs lists only the driven tabs",
    listed.tabs.length === 2 &&
      listed.tabs.every((t) => t.id === tab.id || t.id === helpEvent?.tab.id),
    listed.tabs.map((t) => t.url).join(", "),
  );
  const pongs = await eventually(() => stub.state.pongs > 0 && stub.state.pongs, 6_000);
  check("the server's pings are answered", pongs !== undefined, `${stub.state.pongs} pongs`);
  const unreached = await access();
  check(
    "pairing, driving and the screenshot needed no site access",
    unreached.origins.length === 0 && !unreached.permissions.includes("cookies"),
    JSON.stringify(unreached),
  );

  // --- a cookie import: Allow on the consent page grants the cookie access, once ---------------
  await evaluate(tab.id, `document.cookie = "e2e_import=yes; path=/; max-age=600"`);
  const consentUrl = `chrome-extension://${extensionId}/pages/consent.html`;
  /**
   * One `read-cookies`, with the user's Allow on the consent page it opens. When no answer comes
   * within 3 s of the click, Chrome is showing its own prompt for the access, a native dialog no
   * page API reaches: it is pictured (with E2E_SCREENSHOT) and accepted through the keyboard.
   */
  async function importWithAllow(shot) {
    const reading = stub.request({ op: "read-cookies" }, 20_000).then(
      (result) => result,
      (err) => ({ error: err.message }),
    );
    const consent = await eventually(
      () => context.pages().find((p) => p.url().startsWith(consentUrl)),
      8_000,
    );
    if (consent === undefined) return { error: "no consent page", ...(await reading) };
    await consent.waitForSelector("#allow", { timeout: 8_000 });
    // The worker closes the page once it has the answer, maybe before the click returns.
    await consent.click("#allow").catch(() => {});
    const prompted = await Promise.race([reading.then(() => false), sleep(3_000).then(() => true)]);
    if (prompted) {
      if (process.env.E2E_SCREENSHOT && process.env.DISPLAY) {
        screenshotX(
          process.env.DISPLAY,
          process.env.E2E_SCREENSHOT.replace(/\.png$/, `-${shot}.png`),
        );
      }
      execFileSync("xdotool", ["key", "--clearmodifiers", "Tab", "Return"]);
    }
    return { ...(await reading), prompted };
  }
  // Chrome's own prompt needs a window and a keyboard.
  if (headless) console.log("SKIP  the cookie import: Chrome's own prompt needs a display");
  else await cookieImport();
  async function cookieImport() {
    const first = await importWithAllow("chrome-prompt");
    check(
      "on a fresh install the first Allow brings Chrome's own prompt for the access",
      first.prompted,
    );
    const granted = await access();
    check(
      "Allow has Chrome grant the cookie access, and the import gets the page's cookie",
      first.cookies?.some((c) => c.name === "e2e_import" && c.value === "yes") === true &&
        granted.permissions.includes("cookies") &&
        granted.origins.includes("*://*/*") &&
        granted.cookiesApi,
      first.error ?? `${first.cookies?.length} cookies; ${JSON.stringify(granted)}`,
    );
    const second = await importWithAllow("second-prompt");
    check(
      "the next import's Allow finds the access already granted, with no Chrome prompt",
      second.cookies?.some((c) => c.name === "e2e_import") === true && !second.prompted,
      second.error ?? `${second.cookies?.length} cookies`,
    );
  }

  // --- a picture of the window for the PR -----------------------------------------------------------
  await stub.request({ op: "activate-tab", tabId: tab.id });
  if (process.env.E2E_SCREENSHOT && process.env.DISPLAY) {
    await sleep(800);
    screenshotX(process.env.DISPLAY, process.env.E2E_SCREENSHOT);
    console.log(`screenshot: ${process.env.E2E_SCREENSHOT}`);
  }

  // --- set-window-size: the tab alone in a window of its own, sized ---------------------------
  const placement = (tabId) =>
    worker.evaluate(async (id) => {
      const t = await chrome.tabs.get(id);
      const w = await chrome.windows.get(t.windowId);
      const together = await chrome.tabs.query({ windowId: t.windowId });
      const g = t.groupId < 0 ? null : await chrome.tabGroups.get(t.groupId);
      return {
        windowId: t.windowId,
        window: { width: w.width, height: w.height },
        content: { width: t.width, height: t.height },
        alone: together.length === 1,
        group: g && { title: g.title, color: g.color, windowId: g.windowId },
      };
    }, tabId);
  const before = await placement(tab.id);
  const sizeTo = (width, height) =>
    stub
      .request({ op: "set-window-size", tabId: tab.id, width, height })
      .catch((err) => ({ error: err.message }));
  const firstSize = await sizeTo(900, 600);
  const moved = await eventually(async () => {
    const now = await placement(tab.id);
    return now.group !== null && now;
  });
  const viewport = await evaluate(tab.id, "[innerWidth, innerHeight]");
  check(
    "set-window-size moves the tab into a window of its own, its page at the size asked for",
    firstSize.width === 900 &&
      firstSize.height === 600 &&
      moved?.windowId !== before.windowId &&
      moved?.alone === true &&
      viewport?.[0] === 900 &&
      viewport?.[1] === 600,
    JSON.stringify({ answer: firstSize, moved, viewport }),
  );
  const listedAfterMove = await stub.request({ op: "tabs" });
  check(
    "the moved tab is still driven, in a Penguin group in its new window, and never released",
    moved?.group?.title === "Penguin" &&
      moved.group.windowId === moved.windowId &&
      listedAfterMove.tabs.some((t) => t.id === tab.id) &&
      !stub.state.events.some((e) => e.kind === "tab-released"),
    JSON.stringify(moved?.group),
  );
  const usersWindowAfter = await worker.evaluate(async (id) => {
    const w = await chrome.windows.get(id);
    const inside = await chrome.tabs.query({ windowId: id });
    return { width: w.width, height: w.height, tabs: inside.map((t) => t.id) };
  }, before.windowId);
  check(
    "the window the tab left keeps its size and its other tabs",
    usersWindowAfter.width === before.window.width &&
      usersWindowAfter.height === before.window.height &&
      usersWindowAfter.tabs.includes(helpEvent?.tab.id),
    JSON.stringify({ before: before.window, after: usersWindowAfter }),
  );
  const secondSize = await sizeTo(1000, 650);
  const resized = await placement(tab.id);
  check(
    "sizing it again resizes its own window in place",
    secondSize.width === 1000 &&
      secondSize.height === 650 &&
      resized.windowId === moved?.windowId &&
      resized.content.width === 1000 &&
      resized.content.height === 650,
    JSON.stringify({ answer: secondSize, resized }),
  );
  // Far larger than the 1280×860 screen: Chrome refuses such a window rather than shrink it.
  const tooLarge = await sizeTo(3000, 2000);
  check(
    "a size Chrome refuses answers the size the page kept",
    tooLarge.width === 1000 && tooLarge.height === 650,
    JSON.stringify(tooLarge),
  );

  // --- close-tab ------------------------------------------------------------------------------
  const closeAnswers = [];
  for (const tabId of [helpEvent?.tab.id ?? -1, tab.id]) {
    closeAnswers.push(
      await stub.request({ op: "close-tab", tabId }).then(
        (result) => JSON.stringify(result),
        (err) => err.message,
      ),
    );
  }
  const closed = await stub
    .waitForEvent((e) => e.kind === "tab-closed" && e.tabId === tab.id, 5_000)
    .catch(() => null);
  const gone = await eventually(() =>
    worker.evaluate(async (id) => !(await chrome.tabs.query({})).some((t) => t.id === id), tab.id),
  );
  check(
    "close-tab closes the tab and reports tab-closed",
    closed !== null && gone === true,
    `answers ${closeAnswers.join(", ")}; event ${closed !== null}; gone ${gone === true}; last events ${JSON.stringify(stub.state.events.slice(-4).map((e) => e.kind + ":" + (e.tabId ?? e.tab?.id)))}`,
  );

  // --- revoke ---------------------------------------------------------------------------------
  const attempts = stub.state.upgrades.length;
  stub.revoke();
  const forgotten = await eventually(async () => {
    const { servers } = await worker.evaluate(() => chrome.storage.local.get("servers"));
    return Array.isArray(servers) && servers.length === 0;
  });
  check(
    "a revoke closes the socket with 4003 and the extension forgets the server",
    stub.state.closes.some((c) => c.code === 4003) && forgotten === true,
  );
  await sleep(4_000);
  check("a revoked extension does not dial again", stub.state.upgrades.length === attempts);
} catch (err) {
  check(
    "the run completed",
    false,
    err instanceof Error ? (err.stack ?? err.message) : String(err),
  );
} finally {
  await context.close().catch(() => {});
  stub.close();
  fixture.close();
  rmSync(userDataDir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
