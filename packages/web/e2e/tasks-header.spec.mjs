/**
 * The Task Manager's header while its data comes.
 *
 * - Given the Windows window at 768 px and a first answer that is slow, when the "…" menu is opened before it
 *   comes, then the menu stays open as the page fills, and Escape gives the focus back to its button.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { standInBridge } from "./shell-pages.mjs";

test("the menu that is open as the first data comes stays open", async ({ page }) => {
  await provisionAndLogin(page.request, "tasks_header", "password123");
  await page.addInitScript({ content: `(${standInBridge})("win32")` });
  await page.setViewportSize({ width: 768, height: 900 });
  const isTree = (call) => call.path.startsWith("/api/me/tasks");
  const socket = await watchSocket(page);
  // The server's answer is there, and the page doesn't have it before `answer()`.
  const held = Promise.withResolvers();
  socket.answerLate(isTree, () => new Promise((resolve) => held.resolve(resolve)));
  await page.goto("/tasks");
  const more = page
    .locator('[data-slot="page-header-actions"]')
    .getByRole("button", { name: "更多操作" });
  await expect(more).toBeVisible();
  await expect(page.locator("[data-task-rows]")).toHaveCount(0);
  await more.focus();
  await page.keyboard.press("Enter");
  const menu = page.locator(".pk-page-header-menu");
  await expect(menu).toBeVisible();
  await menu.evaluate((el) => (el.dataset.same = "yes"));
  const answer = await held.promise;
  await expect(page.locator("[data-task-rows]")).toHaveCount(0);
  answer();
  await expect(page.locator("[data-task-rows]")).toBeVisible();
  await expect(page.locator('.pk-page-header-menu[data-same="yes"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
});
