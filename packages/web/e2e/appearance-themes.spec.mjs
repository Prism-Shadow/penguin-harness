/**
 * Settings → Appearance: a theme of one's own.
 *
 * - A colour changed is worn by the whole app; leaving asks, and gives it back. Saved, the theme
 *   stands among the pictures and shows, also after a reload; another theme leaves nothing of it.
 * - A colour being dragged shows in the preview, and in the rest of the app once it is let go.
 * - Text nobody could read stays in the preview, with a way out.
 * - A theme's file with more in it than values: only the values are taken and the rest named.
 * - Alt+Shift+0 brings the default look back, and the own theme is still there.
 * - A browser with no room left shows the theme, and the next start is not empty.
 */
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const DEFAULT_LOOK = `${process.platform === "darwin" ? "Meta+" : ""}Alt+Shift+Digit0`;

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
// The other specs use the same account.
test.afterEach(async ({ page }) => {
  await page.goto("about:blank");
  await setAccountPrefs(page.request, {
    themeId: "modern",
    textSize: "m",
    ownThemes: null,
    ownTheme: null,
  });
});
const themes = (page) => page.getByRole("radiogroup", { name: "Theme", exact: true });
const value = (page, name) =>
  page.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);
/** The tile after the last theme, and one of the two ways it offers. */
async function fromTile(page, way) {
  await page.getByRole("button", { name: "Make or import", exact: true }).click();
  await page.getByRole("menuitem", { name: way }).click();
}
const customize = (page) => fromTile(page, "Customize this theme");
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
  await fromTile(page, "Import a theme file…");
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

test("Alt+Shift+0 brings the default look back and deletes nothing", async ({ page }) => {
  await open(page, { ownThemes: [MOSS], ownTheme: MOSS.id });
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
  await page.keyboard.press(DEFAULT_LOOK);
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("");
  await expect(themes(page).getByRole("radio", { name: "Frost", exact: true })).toBeChecked();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeVisible();
});

test("a browser with no room left shows the theme and starts again", async ({ page }) => {
  await open(page, { ownThemes: [MOSS] });
  await page.evaluate(() => {
    let size = 1 << 20;
    for (let at = 0; size >= 8; at++) {
      try {
        localStorage.setItem(`fill${at}`, "x".repeat(size));
      } catch {
        size >>= 1;
      }
    }
    // Room for which theme is chosen, not for all it paints.
    localStorage.setItem("fill0", localStorage.getItem("fill0").slice(120));
  });
  await themes(page).getByRole("radio", { name: /^Moss/ }).click();
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
  expect(await page.evaluate(() => localStorage.getItem("penguin.ownThemePaint"))).toBe(null);
  await page.reload();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeChecked();
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
});
