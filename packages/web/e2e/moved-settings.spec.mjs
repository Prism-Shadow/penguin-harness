/**
 * The settings that are used outside Settings: each is changed where it is used.
 *
 * - Given `/usage#currency`, the currency in the Cost Center has the focus; choosing another from
 *   the keyboard changes the total's sign at once, and the choice is there after a reload.
 * - Given the Task Manager and an administrator, a card's switch turns the collection of CPU and memory
 *   on, also after a reload, and the header's "…" menu turns it off; the focus goes along.
 * - Given the plugin market with a search, its More menu opens the plugin sources; Back returns to
 *   the search as it was.
 * - Given the Task Manager's card in the market, its menu opens the one option it has, on the Task
 *   Manager's page, and Back returns to the market. A sandbox backend's options open on their page
 *   under Agent access, whose trail leads there.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { BACKEND, withSandboxBackend } from "./sandbox-backend.mjs";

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
  await page.getByRole("option", { name: "美元 $" }).click();
  await expect(currency).toContainText("美元 $");
  await page.reload();
  await expect(currency).toContainText("美元 $");
  await currency.click();
  await page.getByRole("option", { name: "跟随语言 ¥" }).click();
  await expect(currency).toContainText("跟随语言 ¥");
});

test("the Task Manager turns CPU and memory on from its card and off from its menu", async ({
  page,
}) => {
  await page.goto("/tasks#collect");
  const collect = page.getByRole("switch", { name: "采集 CPU 与内存" });
  await expect(collect).toBeFocused();
  await expect(collect).not.toBeChecked();
  await page.keyboard.press("Space");
  await expect(collect).toHaveCount(0);
  const more = page
    .locator('[data-slot="page-header-actions"]')
    .getByRole("button", { name: "更多操作" });
  await expect(more).toBeFocused();
  await page.reload();
  await expect(more).toBeFocused();
  await expect(collect).toHaveCount(0);
  await more.click();
  await page.getByRole("button", { name: "停止采集 CPU 与内存" }).click();
  await expect(collect).not.toBeChecked();
  await expect(collect).toBeFocused();
});

test("the plugin sources open from the market and lead back to it as it was", async ({ page }) => {
  await page.goto("/plugins");
  const search = page.getByPlaceholder("搜索插件");
  await search.fill("task");
  await page
    .locator('[data-slot="page-header-actions"]')
    .getByRole("button", { name: "更多操作" })
    .click();
  await page.getByRole("button", { name: "插件源" }).click();
  await expect(page).toHaveURL(/\/plugins\?view=sources$/);
  await expect(page.getByRole("heading", { name: "插件源", level: 1 })).toBeVisible();
  await expect(search).toBeHidden();
  await page.getByRole("button", { name: "回到插件市场" }).click();
  await expect(page).toHaveURL(/\/plugins$/);
  await expect(search).toHaveValue("task");
});

test("a plugin's options open from its card and lead back to the market", async ({ page }) => {
  await withSandboxBackend(page);
  await page.goto("/plugins");
  const card = page.locator('[data-plugin="task-manager"]').first();
  await card.getByRole("button", { name: /的操作$/ }).click();
  await page.getByRole("menuitem", { name: "选项" }).click();
  // The Task Manager's one option stands on its own page.
  await expect(page).toHaveURL(/\/tasks#collect$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/plugins$/);
  await expect(card).toBeVisible();
  await page.goto(`/settings/plugins/${BACKEND}`);
  await expect(page).toHaveURL(/\/settings\/access\/@penguinharness\/sandbox-seatbelt$/);
  await page.getByRole("navigation", { name: "面包屑" }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/settings\/access$/);
});
