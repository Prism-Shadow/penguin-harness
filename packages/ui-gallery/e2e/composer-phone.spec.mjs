/**
 * On a phone the composer's toolbar is drawn whole: Send (or Stop, while a task runs) and the "+"
 * menu are inside the viewport and are what a tap at their centre reaches, and no control in the
 * footer is cut by the edge of the row or of a scrolling group. The right group used to be wider
 * than the card, which drew Send/Stop past the screen's edge and crushed "+" to 2px; then the
 * tools row clipped Skills to a sliver (p4-parity-a-001).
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

for (const width of [320, 360, 390, 600]) {
  for (const route of ["/chat/s-hooks-index", "/chat/s-link-check", "/chat/new"]) {
    test(`no composer control is half-drawn at ${width}px: ${route}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/app.html?route=${encodeURIComponent(route)}&mode=light&lang=en`);
      await page.locator("html[data-gallery-ready]").waitFor();
      const cut = await page.locator('[data-slot="prompt-input-footer"]').evaluate((footer) => {
        const edge = footer.getBoundingClientRect();
        const bad = [];
        for (const button of footer.querySelectorAll("button")) {
          const box = button.getBoundingClientRect();
          if (box.width === 0) continue;
          let clipped = box.left < edge.left - 0.5 || box.right > edge.right + 0.5;
          for (
            let el = button.parentElement;
            el && el !== footer.parentElement;
            el = el.parentElement
          ) {
            if (getComputedStyle(el).overflowX === "visible") continue;
            const room = el.getBoundingClientRect();
            if (box.left < room.left - 0.5 || box.right > room.right + 0.5) clipped = true;
          }
          if (clipped) bad.push(button.getAttribute("aria-label"));
        }
        return bad;
      });
      expect(cut, "footer controls cut by an edge").toEqual([]);
    });
  }
}
