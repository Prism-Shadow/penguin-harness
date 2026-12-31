/**
 * The scrollbar of a conversation that was just opened, dragged up from the end: the view goes with
 * the hand and stays where it is let go. Rows above the view come and go on the way, and none of them
 * may put it back.
 *
 * The keys for the top and the end go all the way, the first time too, when rows that were never
 * mounted get their height on the way. They go there once: what moves the view after that is not
 * taken back.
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
let project;

const post = async (page, url, data) => {
  const response = await page.request.post(url, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
};

/** The page of a new conversation with `turns` messages. */
async function conversation(page, turns) {
  const { session } = await post(page, `${project}/agents/default_agent/sessions`, {
    ...MODEL,
    approvalMode: "allow-all",
  });
  const url = `${BASE}/api/sessions/${session.sessionId}`;
  for (let n = 1; n <= turns; n += 1) {
    await post(page, `${url}/tasks`, { input: [{ type: "text", text: `Passage ${n}.` }] });
    const status = async () => (await (await page.request.get(url)).json()).session.status;
    await expect.poll(status, { timeout: 30_000, intervals: [50] }).toBe("idle");
  }
  return `${BASE}/chat/${session.sessionId}`;
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await browser.newPage();
  await provisionAndLogin(page.request, USER, PASSWORD);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  for (const turns of [LONG, WHOLE]) sessions[turns] = await conversation(page, turns);
  await page.close();
});

async function open(page, turns, url = sessions[turns]) {
  await login(page.request, USER, PASSWORD);
  await page.goto(url);
  const last = page.getByText(`Passage ${turns}.`, { exact: true });
  await expect(last).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  return page.locator('[data-find-region="conversation"]');
}

/** How far the view is from the top and from the end. */
const room = (view) =>
  view.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight - el.scrollTop]);

async function expectAtEnd(view) {
  expect((await room(view))[1]).toBeLessThan(2);
  await expect(view).toHaveAttribute("data-following", "");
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
    await view.focus();
    for (let n = 0; n < 3; n += 1) {
      await page.keyboard.press("Home");
      await page.waitForTimeout(1500);
      // Older messages that join there hold the text.
      if (turns === WHOLE || n > 0) expect((await room(view))[0]).toBe(0);
      await page.keyboard.press("End");
      await page.waitForTimeout(1500);
      await expectAtEnd(view);
    }
  });

test("End goes all the way in a slow browser", async ({ page }) => {
  test.setTimeout(120_000);
  const view = await open(page, LONG);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await view.focus();
  for (let n = 0; n < 6; n += 1) {
    for (let k = 0; k < 3; k += 1) {
      await page.keyboard.press("Home");
      await page.waitForTimeout(700);
    }
    await page.keyboard.press("End");
    // A key that asks for nothing new, while rows are still measured.
    await page.waitForTimeout(350);
    await page.keyboard.press(n % 2 === 0 ? "Shift" : "End");
    await page.waitForTimeout(3000);
    await expectAtEnd(view);
  }
});

for (const turns of [1, WHOLE])
  test(`Home at the top doesn't bring the view back from a message sent later, after ${turns}`, async ({
    page,
  }) => {
    await login(page.request, USER, PASSWORD);
    const view = await open(page, turns, await conversation(page, turns));
    await view.focus();
    for (let n = 0; n < 2; n += 1) {
      await page.keyboard.press("Home");
      await page.waitForTimeout(1000);
    }
    expect((await room(view))[0]).toBe(0);
    for (const text of ["One more.", "And another."]) {
      const box = page.locator("textarea").last();
      await box.fill(text);
      await box.press("Enter");
      await expect(page.getByText(text, { exact: true }).last()).toBeVisible();
      await page.waitForTimeout(2000);
      await expectAtEnd(view);
    }
    expect((await room(view))[0]).toBeGreaterThan(0);
  });
