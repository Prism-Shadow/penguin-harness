/**
 * Settings → Appearance: the preview at the top and what the page does for the hand.
 *
 * - Given the page scrolls, the preview goes with it, in a high window as in a low one.
 * - Given the text size's slider held, only the preview is drawn at the new size; let go, the app is.
 * - Given it held with the preview out of view, the size's name in the row is written in that size.
 * - Given a click on its track, the knob ends under the pointer; given Esc while it is held, nothing
 *   is changed and the page stays open.
 * - Given any choices, Undo in the top row puts the look back as it was when the page was opened.
 * - Given the keyboard, every control on the page stops whole inside it, and the arrow keys
 *   change the theme by its pictures.
 * - Given a link to a setting that is folded away, or to the packs' old page, it is opened and shown.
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

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`the size held is seen in its row at ${width}×${height}, and nothing in the row moves`, async ({
    page,
  }) => {
    await open(page, { width, height });
    const row = page.locator("[data-settings-anchor=text-size]");
    await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const sample = row.locator("[data-slot=size-sample]");
    const written = () => sample.evaluate((el) => getComputedStyle(el).fontSize);
    const stand = async () => [
      await row.boundingBox(),
      await row.locator("[data-slot=slider]").boundingBox(),
      await sample.boundingBox().then(({ x, width: wide }) => [x, wide]),
    ];
    const knob = await row.locator("[data-slot=slider-thumb]").boundingBox();
    const [rest, track] = [await stand(), await row.locator("[data-slot=slider]").boundingBox()];
    expect(await written()).toBe("16px");
    const y = knob.y + knob.height / 2;
    await page.mouse.move(knob.x + knob.width / 2, y);
    await page.mouse.down();
    for (const [share, size] of [
      [0.75, "18px"],
      [1, "20px"],
      [0.25, "15px"],
      [0, "14px"],
    ]) {
      await page.mouse.move(track.x + 8 + (track.width - 16) * share, y, { steps: 3 });
      await expect.poll(written).toBe(size);
      expect(await stand()).toEqual(rest);
      expect(await sample.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    }
    await page.mouse.up();
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize))
      .toBe("14px");
    expect(await written()).toBe("14px");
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

test("by the keyboard every control stops whole inside the page, and arrows choose a theme", async ({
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
          const seen = document.querySelector(scroller).getBoundingClientRect();
          return {
            name: el.getAttribute("aria-label") ?? el.id ?? el.textContent,
            inside: el.closest(preview) !== null,
            above: seen.top - top,
            past: bottom - seen.bottom,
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
  expect(seen.filter((at) => at.inside || at.above > 0 || at.past > 0)).toEqual([]);
});

test("what is folded opens for a link to it, and the packs' old address leads there", async ({
  page,
}) => {
  await open(page);
  await expect(page.getByRole("radiogroup", { name: "Code font" })).toBeHidden();
  await expect(page.getByRole("radiogroup", { name: "Terminal theme" })).toBeHidden();
  await page.goto(`${BASE}/settings/appearance#code-font`);
  const codeFont = page.getByRole("radiogroup", { name: "Code font" });
  await expect(codeFont).toBeInViewport();
  await expect(codeFont.getByRole("radio", { checked: true })).toBeFocused();
  // A reload finds it open, at the place it was left.
  await page.reload();
  await expect(codeFont).toBeInViewport();
  // Closed again by hand, the same row asked for a second time opens it again.
  const fonts = page.locator("[data-settings-anchor=fonts]").getByRole("button");
  await fonts.click();
  await expect(codeFont).toBeHidden();
  await page.locator("[data-sidebar] input").first().fill("Code font");
  await page.locator('a[href$="#code-font"]').first().click();
  await expect(codeFont).toBeInViewport();
  await expect(codeFont.getByRole("radio", { checked: true })).toBeFocused();
  await page.goto(`${BASE}/settings/account`);
  await page.goto(`${BASE}/settings/appearance/theme-packs`);
  await expect(page).toHaveURL(/\/settings\/appearance#theme-packs$/);
  await expect(page.locator("[data-pack-id]").first()).toBeInViewport();
});
