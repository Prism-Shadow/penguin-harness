/**
 * Settings → Appearance: how much of the desktop shows through the sidebar.
 *
 * - Given a window without the macOS material, or one over the user's own picture, there is no such
 *   row; the picture's own slider has another name.
 * - Given the slider held, the sidebar follows it and nothing is set; given Esc, it goes back.
 * - Given it is let go, the value is this device's: in its storage, not in the account, and on the
 *   page before the app itself starts after a reload.
 * - Given Undo, or the middle of the slider, the sidebar is the theme's own again.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { standInBridge } from "./window-bridge.mjs";

const BASE = process.env.BASE_URL;
const ROW = "[data-settings-anchor=sidebar-transparency]";

async function open(page, { material = true, picture = "none", themeId = "modern" } = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, {
    lang: "en",
    initialPasswordBannerDismissed: true,
    themeId,
    themeMode: "dark",
    accent: "neutral",
    background: { transparency: 80, mode: "cover", position: "center center", picture },
  });
  if (material) await page.addInitScript(standInBridge);
  await page.goto(`${BASE}/settings/appearance`);
  await expect(page.locator("[data-slot=appearance-preview]")).toBeVisible({ timeout: 60_000 });
  // What loads after it moves the rows.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
}

/** How strongly the tint covers what is behind the window, 0 to 1. */
const tint = (page) =>
  page.evaluate(() => {
    const color = getComputedStyle(document.querySelector(".ui-shell")).backgroundColor;
    return Number(color.match(/\/ ([\d.]+)\)/)?.[1] ?? 1);
  });
const kept = (page) => page.evaluate(() => localStorage.getItem("penguin.sidebarClarity"));

/** Takes the knob and holds it at a share of the track. */
async function hold(page, share) {
  const row = page.locator(ROW);
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const [knob, track] = [
    await row.locator("[data-slot=slider-thumb]").boundingBox(),
    await row.locator("[data-slot=slider]").boundingBox(),
  ];
  const y = knob.y + knob.height / 2;
  await page.mouse.move(knob.x + knob.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * share, y, { steps: 6 });
}

test("the sidebar follows the held slider, and only letting go sets it", async ({ page }) => {
  await open(page);
  const knob = page.getByRole("slider", { name: "Sidebar transparency" });
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  const rest = await tint(page);
  expect(rest).toBeCloseTo(0.36, 2);

  await hold(page, 1);
  await expect(knob).toHaveAttribute("aria-valuetext", "100%");
  expect(await tint(page)).toBeLessThan(rest * 0.5);
  expect(await kept(page)).toBeNull();
  await page.keyboard.press("Escape");
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  expect(await tint(page)).toBeCloseTo(rest, 2);
  await page.mouse.up();
  expect(await kept(page)).toBeNull();
  await expect(page).toHaveURL(/settings\/appearance/);

  await hold(page, 0);
  await page.mouse.up();
  await expect(knob).toHaveAttribute("aria-valuetext", "Opaque");
  expect(await tint(page)).toBe(1);
  expect(await kept(page)).toBe("0");
  const { prefs } = await (await page.request.get(`${BASE}/api/me/prefs`)).json();
  expect(JSON.stringify(prefs)).not.toMatch(/clarity/i);

  await page.getByRole("button", { name: "Undo changes" }).click();
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  expect(await tint(page)).toBeCloseTo(rest, 2);
  expect(await kept(page)).toBeNull();
});

test("what is set is there before the app starts", async ({ page }) => {
  await open(page);
  await hold(page, 0.99);
  await page.mouse.up();
  const set = await page.evaluate(() =>
    document.documentElement.style.getPropertyValue("--sidebar-clarity"),
  );
  expect(Number(set)).toBeGreaterThan(0.9);
  // The app's own code never arrives.
  await page.route(/\/assets\/.*\.js/, (route) => route.abort());
  await page.reload({ waitUntil: "commit" });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.style.getPropertyValue("--sidebar-clarity")),
    )
    .toBe(set);
});

test("a dragged knob finds the default again", async ({ page }) => {
  await open(page);
  const knob = page.getByRole("slider", { name: "Sidebar transparency" });
  await hold(page, 0.9);
  await page.mouse.up();
  await expect(knob).not.toHaveAttribute("aria-valuetext", "Default");
  await hold(page, 0.51);
  await page.mouse.up();
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  // The keyboard goes on through it.
  await knob.press("ArrowRight");
  await expect(knob).toHaveAttribute("aria-valuetext", "51%");
});

for (const [name, setup] of [
  ["a browser", { material: false }],
  ["a theme that keeps its sidebar opaque", { themeId: "geek" }],
  ["a window over a picture", { picture: "dunes" }],
]) {
  test(`${name} has no such row`, async ({ page }) => {
    await open(page, setup);
    await expect(page.locator("[data-settings-anchor=accent]")).toBeVisible();
    await expect(page.locator(ROW)).toHaveCount(0);
    if (setup.picture)
      await expect(page.getByRole("slider", { name: "Picture transparency" })).toBeVisible();
  });
}
