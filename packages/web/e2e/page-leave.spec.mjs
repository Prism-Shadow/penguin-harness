/**
 * A page that leaves fades out over the one that replaces it, where it stood.
 *
 * - Given the app opens on its front page, which gives way to a new chat, then the page fading out
 *   keeps to the content card's round corner: with the fade held at its start, the corner outside
 *   the card's curve looks as it does once the page has gone.
 */
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;

test.use({ viewport: { width: 1200, height: 560 }, deviceScaleFactor: 3 });

test("a page fading out stays inside the content card's round corners", async ({ page }) => {
  test.setTimeout(180_000);
  await provisionAndLogin(page.request, `leave_${randomUUID().slice(0, 8)}`, "password123");
  await setAccountPrefs(page.request, {
    initialPasswordBannerDismissed: true,
    themeId: "modern",
    themeMode: "light",
  });
  // A box put back over its old place to fade out is fixed: its fade is held just after its start.
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    window.__leaving = [];
    Element.prototype.animate = function (...args) {
      const fade = animate.apply(this, args);
      if (this.style?.position === "fixed") {
        fade.pause();
        fade.currentTime = 1;
        window.__leaving.push(fade);
      }
      return fade;
    };
  });
  await page.goto(`${BASE}/`);
  await expect.poll(() => page.evaluate(() => window.__leaving.length)).toBeGreaterThan(0);
  await expect(page).toHaveURL(/\/chat\/new/);
  await page.waitForTimeout(1000);

  const card = await page.locator('[data-slot="sidebar-inset"]').boundingBox();
  const corner = () =>
    page.screenshot({ clip: { x: card.x, y: card.y, width: 3, height: 3 }, scale: "device" });
  const leaving = await corner();
  await page.evaluate(() => window.__leaving.forEach((fade) => fade.finish()));
  await page.waitForTimeout(300);
  expect(leaving.equals(await corner())).toBe(true);
});
