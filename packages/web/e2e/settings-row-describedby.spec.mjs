/**
 * Every Settings row's line describes its control, on every page.
 *
 * - Given any Settings page an admin can open (every category, the plugin sources, the module
 *   requests and each plugin's own page), every form control at the end of a row that shows a
 *   description under its name (an input, a switch, a select, a segmented control, swatches, a
 *   slider) is described by that row: its `aria-describedby` names the row's description. Buttons
 *   are actions, not values, and a hidden file input is a picker's, so neither is checked.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";

const BASE = process.env.BASE_URL;

test.use({ viewport: { width: 1280, height: 900 } });

/**
 * The described rows whose controls are not described by them, on the page on screen, and how
 * many controls were checked. A switch's or a select's own hidden form input is not a control.
 */
function undescribed(page) {
  return page.evaluate(() => {
    const CONTROLS = [
      'input:not([type="hidden"]):not([type="file"]):not([aria-hidden="true"]):not([tabindex="-1"])',
      "textarea",
      '[role="switch"]',
      '[role="radiogroup"]',
      '[role="combobox"]',
      '[data-slot="select-trigger"]',
      '[role="slider"]',
    ].join(", ");
    const missing = [];
    let checked = 0;
    for (const row of document.querySelectorAll(
      '[data-slot="inset-group-content"] [data-slot="item"]',
    )) {
      if (row.matches("a")) continue;
      const line = row.querySelector(
        ':scope > [data-slot="item-content"] > [data-slot="item-description"]',
      );
      if (line === null || line.getClientRects().length === 0) continue;
      const actions = row.querySelector(':scope > [data-slot="item-actions"]');
      if (actions === null) continue;
      // A control inside another control (a radio inside its group) is described by its group.
      const controls = [...actions.querySelectorAll(CONTROLS)].filter(
        (c) =>
          c.parentElement?.closest(CONTROLS) === null ||
          !actions.contains(c.parentElement.closest(CONTROLS)),
      );
      for (const control of controls) {
        checked += 1;
        const ids = (control.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
        const said = ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
        if (!said.includes(line.textContent ?? "")) {
          const name = row.querySelector('[data-slot="item-title"]')?.textContent ?? "?";
          missing.push(
            `${location.pathname}: ${name} (${control.tagName.toLowerCase()}${control.getAttribute("role") ? `[role=${control.getAttribute("role")}]` : ""})`,
          );
        }
      }
    }
    return { missing, checked };
  });
}

test("every described row describes its control, on every Settings page", async ({ page }) => {
  test.setTimeout(300_000);
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await page.goto(`${BASE}/settings/account`);
  await expect(page.locator("nav a[href^='/settings/']").first()).toBeVisible();
  const categories = await page
    .locator("nav a[href^='/settings/']")
    .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  const pages = [
    ...new Set([...categories, "/settings/plugins/sources", "/settings/plugins/requests"]),
  ];
  /** Moves within the app (one page load for the whole sweep): the router follows a popstate. */
  const go = async (href) => {
    await page.evaluate((to) => {
      history.pushState(null, "", to);
      dispatchEvent(new PopStateEvent("popstate"));
    }, href);
    await page.waitForTimeout(1500);
  };
  // Each plugin's own page, as the Plugins directory lists them.
  await go("/settings/plugins");
  for (const href of await page
    .locator('[data-slot="inset-group-content"] a[href^="/settings/plugins/"]')
    .evaluateAll((links) => links.map((a) => a.getAttribute("href")))) {
    if (!pages.includes(href)) pages.push(href);
  }
  const missing = [];
  let checked = 0;
  for (const href of pages) {
    await go(href);
    const found = await undescribed(page);
    missing.push(...found.missing);
    checked += found.checked;
  }
  expect(missing).toEqual([]);
  // The sweep reached the controls: the pages hold dozens of described ones.
  expect(checked).toBeGreaterThanOrEqual(25);
});
