/**
 * Settings → Appearance: the background pictures.
 *
 * - One's own picture stays in the account while another shows, can be chosen again, and Undo puts
 *   back what showed when the page was opened.
 * - A file that is no picture under a picture's name changes nothing, and the page says so.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountBackgroundImage, setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const LAYER = ".ui-shell > [data-wallpaper-layer]";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function open(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountBackgroundImage(page.request, null);
  await setAccountPrefs(page.request, {
    lang: "en",
    themeId: "modern",
    themeMode: "light",
    background: { transparency: 20, mode: "cover", position: "center center" },
  });
  await page.goto(`${BASE}/settings/appearance`);
  await expect(page.getByRole("radio", { name: "Dunes" })).toBeVisible({ timeout: 60_000 });
}
const card = (page) => page.locator("[data-settings-anchor=background]");
const shown = (page) =>
  page
    .locator(LAYER)
    .first()
    .evaluate((el) => el.style.backgroundImage);
async function bring(page, file) {
  const chooser = page.waitForEvent("filechooser");
  await card(page)
    .getByRole("button", { name: /Choose|Replace/ })
    .click();
  await (await chooser).setFiles(file);
}

test("one's own picture is kept while another shows, and Undo takes both back", async ({
  page,
}) => {
  await open(page);
  await bring(page, { name: "mine.png", mimeType: "image/png", buffer: PNG });
  const mine = page.getByRole("radio", { name: "My picture" });
  await expect(mine).toBeChecked();
  await page.getByRole("radio", { name: "Ice field" }).click();
  await expect.poll(() => shown(page)).toContain("/backgrounds/ice.webp");
  await mine.click();
  await expect.poll(() => shown(page)).toContain("data:image/");
  await page.getByRole("button", { name: "Undo changes" }).click();
  await expect(page.locator(LAYER)).toHaveCount(0);
  await expect(mine).toHaveCount(0);
});

test("a file that is no picture changes nothing and is named as such", async ({ page }) => {
  await open(page);
  await bring(page, {
    name: "drawing.png",
    mimeType: "image/png",
    buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"),
  });
  await expect(card(page).getByRole("alert")).toBeVisible();
  await expect(page.locator(LAYER)).toHaveCount(0);
});
