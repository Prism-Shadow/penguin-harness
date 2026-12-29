/**
 * The Settings pages in a browser.
 *
 * - A storage cleanup has an address of its own: a link opens it, back returns to the Storage part
 *   where it was scrolled, and forward to the choice as it was made.
 * - No list on any page has a coloured drawing beside line icons in grey tiles.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { mixedIconLists } from "./one-icon-kind.mjs";
import { BACKEND, withSandboxBackend } from "./sandbox-backend.mjs";

const BASE = process.env.BASE_URL;
const PAGES = [
  "appearance",
  "appearance/customize",
  "chat",
  "keyboard",
  "account",
  "access",
  `access/${encodeURIComponent(BACKEND)}`,
  "storage",
  "storage/archived",
  "storage/storage/temporary-files",
  "storage/storage/old-chats",
  "storage/storage/all-chats",
  "server",
  "general",
];

test.use({
  viewport: { width: 1280, height: 800 },
  contextOptions: { reducedMotion: "reduce" },
});

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await withSandboxBackend(page);
});

/** The title of the page on screen; one that is leaving is marked or inert until it is gone. */
const titleOf = (page) => page.locator("h1:not(:is([inert], [data-leaving]) *)");

/** What scrolls on the page on screen. */
const frameOf = (page) =>
  page.locator('[data-settings-page] [data-slot="page-frame"]:not(:is([inert], [data-leaving]) *)');

/** Moves within the app, so a sweep is one page load: the router, once mounted, follows a popstate. */
async function go(page, path) {
  await expect(titleOf(page)).toBeVisible();
  await page.evaluate((to) => {
    history.pushState(null, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

test("a storage cleanup is a page: linked to, left and come back to as it was", async ({
  page,
}) => {
  await page.goto(`${BASE}/settings/storage#storage`);
  const row = page
    .locator('[data-settings-anchor="all-chats"]')
    .getByRole("button", { name: /^(管理全部对话|Manage all chats)$/ });
  await row.scrollIntoViewIfNeeded();
  const frame = frameOf(page);
  const before = await frame.evaluate((e) => e.scrollTop);
  await row.click();
  await expect(page).toHaveURL(/\/settings\/storage\/storage\/all-chats$/);
  const days = page.locator(
    '[data-slot="storage-review"]:not(:is([inert], [data-leaving]) *) input[type="number"]',
  );
  await days.fill("12");
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/storage#storage$/);
  await expect.poll(() => frame.evaluate((e) => e.scrollTop)).toBeGreaterThanOrEqual(before - 1);
  await page.goForward();
  await expect(days).toHaveValue("12");
  await page.reload();
  const back = page.locator('nav[data-slot="breadcrumb"] a');
  await expect(back).toHaveAttribute("href", "/settings/storage");
  expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(24);
});

test("every list has one kind of icon", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`${BASE}/settings/account`);
  let last = "";
  let marks = 0;
  for (const path of PAGES) {
    await go(page, `/settings/${path}`);
    if (last !== "") await expect(titleOf(page)).not.toHaveText(last);
    last = await titleOf(page).innerText();
    // Lists read from the server come after the page; a new account has nothing in some of them.
    await expect(frameOf(page).locator('[data-slot="skeleton"]')).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(await page.evaluate(mixedIconLists), path).toEqual([]);
    marks += await frameOf(page).locator('[data-slot="item-media"]').count();
  }
  // The pages were drawn when they were looked at.
  expect(marks).toBeGreaterThan(30);
});
