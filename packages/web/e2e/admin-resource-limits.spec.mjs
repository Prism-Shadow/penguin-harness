/**
 * The limits an administrator sets for everyone, on Settings › Network & limits.
 *
 * - Given the stored limits, each field shows its own; a value out of range is said on leaving the
 *   field, and Save sends nothing while one stands.
 * - Saving one limit leaves the other as it was, and Restore defaults puts both back.
 * - A member has no such page: not in the list, not by its address, and not through the API.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

async function openLimits(page) {
  await setAccountPrefs(page.request, { lang: "en" });
  await page.goto("/settings/network#limits");
}

test("an administrator edits independent limits and restores the defaults", async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  const path = "/api/admin/settings";
  const stored = async () => (await (await page.request.get(path)).json()).settings;
  await expect(
    await page.request.put(path, { data: { terminalMaxOpen: 4, browserMaxOpen: 5 } }),
  ).toBeOK();
  await openLimits(page);
  const card = page.locator('[data-settings-anchor="limits"]');
  const terminals = card.getByRole("textbox", { name: "Maximum active terminals per user" });
  const tabs = card.getByRole("textbox", { name: "Maximum pages per built-in browser backend" });
  const save = card.getByRole("button", { name: "Save", exact: true });
  await expect(terminals).toHaveValue("4");
  await expect(tabs).toHaveValue("5");

  await tabs.fill("0");
  await expect(tabs).not.toHaveAttribute("aria-invalid", "true");
  await tabs.press("Tab");
  await expect(tabs).toHaveAttribute("aria-invalid", "true");
  await save.click();
  await expect(tabs).toBeFocused();
  expect(await stored()).toMatchObject({ terminalMaxOpen: 4, browserMaxOpen: 5 });

  await tabs.fill("8");
  await save.click();
  await expect.poll(stored).toMatchObject({ terminalMaxOpen: 4, browserMaxOpen: 8 });

  await card.getByRole("button", { name: "Restore defaults" }).click();
  await save.click();
  await expect.poll(stored).toMatchObject({ terminalMaxOpen: 12, browserMaxOpen: 20 });
});

test("a member cannot reach server resource limits", async ({ page }) => {
  const user = "resourcelimitmember";
  await provisionAndLogin(page.request, user, "password123");
  await openLimits(page);
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(page.getByRole("link", { name: "Appearance", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Network & limits" })).toHaveCount(0);
  expect(
    (await page.request.put("/api/admin/settings", { data: { terminalMaxOpen: 2 } })).status(),
  ).toBe(403);
});
