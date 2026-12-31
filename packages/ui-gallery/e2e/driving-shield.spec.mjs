/**
 * The page an agent drives, in a real engine: what only a pointer shows.
 *
 * The component library's Agent driving board (`lib.html?topic=driving`) puts the shield over a
 * sample page, and the operation bar floating at the page's top over the shield.
 *
 * - Given the pointer nowhere near the page, the bar and its Take control are on screen anyway.
 * - Given the pointer over the page, it is "not allowed" there.
 * - Given a press on the page, the page's own button under the shield is not pressed, and the bar
 *   comes in again.
 * - Given the bar's three states side by side (Take control, Hand back to Agent, no button) at a
 *   wide and a narrow window, each is one line and all three are the same height and width, so
 *   its buttons stay put when the user takes control or hands back.
 * - The bar floats: it lies over the page's top rather than above it, and the page keeps its box.
 * - Given its × pressed, the bar is gone, and a press on the page brings it in again.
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

test("floats over the page's top instead of pushing the page down", async ({ page }) => {
  const shield = shieldOf(page);
  await shield.scrollIntoViewIfNeeded();
  const pageBox = await shield.boundingBox();
  const barBox = await barOf(page).boundingBox();
  expect(barBox.y).toBeGreaterThan(pageBox.y);
  expect(barBox.y + barBox.height).toBeLessThan(pageBox.y + pageBox.height);
  // Centred over the page.
  expect(Math.abs(barBox.x + barBox.width / 2 - (pageBox.x + pageBox.width / 2))).toBeLessThan(2);
});

test("hides with its × until a press on the page brings it in again", async ({ page }) => {
  await barOf(page).scrollIntoViewIfNeeded();
  await barOf(page).getByRole("button", { name: "Hide this bar" }).click();
  await expect(barOf(page)).toHaveCount(0);
  const box = await boxOf(shieldOf(page));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.8);
  await expect(barOf(page)).toBeVisible();
  await expect(barOf(page).getByRole("button", { name: "Take control" })).toBeVisible();
});

for (const width of [1440, 1024]) {
  test(`keeps the bar one line of one height and width in every state at ${width} px`, async ({
    page,
  }) => {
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
            width: el.getBoundingClientRect().width,
            bodyLines: body.getBoundingClientRect().height / lineHeight,
          };
        }),
      );
    }
    for (const [i, m] of measured.entries()) {
      expect(m.bodyLines, bars[i]).toBeLessThan(1.5);
      expect(m.height, bars[i]).toBeCloseTo(measured[0].height, 0);
      expect(m.width, bars[i]).toBeCloseTo(measured[0].width, 0);
    }
  });
}
