/**
 * Settings → Appearance: the background pictures.
 *
 * - Given one of the app's own pictures, choosing it lays it under the window, a reload keeps it,
 *   and its file is really served.
 * - Given a picture of one's own, it stays in the account while another shows, can be chosen again,
 *   and Undo puts back what showed when the page was opened.
 * - Given a picture still on its way, Undo stands: it does not show when it arrives.
 * - Given one's own picture is removed, or a link names the pictures, the focus is on the chosen one.
 * - Given a file that is no picture under a picture's name, nothing changes and the page says so.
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

test("a picture of the app's is laid under the window and stays after a reload", async ({
  page,
}) => {
  await open(page);
  await expect(page.locator(LAYER)).toHaveCount(0);
  const file = page.waitForResponse((r) => r.url().endsWith("/backgrounds/dunes.webp"));
  await page.getByRole("radio", { name: "Dunes" }).click();
  expect((await file).headers()["content-type"]).toBe("image/webp");
  await expect.poll(() => shown(page)).toContain("/backgrounds/dunes.webp");
  await page.waitForTimeout(1_000);
  await page.reload();
  await expect(page.getByRole("radio", { name: "Dunes" })).toBeChecked({ timeout: 60_000 });
  expect(await shown(page)).toContain("/backgrounds/dunes.webp");
});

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

test("a picture that arrives after Undo does not show", async ({ page }) => {
  await open(page);
  let arrived = () => {};
  const held = new Promise((resolve) => (arrived = resolve));
  await page.route("**/backgrounds/sail.webp", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("radio", { name: "Dunes" }).click();
  await expect.poll(() => shown(page)).toContain("/backgrounds/dunes.webp");
  await page.getByRole("radio", { name: "Night sail" }).click();
  await page.getByRole("button", { name: "Undo changes" }).click();
  await expect(page.locator(LAYER)).toHaveCount(0);
  const file = page.waitForResponse((r) => r.url().endsWith("/backgrounds/sail.webp"));
  arrived();
  await file;
  await page.waitForTimeout(500);
  await expect(page.locator(LAYER)).toHaveCount(0);
  await expect(card(page).getByRole("radio", { name: "None" })).toBeChecked();
});

test("the focus is on the chosen picture after a removal and after a link", async ({ page }) => {
  await open(page);
  await bring(page, { name: "mine.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("radio", { name: "My picture" })).toBeChecked();
  await card(page)
    .getByRole("button", { name: /Remove/ })
    .click();
  await expect(card(page).getByRole("radio", { name: "None" })).toBeFocused();
  await page.goto("about:blank");
  await page.goto(`${BASE}/settings/appearance#background`);
  await expect(card(page).getByRole("radio", { name: "None" })).toBeFocused({ timeout: 60_000 });
});
