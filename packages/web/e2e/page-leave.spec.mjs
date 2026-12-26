/**
 * A page that is closed beside a conversation fades out where it stood. (A change of the page
 * itself has no fade.)
 *
 * - Given the App Center in a conversation's right panel, when its tab is closed, then the page
 *   fading out keeps to the content card's round corner: with the fade held at its start, the
 *   corner outside the card's curve looks as it does once the page has gone, whatever colour the
 *   page has.
 */
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };

test.use({ viewport: { width: 1440, height: 720 }, deviceScaleFactor: 3 });

test("a page fading out stays inside the content card's round corners", async ({ page }) => {
  test.setTimeout(180_000);
  await provisionAndLogin(page.request, `leave_${randomUUID().slice(0, 8)}`, "password123");
  await setAccountPrefs(page.request, {
    initialPasswordBannerDismissed: true,
    themeId: "modern",
    themeMode: "light",
  });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const models = [
    { ...MODEL, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200_000 },
  ];
  const put = await page.request.put(`${project}/models`, {
    data: { defaultModel: MODEL, models },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...MODEL, approvalMode: "allow-all" },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).session.sessionId;

  // A box put back over its old place to fade out is fixed: its fade is held just after its start.
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    window.__leaving = [];
    Element.prototype.animate = function (...args) {
      const fade = animate.apply(this, args);
      if (this.style?.position === "fixed") {
        fade.pause();
        fade.currentTime = 1;
        window.__leaving.push(fade);
      }
      return fade;
    };
  });
  await page.goto(`${BASE}/chat/${id}`);
  const chat = page.locator(`[data-workspace-page="chat:${id}"]`);
  await chat.getByRole("button", { name: "快捷方式", exact: true }).click();
  await page.getByRole("menuitem", { name: "打开应用中心", exact: true }).click();
  const beside = page.locator('[data-workspace-page="catalog"]');
  await expect(beside).toHaveAttribute("data-pane", "right");
  await expect(beside.locator("li[data-app]").first()).toBeVisible();
  // A page may have a colour of its own. This one has none, and would show no corner.
  await page.addStyleTag({
    content: '[data-workspace-page="catalog"] { background: rgb(200, 0, 0) !important; }',
  });
  // In a tab, whose parts have no role of their own.
  const close = page.locator('button[aria-label="关闭面板: 应用中心"]');
  await close.click();
  await expect(page).toHaveURL(new RegExp(`/chat/${id}$`));
  await expect.poll(() => page.evaluate(() => window.__leaving.length)).toBe(1);
  await expect(close).toHaveCount(0);
  await page.waitForTimeout(1000);

  const card = await page.locator('[data-slot="sidebar-inset"]').boundingBox();
  // It does reach that corner.
  const left = await beside.boundingBox();
  expect(Math.abs(left.x + left.width - card.x - card.width)).toBeLessThan(1);
  expect(Math.abs(left.y + left.height - card.y - card.height)).toBeLessThan(1);
  const corner = () =>
    page.screenshot({
      clip: { x: card.x + card.width - 3, y: card.y + card.height - 3, width: 3, height: 3 },
      scale: "device",
    });
  const leaving = await corner();
  await page.evaluate(() => window.__leaving.forEach((fade) => fade.finish()));
  await expect(beside).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(leaving.equals(await corner())).toBe(true);
});
