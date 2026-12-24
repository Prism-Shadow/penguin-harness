/**
 * The settings that are used outside Settings: each is changed where it is used.
 *
 * - Given `/usage#currency`, the currency in the Cost Center has the focus; choosing another from
 *   the keyboard changes the total's sign at once, and the choice is there after a reload.
 * - Given the Task Manager and an administrator, one switch turns the collection of CPU and memory on
 *   and off, and the server's answer keeps it after a reload.
 * - Given the plugin market with a search, its More menu opens the plugin sources; Back returns to
 *   the search as it was.
 * - Given a plugin with options of its own, its card's menu opens them, and the page's trail leads
 *   back to the market.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

test.use({ viewport: { width: 1280, height: 800 } });

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "zh" });
});

test("the currency is chosen in the Cost Center, and its address lands on it", async ({ page }) => {
  await page.goto("/usage#currency");
  const currency = page.getByRole("combobox", { name: "币种" });
  await expect(currency).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("option", { name: "USD $" }).click();
  await expect(currency).toContainText("USD $");
  await page.reload();
  await expect(currency).toContainText("USD $");
  await currency.click();
  await page.getByRole("option", { name: "跟随语言 ¥" }).click();
  await expect(currency).toContainText("跟随语言 ¥");
});

test("one switch in the Task Manager turns CPU and memory on and off", async ({ page }) => {
  await page.goto("/tasks");
  const collect = page.getByRole("switch", { name: "采集 CPU 与内存" });
  await expect(collect).not.toBeChecked();
  const saved = () =>
    page.waitForResponse(
      (r) => r.url().endsWith("/api/admin/plugin-config") && r.request().method() === "PUT",
    );
  let write = saved();
  await collect.click();
  await expect(collect).toBeChecked();
  expect((await write).ok()).toBe(true);
  await page.reload();
  await expect(collect).toBeChecked();
  write = saved();
  await collect.click();
  await expect(collect).not.toBeChecked();
  expect((await write).ok()).toBe(true);
});

test("the plugin sources open from the market and lead back to it as it was", async ({ page }) => {
  await page.goto("/plugins");
  const search = page.getByPlaceholder("搜索插件");
  await search.fill("task");
  await page.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("button", { name: "插件源" }).click();
  await expect(page).toHaveURL(/\/plugins\?view=sources$/);
  await expect(page.getByRole("heading", { name: "插件源", level: 1 })).toBeVisible();
  await expect(search).toBeHidden();
  await page.getByRole("button", { name: "回到插件市场" }).click();
  await expect(page).toHaveURL(/\/plugins$/);
  await expect(search).toHaveValue("task");
});

test("a plugin's options open from its card and lead back to the market", async ({ page }) => {
  await page.goto("/plugins");
  const card = page.locator('[data-plugin="task-manager"]').first();
  await card.getByRole("button", { name: /的操作$/ }).click();
  await page.getByRole("menuitem", { name: "选项" }).click();
  await expect(page).toHaveURL(/\/settings\/plugins\/@penguinharness\/task-manager$/);
  await page.getByRole("navigation", { name: "breadcrumb" }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/plugins$/);
  await expect(card).toBeVisible();
});
