/**
 * The page an agent drives, in a real engine: what only a pointer shows.
 *
 * The component library's Agent driving board (`lib.html?topic=driving`) puts the shield over a
 * sample page under the bar that stays above it the whole time an agent drives.
 *
 * - Given the pointer nowhere near the page, the bar and its Take control are on screen anyway.
 * - Given the pointer over the page, it is "not allowed" there.
 * - Given a press on the page, the page's own button under the shield is not pressed, and the bar
 *   comes in again.
 */
import { test, expect } from "@playwright/test";

const shieldOf = (page) => page.locator('[data-testid="driving-shield"]');
const barOf = (page) => page.locator('[data-testid="driving-sample-bar"]');

/** The shield's box once it is on screen: the mouse moves by viewport coordinates. */
async function boxOf(shield) {
  await shield.scrollIntoViewIfNeeded();
  return shield.boundingBox();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/lib.html?topic=driving&theme=github&mode=light&lang=en");
  await expect(shieldOf(page)).toBeAttached();
});

test("keeps the bar and Take control on screen with the pointer away from the page", async ({
  page,
}) => {
  await page.mouse.move(0, 0);
  await barOf(page).scrollIntoViewIfNeeded();
  await expect(barOf(page).getByRole("button", { name: "Take control" })).toBeVisible();
  await expect(barOf(page)).toContainText("An agent is using the browser");
});

test("shows a not-allowed pointer over the page", async ({ page }) => {
  const shield = shieldOf(page);
  const box = await boxOf(shield);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  expect(await shield.evaluate((el) => getComputedStyle(el).cursor)).toBe("not-allowed");
});

test("keeps a press off the page and brings the bar in again", async ({ page }) => {
  const shield = shieldOf(page);
  const button = shield.locator("xpath=..").getByRole("button", { name: "Place order" });
  const box = await boxOf(button);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(barOf(page)).toHaveAttribute("data-presses", "1");
  expect(await button.evaluate((el) => el === document.activeElement)).toBe(false);
});
