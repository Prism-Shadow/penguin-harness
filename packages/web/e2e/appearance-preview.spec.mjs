/**
 * Settings → Appearance: the preview at the top scrolls with the page, in a high window as in a low
 * one, on the page and in the editor of one's own theme.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const PREVIEW = "[data-slot=appearance-preview]";
const SCROLLER = "[data-settings-page] [data-slot=page-frame]";

async function open(page, { width = 1440, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, {
    lang: "en",
    themeId: "modern",
    themeMode: "light",
    accent: "neutral",
    textSize: "m",
  });
  await page.goto(`${BASE}/settings/appearance`);
  await expect(page.locator(PREVIEW)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** The preview's card and the page's scroller, in the window. */
const places = (page) =>
  page.evaluate(
    ([preview, scroller]) => {
      const at = (el) => {
        const { top, bottom, height } = el.getBoundingClientRect();
        return { top, bottom, height };
      };
      return {
        card: at(document.querySelector(`${preview} > [inert]`)),
        page: at(document.querySelector(scroller)),
      };
    },
    [PREVIEW, SCROLLER],
  );
const scrollTo = (page, top) =>
  page.locator(SCROLLER).evaluate((el, to) => {
    el.scrollTop = to;
  }, top);

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test(`the preview scrolls with the page at ${width}×${height}`, async ({ page }) => {
    await open(page, { width, height });
    for (const path of ["appearance", "appearance/customize"]) {
      await page.goto(`${BASE}/settings/${path}`);
      await expect(page.locator(PREVIEW)).toBeVisible();
      await scrollTo(page, 0);
      // Within the page: the notice about the first password may come in above it meanwhile.
      const down = async () => {
        const at = await places(page);
        return at.card.top - at.page.top;
      };
      const rest = await down();
      await scrollTo(page, 100);
      expect(rest - (await down()), path).toBeCloseTo(100, 0);
      await scrollTo(page, 700);
      const now = await places(page);
      expect(now.card.bottom, path).toBeLessThan(now.page.top);
    }
  });
}
