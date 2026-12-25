/**
 * A drawing of ours that stands beside words is there in the frame its words come with
 * (src/lib/drawings.ts): the plugins on the page the app opens on, and the examples of a "Create
 * with AI" dialog. Every SVG file is held for three seconds, so one that is fetched by itself is
 * late for sure. And the start brings none of them: their script is asked for after it.
 */
import { expect, test } from "@playwright/test";
import { provisionAndLogin, userFor } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

test.beforeEach(async ({ page }, info) => {
  await provisionAndLogin(page.request, userFor(`drawings${info.line}`), "password123");
  await setAccountPrefs(page.request, { lang: "zh" });
  await page.route(/\.svg/, async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue().catch(() => {});
  });
});

/** The first frame that shows drawings under `root`: how many there are, and which aren't drawn. */
const firstFrame = (page, root) =>
  page.evaluate(
    (selector) =>
      new Promise((done) => {
        const look = () => {
          const icons = [
            ...document.querySelectorAll(`${selector} .pk-app-icon > img:not([hidden])`),
          ];
          if (icons.length === 0) return requestAnimationFrame(look);
          done({
            all: icons.length,
            late: icons.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src),
          });
        };
        requestAnimationFrame(look);
      }),
    root,
  );

test("the plugins stand with their drawings on the page the app opens on", async ({ page }) => {
  await page.goto("/plugins", { waitUntil: "commit" });
  const seen = await firstFrame(page, "[data-plugin]");
  expect(seen.all).toBeGreaterThan(3);
  expect(seen.late).toEqual([]);
});

test("the examples of a dialog stand with their drawings", async ({ page }) => {
  const scripts = [];
  page.on("request", (request) => {
    if (/\/drawings-.*\.js/.test(request.url())) scripts.push(request.url());
  });
  await page.goto("/chat/new");
  await expect(page.getByRole("textbox").first()).toBeVisible();
  expect(await page.locator('link[href*="/drawings-"]').count()).toBe(0);
  await expect.poll(() => scripts.length).toBe(1);
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Agent", exact: true }).first().click();
  const open = page.getByRole("button", { name: "用 AI 创建" }).first();
  await expect(open).toBeVisible();
  const seen = firstFrame(page, '[role="dialog"]');
  await open.click();
  expect((await seen).all).toBeGreaterThan(3);
  expect((await seen).late).toEqual([]);
});
