/**
 * The Settings pages as they are laid out, in a browser.
 *
 * - Given any category or page under one, its top is the same: the icon at one size, centred on the
 *   title and not on the line under it, the title at one size and one height.
 * - Given a page longer than the pane, at any width, the rows at its edges are faded, not cut:
 *   at the bottom from the start, under the bar once scrolled.
 * - Given the narrowest phone, the list of settings keeps clear of the screen's edges, and nothing
 *   on any page runs past them.
 * - Given any word a page shows for a setting, searching for it and opening the first result lands
 *   on the page with that row on screen.
 * - Given a storage cleanup, it has an address of its own: a link opens it, back returns to the
 *   Storage part where it was scrolled, and forward to the choice as it was made.
 * - Given Settings reloaded, Esc still returns to the page it was opened from.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const BROWSER = "@penguinharness/browser-automation";

const PAGES = [
  "account",
  "usage",
  "conversations",
  "conversations/archived",
  "conversations/storage/temporary-files",
  "conversations/storage/old-chats",
  "conversations/storage/all-chats",
  "general",
  "appearance",
  "notifications",
  "keyboard",
  "users",
  "sandbox",
  "network",
  "backup",
  "plugins",
  "plugins/sources",
  "plugins/requests",
  `plugins/${encodeURIComponent(BROWSER)}`,
  "developer",
  "about",
];

test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
});

/** Moves within the app, so a sweep is one page load: the router follows a popstate. */
async function go(page, path) {
  await page.evaluate((to) => {
    history.pushState(null, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

const middle = (box) => box.y + box.height / 2;

test("every page has the same top", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`${BASE}/settings/account`);
  /** Where the title and icon stand, by page. */
  const tops = new Map();
  for (const path of PAGES) {
    await go(page, `/settings/${path}`);
    await expect(page).toHaveURL(
      (url) => decodeURIComponent(url.pathname) === `/settings/${decodeURIComponent(path)}`,
    );
    const title = page.locator("h1");
    await expect(title).toHaveCount(1);
    const icon = page.locator('[data-slot="settings-hero-media"] svg').first();
    await expect(icon).toBeVisible();
    const [t, i] = [await title.boundingBox(), await icon.boundingBox()];
    expect(Math.abs(middle(t) - middle(i)), `${path}: icon beside its title`).toBeLessThan(2);
    const size = await title.evaluate((e) => getComputedStyle(e).fontSize);
    tops.set(path, { x: t.x, top: `${Math.round(t.y)} ${Math.round(i.width)} ${size}` });
  }
  const all = [...tops.values()];
  expect([...new Set(all.map((p) => p.top))], JSON.stringify([...tops])).toHaveLength(1);
  // Archived chats scrolls inside its page, so it has no room for a scrollbar beside the page.
  const [left, right] = [Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x))];
  expect(right - left, JSON.stringify([...tops])).toBeLessThanOrEqual(6);
});

for (const width of [320, 1280]) {
  test(`a long page's rows fade at its edges at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(`${BASE}/settings/keyboard`);
    const frame = page.locator('[data-settings-page] [data-slot="page-frame"]');
    await expect(page.locator("h1")).toBeVisible();
    const fade = (side) =>
      frame.evaluate(
        (e, name) => Number.parseFloat(getComputedStyle(e).getPropertyValue(name)),
        `--scroll-fade-${side}`,
      );
    await expect.poll(() => fade("b")).toBeGreaterThan(16);
    expect(await fade("t")).toBe(0);
    await frame.evaluate((e) => (e.scrollTop = 200));
    await expect.poll(() => fade("t")).toBeGreaterThan(16);
    await frame.evaluate((e) => (e.scrollTop = e.scrollHeight));
    await expect.poll(() => fade("b")).toBe(0);
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true });

  test("nothing touches the screen's edges or runs past them", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto(`${BASE}/settings`);
    const row = page.locator('nav a[href="/settings/account"]');
    await expect(row).toBeVisible();
    const box = await row.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(12);
    expect(box.x + box.width).toBeLessThanOrEqual(320 - 12);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const path of PAGES) {
      await go(page, `/settings/${path}`);
      await expect(page.locator('[data-slot="settings-hero-media"] svg').first()).toBeVisible();
      const past = await page.evaluate(() =>
        [
          document.scrollingElement,
          ...document.querySelectorAll(
            "[data-settings-page], [data-settings-page] [data-slot=page-frame]",
          ),
        ]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => `${e.tagName} ${e.scrollWidth} > ${e.clientWidth}`),
      );
      expect(past, path).toEqual([]);
    }
  });
});

test("what search finds is on screen once opened", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`${BASE}/settings/account`);
  const field = page.locator('[data-sidebar] input[type="search"], [data-sidebar] input').first();
  for (const [word, anchor] of [
    ["头像", "avatar"],
    ["系统权限", "notification-permission"],
    ["代理地址", "proxy-address"],
    ["每位用户运行的终端数", "limit-terminals"],
    ["单条消息附件合计", "upload-total"],
    ["导入 Trace", "import-trace"],
    ["GitHub", "links"],
    ["更新日志", "release-notes"],
    ["允许 Chrome 扩展连接", "chrome-extension"],
    ["插件镜像", "field:plugin-mirrors.mirrors"],
    ["存储空间", "storage"],
  ]) {
    await field.fill(word);
    await expect(
      page.locator(`nav a[href$="#${anchor}"], ul a[href$="#${anchor}"]`).first(),
    ).toBeVisible();
    await page.locator(`a[href$="#${anchor}"]`).first().click();
    const row = page.locator(`[data-settings-anchor="${anchor}"]`);
    await expect(row, word).toBeInViewport();
    await field.fill("");
  }
});

test("a storage cleanup is a page: linked to, left and come back to as it was", async ({
  page,
}) => {
  await page.goto(`${BASE}/settings/conversations#storage`);
  const row = page.locator('[data-settings-anchor="all-chats"]');
  await row.scrollIntoViewIfNeeded();
  const frame = page.locator('[data-settings-page] [data-slot="page-frame"]');
  const before = await frame.evaluate((e) => e.scrollTop);
  await row.click();
  await expect(page).toHaveURL(/\/settings\/conversations\/storage\/all-chats$/);
  const days = page.locator('[data-slot="storage-review"] input[type="number"]');
  await days.fill("12");
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/conversations#storage$/);
  await expect.poll(() => frame.evaluate((e) => e.scrollTop)).toBeGreaterThanOrEqual(before - 1);
  await page.goForward();
  await expect(days).toHaveValue("12");
  await page.reload();
  await expect(page.locator('nav[data-slot="breadcrumb"] a')).toHaveAttribute(
    "href",
    "/settings/conversations",
  );
});

test("Esc returns to where Settings was opened from, also after a reload", async ({ page }) => {
  await page.goto(`${BASE}/models`);
  await go(page, "/settings/general");
  await expect(page.locator("h1")).toHaveText(/通用|General/);
  await page.reload();
  await expect(page.locator("h1")).toHaveText(/通用|General/);
  await page.locator("h1").click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/models$/);
});
