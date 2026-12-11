/**
 * On a phone (390px) the composer's whole toolbar stays in the row: Send (or Stop, while a task
 * runs) and the "+" menu are inside the viewport and are what a tap at their centre reaches. The
 * right group used to be wider than the card, which drew Send/Stop past the screen's edge and
 * crushed "+" to 2px (p4-parity-a-001).
 */
import { expect, test } from "@playwright/test";

for (const [route, action, mode] of [
  ["/chat/s-hooks-index", "Send", "light"],
  ["/chat/s-link-check", "Stop", "dark"],
  ["/chat/new", "Send", "light"],
]) {
  test(`composer toolbar fits a phone: ${route}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/app.html?route=${encodeURIComponent(route)}&mode=${mode}&lang=en`);
    await page.locator("html[data-gallery-ready]").waitFor();
    const composer = page.locator('[data-slot="prompt-input-footer"]');
    if (action === "Send") await page.locator("textarea").first().fill("hello");
    for (const name of [action, "More input options"]) {
      const button = composer.getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      const reached = await button.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const inside = box.left >= 0 && box.right <= window.innerWidth && box.width >= 24;
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return inside && element.contains(hit);
      });
      expect(reached, `${name} is on screen and takes the tap`).toBe(true);
    }
  });
}
