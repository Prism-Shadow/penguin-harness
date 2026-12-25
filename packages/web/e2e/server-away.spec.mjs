/**
 * PenguinHarness goes out of reach and comes back while somebody reads: the page says so in one
 * strip and nothing on it moves, neither when the strip comes nor when it goes.
 *
 * The page is opened through a door of the spec's own (a TCP relay in front of the server), which
 * shuts and opens like a server that stops and starts: connections drop and new ones are refused.
 * Every painted frame is read between its layout and its paint, so a place held for a single
 * frame counts.
 *
 * - Given the reader is at the end of a conversation, in its middle or at its start, when the
 *   server goes and comes back, then the header, its buttons, the message box and every row on
 *   screen stand where they stood, in every frame. At the start the first message can still be
 *   read whole.
 * - Then the strip hangs under the header, as wide as the conversation, and over neither the
 *   header nor the message box; a side panel beside the conversation stays clear of it.
 * - Given another page, then the strip hangs under that page's header, one line high at every
 *   width, over none of its words, and its buttons stay put.
 * - Given a notice stands under the top row, then the strip hangs under that.
 * - Given an app's own page, which has no room under a title, then the strip is the first row under
 *   the top row or the notice, and the page starts right under it; the card stays as it is. On a
 *   new conversation, which has no title either, it stands there too, and nothing moves.
 * - Given somebody scrolls a page whose title goes with it, then the strip goes up to the page's
 *   top edge, and the page keeps its place.
 * - Given the sidebar folds or unfolds meanwhile, then the strip starts where the card does, in
 *   every frame, and not over the sidebar.
 * - Given the server is back within a second, then nothing is said at all.
 */
import net from "node:net";
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { foldSidebar } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const STRIP = "[data-server-away]";

/** The relay: `shut` drops every connection and refuses new ones until `open`. */
async function door() {
  const to = new URL(BASE);
  const sockets = new Set();
  const relay = net.createServer((near) => {
    // Taken from the queue after the door shut: it would hold the relay open.
    if (!relay.listening) return near.destroy();
    const far = net.connect(Number(to.port), to.hostname);
    for (const [one, other] of [
      [near, far],
      [far, near],
    ]) {
      sockets.add(one);
      one.on("error", () => other.destroy());
      one.on("close", () => {
        sockets.delete(one);
        other.destroy();
      });
      one.pipe(other);
    }
  });
  const listen = (port) =>
    new Promise((resolve, reject) => {
      relay.once("error", reject);
      relay.listen(port, to.hostname, resolve);
    });
  await listen(0);
  const { port } = relay.address();
  const shut = async () => {
    const closed = relay.listening ? new Promise((resolve) => relay.close(resolve)) : null;
    for (const socket of sockets) socket.destroy();
    await closed;
  };
  return { origin: `http://${to.hostname}:${port}`, shut, open: () => listen(port) };
}

async function setUp(page) {
  await provisionAndLogin(page.request, "awayuser", "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const put = await page.request.put(`${BASE}/api/projects/${projects[0].projectId}/models`, {
    data: {
      defaultModel: MODEL,
      // Above the default compaction threshold: no notice over the message box.
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  return projects[0].projectId;
}

/** A finished conversation of `turns`, each opened by a message of `words` words. */
async function conversation(page, projectId, turns, words) {
  const made = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: { ...MODEL, approvalMode: "allow-all" } },
  );
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).session.sessionId;
  const idle = async () =>
    (await (await page.request.get(`${BASE}/api/sessions/${id}`)).json()).session.status === "idle";
  for (let n = 1; n <= turns; n += 1) {
    const text = `Turn ${n}. ${"Some words to read here. ".repeat(words / 5)}`;
    const sent = await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
      data: { input: [{ type: "text", text }] },
    });
    expect(sent.ok(), await sent.text()).toBeTruthy();
    await expect.poll(idle, { timeout: 30_000, intervals: [60] }).toBe(true);
  }
  return id;
}

/** Reads on every frame from here on where the page's parts stand, and the strip among them. */
const watch = (page) =>
  page.evaluate((strip) => {
    const place = (el) => {
      const r = el.getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom].map(Math.round);
    };
    const seen = (window.__places = { first: null, moved: new Set(), strips: [], frames: 0 });
    const read = () => {
      const now = {};
      const add = (name, el) => {
        if (el.checkVisibility({ visibilityProperty: true })) now[name] = String(place(el));
      };
      for (const [i, el] of document
        .querySelectorAll("main [data-stream-block], main button, main [data-slot=composer]")
        .entries())
        if (el.closest(strip) === null) add(el.dataset.streamBlock ?? `${i} ${el.ariaLabel}`, el);
      seen.first ??= now;
      seen.frames += 1;
      for (const [name, was] of Object.entries(seen.first))
        if (now[name] !== was) seen.moved.add(`${name}: ${was} then ${now[name]}`);
      const el = document.querySelector(strip);
      if (el !== null) seen.strips.push(place(el));
    };
    const tick = () => {
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        read();
      });
      observer.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, STRIP);

const places = (page) =>
  page.evaluate(() => ({
    frames: window.__places.frames,
    moved: [...window.__places.moved],
    strip: window.__places.strips.find(([, top, , bottom]) => bottom > top) ?? null,
    strips: window.__places.strips.length,
  }));

/** The words on the page that the strip lies over, by more than its rule. */
const wordsUnder = (page) =>
  page.evaluate((selector) => {
    const strip = document.querySelector(selector);
    const s = strip.getBoundingClientRect();
    const under = new Set();
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode;
      if (strip.contains(text) || !text.data.trim()) continue;
      if (!text.parentElement.checkVisibility({ visibilityProperty: true })) continue;
      // A button's words for a screen reader alone: a box of one pixel, which nobody sees.
      if (text.parentElement.getBoundingClientRect().width <= 1) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const r of range.getClientRects())
        if (
          r.width > 2 &&
          Math.min(r.right, s.right) - Math.max(r.left, s.left) > 2 &&
          Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 2
        )
          under.add(text.data.trim().slice(0, 40));
    }
    return [...under];
  }, STRIP);

/** The server goes, long enough to be told, and comes back; answers what moved on each page meanwhile. */
async function outage(pages, relay) {
  const each = (look) => Promise.all(pages.map(look));
  await each(async (page) => {
    await page.waitForTimeout(800);
    await watch(page);
  });
  await relay.shut();
  const under = await each(async (page, i) => {
    await expect(page.locator(STRIP)).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: test.info().outputPath(`away-${i}.png`) });
    return wordsUnder(page);
  });
  await relay.open();
  return each(async (page, i) => {
    await expect(page.locator(STRIP)).toHaveCount(0, { timeout: 30_000 });
    await page.waitForTimeout(600);
    const seen = await places(page);
    // One that isn't painted would stand still whatever happens.
    expect(seen.frames, `painted frames of ${page.url()}`).toBeGreaterThan(20);
    return { ...seen, under: under[i] };
  });
}

const box = async (locator) => {
  const { x, y, width, height } = await locator.boundingBox();
  return { left: x, top: y, right: x + width, bottom: y + height };
};

for (const width of [1200, 820, 390]) {
  test(`nothing on the page moves while the server is away, at ${width} px`, async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: 760 });
    const projectId = await setUp(page);
    const id = await conversation(page, projectId, 6, 300);
    const relay = await door();
    const rows = page.locator("[data-pane] [data-stream-block]");
    const region = page.locator("[data-pane] [data-chat-region]");
    try {
      await page.goto(`${relay.origin}/chat/${id}`);
      await expect(rows.last()).toBeVisible();
      const [end] = await outage([page], relay);
      expect.soft(end.moved, "at the end").toEqual([]);

      await page.locator("[data-pane] [data-find-region=conversation]").hover();
      await page.mouse.wheel(0, -900);
      const [middle] = await outage([page], relay);
      expect.soft(middle.moved, "in the middle").toEqual([]);
      const column = await box(region);
      const composer = await box(page.locator('[data-pane] [data-slot="composer"]'));
      const [left, top, right, bottom] = middle.strip;
      expect(Math.abs(left - column.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(right - column.right)).toBeLessThanOrEqual(1);
      expect(Math.abs(top - column.top)).toBeLessThanOrEqual(1);
      expect(bottom).toBeLessThan(composer.top);

      const scroller = page.locator("[data-pane] [data-find-region=conversation]");
      await scroller.evaluate((el) => (el.scrollTop = 0));
      await expect(page.getByText("Turn 1.").first()).toBeInViewport();
      const [start] = await outage([page], relay);
      expect.soft(start.moved, "at the start").toEqual([]);
      expect.soft(start.under, "the first message").toEqual([]);

      // The other pages share an outage, each in a browser of its own, as if it were the only one.
      const paths = ["/agents", "/apps", "/models", "/settings/general"];
      const storageState = await page.context().storageState();
      const open = await Promise.all(
        paths.map(async () => {
          const context = await browser.newContext({
            storageState,
            viewport: { width, height: 760 },
          });
          return context.newPage();
        }),
      );
      // With the notice about the first password under the top row, and without it.
      for (const dismissed of [false, true]) {
        await setAccountPrefs(page.request, { initialPasswordBannerDismissed: dismissed });
        const headers = open.map((one) =>
          // The page's own: a provider in the model library has one as well, further down.
          one.locator('main :is([data-slot="page-header"], [data-slot="settings-hero"])').first(),
        );
        await Promise.all(
          open.map(async (one, i) => {
            await one.goto(`${relay.origin}${paths[i]}`);
            await expect(headers[i]).toBeVisible();
            await expect(one.locator("[data-banner]")).toHaveCount(dismissed ? 0 : 1);
          }),
        );
        for (const [i, other] of (await outage(open, relay)).entries()) {
          const where = `${paths[i]}${dismissed ? "" : ", under a notice"}`;
          expect.soft(other.moved, where).toEqual([]);
          expect.soft(other.under, where).toEqual([]);
          const [, top, , bottom] = other.strip;
          expect.soft(bottom - top, where).toBeLessThanOrEqual(28);
          expect
            .soft(top, where)
            .toBeGreaterThanOrEqual(Math.round((await box(headers[i])).top) + 20);
        }
      }
      await Promise.all(open.map((one) => one.context().close()));
    } finally {
      await relay.shut();
    }
  });
}

test("where a page has no title the line is under the top row or the notice", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await setUp(page);
  const relay = await door();
  const edges = () =>
    page.evaluate((strip) => {
      const at = (selector) => {
        const seen = [...document.querySelectorAll(selector)].find((el) =>
          el.checkVisibility({ visibilityProperty: true }),
        );
        const { left, top, right, bottom } = seen.getBoundingClientRect();
        return { left, top, right, bottom };
      };
      return {
        card: at('[data-slot="shell-card"]'),
        notices: at("[data-shell-notices]"),
        page: at('[data-slot="page-bar"] > .pk-page-bar-content'),
        strip: document.querySelector(strip) && at(strip),
      };
    }, STRIP);
  try {
    for (const [at, ready, dismissed] of [
      ["/benchmark", "main iframe", false],
      ["/benchmark", "main iframe", true],
      ["/chat/new", "main textarea", false],
      ["/chat/new", "main textarea", true],
    ]) {
      await setAccountPrefs(page.request, { initialPasswordBannerDismissed: dismissed });
      await page.goto(`${relay.origin}${at}`);
      await expect(page.locator(ready).first()).toBeVisible();
      await expect(page.locator("[data-banner]")).toHaveCount(dismissed ? 0 : 1);
      for (const folded of [false, true]) {
        await foldSidebar(page, folded);
        const before = await edges();
        await relay.shut();
        await expect(page.locator(STRIP)).toBeVisible();
        await page.waitForTimeout(600);
        const { card, notices, page: own, strip } = await edges();
        const where = `${at}, ${dismissed ? "no notice" : "a notice"}, folded: ${folded}`;
        expect.soft(card, where).toEqual(before.card);
        expect.soft(Math.abs(strip.top - notices.bottom), where).toBeLessThanOrEqual(1);
        if (at === "/chat/new") expect.soft(own, where).toEqual(before.page);
        else expect.soft(Math.abs(own.top - strip.bottom), where).toBeLessThanOrEqual(1);
        expect.soft(Math.abs(strip.left - card.left), where).toBeLessThanOrEqual(1);
        expect.soft(Math.abs(strip.right - card.right), where).toBeLessThanOrEqual(1);
        await relay.open();
        await expect(page.locator(STRIP)).toHaveCount(0, { timeout: 30_000 });
        expect.soft((await edges()).page, where).toEqual(before.page);
      }
    }
  } finally {
    await relay.shut();
  }
});

test("a page that is scrolled under the line keeps its place", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 480 });
  const id = await setUp(page);
  // Enough Agents that their list is longer than the window.
  for (const name of ["Harbour notes", "Tide tables", "Ferry times"]) {
    const made = await page.request.post(`${BASE}/api/projects/${id}/agents`, {
      data: {
        agentId: name.toLowerCase().replace(" ", "_"),
        name,
        defaultPlugins: false,
        plugins: [],
      },
    });
    expect([201, 409], await made.text()).toContain(made.status());
  }
  const relay = await door();
  try {
    // One title goes with the page, the other is on the top row.
    for (const [at, title] of [
      ["/settings/general", "settings-hero"],
      ["/agents", "page-header"],
    ]) {
      await page.goto(`${relay.origin}${at}`);
      await expect(page.locator(`main [data-slot="${title}"]`)).toBeVisible();
      await page.waitForTimeout(800);
      await relay.shut();
      await expect(page.locator(STRIP)).toBeVisible();
      const seen = await page.evaluate(async (strip) => {
        const scroller = [...document.querySelectorAll('[data-slot="page-bar-content"] *')].find(
          (el) =>
            el.scrollHeight > el.clientHeight + 1 &&
            /auto|scroll/.test(getComputedStyle(el).overflowY) &&
            el.checkVisibility(),
        );
        const { bottom } = document.querySelector("[data-shell-notices]").getBoundingClientRect();
        const steps = [];
        for (let top = 0; top <= scroller.scrollHeight - scroller.clientHeight; top += 6) {
          scroller.scrollTop = top;
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const line = document.querySelector(strip).getBoundingClientRect().top;
          steps.push({
            top,
            page: Math.round(scroller.getBoundingClientRect().top),
            under: Math.round(line - bottom),
          });
        }
        return steps;
      }, STRIP);
      expect(seen.length, at).toBeGreaterThan(10);
      expect
        .soft(
          seen.filter((step) => step.page !== seen[0].page),
          at,
        )
        .toEqual([]);
      expect
        .soft(
          seen.filter((step) => step.under < -1),
          at,
        )
        .toEqual([]);
      expect.soft(Math.abs(seen.at(-1).under), `${at} at its end`).toBeLessThanOrEqual(1);
      await relay.open();
      await expect(page.locator(STRIP)).toHaveCount(0, { timeout: 30_000 });
    }
  } finally {
    await relay.shut();
  }
});

test("the line stays beside the sidebar while that folds and unfolds", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  const id = await conversation(page, await setUp(page), 2, 40);
  const relay = await door();
  try {
    for (const at of [`/chat/${id}`, "/agents", "/settings/general"]) {
      await page.goto(`${relay.origin}${at}`);
      await expect(page.locator("main :is(h1, [data-stream-block])").first()).toBeVisible();
      await page.waitForTimeout(800);
      await relay.shut();
      await expect(page.locator(STRIP)).toBeVisible();
      // How far the line starts from the card's edge in every painted frame, read once all of the
      // page's own work for the frame is done.
      await page.evaluate((strip) => {
        const off = (window.__off = []);
        const probe = document.body.appendChild(document.createElement("div"));
        probe.style.cssText = "position: fixed; visibility: hidden; width: 1px; height: 1px";
        new ResizeObserver(() => {
          const [line, card] = [strip, '[data-slot="shell-card"]'].map(
            (selector) => document.querySelector(selector)?.getBoundingClientRect().left,
          );
          off.push(Math.round(line - card));
        }).observe(probe);
        const tick = () => {
          probe.style.width = probe.style.width === "1px" ? "2px" : "1px";
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, STRIP);
      for (const folded of [true, false]) {
        await foldSidebar(page, folded);
        await page.waitForTimeout(700);
        const off = await page.evaluate(() => window.__off.splice(0));
        expect(off.length).toBeGreaterThan(5);
        expect
          .soft(
            off.filter((px) => Math.abs(px) > 2),
            `${at} ${folded ? "folding" : "unfolding"}`,
          )
          .toEqual([]);
      }
      await relay.open();
      await expect(page.locator(STRIP)).toHaveCount(0, { timeout: 30_000 });
    }
  } finally {
    await relay.shut();
  }
});

test("a server that is back within a second is not mentioned", async ({ page }) => {
  const id = await conversation(page, await setUp(page), 1, 5);
  const relay = await door();
  try {
    await page.goto(`${relay.origin}/chat/${id}`);
    await expect(page.locator("[data-pane] [data-stream-block]").last()).toBeVisible();
    await page.waitForTimeout(800);
    await watch(page);
    await relay.shut();
    await page.waitForTimeout(700);
    await relay.open();
    await page.waitForTimeout(4_000);
    const seen = await places(page);
    expect(seen.strips).toBe(0);
    expect(seen.moved).toEqual([]);
  } finally {
    await relay.shut();
  }
});
