/**
 * Back and forward through Settings, in a browser and in the desktop window's top row.
 *
 * - Given Settings opened from a page, walking its pages, the browser's back and forward step
 *   through them, back past the first page returns to the page Settings was opened from, and
 *   forward goes back into Settings.
 * - Given Settings open, "Back to app" returns to that page, and so does Esc.
 * - Given the desktop window's top row (the shell's bridge, stood in for here), every button of
 *   WindowNav is no-drag once the page's app regions are folded the way Electron folds them: in
 *   document order, a later region over an earlier one, whatever paints on top. A drag region laid
 *   out after WindowNav over its buttons (a pane's header, a Settings page's bar) swallows a real
 *   click, which a synthetic click never shows; that is the bug this pins. No pane shares a point
 *   with WindowNav, open or folded, and its buttons keep their place in the window. Then
 *   WindowNav's back and forward walk Settings and leave it, with the sidebar open and folded, on
 *   macOS and on Windows.
 * - Given a link to a card far down the page, in a fold and under cards whose rows load late (the
 *   limits on Server), the fold is open and the card on screen once the page has settled.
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

/** Opens Settings the way a person does: the gear at the sidebar's foot. */
async function openSettings(page) {
  await page.getByRole("complementary").getByRole("button", { name: "设置", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
}

/** A page in the Settings sidebar, by its address. */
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
  await openCategory(page, "keyboard");

  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/general$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/agents$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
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

// macOS places WindowNav's buttons after the traffic lights, Windows and Linux at the window's edge.
for (const platform of ["darwin", "win32"]) {
  test(`WindowNav's buttons take real clicks and keep their place, and its back and forward walk Settings (${platform})`, async ({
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
    await expect(page).toHaveURL(/\/settings\/appearance$/);
    await back.click();
    await expect(page).toHaveURL(/\/agents$/);
    await forward.click();
    await expect(page).toHaveURL(/\/settings\/appearance$/);
    await forward.click();
    await expect(page).toHaveURL(/\/settings\/general$/);

    // Folded, WindowNav is where it was, and the page is drawn under its buttons, not behind them.
    const pane = page.locator(".shell-card");
    const open = await nav
      .getByRole("button")
      .evaluateAll((all) => all.map((button) => button.getBoundingClientRect().toJSON()));
    const last = open.at(-1);
    expect((await pane.boundingBox()).x).toBeGreaterThan(last.right);
    await fold.click();
    await expect(page.locator('[data-slot="app-shell"][data-sidebar="collapsed"]')).toHaveCount(1);
    const title = page.locator("h1:not(:is([inert], [data-leaving]) *)");
    await expect.poll(async () => (await title.boundingBox()).y).toBeGreaterThan(last.bottom);
    expect(
      await nav
        .getByRole("button")
        .evaluateAll((all) => all.map((button) => button.getBoundingClientRect().toJSON())),
    ).toEqual(open);
    await allHoles();
    await back.click();
    await expect(page).toHaveURL(/\/settings\/appearance$/);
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

test("a link to a card in a fold, under cards that load late, still lands on it", async ({
  page,
}) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "zh" });
  // The proxy's rows arrive after the page draws, above the fold that has the limits.
  await page.goto(`${BASE}/settings/server#limits`);
  await expect(page.locator('[data-settings-anchor="limits"]')).toBeVisible();
  await page.waitForTimeout(2500);
  expect(await inView(page, '[data-settings-anchor="limits"]')).toBe(true);
});
