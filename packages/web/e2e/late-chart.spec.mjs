/**
 * The file of the Usage page's chart comes with the first chart. When it doesn't come (the line is cut, or
 * the server has a newer build), the chart's place says so and the page around it stays; the reload brings
 * it. A browser keeps a failed `import()` for as long as the page lives, so only a real one shows this.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { composer, mockProject, send } from "./home-send.mjs";

test("a chart whose file is missing says so in its place", async ({ page }) => {
  await mockProject(page, "late_chart");
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true, lang: "zh" });
  await page.goto(`${process.env.BASE_URL}/chat/new`);
  await composer(page).fill("hello");
  await send(page).click();
  await expect(page.getByText("Command finished").first()).toBeVisible({ timeout: 60_000 });

  const plot = "**/assets/usage-plot-*.js";
  await page.route(plot, (route) => route.fulfill({ status: 404 }));
  await page.goto(`${process.env.BASE_URL}/usage`);
  const missing = page.locator("[data-unloaded]");
  await expect(missing).toContainText("这部分没能加载");
  await expect(page.getByRole("table").first()).toBeVisible();

  await page.unroute(plot);
  await missing.getByRole("button", { name: "重新加载" }).click();
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await expect(missing).toHaveCount(0);
});
