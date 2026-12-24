/**
 * The address that names no conversation, while the last one opens.
 *
 * - Given an account with conversations, when the app opens at / or /chat, then the last one opens,
 *   and in no frame does the page say that there are none.
 * - Given the same app later on another page, when it goes back to /chat, then the same.
 * - Given an account without a conversation, then a new one opens, and the page doesn't say it either.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { shellPages } from "./shell-pages.mjs";

const NONE = "还没有对话";

test.setTimeout(120_000);

/** Notes, frame by frame from the page's first one, how often the page itself says that there are none. */
async function watchFrames(page) {
  await page.addInitScript((none) => {
    window.framesSaid = 0;
    window.framesSeen = 0;
    const look = () => {
      const main = document.querySelector("main");
      if (main) window.framesSeen += 1;
      if (main?.textContent.includes(none)) window.framesSaid += 1;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, NONE);
}
const frames = (page) =>
  page.evaluate(() => ({ said: window.framesSaid, seen: window.framesSeen > 0 }));

test("the last conversation opens without a word that there are none", async ({ page }) => {
  await shellPages(page, "flash_some", "password123");
  await watchFrames(page);
  const opened = () => expect(page).toHaveURL(/\/chat\/session-/);
  for (const address of ["/", "/chat"]) {
    await page.goto(address);
    await opened();
    await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
    expect(await frames(page)).toEqual({ said: 0, seen: true });
  }
  await page.goto("/agents");
  await expect(page.locator("main").getByText("General Agent").first()).toBeVisible();
  // As a link in the app does it: the page stays, only the address changes.
  await page.evaluate(() => {
    history.pushState(null, "", "/chat");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await opened();
  await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
  expect(await frames(page)).toEqual({ said: 0, seen: true });
});

test("a new conversation opens where there is none, without a word of it", async ({ page }) => {
  await provisionAndLogin(page.request, "flash_none", "password123");
  await watchFrames(page);
  await page.goto("/chat");
  await expect(page).toHaveURL(/\/chat\/new$/);
  await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
  expect(await frames(page)).toEqual({ said: 0, seen: true });
});
