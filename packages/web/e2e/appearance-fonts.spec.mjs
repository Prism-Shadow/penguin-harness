/**
 * Settings → Appearance: a font of one's own.
 *
 * - Given a font file, adding it shows it with what it would do, using it writes the page in it,
 *   a reload keeps it, and Undo puts the theme's font back.
 * - Given the file is deleted, the page goes back to the theme's font at once.
 * - Given fonts of several names, the list is walked by arrow, Home, End and a letter.
 * - Given a low window or a phone at the largest text, the dialog's buttons stay inside it.
 * - Given a font without Chinese as the Chinese one, the dialog says Chinese stays as it was.
 * - Given a file that is no font under a font's name, nothing is added and the dialog says so.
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

test("a font without Chinese is named as such", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Other font" }).nth(1).click();
  const chinese = page.getByRole("dialog", { name: "Choose a Chinese font" });
  const choosing = page.waitForEvent("filechooser");
  await chinese.getByRole("button", { name: "Add file" }).click();
  await (await choosing).setFiles({ name: "Sora.woff2", mimeType: "font/woff2", buffer: FONT });
  await expect(chinese.getByText("It has no Chinese characters")).toBeVisible();
});

test("the list is walked by keys, and says where one stands in it", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const names = ["Alpha", "Beta", "Bold Face", "Gamma"];
    window.queryLocalFonts = async () =>
      names.map((family) => ({
        family,
        fullName: family,
        style: "Regular",
        postscriptName: family,
      }));
  });
  await row(page).getByRole("button", { name: "Other font" }).click();
  await dialog(page).getByRole("button", { name: "Read font list" }).click();
  const options = dialog(page).getByRole("option");
  await expect(options).toHaveCount(4);
  await expect(options.nth(2)).toHaveAttribute("aria-posinset", "3");
  await expect(options.nth(2)).toHaveAttribute("aria-setsize", "4");
  await dialog(page).getByRole("listbox").focus();
  const chosen = dialog(page).getByRole("option", { selected: true });
  for (const [key, name] of [
    ["End", "Gamma"],
    ["Home", "Alpha"],
    ["ArrowDown", "Beta"],
    ["b", "Bold Face"],
    ["PageDown", "Gamma"],
    ["PageUp", "Alpha"],
  ]) {
    await page.keyboard.press(key);
    await expect(chosen).toHaveAccessibleName(name);
  }
});

for (const [width, height, textSize] of [
  [1024, 520, "m"],
  [390, 844, "xl"],
]) {
  test(`the dialog's buttons stay inside it (${width}x${height}, ${textSize})`, async ({
    page,
  }) => {
    await open(page);
    await setAccountPrefs(page.request, { textSize });
    await page.setViewportSize({ width, height });
    await page.reload();
    await unfold(page);
    await add(page, plum);
    await expect(dialog(page).getByText("saved to your account")).toBeAttached();
    const box = await dialog(page).boundingBox();
    for (const name of ["Cancel", "Use"]) {
      const button = await dialog(page).getByRole("button", { name, exact: true }).boundingBox();
      expect(button.y + button.height, name).toBeLessThanOrEqual(box.y + box.height);
    }
  });
}
