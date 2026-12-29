/**
 * Settings → Appearance: the preview at the top scrolls with the page, in a high window as in a low
 * one, on the page and in the editor of one's own theme; and a text size chosen by hand resizes the
 * page around the pointer, not away from it.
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

test("a click on the slider's track leaves the knob under the pointer", async ({ page }) => {
  await open(page);
  // The knob glides to the place pressed: with motion, and let go before it is there.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const row = page.locator("[data-settings-anchor=text-size]");
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const knob = row.locator("[data-slot=slider-thumb]");
  const [track, from] = [
    await row.locator("[data-slot=slider]").boundingBox(),
    await knob.boundingBox(),
  ];
  const at = track.x + track.width * 0.96;
  await page.mouse.move(at, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize))
    .toBe("20px");
  await page.waitForTimeout(1200);
  const to = await knob.boundingBox();
  expect(Math.abs(to.x + to.width / 2 - at)).toBeLessThan(8);
  expect(Math.abs(to.y + to.height / 2 - (from.y + from.height / 2))).toBeLessThan(2);
});
