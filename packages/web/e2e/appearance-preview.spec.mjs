/**
 * Settings → Appearance: the preview at the top and what the page does for the hand.
 *
 * - Given a window high enough, the preview stays under the bar as the same whole card while the
 *   page scrolls; given a low one, it scrolls away.
 * - Given the text size's slider held, only the preview is drawn at the new size; let go, the app is.
 * - Given a click on its track, the knob ends under the pointer; given Esc while it is held, nothing
 *   is changed and the page stays open.
 * - Given any choices, Undo in the top row puts the look back as it was when the page was opened.
 * - Given the keyboard, every control on the page stops clear of the preview, and the arrow keys
 *   change the theme by its pictures.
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
const theme = (page) => page.evaluate(() => document.documentElement.dataset.theme);

for (const { width, height, stays } of [
  { width: 1440, height: 900, stays: true },
  { width: 390, height: 844, stays: true },
  { width: 1000, height: 600, stays: false },
  { width: 844, height: 390, stays: false },
]) {
  test(`the preview ${stays ? "stays, whole, under the bar" : "scrolls away"} at ${width}×${height}`, async ({
    page,
  }) => {
    await open(page, { width, height });
    const rest = await places(page);
    await scrollTo(page, 700);
    await page.waitForTimeout(300);
    const now = await places(page);
    if (!stays) {
      expect(now.card.bottom).toBeLessThan(now.page.top);
      return;
    }
    expect(now.card.height).toBe(rest.card.height);
    const gap = now.card.top - now.page.top;
    expect(gap).toBeGreaterThan(3);
    expect(gap).toBeLessThan(13);
    // Over the card and at its upper corners stands nothing of the page.
    const above = await page.locator(PREVIEW).evaluate((el) => {
      const { left, right, top } = el.querySelector(":scope > [inert]").getBoundingClientRect();
      return [
        [left + 1, top + 1],
        [right - 1, top + 1],
        [(left + right) / 2, top - 3],
      ].map(([x, y]) => el.contains(document.elementFromPoint(x, y)));
    });
    expect(above).toEqual([true, true, true]);
  });
}

test("the size's slider scales the preview while it is held, and the app when it is let go", async ({
  page,
}) => {
  await open(page);
  const size = () => page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  const drawn = () =>
    page
      .locator(`${PREVIEW} [data-slot=markdown] p`)
      .evaluate((p) => p.getBoundingClientRect().height);
  const row = page.locator("[data-settings-anchor=text-size]");
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const [knob, track] = [
    await row.locator("[data-slot=slider-thumb]").boundingBox(),
    await row.locator("[data-slot=slider]").boundingBox(),
  ];
  const [app, line, { card }] = [await size(), await drawn(), await places(page)];
  await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width - 8, knob.y + knob.height / 2, { steps: 5 });
  await expect.poll(drawn).toBeGreaterThan(line * 1.15);
  expect(await size()).toBe(app);
  const held = await drawn();
  await page.mouse.up();
  await expect.poll(size).toBe("20px");
  // The preview shows the same as when it was held, and is no taller.
  expect(Math.abs((await drawn()) - held)).toBeLessThan(1.5);
  expect((await places(page)).card.height).toBe(card.height);
});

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

test("Esc lets go of the slider's knob with nothing changed, and stays on the page", async ({
  page,
}) => {
  await open(page);
  const row = page.locator("[data-settings-anchor=text-size]");
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const [knob, track] = [
    await row.locator("[data-slot=slider-thumb]").boundingBox(),
    await row.locator("[data-slot=slider]").boundingBox(),
  ];
  const slider = page.getByRole("slider", { name: "Font size" });
  const y = knob.y + knob.height / 2;
  await page.mouse.move(knob.x + knob.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width - 8, y, { steps: 5 });
  await expect(slider).toHaveAttribute("aria-valuetext", "XL");
  await page.keyboard.press("Escape");
  await expect(slider).toHaveAttribute("aria-valuetext", "M");
  await page.mouse.move(track.x + 8, y, { steps: 5 });
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuetext", "M");
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
    "16px",
  );
  // The next change by the keyboard is taken.
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", "L");
});

test("Undo puts back what was changed since the page was opened", async ({ page }) => {
  await open(page);
  const undo = page.getByRole("button", { name: "Undo changes" });
  await expect(undo).toBeDisabled();
  await page.getByRole("radio", { name: "Doodle" }).click();
  await page.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Dark" }).click();
  const knob = page.getByRole("slider", { name: "Font size" });
  await knob.focus();
  await page.keyboard.press("ArrowRight");
  await expect(knob).toHaveAttribute("aria-valuetext", "L");
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(await theme(page)).toBe("doodle");
  await undo.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  // It has nothing left to undo, and the keyboard's place is still on it.
  await expect(undo).toBeDisabled();
  await expect(undo).toBeFocused();
  expect(await theme(page)).toBe("modern");
  await expect(knob).toHaveAttribute("aria-valuetext", "M");
  await expect(undo).toBeDisabled();
});

test("by the keyboard every control stops clear of the preview, and arrows choose a theme", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("radio", { name: "Frost" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => theme(page)).toBe("geek");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => theme(page)).toBe("modern");
  const seen = [];
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 12; i++) {
      const at = await page.evaluate(
        ([preview, scroller]) => {
          const el = document.activeElement;
          if (!el.closest(scroller)) return null;
          const { top, bottom } = el.getBoundingClientRect();
          return {
            name: el.getAttribute("aria-label") ?? el.id ?? el.textContent,
            inside: el.closest(preview) !== null,
            under:
              document.querySelector(`${preview} > [inert]`).getBoundingClientRect().bottom - top,
            past: bottom - document.querySelector(scroller).getBoundingClientRect().bottom,
          };
        },
        [PREVIEW, SCROLLER],
      );
      if (at === null) {
        if (key === "Tab") await page.keyboard.press("Shift+Tab");
        break;
      }
      seen.push(at);
      await page.keyboard.press(key);
    }
  }
  expect(seen.length).toBeGreaterThan(12);
  expect(seen.filter((at) => at.inside || at.under > 0 || at.past > 0)).toEqual([]);
});
