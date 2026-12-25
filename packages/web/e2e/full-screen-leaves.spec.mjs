/**
 * Leaving an app's full screen shows the app, whatever way it was entered and left (locale en):
 *
 * - Opened from its row in the sidebar while a conversation is in front, or from its tile: the way
 *   out leads to the app, and Back to what was there before.
 * - The app is never started again: its frame's document is the same one before, in and after full
 *   screen.
 * - A tab pressed inside a system app keeps full screen, and leaving shows that tab.
 * - In a panel beside a conversation, it comes back to that panel at its size, with the keyboard,
 *   which does not go to the message box.
 * - The keyboard is the app's as full screen begins and ends, also when the App Center opened it in
 *   the panel and when the command palette is the way out.
 * - Settings opened from full screen lead back to it; a reload stays in it, under the same address.
 * - Escape leaves; what the page has open takes the first press.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const SUPPORT = "app:penguin_support/support";
const slot = (page, id) => page.locator(`[data-workspace-page="${id}"]`);
const row = (page, key) =>
  page.getByRole("navigation", { name: "Apps", exact: true }).locator(`[data-app-row="${key}"]`);
const sidebar = (page) => page.locator('[data-slot="sidebar-container"]');
const ball = (page) => page.getByRole("button", { name: "Exit full screen", exact: true });
/** Null as long as it has no box: a panel is told of its page before it has laid it out, and a poll
 * goes on after a value, not after an error. */
const box = async (locator) => {
  const at = await locator.boundingBox();
  return at && [at.x, at.y, at.width, at.height].map(Math.round);
};
async function fullScreen(page, key) {
  await row(page, key).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Full screen", exact: true }).click();
  await expect(ball(page)).toBeVisible();
}

/** A conversation of the admin's, with a model to talk to. */
async function conversation(page) {
  const project = "/api/projects/default_project";
  const model = { provider: "custom", modelId: "claude-4-8" };
  await expect(
    await page.request.put(`${project}/models`, {
      data: {
        defaultModel: model,
        models: [
          { ...model, baseUrl: process.env.MOCK_URL, apiKey: "sk-mock", contextWindow: 200000 },
        ],
      },
    }),
  ).toBeOK();
  const created = await page.request.post(`${project}/agents/default_agent/sessions`, { data: {} });
  await expect(created).toBeOK();
  return (await created.json()).session.sessionId;
}

/** The keyboard is the app's, and nothing beside it takes it in the second after. */
async function expectKeyboardIn(page, id) {
  const inApp = () =>
    slot(page, id).evaluate(
      (node) => node.contains(document.activeElement) && node.checkVisibility(),
    );
  await expect.poll(inApp).toBe(true);
  await page.waitForTimeout(1000);
  expect(await inApp()).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
});

test("from the sidebar's row, with another page in front, the way out leads to the app", async ({
  page,
}) => {
  for (const [key, path] of [
    ["penguin_support/support", "/apps?app=penguin_support%2Fsupport"],
    ["system_agent/plugins", "/plugins"],
    ["system_agent/models", "/models"],
  ]) {
    await page.goto(path);
    await expect(row(page, key)).toBeVisible();
    await sidebar(page).getByRole("link", { name: "Agents", exact: true }).click();
    await expect(page).toHaveURL(/\/agents/);
    await fullScreen(page, key);
    await ball(page).click();
    await expect(slot(page, `app:${key}`)).toHaveAttribute("data-pane", "full");
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
    await page.goBack();
    await expect(page).toHaveURL(/\/agents/);
  }
});

test("the app runs on through full screen, and Escape leaves it", async ({ page }) => {
  await page.goto("/apps?app=penguin_support%2Fsupport");
  const frame = slot(page, SUPPORT).locator("iframe");
  await expect(frame).toBeVisible({ timeout: 30_000 });
  const inside = frame.contentFrame().locator("html");
  await inside.evaluate((node) => (node.dataset.e2eKept = "yes"));
  const before = await box(frame);
  expect(before).not.toBeNull();
  await fullScreen(page, "penguin_support/support");
  await expect(page).toHaveURL(/\/app\/[^/]+\/penguin_support\/support/);
  await expect(inside).toHaveAttribute("data-e2e-kept", "yes");
  await page.keyboard.press("Escape");
  await expect(ball(page)).toHaveCount(0);
  await expect(inside).toHaveAttribute("data-e2e-kept", "yes");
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
  // What the page has open takes the first press.
  const more = slot(page, "app:system_agent/plugins")
    .getByRole("button", { name: "More actions", exact: true })
    .first();
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(ball(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ball(page)).toHaveCount(0);
  await expect(page).toHaveURL(inside);
  await expect(slot(page, "app:system_agent/plugins")).toHaveAttribute("data-pane", "full");
  // Full screen is over: Back shows the page in its place, and so does a reload there.
  await page.goBack();
  await expect(slot(page, "app:system_agent/plugins")).toBeVisible();
  await expect(ball(page)).toHaveCount(0);
  await page.reload();
  await expect(slot(page, "app:system_agent/plugins").getByRole("tab").nth(1)).toBeVisible();
  await expect(slot(page, "app:system_agent/plugins")).toHaveAttribute("data-pane", "full");
  await expect(row(page, "system_agent/plugins")).toBeVisible();
  await expect(ball(page)).toHaveCount(0);
});

test("from a panel it comes back to that panel, with the keyboard", async ({ page }) => {
  const sessionId = await conversation(page);
  for (const [key, path] of [
    ["penguin_support/support", "/apps?app=penguin_support%2Fsupport&"],
    ["system_agent/models", "/models?"],
  ]) {
    await page.goto(`${path}beside=${sessionId}`);
    const app = slot(page, `app:${key}`);
    await expect(app).toHaveAttribute("data-pane", "right");
    // At rest: the running app has taken the place of its stand-in, and its panel has its width.
    let before;
    await expect(async () => {
      before = await box(app);
      expect(before?.[2] ?? 0).toBeGreaterThan(200);
      await page.waitForTimeout(600);
      expect(await box(app)).toEqual(before);
    }).toPass();
    await fullScreen(page, key);
    await expect(app).toHaveAttribute("data-pane", "full");
    await ball(page).click();
    await expect(app).toHaveAttribute("data-pane", "right");
    await expect.poll(() => box(app)).toEqual(before);
    await expectKeyboardIn(page, `app:${key}`);
  }
});

test("opened from the App Center in a panel, it has the keyboard there again", async ({ page }) => {
  const sessionId = await conversation(page);
  await page.goto(`/chat/${sessionId}`);
  await page.getByRole("button", { name: "Shortcuts", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open App Center", exact: true }).click();
  await slot(page, "catalog").locator('li[data-app="penguin_support/support"] > button').click();
  await expect(slot(page, SUPPORT)).toHaveAttribute("data-pane", "right");
  await fullScreen(page, "penguin_support/support");
  await expectKeyboardIn(page, SUPPORT);
  await ball(page).click();
  await expect(slot(page, SUPPORT)).toHaveAttribute("data-pane", "right");
  await expectKeyboardIn(page, SUPPORT);
});

test("with the caret in the message box, an app beside the conversation goes full screen and stays", async ({
  page,
}) => {
  const sessionId = await conversation(page);
  for (const [key, path] of [
    ["penguin_support/support", "/apps?app=penguin_support%2Fsupport&"],
    ["system_agent/models", "/models?"],
  ]) {
    const id = `app:${key}`;
    await page.goto(`${path}beside=${sessionId}`);
    await expect(slot(page, id)).toHaveAttribute("data-pane", "right");
    const message = slot(page, `chat:${sessionId}`).locator('[data-slot="composer"] textarea');
    await message.click();
    await expect(message).toBeFocused();
    await fullScreen(page, key);
    await expectKeyboardIn(page, id);
    await expect(ball(page)).toBeVisible();
    // A press inside the app is no way out either.
    await slot(page, id).click({ position: { x: 12, y: 200 } });
    await page.waitForTimeout(500);
    await expect(ball(page)).toBeVisible();
    await ball(page).click();
    await expect(slot(page, id)).toHaveAttribute("data-pane", "right");
    await expectKeyboardIn(page, id);
  }
});

test("with the caret in a field of the app, it has the keyboard in its panel again", async ({
  page,
}) => {
  const sessionId = await conversation(page);
  const id = "app:system_agent/models";
  await page.goto(`/models?beside=${sessionId}`);
  await expect(slot(page, id)).toHaveAttribute("data-pane", "right");
  await fullScreen(page, "system_agent/models");
  const field = slot(page, id).getByPlaceholder("ID, name, provider");
  await field.click();
  await expect(field).toBeFocused();
  await ball(page).click();
  await expect(slot(page, id)).toHaveAttribute("data-pane", "right");
  await expectKeyboardIn(page, id);
});

test("left through the command palette, the app has the keyboard", async ({ page }) => {
  await page.goto("/models");
  await expect(row(page, "system_agent/models")).toBeVisible();
  await fullScreen(page, "system_agent/models");
  await page.keyboard.press("ControlOrMeta+Shift+KeyP");
  await page.getByRole("combobox", { name: "Search and commands" }).fill("exit full screen");
  await page.keyboard.press("Enter");
  await expect(ball(page)).toHaveCount(0);
  await expectKeyboardIn(page, "app:system_agent/models");
});

test("a reload stays in full screen, under the same address", async ({ page }) => {
  await page.goto("/apps?app=penguin_support%2Fsupport");
  await expect(slot(page, SUPPORT).locator("iframe")).toBeVisible({ timeout: 30_000 });
  await fullScreen(page, "penguin_support/support");
  await expect(page).toHaveURL(/\/app\/[^/]+\/penguin_support\/support/);
  const shown = page.url();
  await page.reload();
  await expect(ball(page)).toBeVisible();
  await expect(page).toHaveURL(shown);
  await expect(slot(page, SUPPORT).locator("iframe")).toBeVisible({ timeout: 30_000 });
  await ball(page).click();
  await expect(page).toHaveURL(/\/apps\?app=penguin_support%2Fsupport$/);
});

test("Settings opened from full screen lead back to full screen", async ({ page }) => {
  for (const [key, path] of [
    ["penguin_support/support", "/apps?app=penguin_support%2Fsupport"],
    ["system_agent/plugins", "/plugins"],
  ]) {
    await page.goto(path);
    await expect(row(page, key)).toBeVisible();
    await fullScreen(page, key);
    const shown = page.url();
    await page.keyboard.press("ControlOrMeta+Shift+KeyP");
    await page.getByRole("combobox", { name: "Search and commands" }).fill("open settings");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/settings/);
    await expect(ball(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(shown);
    await expect(ball(page)).toBeVisible();
    await expect(slot(page, `app:${key}`)).toHaveAttribute("data-pane", "full");
    await expectKeyboardIn(page, `app:${key}`);
    await page.keyboard.press("Escape");
    await expect(ball(page)).toHaveCount(0);
    await expect(slot(page, `app:${key}`)).toHaveAttribute("data-pane", "full");
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
  }
});
