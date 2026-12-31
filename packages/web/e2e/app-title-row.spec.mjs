/**
 * An app's title and buttons on the window's top row, where its page says them (lib/frame-title.ts):
 * a menu of the app's opens under its button there, by hand and by key, and Cmd+S reaches the app
 * from the row as well, so nothing written is left unsaved. On a phone the page has its own header.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { standInBridge } from "./shell-pages.mjs";

test.use({ viewport: { width: 1440, height: 860 }, locale: "zh-CN" });

test("a deck's title, menu and Cmd+S work on the window's row", async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(standInBridge, "darwin");
  await provisionAndLogin(page.request, "title_row", "password123");
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true, lang: "zh" });
  await page.goto(`${process.env.BASE_URL}/apps?app=default_agent%2Fslides`);
  const row = page.locator('[data-slot="page-bar-row"]').filter({ visible: true });
  const frame = page.frameLocator("[data-window]:not([inert]) iframe");
  const own = frame.getByRole("heading", { name: "AI PPT" });
  await expect(row.locator("h1")).toHaveText("AI PPT", { timeout: 60_000 });
  await expect(frame.locator('[data-template="blank"]')).toBeVisible();
  await expect(own).toHaveCount(0);

  await frame.locator('[data-template="blank"]').click();
  await frame.locator("#create-name").fill("Harbour plan");
  await frame.locator("#create-form [type=submit]").click();
  await expect(row.locator("h1")).toContainText("Harbour plan", { timeout: 30_000 });

  const file = row.getByRole("button", { name: "文件", exact: true });
  const menu = page.getByRole("menu").filter({ visible: true });
  await file.focus();
  await page.keyboard.press("Enter");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  const [button, list] = [await file.boundingBox(), await menu.boundingBox()];
  expect(Math.abs(list.y - button.y - button.height)).toBeLessThan(12);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(file).toBeFocused();

  // Hears the key after the page has: only one the page did not take.
  await page.evaluate(() => {
    window.missed = 0;
    window.addEventListener("keydown", (event) => (window.missed += event.key === "s"), true);
  });
  await page.keyboard.press("Meta+s");
  expect(await page.evaluate(() => window.missed), "Cmd+S did not reach the app").toBe(0);

  await page.setViewportSize({ width: 390, height: 780 });
  await page.reload();
  await expect(own).toBeVisible({ timeout: 60_000 });
});
