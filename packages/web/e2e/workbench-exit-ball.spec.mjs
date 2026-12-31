/**
 * The full-page workbench's exit ball (library/workbench/src/web/workbenches/exit-ball.tsx, drawn and moved by the
 * UI package's FloatingBall), on the shipped Support workbench as the admin opens it (locale en).
 * The drag is a real mouse travelling over the workbench's iframe, which is what the ball's
 * shield exists for.
 *
 * - The exit stays opaque and legible against a white workbench.
 * - The ball rests low on the left edge. Dragged across the page to its right half, it does not exit
 *   and comes to rest against the right edge, dragged back against the left; a reload keeps it there.
 * - It is always in sight: no button beside it puts it away, dropped past an edge it stands whole
 *   beside that edge, and a browser that remembers it as put away shows it all the same.
 * - At the largest text size the ball, which grows with it, still rests whole inside the page, at
 *   either edge and in every corner of a narrow one.
 * - The command palette offers the exit too, and Enter on the ball leaves the full page for the
 *   app's window.
 */
import { test, expect } from "@playwright/test";
import { WHITE, contrastRatio, parseColor } from "../../theme-pack/src/testing/color.ts";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const FULL_PAGE = `${BASE}/app/default_project/penguin_support/support`;

async function openFullPage(page) {
  await expect(page.locator("iframe")).toBeVisible({ timeout: 30_000 });
}

async function expectReadableExit(control) {
  await expect(control).toHaveCSS("opacity", "1");
  const paint = await control.evaluate((node) => {
    const { color, backgroundColor, boxShadow } = getComputedStyle(node);
    return { color, backgroundColor, boxShadow };
  });
  const fill = parseColor(paint.backgroundColor);
  expect(fill.a, "opaque over the workbench").toBe(1);
  // Raised and neutral, never a filled primary: on a white page its glyph and its ring show it.
  const glyph = parseColor(paint.color);
  expect(contrastRatio(glyph, fill), "glyph against its fill").toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(glyph, WHITE), "glyph against a white page").toBeGreaterThanOrEqual(4.5);
  expect(paint.boxShadow, "ring and shadow").not.toBe("none");
}

test("the exit ball drags to the other edge, is always in sight, and exits", async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  await page.goto(FULL_PAGE);
  await openFullPage(page);
  const { width, height } = page.viewportSize();
  const ball = page.getByRole("button", { name: "Exit full screen", exact: true });

  await expectReadableExit(ball);
  const resting = await ball.boundingBox();
  expect(Math.round(resting.x)).toBe(16);
  expect(resting.y).toBeGreaterThan(height * 0.6);
  expect(resting.y + resting.height).toBeLessThan(height - 40);

  await page.mouse.move(resting.x + resting.width / 2, resting.y + resting.height / 2);
  await page.mouse.down();
  await page.mouse.move(width * 0.7, height / 2, { steps: 16 });
  await page.mouse.up();
  await expect.poll(async () => (await ball.boundingBox())?.x).toBeGreaterThan(width - 100);
  await ball.hover();
  await page.mouse.down();
  await page.mouse.move(width * 0.3, height / 2, { steps: 16 });
  await page.mouse.up();
  await expect(page).toHaveURL(FULL_PAGE);
  await expect.poll(async () => (await ball.boundingBox())?.x).toBeLessThan(40);
  const onLeft = await ball.boundingBox();
  expect(onLeft.x).toBeGreaterThan(0);
  expect(Math.abs(onLeft.y + onLeft.height / 2 - height / 2)).toBeLessThan(24);

  await page.reload();
  await openFullPage(page);
  await expect.poll(async () => (await ball.boundingBox())?.x).toBeLessThan(40);

  // Nothing else to press beside it, and past the edge it comes back whole.
  await ball.hover();
  await expect(page.getByTestId("workbench-exit-ball").getByRole("button")).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.move(2, height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await ball.boundingBox())?.x)).toBe(16);

  // Put away once, in an earlier version.
  await page.evaluate(() =>
    localStorage.setItem(
      "penguin.workbench.exitBall",
      JSON.stringify({ side: "left", ratio: 0.5, tucked: true }),
    ),
  );
  await page.reload();
  await openFullPage(page);
  await expect(ball).toBeVisible();
  expect(Math.round((await ball.boundingBox()).x)).toBe(16);

  await page.keyboard.press("ControlOrMeta+Shift+KeyP");
  await expect(page.getByRole("combobox", { name: "Search and commands" })).toBeFocused();
  await expect(
    page.getByRole("option", { name: "Exit full screen (back to the app window)", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await ball.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/apps\?app=penguin_support%2Fsupport$/);
});

test("at the largest text size the ball stays whole inside the page", async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en", textSize: "xl" });
  await page.goto(FULL_PAGE);
  await openFullPage(page);
  const ball = page.getByRole("button", { name: "Exit full screen", exact: true });
  const inset = async () => {
    const box = await ball.boundingBox();
    const { width, height } = page.viewportSize();
    return [box.x, box.y, width - box.x - box.width, height - box.y - box.height].map(Math.round);
  };
  /** Drags the ball by its middle to `x`, `y` and lets go. */
  const drag = async (x, y) => {
    const box = await ball.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 12 });
    await page.mouse.up();
  };
  await page.setViewportSize({ width: 1024, height: 800 });
  await drag(1020, 796);
  for (const size of [
    { width: 1024, height: 800 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(size);
    await expect.poll(async () => (await inset()).slice(2)).toEqual([16, 16]);
  }
  // To the top left corner, then let go past the edge.
  const { width, height } = await ball.boundingBox();
  await drag(width, height / 2);
  await expect.poll(async () => (await inset()).slice(0, 2)).toEqual([16, 16]);
  await setAccountPrefs(page.request, { textSize: null });
});
