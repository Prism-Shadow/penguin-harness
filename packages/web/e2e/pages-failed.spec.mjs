/**
 * A read that a page, or a part of it, stands on fails.
 *
 * - Given that read fails, when the page is opened, then it names what is missing in that part's place,
 *   with Retry, and nothing is grey for good or called empty.
 * - Given Retry is pressed from the keyboard, when the read fails again, then the button keeps the
 *   focus; when it succeeds, then the alert goes, the content comes and the focus stays in the page.
 * - Given nobody presses Retry, when the server answers again, then the alert goes by itself.
 * - Given one group of an Agent's memories can't be read, then that group says so and isn't called empty.
 * - Given the calendar can't be read, then nothing says that none is planned.
 * - Given a schedule is switched and the list can't be read again, then its row shows the server's answer.
 * - Given the company's employees can't be read, then the ticket board and the calendar still stand.
 * - Given a conversation's messages can't be read, when Retry is pressed from the keyboard, then it
 *   keeps the focus and its width until the next refusal, the page's own tries don't show on it, and
 *   when the messages come the focus stays in the page.
 * - Given someone who is no administrator opens the machines, then the page says whose it is.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, provisionAndLogin, userFor } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { shellPages } from "./shell-pages.mjs";

const REFUSED = { status: 500, body: { error: { code: "internal", message: "out of order" } } };
/** The longest wait between two reads in the first quarter of a minute, and some. */
const BY_ITSELF = { timeout: 25_000 };
const AGENT = "/agents/default_agent";
const ORG = /\/organizations\/folding/.source;

/** What each page stands on: its address (or its name in `shellPages`), the read, and what it says. */
const PAGES = [
  { of: "usage", read: /\/usage(\?|$)/, says: "无法加载成本数据" },
  { of: "machines", read: /\/machines(\?|$)/, says: "无法加载机器列表" },
  {
    path: "/models?projectSettings=multimodal",
    read: /\/voice-polish\/settings/,
    http: true,
    says: "无法加载语音输入设置",
  },
  { path: `${AGENT}?tab=vault`, read: /\/vault$/, says: "无法加载密钥保险柜" },
  { path: `${AGENT}?tab=memory`, read: /\/default_agent\/memory(\?|$)/, says: "无法加载记忆" },
  { path: `${AGENT}?tab=schedules`, read: /default_agent\/schedules/, says: "无法加载定时任务" },
  { path: `${AGENT}?tab=api`, read: /\/default_agent\/api$/, says: "无法加载 API 设置" },
  {
    path: `${AGENT}?tab=plugins`,
    read: /default_agent\/plugins/,
    says: "无法加载这个 Agent 的插件",
  },
  { of: "company finance", read: new RegExp(`${ORG}/finance`), says: "无法加载财务数据" },
  { of: "company chart", read: new RegExp(`${ORG}/chart`), says: "无法加载组织图" },
  { of: "company tickets", read: new RegExp(`${ORG}/tickets`), says: "无法加载工单看板" },
  { of: "company calendar", read: new RegExp(`${ORG}/calendar`), says: "无法加载日历" },
  { of: "company handbook", read: new RegExp(`${ORG}/handbook/files`), says: "手册加载失败" },
  {
    of: "company channels/release",
    read: new RegExp(`${ORG}/channels/release/messages`),
    says: "无法加载这个频道的消息",
  },
];

/** Refuses a read, over the socket or, for the few that go beside it, over HTTP; ends it when called. */
async function refuse(page, socket, { read, http }) {
  if (!http) return socket.answer("GET", read, REFUSED);
  const refused = (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: REFUSED.status, json: REFUSED.body })
      : route.fallback();
  await page.route(read, refused);
  return () => page.unroute(read, refused);
}

/** Signs in as the administrator, whose pages these all are, with the socket whose calls a case refuses. */
async function start(page, { of, path }) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const entry = (await shellPages(page, ADMIN_ID, ADMIN_PASSWORD)).find((one) => one.name === of);
  await setAccountPrefs(page.request, { workMode: entry?.mode ?? "dev" });
  return { socket: await watchSocket(page), path: entry?.path ?? path };
}

const failed = (page, says) => page.locator("[data-read-failed]").filter({ hasText: says });
const retryIn = (place) => place.getByRole("button", { name: "重试" });
/** What is grey in the page itself or in a dialog over it. */
const grey = (page) =>
  page
    .locator('main [data-slot="skeleton"], [role="dialog"] [data-slot="skeleton"]')
    .filter({ visible: true });

for (const one of PAGES) {
  test(`${one.of ?? one.path}: a failed read is said, and Retry brings the page`, async ({
    page,
  }) => {
    const { socket, path } = await start(page, one);
    const works = await refuse(page, socket, one);
    await page.goto(path);
    const alert = failed(page, one.says);
    await expect(alert).toBeVisible({ timeout: 30_000 });
    await expect(grey(page)).toHaveCount(0);

    const retry = retryIn(alert);
    await retry.focus();
    await page.keyboard.press("Enter");
    await expect(retry).toHaveAttribute("aria-disabled", "true");
    await expect(retry).not.toHaveAttribute("aria-disabled", "true");
    await expect(retry).toBeFocused();
    await works();
    await page.keyboard.press("Enter");
    await expect(alert).toHaveCount(0);
    await expect(grey(page)).toHaveCount(0);
    expect(
      await page.evaluate(() => document.activeElement?.closest('main, [role="dialog"]') !== null),
      "the focus is still in the page",
    ).toBe(true);
  });
}

test("a failed read is asked for again by itself", async ({ page }) => {
  const { socket, path } = await start(page, { of: "usage" });
  const works = socket.answer("GET", /\/usage(\?|$)/, REFUSED);
  await page.goto(path);
  const alert = failed(page, "无法加载成本数据");
  await expect(alert).toBeVisible({ timeout: 30_000 });
  works();
  await expect(alert).toHaveCount(0, BY_ITSELF);
  await expect(grey(page)).toHaveCount(0);
});

test("a group of memories that can't be read isn't called empty", async ({ page }) => {
  const { socket, path } = await start(page, { path: `${AGENT}?tab=memory` });
  const works = socket.answer("GET", /\/default_agent\/memory\/scopes\/[^/]+\/files/, REFUSED);
  await page.goto(path);
  const alert = failed(page, "无法加载这一组记忆").first();
  await expect(alert).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("main").getByText(/还没有.*记忆/)).toHaveCount(0);
  works();
  await retryIn(alert).click();
  await expect(alert).toHaveCount(0);
  await expect(
    page
      .locator("main")
      .getByText(/还没有.*记忆/)
      .first(),
  ).toBeVisible();
});

test("a calendar that can't be read never says that nothing is planned", async ({
  page,
}) => {
  const { socket, path } = await start(page, { of: "company calendar" });
  const works = socket.answer("GET", new RegExp(`${ORG}/calendar`), REFUSED);
  await page.goto(path);
  const alert = failed(page, "无法加载日历");
  await expect(alert).toBeVisible({ timeout: 30_000 });
  const nothing = page.getByText("例如每天早上检查看板");
  await expect(nothing).toHaveCount(0);
  works();
  await retryIn(alert).click();
  await expect(nothing).toBeVisible();
});
  await expect(employee).toBeVisible();
  await expect(employee).not.toContainText("还没有日程");
  works();
  await retryIn(alert).click();
  await expect(employee).toContainText("还没有日程");
});

test("a switched schedule shows the server's answer when the list can't be read after it", async ({
  page,
}) => {
  const { socket } = await start(page, {});
  const { projects } = await (await page.request.get("/api/projects")).json();
  const name = `nightly${Date.now()}`;
  const made = await page.request.post(`/api/projects/${projects[0].projectId}${AGENT}/schedules`, {
    data: { name, prompt: "Say hello", enabled: true, startAt: "2099-01-01T09:00:00.000Z" },
  });
  expect(made.ok(), await made.text()).toBe(true);
  await page.goto(`${AGENT}?tab=schedules`);
  const toggle = page.getByRole("switch", { name: new RegExp(name) });
  await expect(toggle).toBeChecked({ timeout: 30_000 });
  socket.answer("GET", /default_agent\/schedules/, REFUSED);
  await toggle.click();
  await expect(failed(page, "刷新失败，显示的是上次读取的数据")).toBeVisible();
  await expect(toggle).not.toBeChecked();
});

test("without the employees the ticket board and the calendar still stand", async ({ page }) => {
  const { socket, path } = await start(page, { of: "company tickets" });
  socket.answer("GET", new RegExp(`${ORG}/chart`), REFUSED);
  await page.goto(path);
  await expect(failed(page, "无法加载员工列表")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("进行中", { exact: true }).first()).toBeVisible();
  await expect(grey(page)).toHaveCount(0);
  await page.goto(path.replace("tickets", "calendar"));
  await expect(failed(page, "无法加载员工列表")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-cal-week]").first()).toBeVisible();
});

test("Retry keeps the focus while a conversation's messages are read again", async ({ page }) => {
  const { socket, path } = await start(page, { of: "conversation" });
  let broken = true;
  let asked = 0;
  socket.onCall((call) => {
    if (!broken || !/\/sessions\/[^/]+\/history/.test(call.path)) return;
    asked += 1;
    socket.silence(call);
    setTimeout(() => socket.emit(call.path, "error", REFUSED.body.error), 150);
  });
  await page.goto(path);
  const retry = retryIn(page.locator("main"));
  await expect(retry).toBeVisible({ timeout: 30_000 });
  const { width } = await retry.boundingBox();

  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(retry).toHaveAttribute("aria-disabled", "true");
  expect((await retry.boundingBox()).width).toBe(width);
  await expect(retry).not.toHaveAttribute("aria-disabled", "true");
  await expect(retry).toBeFocused();

  await retry.evaluate((el) => {
    window.changed = 0;
    new MutationObserver(() => (window.changed += 1)).observe(el, {
      attributes: true,
      attributeFilter: ["aria-disabled", "disabled"],
    });
  });
  const before = asked;
  await expect.poll(() => asked, BY_ITSELF).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.changed)).toBe(0);
  await expect(retry).toBeFocused();

  broken = false;
  await page.keyboard.press("Enter");
  await expect(retry).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest("main") !== null))
    .toBe(true);
});

test("the machines page tells who is no administrator whose it is", async ({ page }) => {
  await provisionAndLogin(page.request, userFor("no_machines"), "password123");
  await page.goto("/machines");
  await expect(page.locator("main").getByText("只有管理员可以管理机器。")).toBeVisible({
    timeout: 30_000,
  });
  await expect(grey(page)).toHaveCount(0);
});
