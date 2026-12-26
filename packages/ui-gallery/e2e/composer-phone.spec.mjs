/**
 * On a phone the composer is drawn whole: Send (or Stop, while a task runs) and the "+" menu are
 * inside the viewport and are what a tap at their centre reaches, and no control of the box, or of
 * the row under it, is cut by an edge or stands over its neighbour. The right group used to be
 * wider than the card, which drew Send/Stop past the screen's edge and crushed "+" to 2px; then the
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
      await page.locator('[data-slot="prompt-input-details"]').waitFor();
      const cut = await page.evaluate(() => {
        const bad = [];
        const within = (box, room) => box.left >= room.left - 0.5 && box.right <= room.right + 0.5;
        // The controls lie in the box itself (their row has no box of its own while the text is
        // one line), or in the row under it.
        for (const part of [".pk-prompt-input-group", '[data-slot="prompt-input-details"]']) {
          const owner = document.querySelector(part);
          const seen = [];
          for (const button of owner.querySelectorAll("button")) {
            const box = button.getBoundingClientRect();
            if (box.width === 0) continue;
            const name = button.getAttribute("aria-label") ?? button.textContent.trim();
            let whole = box.left >= 0 && box.right <= window.innerWidth;
            for (let el = button.parentElement; el; el = el === owner ? null : el.parentElement) {
              const style = getComputedStyle(el);
              if (style.display === "contents") continue;
              if (el !== owner && style.overflowX === "visible") continue;
              if (!within(box, el.getBoundingClientRect())) whole = false;
            }
            if (!whole) bad.push(`${name} is cut`);
            for (const [other, at] of seen)
              if (
                Math.min(box.right, at.right) - Math.max(box.left, at.left) > 0.5 &&
                Math.min(box.bottom, at.bottom) - Math.max(box.top, at.top) > 0.5
              )
                bad.push(`${name} stands over ${other}`);
            seen.push([name, box]);
          }
          if (seen.length < 2) bad.push(`${part} shows ${seen.length} controls`);
        }
        return bad;
      });
      expect(cut, "controls cut by an edge or by each other").toEqual([]);
    });
  }
}
