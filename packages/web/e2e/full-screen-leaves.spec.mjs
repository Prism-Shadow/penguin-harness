/**
 * Leaving an app's full screen shows the app, whatever way it was entered and left (locale en):
 *
 * - Opened from its row in the sidebar while a conversation is in front, or from its tile: the way
 *   out leads to the app, and Back to what was there before.
 * - The app is never started again: its frame is the same one before, in and after full screen,
 *   with what was scrolled and typed in it.
 * - A tab pressed inside a system app keeps full screen, and leaving shows that tab.
 * - In a panel beside a conversation, it comes back to that panel at its size, with the keyboard,
 *   which does not go to the message box.
 * - Escape leaves; an open menu takes the first press.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const SLIDES = "app:default_agent/slides";
const slot = (page, id) => page.locator(`[data-workspace-page="${id}"]`);
const row = (page, key) =>
  page.getByRole("navigation", { name: "Apps", exact: true }).locator(`[data-app-row="${key}"]`);
const ball = (page) => page.getByRole("button", { name: "Exit full screen", exact: true });
const box = async (locator) => {
  const { x, y, width, height } = await locator.boundingBox();
  return [x, y, width, height].map(Math.round);
};
async function fullScreen(page, key) {
  await row(page, key).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Full screen", exact: true }).click();
  await expect(ball(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
});

test("from the sidebar's row, with another page in front, the way out leads to the app", async ({
  page,
}) => {
  for (const [key, path] of [
    ["default_agent/slides", "/apps?app=default_agent%2Fslides"],
    ["system_agent/plugins", "/plugins"],
    ["system_agent/models", "/models"],
  ]) {
    await page.goto(path);
    await expect(row(page, key)).toBeVisible();
    await page.getByRole("link", { name: "New chat", exact: true }).first().click();
    await expect(page).toHaveURL(/\/chat\/new/);
    await fullScreen(page, key);
    await ball(page).click();
    await expect(slot(page, `app:${key}`)).toHaveAttribute("data-pane", "full");
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
    await page.goBack();
    await expect(page).toHaveURL(/\/chat\/new/);
  }
});

test("the app runs on through full screen, and Escape leaves it", async ({ page }) => {
  await page.goto("/apps?app=default_agent%2Fslides");
  const frame = slot(page, SLIDES).locator("iframe");
  await expect(frame).toBeVisible();
  const typed = slot(page, SLIDES).frameLocator("iframe").locator("textarea:visible").first();
  await typed.fill("Five slides on the harbour");
  await frame.evaluate((node) => (node.dataset.e2eKept = "yes"));
  const before = await box(frame);
  await fullScreen(page, "default_agent/slides");
  await expect(slot(page, SLIDES).locator('iframe[data-e2e-kept="yes"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ball(page)).toHaveCount(0);
  await expect(slot(page, SLIDES).locator('iframe[data-e2e-kept="yes"]')).toBeVisible();
  await expect(typed).toHaveValue("Five slides on the harbour");
  await expect.poll(() => box(frame)).toEqual(before);
});

test("a tab pressed inside keeps full screen, and is there after it", async ({ page }) => {
  await page.goto("/plugins");
  await expect(slot(page, "app:system_agent/plugins").getByRole("tab").nth(1)).toBeVisible();
  await fullScreen(page, "system_agent/plugins");
  await slot(page, "app:system_agent/plugins").getByRole("tab").nth(1).click();
  await expect(page).toHaveURL(/\/plugins\?tab=/);
  await expect(ball(page)).toBeVisible();
  const inside = page.url();
  // A menu of the page takes the first press.
  await slot(page, "app:system_agent/plugins")
    .getByRole("button", { name: "More actions", exact: true })
    .first()
    .click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(ball(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ball(page)).toHaveCount(0);
  await expect(page).toHaveURL(inside);
  await expect(slot(page, "app:system_agent/plugins")).toHaveAttribute("data-pane", "full");
  // Full screen is over: Back shows the page in its place.
  await page.goBack();
  await expect(slot(page, "app:system_agent/plugins")).toBeVisible();
  await expect(ball(page)).toHaveCount(0);
});

test("from a panel it comes back to that panel, with the keyboard", async ({ page }) => {
  const created = await page.request.post(
    "/api/projects/default_project/agents/default_agent/sessions",
    { data: {} },
  );
  const { sessionId } = await created.json();
  for (const [key, path] of [
    ["default_agent/slides", "/apps?app=default_agent%2Fslides&"],
    ["system_agent/models", "/models?"],
  ]) {
    await page.goto(`${path}beside=${sessionId}`);
    const app = slot(page, `app:${key}`);
    await expect(app).toHaveAttribute("data-pane", "right");
    await expect.poll(async () => (await box(app))[2]).toBeGreaterThan(200);
    await page.waitForTimeout(600);
    const before = await box(app);
    await fullScreen(page, key);
    await expect(app).toHaveAttribute("data-pane", "full");
    await ball(page).click();
    await expect(app).toHaveAttribute("data-pane", "right");
    await expect.poll(() => box(app)).toEqual(before);
    await page.waitForTimeout(300);
    expect(await app.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
});
