/**
 * The "…" menu of a provider on the Models page, driven in a browser (the unit suites render it
 * to static markup and cannot press anything):
 *
 * - With nothing chosen, a provider lists its models by the price billed now, low to high, so its
 *   free models lead.
 * - The button opens a menu from the keyboard, its focus on the first sort with the current one
 *   checked; the arrows walk it, Enter picks "Name (A→Z)", the menu closes and focus is back on
 *   it. The provider then lists its models by name, digit runs read as numbers.
 * - The choice survives a reload, and leaves the other providers on price.
 * - Escape closes the menu onto its button, but not after the mouse pressed it: the next Space would
 *   open it again. "Provider settings…" opens the settings dialog, which hands focus back
 *   to the button when it closes.
 * - Picking "Price (low to high)" again restores the first order.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;

/** The name of every row on screen, and whether its price reads Free, in the order shown. */
const models = (page) =>
  page.locator("section[data-provider]").evaluate((el) =>
    [...el.querySelectorAll("[data-model]")].map((row) => ({
      name: row.querySelector('[data-slot="table-row-button"]').textContent.trim(),
      free: row.lastElementChild.textContent.trim() === "Free",
    })),
  );

test("models: a provider's menu sorts its models and opens its settings", async ({ page }) => {
  await provisionAndLogin(page.request, "modelsortuser", "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  await page.goto(`${BASE}/models`);

  /** Opens a provider from the list, and reads its models. */
  const open = async (id) => {
    await page.locator(`[data-group="${id}"] button`).click();
    await expect(page.locator(`section[data-provider="${id}"] [data-model]`).first()).toBeVisible();
    return models(page);
  };
  const tokenDanceByPrice = await open("tokendance");
  const byPrice = await open("openrouter");
  expect(byPrice.length, "OpenRouter holds the catalog's rows").toBeGreaterThan(3);
  const firstPaid = byPrice.findIndex((row) => !row.free);
  expect(firstPaid, "a free model leads the default order").toBeGreaterThan(0);
  expect(byPrice.slice(firstPaid).some((row) => row.free)).toBe(false);

  // Keyboard: open, walk, pick.
  const gear = page.getByRole("button", { name: "More actions OpenRouter", exact: true });
  await expect(gear).toHaveAttribute("aria-haspopup", "menu");
  await gear.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: "More actions OpenRouter" });
  const priceAsc = menu.getByRole("menuitemradio", { name: "Price (low to high)" });
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  // Past what comes before the sorts, to the one in force.
  for (let i = await menu.getByRole("menuitem").count(); i > 1; i -= 1)
    await page.keyboard.press("ArrowDown");
  await expect(priceAsc).toBeFocused();
  await expect(priceAsc).toHaveAttribute("aria-checked", "true");
  await expect(menu.getByRole("menuitemradio")).toHaveCount(3);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const byNameItem = menu.getByRole("menuitemradio", { name: "Name (A→Z)" });
  await expect(byNameItem).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(gear).toBeFocused();

  const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const byName = (await models(page)).map((row) => row.name);
  expect(byName).toEqual([...byName].sort(collator.compare));
  expect(byName).not.toEqual(byPrice.map((row) => row.name));

  // Remembered in this browser, for this provider alone; so is the provider.
  await page.reload();
  await expect(gear).toBeVisible();
  expect((await models(page)).map((row) => row.name)).toEqual(byName);
  expect(await open("tokendance")).toEqual(tokenDanceByPrice);
  await open("openrouter");
  await gear.click();
  await expect(byNameItem).toHaveAttribute("aria-checked", "true");
  await expect(priceAsc).toHaveAttribute("aria-checked", "false");

  // The mouse pressed the gear, so nothing has the focus and a Space opens no menu.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(gear).not.toBeFocused();
  await page.keyboard.press("Space");
  await expect(gear).toHaveAttribute("aria-expanded", "false");

  // By key Escape closes onto the gear; Provider settings… opens the dialog.
  await gear.press("Enter");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(gear).toBeFocused();
  await gear.press("Enter");
  await menu.getByRole("menuitem", { name: "Provider settings…" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "OpenRouter settings" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(gear).toBeFocused();

  // Back to price, low to high: the first order again.
  await gear.click();
  await priceAsc.click();
  await expect(menu).toBeHidden();
  expect(await models(page)).toEqual(byPrice);
});
