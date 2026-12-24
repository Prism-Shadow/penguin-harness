/**
 * The hint of a line that is cut, on a machine that is busy.
 *
 * - Given a chat whose name is cut, on a slow page, when the pointer comes to the name and moves on
 *   it, then the whole name is there. A cut line draws itself anew at the pointer's first move, and
 *   the browser may never tell the new line that the pointer came.
 */
import { expect, test } from "@playwright/test";
import { openShellPage, shellPages } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;

test("a cut name has its hint on a slow page too", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pages = await shellPages(page, "cut_title", "password123");
  const chat = pages.find((one) => one.name === "conversation");
  const name =
    "Billing retries after the quarterly close and all that is checked before the next one";
  const renamed = await page.request.patch(`${BASE}/api/sessions/${chat.path.split("/").pop()}`, {
    data: { title: name },
  });
  expect(renamed.ok()).toBe(true);
  await openShellPage(page, chat);
  const title = page.locator("h1").filter({ visible: true }).first();
  const hint = page.locator('[data-slot="tooltip-content"]', { hasText: name });
  const slow = await page.context().newCDPSession(page);
  for (let look = 0; look < 4; look++) {
    await slow.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    // At its full width the name is whole, so the next look finds it cut for the first time.
    await page.mouse.move(5, 890);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(hint).toHaveCount(0);
    await expect(title.locator('[data-slot="tooltip-trigger"]')).toHaveCount(0);
    await page.setViewportSize({ width: 800, height: 900 });
    await expect
      .poll(() =>
        title
          .locator("span")
          .first()
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      )
      .toBeGreaterThan(20);
    const { x, y } = await title.boundingBox();
    await slow.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await page.mouse.move(x + 12, y + 8);
    await expect(title.locator('[data-slot="tooltip-trigger"]')).toHaveCount(1);
    await page.waitForTimeout(100);
    await page.mouse.move(x + 50, y + 9);
    await expect(hint).toBeVisible();
  }
});
