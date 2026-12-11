/**
 * The shield over a page an agent drives, in a real engine: what only hover and a pointer show.
 *
 * The component library's Agent driving board (`lib.html?topic=driving`) puts the shield over a
 * sample page, once at rest and once as a preview with its notice shown.
 *
 * - Given the shield at rest, its notice is not drawn; when the pointer moves over the page, the
 *   notice and its Take control button show, and the pointer over the page is "not allowed"; when
 *   the pointer leaves, the notice goes again.
 * - Given the pointer over the page, a press there comes back as the notice entering again.
 * - Given focus moved into the shield by keyboard, the notice shows without the pointer.
 */
import { test, expect } from "@playwright/test";

const atRest = (page) => page.locator('[data-testid="driving-shield"]:not([data-notice])');
const noticeOf = (shield) => shield.locator('[data-testid="driving-shield-notice"]');
const opacity = (locator) => locator.evaluate((el) => Number(getComputedStyle(el).opacity));

/** The shield's box once it is on screen: the mouse moves by viewport coordinates. */
async function boxOf(shield) {
  await shield.scrollIntoViewIfNeeded();
  return shield.boundingBox();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/lib.html?topic=driving&theme=github&mode=light&lang=en");
  await expect(atRest(page)).toBeAttached();
});

test("shows the notice while the pointer is over the page, and not otherwise", async ({ page }) => {
  const shield = atRest(page);
  const notice = noticeOf(shield);
  await page.mouse.move(0, 0);
  await expect.poll(() => opacity(notice)).toBe(0);

  const box = await boxOf(shield);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 20);
  await expect.poll(() => opacity(notice)).toBe(1);
  await expect(notice.getByRole("button", { name: "Take control" })).toBeVisible();
  expect(await shield.evaluate((el) => getComputedStyle(el).cursor)).toBe("not-allowed");

  await page.mouse.move(0, 0);
  await expect.poll(() => opacity(notice)).toBe(0);
});

test("brings the notice in again on a press on the page", async ({ page }) => {
  const shield = atRest(page);
  const box = await boxOf(shield);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 20);
  await expect(noticeOf(shield)).toHaveAttribute("data-presses", "1");
});

test("shows the notice to the keyboard when focus moves into the shield", async ({ page }) => {
  const shield = atRest(page);
  const notice = noticeOf(shield);
  await page.mouse.move(0, 0);
  await notice.getByRole("button", { name: "Take control" }).focus();
  await expect.poll(() => opacity(notice)).toBe(1);
});
