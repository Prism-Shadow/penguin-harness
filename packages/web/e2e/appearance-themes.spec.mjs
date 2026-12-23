/**
 * Settings → Appearance: a theme of one's own.
 *
 * - Given a colour is changed, the whole app wears it; leaving asks, and gives it back.
 * - Given a colour is dragged, the preview follows, and the rest of the app once it is let go.
 * - Given the theme is saved, it stands among the pictures and shows, also after a reload.
 * - Given another theme is chosen, nothing of the own one stays on the page.
 * - Given text nobody could read, the app keeps the base's colours and the row offers a way out.
 * - Given a theme's file with more in it than values, only the values are taken and the rest named.
 * - Given each built-in theme as the base, the own one's colours show in light and in dark.
 * - Given an imported pack as the base, the editor starts from the pack's own colours.
 * - Given Alt+Shift+0, the default look is back and the own theme is still there.
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const { strFromU8, strToU8, unzipSync, zipSync } = createRequire(
  new URL("../../server/package.json", import.meta.url),
)("fflate");

async function open(page, prefs = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, {
    lang: "en",
    themeId: "modern",
    themeMode: "light",
    accent: "neutral",
    fontLatin: "theme",
    ownThemes: null,
    ownTheme: null,
    ...prefs,
  });
  await page.goto(`${BASE}/settings/appearance`);
  await expect(themes(page)).toBeVisible({ timeout: 60_000 });
}
const themes = (page) => page.getByRole("radiogroup", { name: "Theme", exact: true });
const value = (page, name) =>
  page.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);
const customize = (page) => page.getByRole("button", { name: "Customize", exact: true }).click();
async function color(page, name, hex) {
  await page.getByRole("button", { name: new RegExp(`^#[0-9a-f]{6}, ${name}$`) }).click();
  const box = page.getByRole("dialog").getByRole("textbox");
  await box.fill(hex);
  await box.press("Enter");
  await page.keyboard.press("Escape");
}
const MOSS = {
  id: "moss0001",
  name: "Moss",
  base: "modern",
  light: { accent: "#1f7a4d", sidebar: "#cfe0d2" },
  dark: {},
};

test("a colour shows at once, leaving gives it back, saving keeps it", async ({ page }) => {
  await open(page);
  await customize(page);
  await color(page, "Sidebar", "#cfe0d2");
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
  await page
    .getByRole("navigation", { name: /breadcrumb/i })
    .getByText("Appearance")
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: /^Discard/ })
    .click();
  await expect(themes(page)).toBeVisible();
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("");

  await customize(page);
  await color(page, "Accent", "#1f7a4d");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const naming = page.getByRole("dialog", { name: "Name your theme" });
  await naming.getByRole("button", { name: "Save" }).click();
  await expect(naming.getByRole("alert")).toBeVisible();
  await naming.getByRole("textbox").fill("Moss");
  await naming.getByRole("textbox").press("Enter");
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeChecked();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.waitForTimeout(1_000);
  await page.reload();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeChecked({ timeout: 60_000 });
  expect(await value(page, "--ui-accent")).toBe("#1f7a4d");

  await themes(page).getByRole("radio", { name: "Console" }).click({ force: true });
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("geek");
  expect(
    await page.evaluate(() => [...document.documentElement.style].filter((n) => /^--ui-/.test(n))),
  ).toEqual([]);
});

test("a dragged colour shows in the preview, then everywhere", async ({ page }) => {
  await open(page);
  await customize(page);
  await page.getByRole("button", { name: /^#[0-9a-f]{6}, Accent$/ }).click();
  const area = await page.locator("[data-slot=color-picker-area]").boundingBox();
  const preview = () =>
    page
      .locator("[data-slot=appearance-preview] > [inert]")
      .evaluate((el) => el.style.getPropertyValue("--ui-accent"));
  await page.mouse.move(area.x + area.width / 2, area.y + area.height * 0.9);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width - 6, area.y + area.height * 0.7, { steps: 5 });
  await expect.poll(preview).toMatch(/^#/);
  await page.waitForTimeout(400);
  expect(await value(page, "--ui-accent")).toBe("");
  const dragged = await preview();
  await page.mouse.up();
  await expect.poll(() => value(page, "--ui-accent")).toBe(dragged);
});

test("corners held under the pointer show in the preview, then everywhere", async ({ page }) => {
  await open(page);
  await customize(page);
  // By its name: the page before has a slider too.
  const slider = page
    .locator("[data-slot=slider]")
    .filter({ has: page.getByRole("slider", { name: "Corners" }) });
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  const before = await value(page, "--ui-radius-md");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 8, y);
  await page.mouse.down();
  // Slower than a drag's own pace: each step alone is a single change.
  for (const part of [0.2, 0.5, 0.9]) {
    await page.mouse.move(box.x + box.width * part, y);
    await page.waitForTimeout(300);
    expect(await value(page, "--ui-radius-md")).toBe(before);
  }
  await page.mouse.up();
  await expect.poll(() => value(page, "--ui-radius-md")).not.toBe(before);
});

test("text nobody could read stays in the preview", async ({ page }) => {
  await open(page);
  await customize(page);
  await color(page, "Text", "#e8e8e8");
  await expect(page.getByText("only the preview shows it")).toBeVisible();
  expect(await value(page, "--ui-fg")).toBe("");
  await page.getByRole("button", { name: "Adjust" }).click();
  await expect(page.getByText("only the preview shows it")).toHaveCount(0);
  await expect.poll(() => value(page, "--ui-fg")).not.toBe("");
});

test("a theme is passed on as values, and only values are taken in", async ({ page }) => {
  await open(page, { ownThemes: [MOSS], ownTheme: MOSS.id });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const text = await readFile(await (await download).path(), "utf8");
  const file = JSON.parse(text);
  expect(file).toMatchObject({ kind: "penguin-theme", name: "Moss", light: MOSS.light });

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import theme" }).click();
  await (
    await chooser
  ).setFiles({
    name: "guest.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        ...file,
        name: "Guest",
        css: "body{display:none}",
        light: { accent: "url(http://127.0.0.1/x)", main: "#fdf6e3" },
      }),
    ),
  });
  await expect(
    page.getByText(/Imported “Guest”\. 2 parts were left out: css, light\.accent/),
  ).toBeVisible();
  await expect(themes(page).getByRole("radio", { name: /^Guest/ })).toBeChecked();
  await expect.poll(() => value(page, "--ui-shell-main-bg")).toBe("#fdf6e3");
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeVisible();
});

// Primer writes its colours in another form (oklch) than the others.
for (const [name, base] of [
  ["Frost", "modern"],
  ["Console", "geek"],
  ["Primer", "github"],
  ["Doodle", "doodle"],
]) {
  test(`a theme that starts from ${name} shows in both modes`, async ({ page }) => {
    const own = { ...MOSS, base, dark: { accent: "#7fd6a4" } };
    await open(page, { themeId: base, ownThemes: [own], ownTheme: own.id });
    await expect.poll(() => value(page, "--ui-accent")).toBe("#1f7a4d");
    const dark = page.getByRole("radio", { name: "Dark", exact: true });
    await page.locator("label", { has: dark }).first().click();
    await expect.poll(() => value(page, "--ui-accent")).toBe("#7fd6a4");
  });
}

test("Alt+Shift+0 brings the default look back and deletes nothing", async ({ page }) => {
  await open(page, { ownThemes: [MOSS], ownTheme: MOSS.id });
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
  await page.keyboard.press("Alt+Shift+Digit0");
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("");
  await expect(themes(page).getByRole("radio", { name: "Frost", exact: true })).toBeChecked();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeVisible();
});

test("a theme on an imported pack starts from the pack's own colours", async ({ page }) => {
  await open(page);
  const exported = await page.request.get(`${BASE}/api/themes/doodle/export`);
  const files = unzipSync(new Uint8Array(await exported.body()));
  for (const [name, bytes] of Object.entries(files)) {
    if (name === "pack.json")
      files[name] = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(bytes)), id: "e2e-pack" }));
    if (name.endsWith(".css"))
      files[name] = strToU8(
        strFromU8(bytes).replaceAll('[data-theme="doodle"]', '[data-theme="e2e-pack"]'),
      );
  }
  const imported = await page.request.post(`${BASE}/api/themes?replace=1`, {
    headers: { "Content-Type": "application/octet-stream" },
    data: Buffer.from(zipSync(files)),
  });
  expect(imported.status()).toBe(201);
  try {
    await setAccountPrefs(page.request, {
      themeId: "e2e-pack",
      ownThemes: [{ ...MOSS, base: "e2e-pack" }],
      ownTheme: MOSS.id,
    });
    await page.reload();
    await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByRole("button", { name: "#fffdf8, Main area" })).toBeVisible();
    await expect(page.getByRole("button", { name: "#402e40, Text" })).toBeVisible();
    await page.getByRole("radio", { name: "Dark", exact: true }).click();
    await expect(page.getByRole("button", { name: "#211d29, Main area" })).toBeVisible();
  } finally {
    await setAccountPrefs(page.request, { themeId: "modern", ownThemes: null, ownTheme: null });
    await page.request.delete(`${BASE}/api/themes/e2e-pack`);
  }
});
