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
  // The wheel turns what is under the pointer, and the message it was on may be under the header now.
  await page.mouse.move(CLEAR.x, CLEAR.y);
  await expect(async () => {
    await page.mouse.wheel(0, step);
    await page.waitForTimeout(30);
    await expect(message(page, n)).toBeInViewport({ timeout: 1 });
  }).toPass({ timeout: 60_000, intervals: [1] });
}

/** In whole pixels: at a part of one Chromium starts no selection on some lines. */
const middle = async (locator) => {
  const { x, y, width, height } = await locator.boundingBox();
  return [Math.round(x + width / 2), Math.round(y + height / 2)];
};

/** The middle of message `n`, brought to where neither the header nor the message box covers it. */
async function centred(page, n) {
  await message(page, n).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(200);
  return middle(message(page, n));
}

test("a drag with the wheel, over older messages that join on the way", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const [x, y] = await middle(message(page, TURNS));
  await page.mouse.move(x + 20, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 10, { steps: 3 });
  await wheelTo(page, 53, -600);
  const [toX, toY] = await centred(page, 53);
  const before = (await message(page, 53).boundingBox()).y;
  // From before its first letter on.
  await page.mouse.move(toX - 120, toY - 4, { steps: 3 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  expectWhole(await copied(page), 54, TURNS - 1);

  // What came in for that is gone again, and the text on the screen stays where it is.
  await expect(message(page, 65)).toHaveCount(0);
  expect((await message(page, 53).boundingBox()).y).toBeCloseTo(before, 0);
});

test("a drag of which a busy page is told only after its first row has gone", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    window.isTold = true;
    const hold = (event) => window.isTold || event.stopImmediatePropagation();
    document.addEventListener("selectionchange", hold, true);
  });
  await open(page);
  const [x, y] = await middle(message(page, TURNS));
  await page.evaluate(() => (window.isTold = false));
  await page.mouse.move(x + 20, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 10, { steps: 3 });
  await wheelTo(page, 66, -600);
  await expect(message(page, TURNS)).toHaveCount(0);
  await page.evaluate(() => {
    window.isTold = true;
    document.dispatchEvent(new Event("selectionchange"));
  });
  const [toX, toY] = await centred(page, 66);
  await page.mouse.move(toX - 120, toY - 4, { steps: 3 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  expectWhole(await copied(page), 67, TURNS - 1);
});

test("select all", async ({ page }) => {
  await open(page);
  await transcript(page).click({ position: CLEAR });
  await page.keyboard.press(`${MOD}+a`);
  expect(await copied(page)).toEqual(numbers(TURNS - LOADED + 1, TURNS));
  await page.waitForTimeout(500);
  expect(await copied(page)).toEqual(numbers(TURNS - LOADED + 1, TURNS));
});

/** Selects up to the middle of message `n`, which is in view or near it. */
async function pressWithShift(page, n) {
  const at = await centred(page, n);
  await page.keyboard.down("Shift");
  await page.mouse.click(...at);
  await page.keyboard.up("Shift");
  await page.mouse.move(CLEAR.x, CLEAR.y + 100);
}

test("a press with Shift, far from the first one", async ({ page }) => {
  await open(page);
  const [x, y] = await middle(message(page, TURNS));
  await page.mouse.click(x, y);
  await wheelTo(page, 63, -400);
  await expect(message(page, TURNS - 5)).toHaveCount(0);
  await pressWithShift(page, 63);
  expectWhole(await copied(page), 64, TURNS - 1);

  // The menu's own row, pressed on the half of the message that is selected.
  const text = await page.evaluate(() => navigator.clipboard.readText());
  await page.evaluate(() => navigator.clipboard.writeText("(cleared)"));
  const [atX, atY] = await middle(message(page, 63));
  await page.mouse.click(atX + 15, atY, { button: "right" });
  await page.getByRole("menuitem", { name: "复制", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()), { timeout: 20_000 })
    .toBe(text);
});

/** The text that is selected in the transcript, and what a copy of it gives. */
const selected = (page) => page.evaluate(() => document.getSelection().toString());
const clip = async (page) => {
  await copied(page);
  return page.evaluate(() => navigator.clipboard.readText());
};

test("the text is the one a page with every row on it gives, from letter to letter", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  const [x, y] = await middle(message(page, TURNS));
  await page.mouse.click(x + 10, y);
  const caret = await page.evaluate(() => document.getSelection().anchorOffset);
  await wheelTo(page, 63, -400);
  await pressWithShift(page, 63);
  const far = await clip(page);
  const start = await page.evaluate(() => document.getSelection().focusOffset);
  expect(far.length).toBeGreaterThan(500);

  // Neither end is on the page now; then the one it began at is again, and at its letter.
  await wheelTo(page, 72, 400);
  await expect(message(page, 63)).toHaveCount(0);
  await expect(message(page, TURNS)).toHaveCount(0);
  expect(await clip(page)).toBe(far);
  await wheelTo(page, TURNS, 400);
  expect(await clip(page)).toBe(far);
  expect(far.endsWith(await selected(page))).toBe(true);

  // The find bar has every row mounted.
  await page.keyboard.press(`${MOD}+f`);
  await page.keyboard.type(`Passage ${TURNS}`);
  await expect(message(page, 63)).toHaveCount(1);
  const [first, last] = [message(page, 63), message(page, TURNS)];
  await first.evaluate((el) => (window.first = el));
  expect(
    await last.evaluate(
      (el, [from, to]) => {
        const text = (at) => document.createTreeWalker(at, NodeFilter.SHOW_TEXT).nextNode();
        const selection = document.getSelection();
        selection.setBaseAndExtent(text(window.first), from, text(el), to);
        return selection.toString();
      },
      [start, caret],
    ),
  ).toBe(far);
});

test("a new selection has nothing of the one before", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await page.mouse.click(...(await middle(message(page, TURNS))));
  await wheelTo(page, 63, -400);
  await pressWithShift(page, 63);
  await wheelTo(page, 70, 400);
  await expect(message(page, 63)).toHaveCount(0);
  await expect(message(page, TURNS)).toHaveCount(0);
  const [x, y] = await centred(page, 70);

  await page.mouse.dblclick(x - 15, y);
  expect(await clip(page)).toBe("Passage");
  // Both old rows come by again.
  await page.mouse.move(CLEAR.x, CLEAR.y + 100);
  await wheelTo(page, 63, -400);
  await wheelTo(page, TURNS, 400);
  expect(await clip(page)).toBe("Passage");
  await wheelTo(page, 70, -400);
  expect(await selected(page)).toBe("Passage");

  // Drawn with the mouse, from beside the word: a press on it would drag it away.
  const [x2, y2] = await centred(page, 70);
  await page.mouse.move(x2 + 30, y2);
  await page.mouse.down();
  await page.mouse.move(x2 - 30, y2, { steps: 4 });
  await page.mouse.up();
  expect("Passage 70.").toContain(await clip(page));
});

for (const [name, press] of [
  ["a click", async (page, x, y) => page.mouse.click(x, y)],
  ["a word selected", async (page, x, y) => page.mouse.dblclick(x, y)],
  [
    "the button held",
    async (page, x, y) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 20, y - 10, { steps: 3 });
    },
  ],
  ["the keyboard in it", async (page) => transcript(page).getByRole("button").last().focus()],
])
  test(`the newest reply, with ${name}, is left by the wheel`, async ({ page }) => {
    await open(page);
    await press(page, ...(await middle(message(page, TURNS))));
    await transcript(page).hover({ position: CLEAR });
    const top = () => transcript(page).evaluate((el) => el.scrollTop);
    let was = await top();
    for (let n = 0; n < 12; n += 1) {
      await page.mouse.wheel(0, -150);
      await page.waitForTimeout(100);
      const now = await top();
      expect(was - now).toBeGreaterThan(100);
      was = now;
    }
    await page.waitForTimeout(500);
    expect(Math.abs((await top()) - was)).toBeLessThan(2);
  });

test("select all, with so many loaded that they come in over several frames", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await transcript(page).hover({ position: CLEAR });
  await wheelTo(page, 1, -3000);
  await page.mouse.click(...(await centred(page, 1)));
  await page.keyboard.press(`${MOD}+a`);
  expect(await copied(page)).toEqual(numbers(1, TURNS));
  await expect(page.getByText("已复制", { exact: true })).toBeVisible();
});

test("a copy that takes several frames ends as the next one begins", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await transcript(page).hover({ position: CLEAR });
  await wheelTo(page, 1, -3000);
  await page.mouse.click(...(await centred(page, 1)));
  const read = () => page.evaluate(() => navigator.clipboard.readText());
  // Noted by the page: on a busy machine the message is gone between two looks from here.
  await page.evaluate(() => {
    window.copies = 0;
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes) if (node.textContent === "正在复制…") window.copies += 1;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const isRunning = async () => {
    await expect.poll(() => page.evaluate(() => window.copies)).toBeGreaterThan(0);
    await page.evaluate(() => (window.copies = 0));
  };
  await page.evaluate(() => navigator.clipboard.writeText("(cleared)"));

  // The same again: each message once.
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press(`${MOD}+c`);
  await isRunning();
  expect(await copied(page)).toEqual(numbers(1, TURNS));
  await expect(page.getByText("已复制", { exact: true })).toHaveCount(1);
  await expect(page.getByText("正在复制…", { exact: true })).toHaveCount(0);

  // A button's text stays, and so does a word.
  const [x, y] = await middle(message(page, 1));
  for (const next of [
    () =>
      message(page, 1).locator("xpath=ancestor::*[@data-stream-block]").getByRole("button").click(),
    async () => {
      await page.mouse.dblclick(x - 15, y);
      await page.keyboard.press(`${MOD}+c`);
    },
  ]) {
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+c`);
    await isRunning();
    await next();
    await expect(page.getByText("正在复制…", { exact: true })).toHaveCount(0);
    await page.waitForTimeout(1500);
    expect(["Passage 1.", "Passage"]).toContain(await read());
  }
});

test("a conversation that is left during a copy gives all of it or nothing", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const copying = page.getByText("正在复制…", { exact: true });
  for (const ms of [0, 60, 120, 180, 240, 320, 400, 500]) {
    await page.goto(`${BASE}/chat/${sessionId}`);
    await expect(message(page, TURNS)).toBeVisible({ timeout: 30_000 });
    await wheelTo(page, 1, -3000);
    await page.mouse.click(...(await centred(page, 1)));
    await page.evaluate(() => navigator.clipboard.writeText("(cleared)"));
    await page.keyboard.press(`${MOD}+a`);
    await page.keyboard.press(`${MOD}+c`);
    await page.waitForTimeout(ms);
    await page.getByText("新建对话", { exact: true }).first().click();
    await expect(copying).toHaveCount(0);
    const text = await page.evaluate(() => navigator.clipboard.readText());
    const got = [...text.matchAll(/Passage (\d+)\./g)].map((match) => Number(match[1]));
    if (text !== "(cleared)") expect(got, `left after ${ms} ms`).toEqual(numbers(1, TURNS));
    const said = text === "(cleared)" ? "没能复制。" : "已复制";
    await expect(page.getByText(said, { exact: true }).last()).toBeVisible();
  }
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

test("the rows change under it: a reply is written at its one end, older ones join over the other", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  await page.getByPlaceholder(/输入消息/).fill("scroll bounce test without an end");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "停止" })).toBeVisible();
  const reply = transcript(page).locator('[data-slot="markdown"]').last();
  await expect(reply).toContainText(/\S{8}/);
  await transcript(page).hover({ position: CLEAR });
  await wheelTo(page, TURNS, -200);
  await page.mouse.click(...(await centred(page, TURNS)));
  await wheelTo(page, 63, -400);
  await pressWithShift(page, 63);
  const before = await clip(page);
  expect(before).toContain("Passage 64.");

  // Older ones come in as the reader goes on, and the reply is longer by then.
  await wheelTo(page, 45, -600);
  await expect(message(page, 63)).toHaveCount(0);
  expect(await clip(page)).toBe(before);
  expect(await isIdle(page)).toBe(false);
  await wheelTo(page, 63, 400);
  expect(await clip(page)).toBe(before);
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

  // The same with the caret in a row that goes.
  await page.mouse.click(...(await middle(message(page, 14))));
  for (let n = 15; n <= 24; n += 1) {
    await post(page, `${BASE}/api/sessions/${session.sessionId}/tasks`, {
      input: [{ type: "text", text: `Passage ${n}.` }],
    });
    await expect(message(page, n)).toBeInViewport({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "停止" })).toHaveCount(0);
    await page.waitForTimeout(150);
  }
  await expect(message(page, 14)).toHaveCount(0);
  expect(await page.evaluate(() => window.pulled)).toEqual([]);
});
