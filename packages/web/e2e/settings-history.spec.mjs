/**
 * Back and forward through Settings, in a browser and in the desktop window's top row.
 *
 * - Given Settings opened from a page, walking categories, the browser's back and forward step
 *   through them, back past the first category returns to the page Settings was opened from, and
 *   forward goes back into Settings.
 * - Given Settings open, "Back to app" returns to that page, and so does Esc.
 * - Given the desktop window's top row (the shell's bridge, stood in for here), every button of
 *   WindowNav is a no-drag hole once the page's app regions are folded the way Electron folds
 *   them: in document order, a later region over an earlier one, whatever paints on top. A drag
 *   region laid out after WindowNav over its buttons (the sidebar's top row, a Settings page's bar)
 *   swallows a real click, which a synthetic click never shows; that is the bug this pins. Then
 *   WindowNav's back and forward walk Settings and leave it, with the sidebar open and folded, on
 *   macOS and on Windows.
 * - Given a link to a card under a card whose rows load late (the limits under the proxy probe),
 *   the card is still on screen once the page has settled.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;

test.use({ viewport: { width: 1280, height: 800 } });

/** The desktop shell's window bridge (packages/desktop/src/preload.ts), as a page sees it. */
function standInBridge(platform) {
  window.penguinWindow = {
    platform,
    bandHeight: 38,
    isMaximized: () => false,
    onMaximizedChange: () => () => {},
    minimize() {},
    toggleMaximize() {},
    close() {},
    placeWindowButtons() {},
    setVibrancy() {},
    isVibrant: () => false,
    onVibrancyChange: () => () => {},
  };
}

/** Opens Settings the way a person does: the account menu's Settings row. */
async function openSettings(page) {
  // The Project switcher above it names the admin too, and its menu has Project settings.
  await page
    .getByRole("complementary")
    .getByRole("button", { name: new RegExp("^" + ADMIN_ID) })
    .last()
    .click();
  await page.getByRole("menuitem", { name: "设置", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/account$/);
}

/** A category in the Settings sidebar, by its address. */
async function openCategory(page, category) {
  await page.locator(`nav a[href="/settings/${category}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/settings/${category}$`));
}

const path = (page) => new URL(page.url()).pathname;

test("the browser's back and forward walk Settings, leave it and come back", async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "zh" });
  await page.goto(`${BASE}/agents`);
  await openSettings(page);
  await openCategory(page, "general");
  await openCategory(page, "appearance");

  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/general$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/agents$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/settings\/general$/);

  // "Back to app" returns to the page Settings was opened from.
  await page.getByRole("button", { name: /^返回/ }).click();
  await expect(page).toHaveURL(/\/agents$/);

  // Esc leaves too.
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/general$/);
  await page.locator("body").click({ position: { x: 900, y: 600 } });
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/agents$/);
});

/**
 * Where a click at WindowNav's buttons lands once the app regions are folded as Electron folds
 * them: for each button, the app region of the last element in document order whose box holds the
 * button's centre ("none" when no region does).
 */
async function foldedRegions(page) {
  return page.evaluate(() => {
    const regions = [];
    for (const el of document.querySelectorAll("*")) {
      const region = getComputedStyle(el).getPropertyValue("app-region").trim();
      if (region === "drag" || region === "no-drag") regions.push([el, region]);
    }
    const nav = document.querySelector('[data-slot="window-nav"]');
    return [...nav.querySelectorAll("button")].map((button) => {
      const b = button.getBoundingClientRect();
      const x = b.left + b.width / 2;
      const y = b.top + b.height / 2;
      let last = "none";
      for (const [el, region] of regions) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
          last = region;
      }
      return `${button.getAttribute("aria-label")}: ${last}`;
    });
  });
}

// macOS places WindowNav after the traffic lights, Windows and Linux at the window's edge: the
// hole follows `--window-nav-start` on each.
for (const platform of ["darwin", "win32"]) {
  test(`WindowNav's buttons are no-drag holes, and its back and forward walk Settings (${platform})`, async ({
    page,
  }) => {
    await page.addInitScript(standInBridge, platform);
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang: "zh" });
    await page.goto(`${BASE}/agents`);
    const nav = page.locator('[data-slot="window-nav"]');
    await expect(nav).toBeVisible();
    const back = nav.getByRole("button", { name: "后退" });
    const forward = nav.getByRole("button", { name: "前进" });
    const fold = nav.getByRole("button").first();

    const allHoles = async () => {
      for (const line of await foldedRegions(page)) expect(line).toMatch(/: no-drag$/);
    };
    await allHoles();

    await openSettings(page);
    await openCategory(page, "general");
    await allHoles();

    await back.click();
    await expect(page).toHaveURL(/\/settings\/account$/);
    await back.click();
    await expect(page).toHaveURL(/\/agents$/);
    await forward.click();
    await expect(page).toHaveURL(/\/settings\/account$/);
    await forward.click();
    await expect(page).toHaveURL(/\/settings\/general$/);

    // Folded, WindowNav lies over the content pane's top row, a Settings page's bar included.
    await fold.click();
    await expect(page.locator('[data-slot="sidebar"][data-state="collapsed"]')).toHaveCount(1);
    await allHoles();
    await back.click();
    await expect(page).toHaveURL(/\/settings\/account$/);
    await forward.click();
    await expect(page).toHaveURL(/\/settings\/general$/);
    await fold.click();
    expect(path(page)).toBe("/settings/general");
  });
}

/** The vertical centre of an element's box, against the viewport's height. */
const inView = (page, selector) =>
  page.evaluate((sel) => {
    const r = document.querySelector(sel)?.getBoundingClientRect();
    return r !== undefined && r.top >= 0 && r.bottom <= window.innerHeight;
  }, selector);

test("a link to a card under a card that loads late still lands on it", async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "zh" });
  // The proxy probe's rows arrive after the page draws, above the limits card.
  await page.goto(`${BASE}/settings/network#limits`);
  await expect(page.locator('[data-settings-anchor="limits"]')).toBeVisible();
  await page.waitForTimeout(2500);
  expect(await inView(page, '[data-settings-anchor="limits"]')).toBe(true);
});
