/**
 * Settings → Appearance: a font of one's own.
 *
 * - A font file is added, used, kept over a reload and undone; deleted, the page goes back to the
 *   theme's font at once.
 * - A file that is no font under a font's name adds nothing, and the dialog says so.
 */
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const FONT = readFileSync(new URL("../../ui/src/fonts/sora/sora-600-brand.woff2", import.meta.url));

async function open(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  const { fonts } = await (await page.request.get(`${BASE}/api/me/fonts`)).json();
  for (const { id } of fonts) await page.request.delete(`${BASE}/api/me/fonts/${id}`);
  await setAccountPrefs(page.request, {
    lang: "en",
    themeId: "modern",
    themeMode: "light",
    fontLatin: "theme",
    ownFonts: null,
  });
  await page.goto(`${BASE}/settings/appearance`);
  await unfold(page);
}
/** The three choices are behind the fonts' one line, which stays open over a reload. */
async function unfold(page) {
  const change = page.getByRole("button", { name: "Change fonts" });
  await expect(change).toBeVisible({ timeout: 60_000 });
  if ((await change.getAttribute("aria-expanded")) === "false") await change.click();
  await expect(page.getByRole("radiogroup", { name: "Latin font" })).toBeVisible();
}
const row = (page) => page.locator("[data-settings-anchor=latin-font]");
const dialog = (page) => page.getByRole("dialog", { name: "Choose a Latin font" });
const choice = (page) => page.evaluate(() => document.documentElement.dataset.fontLatin ?? null);
async function add(page, file) {
  await row(page).getByRole("button", { name: "Other font" }).click();
  const chooser = page.waitForEvent("filechooser");
  await dialog(page).getByRole("button", { name: "Add file" }).click();
  await (await chooser).setFiles(file);
}
const plum = { name: "mine.woff2", mimeType: "font/woff2", buffer: FONT };

test("a font file is added, used, kept over a reload and undone", async ({ page }) => {
  await open(page);
  await add(page, plum);
  const option = dialog(page).getByRole("option").first();
  await expect(option).toHaveAttribute("aria-selected", "true");
  await expect(dialog(page).getByText("saved to your account")).toBeVisible();
  await dialog(page).getByRole("button", { name: "Use", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => choice(page)).toBe("own");
  const drawn = () =>
    page.evaluate(async () => {
      const faces = await document.fonts.load('16px "Penguin Own Latin"', "Ag");
      return faces.length > 0 && getComputedStyle(document.body).fontFamily;
    });
  expect(await drawn()).toContain("Penguin Own Latin");
  await page.getByRole("button", { name: "Undo changes" }).click();
  await expect.poll(() => choice(page)).toBe(null);

  await add(page, plum);
  await expect(dialog(page).getByRole("button", { name: "Use", exact: true })).toBeEnabled();
  await dialog(page).getByRole("listbox").press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await page.waitForTimeout(1_000);
  await page.reload();
  await unfold(page);
  await expect(row(page).getByRole("radio").nth(5)).toBeChecked();
  expect(await drawn()).toContain("Penguin Own Latin");

  await row(page).getByRole("button", { name: "Other font" }).click();
  await dialog(page)
    .getByRole("button", { name: /^Delete/ })
    .click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(dialog(page).getByRole("option")).toHaveCount(0);
  await expect.poll(() => choice(page)).toBe(null);
});

test("a file that is no font adds nothing and is named as such", async ({ page }) => {
  await open(page);
  await add(page, {
    name: "plum.ttf",
    mimeType: "font/ttf",
    buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"),
  });
  await expect(dialog(page).getByRole("alert")).toContainText("plum.ttf");
  await expect(dialog(page).getByRole("option")).toHaveCount(0);
  await expect(dialog(page).getByRole("button", { name: "Use", exact: true })).toBeDisabled();
});
