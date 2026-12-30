/**
 * A selection longer than the rows that are mounted is copied whole: only the turns around the view
 * are on the page, and the clipboard has to have the others too, each once and in order.
 *
 * One Session of 80 numbered messages, of which an open loads the newest 20. The clipboard is read,
 * not the screen: a selection that has lost its start looks right on it.
 */
import { test, expect } from "@playwright/test";
import { login, provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const USER = "copyfar";
const PASSWORD = "password123";
const TURNS = 80;
/** What an open loads. */
const LOADED = 20;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const MOD = process.platform === "darwin" ? "Meta" : "Control";

test.use({
  viewport: { width: 1280, height: 720 },
  permissions: ["clipboard-read", "clipboard-write"],
});

let project;
let sessionId;

const post = async (page, url, data) => {
  const response = await page.request.post(url, { data });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
};

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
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
  const { session } = await post(page, `${project}/agents/default_agent/sessions`, {
    ...MODEL,
    approvalMode: "allow-all",
  });
  sessionId = session.sessionId;
  for (let n = 1; n <= TURNS; n += 1) await ask(page, `Passage ${n}.`);
  await page.close();
});

/** In the transcript and on none of its text, nor on the outline at its left. */
const CLEAR = { x: 900, y: 200 };

const isIdle = async (page) =>
  (await (await page.request.get(`${BASE}/api/sessions/${sessionId}`)).json()).session.status ===
  "idle";

async function ask(page, text) {
  await post(page, `${BASE}/api/sessions/${sessionId}/tasks`, { input: [{ type: "text", text }] });
  await expect.poll(() => isIdle(page), { timeout: 30_000, intervals: [50] }).toBe(true);
}

const transcript = (page) => page.locator('[data-find-region="conversation"]');
const message = (page, n) => page.getByText(`Passage ${n}.`, { exact: true });

async function open(page) {
  await login(page.request, USER, PASSWORD);
  await page.goto(`${BASE}/chat/${sessionId}`);
  await expect(message(page, TURNS)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(500);
  // The spec is about rows that are not there.
  await expect(message(page, TURNS - LOADED + 1)).toHaveCount(0);
}

/** The numbers of the messages on the clipboard, in the order they stand there. */
async function copied(page) {
  await page.evaluate(() => navigator.clipboard.writeText("(cleared)"));
  await page.keyboard.press(`${MOD}+c`);
  let text;
  // A very long one is put together a few rows a frame.
  await expect
    .poll(async () => (text = await page.evaluate(() => navigator.clipboard.readText())), {
      timeout: 20_000,
    })
    .not.toBe("(cleared)");
  return [...text.matchAll(/Passage (\d+)\./g)].map((match) => Number(match[1]));
}

const numbers = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** From `from` or before to `to` or after, with none twice, left out or out of order. */
const expectWhole = (got, from, to) => {
  expect(got).toEqual(numbers(got[0], got.at(-1)));
  expect(got[0]).toBeLessThanOrEqual(from);
  expect(got.at(-1)).toBeGreaterThanOrEqual(to);
};

/** Turns the wheel until message `n` is on the page and in view. */
async function wheelTo(page, n, step) {
  await expect(async () => {
    await page.mouse.wheel(0, step);
    await page.waitForTimeout(30);
    await expect(message(page, n)).toBeInViewport({ timeout: 1 });
  }).toPass({ timeout: 60_000, intervals: [1] });
}

const middle = async (locator) => {
  const { x, y, width, height } = await locator.boundingBox();
  return [x + width / 2, y + height / 2];
};

test("a drag with the wheel, over older messages that join on the way", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const [x, y] = await middle(message(page, TURNS));
  await page.mouse.move(x + 20, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 10, { steps: 3 });
  await wheelTo(page, 53, -600);
  const [toX, toY] = await middle(message(page, 53));
  // From before its first letter on.
  await page.mouse.move(toX - 120, toY - 4, { steps: 3 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  expectWhole(await copied(page), 54, TURNS - 1);

  // What came in for that is gone again, and the text on the screen stays where it is.
  await expect(message(page, 65)).toHaveCount(0);
  expect(Math.abs((await middle(message(page, 53)))[1] - toY)).toBeLessThan(1);
});

test("select all", async ({ page }) => {
  await open(page);
  await transcript(page).click({ position: CLEAR });
  await page.keyboard.press(`${MOD}+a`);
  expect(await copied(page)).toEqual(numbers(TURNS - LOADED + 1, TURNS));
  await page.waitForTimeout(500);
  expect(await copied(page)).toEqual(numbers(TURNS - LOADED + 1, TURNS));
});

test("a press with Shift, far from the first one", async ({ page }) => {
  await open(page);
  const [x, y] = await middle(message(page, TURNS));
  await page.mouse.click(x, y);
  await wheelTo(page, 63, -400);
  await expect(message(page, TURNS - 5)).toHaveCount(0);
  const [toX, toY] = await middle(message(page, 63));
  await page.keyboard.down("Shift");
  await page.mouse.click(toX - 120, toY - 4);
  await page.keyboard.up("Shift");
  expectWhole(await copied(page), 64, TURNS - 1);
});

test("the keyboard stays where it was as its row goes far away", async ({ page }) => {
  await open(page);
  const button = transcript(page).getByRole("button").last();
  await button.focus();
  await transcript(page).hover({ position: CLEAR });
  await wheelTo(page, 63, -400);
  await expect(message(page, TURNS - 5)).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("select all, with so many loaded that they come in over several frames", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await transcript(page).hover({ position: CLEAR });
  await wheelTo(page, 1, -3000);
  await page.mouse.click(...(await middle(message(page, 1))));
  await page.keyboard.press(`${MOD}+a`);
  expect(await copied(page)).toEqual(numbers(1, TURNS));
  await expect(page.getByText("已复制", { exact: true })).toBeVisible();
});

test("select all while a reply is written", async ({ page }) => {
  await open(page);
  await page.getByPlaceholder(/输入消息/).fill("scroll bounce test without an end");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "停止" })).toBeVisible();
  await page.waitForTimeout(1000);
  await transcript(page).click({ position: CLEAR });
  await page.keyboard.press(`${MOD}+a`);
  const all = numbers(TURNS - LOADED + 1, TURNS);
  expect(await copied(page)).toEqual(all);
  await page.waitForTimeout(1500);
  expect(await isIdle(page)).toBe(false);
  expect(await copied(page)).toEqual(all);
  await page.request.post(`${BASE}/api/sessions/${sessionId}/abort`);
});

test("the view stays at its end as a conversation gets long enough to let go of rows", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await login(page.request, USER, PASSWORD);
  const { session } = await post(page, `${project}/agents/default_agent/sessions`, {
    ...MODEL,
    approvalMode: "allow-all",
  });
  await page.goto(`${BASE}/chat/${session.sessionId}`);
  // Whatever goes may measure the page, and does so in the middle of the change: while the rows are
  // out and their room is not in yet, the browser would pull the view up.
  await page.evaluate(() => {
    window.pulled = [];
    const { removeChild } = Node.prototype;
    Node.prototype.removeChild = function (child) {
      const box = this.parentElement?.closest?.('[data-find-region="conversation"]');
      const isRow = box && child.dataset?.streamBlock !== undefined;
      const before = isRow ? box.scrollTop : 0;
      const gone = removeChild.call(this, child);
      if (isRow && before - box.scrollTop > 1) window.pulled.push(before - box.scrollTop);
      return gone;
    };
  });
  const field = page.getByPlaceholder(/输入消息/);
  for (let n = 1; n <= 14; n += 1) {
    await field.fill(`Passage ${n}.`);
    await page.keyboard.press("Enter");
    await expect(message(page, n)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "停止" })).toHaveCount(0);
    await page.waitForTimeout(150);
  }
  await expect(message(page, 1)).toHaveCount(0);
  expect(await page.evaluate(() => window.pulled)).toEqual([]);

  // The same with a row that stays far above, as the caret is in it.
  await page.mouse.click(...(await middle(message(page, 14))));
  for (let n = 15; n <= 24; n += 1) {
    await post(page, `${BASE}/api/sessions/${session.sessionId}/tasks`, {
      input: [{ type: "text", text: `Passage ${n}.` }],
    });
    await expect(message(page, n)).toBeInViewport({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "停止" })).toHaveCount(0);
    await page.waitForTimeout(150);
  }
  await expect(message(page, 14)).toHaveCount(1);
  await expect(message(page, 16)).toHaveCount(0);
  expect(await page.evaluate(() => window.pulled)).toEqual([]);
});
