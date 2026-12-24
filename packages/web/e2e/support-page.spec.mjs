/**
 * The Support workbench's page in the app's window. Its questions are made up here, in the
 * browser: what a page does with them is what is looked at.
 *
 * - Given no question, then the box to ask is all there is; an example fills it and has the focus.
 * - Given questions, when one is opened, then the window's row has its title and the way
 *   back; a reload stays on it; and on the way back its row has the focus again.
 * - And the person's words stand at the column's end, the answer at its start, and the box to go on
 *   is as wide as both and at the window's foot, at every width and at the largest text, with
 *   nothing wider than the window.
 * - And an answer that came while another app was in front stays new until it is looked at.
 * - And Escape closes a source that is open before it leads back.
 * - And on a phone a row keeps its title, its state and its time.
 * - And the page speaks the app's language, also when that changes while it is open.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { standInBridge } from "./shell-pages.mjs";

const at = "2026-10-14T08:00:00Z";
const question = (id, title, status, more = {}) => ({
  id,
  title,
  status,
  sessionId: `session-${id}`,
  error: null,
  createdAt: at,
  updatedAt: at,
  messages: [
    { role: "user", text: title, at },
    ...(status === "answered"
      ? [{ role: "assistant", text: "填写它的地址和密钥。[1](https://example.com/docs)", at }]
      : []),
  ],
  ...more,
});
const QUESTIONS = [
  question("a", "怎样接入自己的模型，并让所有对话都默认使用它而不是现在的那一个？", "answered"),
  question("b", "上传大于 50 MB 的文件会怎样？", "failed", { error: "模型服务没有响应。" }),
];

test.use({ viewport: { width: 1440, height: 860 }, locale: "zh-CN" });
test.describe.configure({ timeout: 180_000 });

async function open(page, tickets, prefs = {}) {
  await page.addInitScript(standInBridge, "darwin");
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, {
    initialPasswordBannerDismissed: true,
    lang: "zh",
    textSize: "m",
    ...prefs,
  });
  await page.route(/\/workbenches\/support\/api\/tickets/, (route) =>
    route.fulfill({ json: { tickets } }),
  );
  await page.goto("/apps?app=penguin_support%2Fsupport");
  return {
    row: page.locator('[data-slot="page-bar-row"]').filter({ visible: true }),
    frame: page.frameLocator("[data-window]:not([inert]) iframe"),
  };
}

test("with no question the box to ask is all there is, and an example fills it", async ({
  page,
}) => {
  const { row, frame } = await open(page, []);
  const box = frame.getByRole("textbox", { name: "你的问题" });
  await expect(box).toBeVisible({ timeout: 60_000 });
  await expect(row.locator("h1")).toHaveText("客服工作台");
  await expect(row.getByRole("button", { name: "新建问题" })).toHaveCount(0);
  await expect(frame.getByRole("searchbox")).toHaveCount(0);
  await expect(frame.getByRole("combobox")).toHaveCount(0);
  await frame.getByRole("button", { name: "怎样接入自己的模型？" }).click();
  await expect(box).toHaveValue("怎样接入自己的模型？");
  await expect(box).toBeFocused();
});

test("a question opens under the window's row, stays through a reload and leads back", async ({
  page,
}) => {
  const { row, frame } = await open(page, QUESTIONS);
  const line = frame.getByRole("button", { name: QUESTIONS[1].title });
  await expect(line).toContainText("未能回答", { timeout: 60_000 });
  await expect(line).toContainText("模型服务没有响应。");
  // A row that is a button answers to the pointer by the library's own hover.
  const ground = () => line.evaluate((el) => getComputedStyle(el).backgroundColor);
  const rest = await ground();
  await line.hover();
  await expect.poll(ground).not.toBe(rest);
  await line.focus();
  await page.keyboard.press("Enter");
  await expect(row.locator("h1")).toContainText(QUESTIONS[1].title);
  await expect(frame.getByText("模型服务没有响应。")).toBeVisible();
  await expect(frame.getByRole("button", { name: "重新提问" })).toBeVisible();
  await page.reload();
  await expect(row.locator("h1")).toContainText(QUESTIONS[1].title, { timeout: 60_000 });
  await row.getByRole("button", { name: "所有问题" }).click();
  await expect(line).toBeFocused();
  await expect(row.getByRole("button", { name: "新建问题" })).toBeVisible();
});

test("Escape closes a source first, and only then leads back", async ({ page }) => {
  const { frame } = await open(page, QUESTIONS);
  await frame.getByRole("button", { name: QUESTIONS[0].title }).click({ timeout: 60_000 });
  const source = frame.locator('a[href="https://example.com/docs"]').first();
  await frame.locator('[data-slot="citation-trigger"]').click();
  await expect(source).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(source).toBeHidden();
  await expect(frame.getByRole("textbox", { name: "补充信息或继续追问" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(frame.getByRole("button", { name: QUESTIONS[0].title })).toBeFocused();
});

test("an answer that comes while another app is in front stays new until it is looked at", async ({
  page,
}) => {
  const asked = question("c", "潮汐表怎样每天自动更新？", "running");
  const tickets = [asked];
  const { frame } = await open(page, tickets);
  const reads = [];
  await page.route(/\/workbenches\/support\/api\/tickets\/c$/, (route) => {
    reads.push(route.request().postDataJSON());
    delete tickets[0].unread;
    return route.fulfill({ json: tickets[0] });
  });
  await frame.getByRole("button", { name: asked.title }).click({ timeout: 60_000 });
  await expect(frame.getByText("可以离开这个页面")).toBeVisible();
  // The grid of the App Center lies over the window now; the page runs on behind it.
  await page
    .getByRole("link", { name: /^应用中心/ })
    .first()
    .click();
  const window = page.locator("[data-window][inert] iframe");
  await expect(window).toHaveCount(1);
  tickets[0] = { ...question("c", asked.title, "answered"), unread: true };
  await expect(window.contentFrame().getByText("填写它的地址和密钥。")).toHaveCount(1, {
    timeout: 20_000,
  });
  await page.waitForTimeout(2500);
  expect(reads).toEqual([]);
  await page.locator('[data-app-row="penguin_support/support"]').first().click();
  await expect.poll(() => reads).toEqual([{ action: "read" }]);
});

for (const textSize of ["m", "xl"]) {
  test(`a conversation keeps one column at every width, text ${textSize}`, async ({ page }) => {
    const { frame } = await open(page, QUESTIONS, { textSize });
    await frame.getByRole("button", { name: QUESTIONS[0].title }).click({ timeout: 60_000 });
    const box = frame.getByRole("textbox", { name: "补充信息或继续追问" });
    for (const width of [1440, 1000, 700, 390]) {
      await page.setViewportSize({ width, height: 700 });
      await expect(box).toBeVisible();
      const edges = () =>
        frame.locator(":root").evaluate((root) => {
          const of = (selector) => root.querySelector(selector).getBoundingClientRect();
          const [own, answer, field] = [
            '[data-slot="message"][data-align="end"] [data-slot="bubble"]',
            '[data-slot="message"][data-align="start"]',
            '[data-slot="prompt-input"]',
          ].map(of);
          return {
            over: root.scrollWidth - root.clientWidth,
            end: Math.abs(own.right - field.right) < 2,
            start: Math.abs(answer.left - field.left) < 2,
            inside: own.left >= answer.left - 1,
            foot: field.bottom <= innerHeight && innerHeight - field.bottom < 40,
          };
        });
      await expect
        .poll(edges, { message: `at ${width}` })
        .toEqual({ over: 0, end: true, start: true, inside: true, foot: true });
    }
  });
}

test("on a phone a row keeps its title, its state and its time on the card", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { frame } = await open(page, QUESTIONS);
  const line = frame.getByRole("button", { name: QUESTIONS[1].title });
  await expect(line).toBeVisible({ timeout: 60_000 });
  const card = await line.boundingBox();
  for (const part of [QUESTIONS[1].title, "未能回答"]) {
    const box = await line.getByText(part).boundingBox();
    expect(box.width, part).toBeGreaterThan(40);
    expect(box.x + box.width, part).toBeLessThan(card.x + card.width);
  }
  const time = await line.locator("time").boundingBox();
  expect(time.x).toBeGreaterThan(card.x + card.width / 2);
});

test("the page speaks the app's language, also when it changes while the page is open", async ({
  page,
}) => {
  const { frame } = await open(page, QUESTIONS, { lang: "en" });
  await expect(frame.getByText("No answer")).toBeVisible({ timeout: 60_000 });
  await frame.locator(":root").evaluate((root) => root.setAttribute("lang", "zh-CN"));
  await expect(frame.getByText("未能回答")).toBeVisible();
});
