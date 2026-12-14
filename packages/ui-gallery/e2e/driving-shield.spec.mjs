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
 * - Given the bar's three states side by side (Take control, Hand back to Agent, no button) at a
 *   wide and a narrow window, each is one line and all three are the same height, so the page
 *   under the bar never moves when the user takes control or hands back.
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
  await expect(barOf(page)).toContainText("Agent is clicking");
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

for (const width of [1440, 1024]) {
  test(`keeps the bar one line of one height in every state at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const bars = ["driving-sample-bar", "driving-sample-bar-user", "driving-sample-bar-shared"];
    const measured = [];
    for (const id of bars) {
      const bar = page.locator(`[data-testid="${id}"]`);
      await bar.scrollIntoViewIfNeeded();
      measured.push(
        await bar.evaluate((el) => {
          const body = el.querySelector('[data-slot="body"]');
          const lineHeight = parseFloat(getComputedStyle(body).lineHeight);
          return {
            height: el.getBoundingClientRect().height,
            bodyLines: body.getBoundingClientRect().height / lineHeight,
          };
        }),
      );
    }
    for (const [i, m] of measured.entries()) {
      expect(m.bodyLines, bars[i]).toBeLessThan(1.5);
      expect(m.height, bars[i]).toBeCloseTo(measured[0].height, 0);
    }
  });
}
