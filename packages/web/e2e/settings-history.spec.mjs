/**
 * Back and forward through Settings, in a browser.
 *
 * - Walking its pages, the browser's back and forward step through them, back past the first
 *   returns to the page Settings was opened from, and forward goes back in. "Back to app" and Esc
 *   return to that page too.
 * - A link to a card in a fold, under cards whose rows load late, opens the fold and lands on it.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;

test.use({ viewport: { width: 1280, height: 800 } });

/** Opens Settings the way a person does: by the account menu. */
async function openSettings(page) {
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^admin/, expanded: false })
    .last()
    .click();
  await page.getByRole("menuitem", { name: "设置", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
}

/** A page in the Settings sidebar, by its address. */
async function openCategory(page, category) {
  await page.locator(`nav a[href="/settings/${category}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/settings/${category}$`));
}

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
