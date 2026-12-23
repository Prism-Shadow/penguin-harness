/**
 * A page of the built-in browser lies over its panel by coordinates, so it has to be told of every
 * move of the panel — and an app at rest must not ask for frames for it.
 *
 * The desktop app's `<webview>` does not exist here: a plain element stands in for it, and the
 * server's side of the browser is answered from the test. What is judged is where the app puts
 * that element, in every frame of a move, and how many frames it asks for while nothing moves.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = `browserpage${process.pid}`;
const P = "password123";
const TAB = 7;

/** A Session needs a model to be created with. */
async function newSession(request) {
  const { projects } = await (await request.get(`${BASE}/api/projects`)).json();
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await request.put(`${BASE}/api/projects/${projects[0].projectId}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const created = await request.post(
    `${BASE}/api/projects/${projects[0].projectId}/agents/default_agent/sessions`,
    { data: {} },
  );
  expect(created.ok(), "create session").toBeTruthy();
  return (await created.json()).session.sessionId;
}

/** Opens a conversation with a page of the built-in browser on screen in its right panel. */
async function openPage(page) {
  await page.addInitScript((tab) => {
    const get = customElements.get.bind(customElements);
    customElements.get = (name) => (name === "webview" ? HTMLElement : get(name));
    Element.prototype.getWebContentsId = () => tab;
    window.asked = 0;
    const ask = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      window.asked += 1;
      return ask(callback);
    };
  }, TAB);
  await page.setViewportSize({ width: 1600, height: 900 });
  await provisionAndLogin(page.request, U, P);
  const sessionId = await newSession(page.request);
  const socket = await watchSocket(page);
  const tab = {
    id: TAB,
    sessionId,
    partition: "persist:penguin-browser-project-test",
    title: "A page",
    url: "https://example.test/",
    loading: false,
    canGoBack: false,
    canGoForward: false,
  };
  const browser = "/api/builtin-browser";
  socket.answer("GET", `${browser}/status`, {
    status: 200,
    body: {
      available: true,
      backend: "builtin",
      backends: [{ backend: "builtin", available: true }],
      tabs: [tab],
      activeTabId: TAB,
    },
  });
  for (const path of ["/tabs/claim", "/tabs/on-screen", `/tabs/${TAB}/activate`]) {
    socket.answer("POST", browser + path, { status: 200, body: { tab } });
  }
  await page.goto(`${BASE}/chat/${sessionId}`);
  await expect(page.getByTestId("dock-toggle-right")).toBeVisible();
  // An agent opens the page, which brings the panel up.
  const { partition, url } = tab;
  socket.emit("/api/events", "server_event", {
    type: "builtin_browser_open",
    requestId: "1",
    sessionId,
    partition,
    url,
    activate: true,
  });
  const guest = page.locator('[data-testid="builtin-browser-page"] webview');
  await guest.dispatchEvent("did-attach");
  await expect(page.getByTestId("builtin-browser-viewport")).toBeVisible();
  await expect
    .poll(async () => (await page.getByTestId("builtin-browser-page").boundingBox()).x)
    .toBeGreaterThan(0);
}

/** How far the page is from its panel's edges now, px. */
const offBy = (page) => page.evaluate(() => window.pageOffBy());

/** Runs `move`, and says how far the page was from its panel in the worst frame of it, px. */
async function worstWhile(page, move) {
  await page.evaluate(() => {
    window.off = [];
    window.watching = true;
    // After the frame's callbacks and observers, when what it shows is settled.
    const look = () => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        window.off.push(window.pageOffBy());
        if (window.watching) requestAnimationFrame(look);
      };
      port2.postMessage(null);
    };
    requestAnimationFrame(look);
  });
  await move();
  await page.waitForTimeout(700);
  const off = await page.evaluate(() => {
    window.watching = false;
    return window.off;
  });
  expect(off.length, "frames were looked at").toBeGreaterThan(5);
  return Math.max(...off);
}

test.beforeEach(async ({ page }) => {
  await openPage(page);
  await page.evaluate(() => {
    window.pageOffBy = () => {
      const slot = document.querySelector('[data-testid="builtin-browser-viewport"]');
      const shown = slot.getBoundingClientRect();
      const frame = document
        .querySelector('[data-testid="builtin-browser-page"]')
        .getBoundingClientRect();
      // Parked, while nothing of the panel is in view.
      if (frame.right < 0) return 0;
      return Math.max(Math.abs(frame.left - shown.left), Math.abs(frame.top - shown.top));
    };
  });
  await page.waitForTimeout(1500);
});

/** How many frames the app asks for in three seconds. */
async function askedAtRest(page) {
  const before = await page.evaluate(() => window.asked);
  await page.waitForTimeout(3000);
  return (await page.evaluate(() => window.asked)) - before;
}

test("a page at rest costs no frames", async ({ page }) => {
  expect(await askedAtRest(page)).toBeLessThan(5);
  expect(await offBy(page)).toBeLessThan(1);
});

test("the page keeps to its panel while the panel's edge is dragged", async ({ page }) => {
  const handle = await page
    .locator('[data-testid="dock"][data-position="right"]')
    .getByTestId("dock-resizer")
    .boundingBox();
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  const worst = await worstWhile(page, async () => {
    await page.mouse.down();
    await page.mouse.move(x + 120, y, { steps: 30 });
    await page.mouse.move(x + 40, y, { steps: 20 });
    await page.mouse.up();
  });
  expect(worst).toBeLessThan(1);
});

test("the page keeps to its panel as the window changes its size", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.waitForTimeout(1000);
  expect(await offBy(page)).toBeLessThan(1);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(1000);
  expect(await offBy(page)).toBeLessThan(1);
});

test("the page goes along with whatever moves the panel", async ({ page }) => {
  // Nothing announces this one: a box around the panel is simply elsewhere from now on.
  const dock = page.locator('[data-testid="dock"][data-position="right"]');
  await dock.evaluate((el) => (el.style.translate = "0 24px"));
  await expect.poll(() => offBy(page)).toBeLessThan(1);
  const moved = (await page.getByTestId("builtin-browser-page").boundingBox()).y;
  // The bottom of it is cut off now, and it rests there too.
  await page.waitForTimeout(1000);
  expect(await askedAtRest(page)).toBeLessThan(5);
  await dock.evaluate((el) => (el.style.translate = ""));
  await expect
    .poll(async () => (await page.getByTestId("builtin-browser-page").boundingBox()).y)
    .toBeCloseTo(moved - 24, 0);
});

test("the page leaves with its panel and comes back with it", async ({ page }) => {
  const guest = page.getByTestId("builtin-browser-page");
  await page.getByTestId("dock-toggle-right").click();
  await expect.poll(async () => (await guest.boundingBox()).x).toBeLessThan(0);
  const worst = await worstWhile(page, () => page.getByTestId("dock-toggle-right").click());
  expect((await guest.boundingBox()).x).toBeGreaterThan(0);
  expect(await offBy(page)).toBeLessThan(1);
  expect(worst).toBeLessThan(1);
});
