/**
 * The scrollbar of a conversation that was just opened, dragged up from the end: the view goes with
 * the hand and stays where it is let go. Rows above the view come and go on the way, and none of them
 * may put it back.
 *
 * The keys for the top and the end go all the way, the first time too, when rows that were never
 * mounted get their height on the way.
 */
import { test, expect } from "@playwright/test";
import { login, provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const USER = "bardrag";
const PASSWORD = "password123";
const MODEL = { provider: "custom", modelId: "claude-4-8" };

// A headless browser hides its scrollbars.
test.use({
  viewport: { width: 1280, height: 720 },
  launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
});

/** How many messages a conversation has: one that opens in part, and one that is all there. */
const LONG = 30;
const WHOLE = 16;
const sessions = {};

const post = async (page, url, data) => {
  const response = await page.request.post(url, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
};

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await browser.newPage();
  await provisionAndLogin(page.request, USER, PASSWORD);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  for (const turns of [LONG, WHOLE]) {
    const { session } = await post(page, `${project}/agents/default_agent/sessions`, {
      ...MODEL,
      approvalMode: "allow-all",
    });
    sessions[turns] = `${BASE}/chat/${session.sessionId}`;
    const url = `${BASE}/api/sessions/${session.sessionId}`;
    for (let n = 1; n <= turns; n += 1) {
      await post(page, `${url}/tasks`, { input: [{ type: "text", text: `Passage ${n}.` }] });
      const status = async () => (await (await page.request.get(url)).json()).session.status;
      await expect.poll(status, { timeout: 30_000, intervals: [50] }).toBe("idle");
    }
  }
  await page.close();
});

async function open(page, turns) {
  await login(page.request, USER, PASSWORD);
  await page.goto(sessions[turns]);
  const last = page.getByText(`Passage ${turns}.`, { exact: true });
  await expect(last).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  return page.locator('[data-find-region="conversation"]');
}

test("the view goes with the scrollbar, and stays where it is let go", async ({ page }) => {
  const view = await open(page, LONG);
  const read = () =>
    view.evaluate((el) => ({
      top: el.scrollTop,
      all: el.scrollHeight,
      height: el.clientHeight,
      bar: el.offsetWidth - el.clientWidth,
    }));
  const { x, y, width, height } = await view.boundingBox();
  const start = await read();
  expect(start.bar).toBeGreaterThan(0);
  expect(start.top).toBeGreaterThan(2000);

  const barX = Math.round(x + width - start.bar / 2);
  const barY = Math.round(y + ((start.top + start.height / 2) / start.all) * height);
  await page.mouse.move(barX, barY);
  await page.mouse.down();
  let { top } = start;
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(barX, barY - 10 * step);
    await page.waitForTimeout(60);
    const now = (await read()).top;
    expect(now, `step ${step}`).toBeLessThan(top);
    top = now;
  }
  await page.mouse.up();
  await page.waitForTimeout(500);
  expect(Math.abs((await read()).top - top)).toBeLessThan(2);
  expect(start.top - top).toBeGreaterThan(1000);
  await expect(view).not.toHaveAttribute("data-following");

  // The browser holds the text again: the hand is off the bar.
  expect(await view.evaluate((el) => getComputedStyle(el).overflowAnchor)).toBe("auto");
});

// Cmd+Up and Cmd+Down do the same on a Mac; the headless shell doesn't know them.
for (const turns of [WHOLE, LONG])
  test(`Home and End go all the way, the first time too, in ${turns} messages`, async ({
    page,
  }) => {
    const view = await open(page, turns);
    const room = () =>
      view.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight - el.scrollTop]);
    await view.focus();
    for (let n = 0; n < 3; n += 1) {
      await page.keyboard.press("Home");
      await page.waitForTimeout(1500);
      // Older messages that join there hold the text.
      if (turns === WHOLE || n > 0) expect((await room())[0]).toBe(0);
      await page.keyboard.press("End");
      await page.waitForTimeout(1500);
      expect((await room())[1]).toBeLessThan(2);
      await expect(view).toHaveAttribute("data-following", "");
    }
  });
