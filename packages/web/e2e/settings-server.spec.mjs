/**
 * Settings › Server in a browser: the proxy's address, and the speed test under it. No provider is
 * ever asked: the test's answers are made here, on the app's socket (api-socket.mjs) and on HTTP.
 *
 * - Nobody is asked before the test is pressed; it asks each provider once.
 * - A password typed key by key is masked as soon as the address has one, the box goes on taking
 *   keys, also while a save is on its way, and the page never shows it, whatever is deleted.
 */
import { test, expect } from "@playwright/test";
import { watchApi } from "./api-socket.mjs";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const RESULTS = '[data-slot="probe-results"]';
const row = (page, anchor) => page.locator(`[data-settings-anchor="${anchor}"]`);

let asked;
let api;

async function open(page, settings = {}) {
  const headers = { origin: BASE };
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  const saved = await page.request.put(`${BASE}/api/admin/settings`, {
    headers,
    data: { proxyUrl: null, proxyForApp: true, proxyForAgent: true, ...settings },
  });
  expect(saved.ok()).toBe(true);
  asked = [];
  const answer = (path) => {
    const provider = path.split("/").pop();
    asked.push(provider);
    const outcome = provider === "gemini" ? "timeout" : "reachable";
    return { probe: { provider, url: "", outcome, ms: 187 } };
  };
  await page.route("**/api/admin/settings/proxy-probe/*", (route) =>
    route.fulfill({ json: answer(route.request().url()) }),
  );
  api = await watchApi(page);
  api.answer("POST", /^\/api\/admin\/settings\/proxy-probe\//, async (call) => ({
    status: 200,
    body: answer(call.path),
  }));
  await page.goto(`${BASE}/settings/server`);
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(row(page, "proxy-app").getByRole("switch")).toBeEnabled();
}

test.use({ contextOptions: { reducedMotion: "reduce" }, viewport: { width: 1280, height: 900 } });

test.afterEach(async ({ page }) => {
  await page.request.put(`${BASE}/api/admin/settings`, {
    headers: { origin: BASE },
    data: { proxyUrl: null, proxyForApp: true, proxyForAgent: true },
  });
});

const testButton = (page) => row(page, "proxy-probe").locator("button[aria-busy]");

test("the test asks nobody before it is pressed, and each provider once", async ({ page }) => {
  await open(page);
  expect(asked).toEqual([]);
  await expect(page.locator(RESULTS)).toHaveCount(0);
  await testButton(page).click();
  await expect(row(page, "proxy-probe").locator("span[role=status]")).toContainText("5");
  expect(asked.sort()).toEqual(["anthropic", "bigmodel", "deepseek", "gemini", "openai", "zai"]);
});

test("a typed password is masked, and never on the page", async ({ page }) => {
  await open(page);
  const box = row(page, "proxy-address").getByRole("textbox");
  await box.click();
  await page.keyboard.type("http://me:geheim@127.0.0.1:7890");
  await expect(box).toHaveValue("http://me:••••••@127.0.0.1:7890");
  // Another password over the mask, key by key.
  await box.evaluate((el) => el.setSelectionRange(10, 16));
  await page.keyboard.type("anders");
  await expect(box).toHaveValue("http://me:••••••@127.0.0.1:7890");
  let answered;
  const answer = new Promise((resolve) => (answered = resolve));
  api.answerLate(
    (call) => call.method === "PUT" && call.path === "/api/admin/settings",
    () => answer,
  );
  await page.locator('[data-slot="inset-group-footer"]:not([hidden]) button').last().click();
  await expect.poll(() => api.sent("PUT", /^\/api\/admin\/settings$/).length).toBe(1);
  const saved = api.sent("PUT", /^\/api\/admin\/settings$/).map((call) => call.body);
  expect(saved).toEqual([{ proxyUrl: "http://me:anders@127.0.0.1:7890" }]);
  expect(await page.content()).not.toMatch(/geheim|anders/);
  // One Backspace too many, back with undo or by hand: the mask stays one. The server is still at
  // the save the first time, and has it the second.
  await box.evaluate((el) => (el.focus(), el.setSelectionRange(17, 17)));
  await page.keyboard.press("Backspace");
  await expect(box).toHaveValue("http://me:••••••127.0.0.1:7890");
  answered();
  const footer = row(page, "proxy").locator('[data-slot="inset-group-footer"]');
  await expect(footer.locator("button").last()).toBeEnabled();
  await expect(box).toHaveValue("http://me:••••••127.0.0.1:7890");
  await page.keyboard.type("@");
  await expect(box).toHaveValue("http://me:••••••@127.0.0.1:7890");
  await expect(footer).toBeHidden();
  await page.keyboard.press("Backspace");
  await expect(box).toHaveValue("http://me:••••••127.0.0.1:7890");
  await page.keyboard.press("ControlOrMeta+z");
  expect(await box.inputValue()).not.toMatch(/geheim|anders/);
  await box.fill("http://me:••••••@127.0.0.1:7891");
  await page.locator('[data-slot="inset-group-footer"]:not([hidden]) button').last().click();
  await expect.poll(() => api.sent("PUT", /^\/api\/admin\/settings$/).length).toBe(2);
  const [, second] = api.sent("PUT", /^\/api\/admin\/settings$/).map((call) => call.body);
  expect(second).toEqual({ proxyUrl: "http://me:anders@127.0.0.1:7891" });
  expect(await page.content()).not.toMatch(/geheim|anders/);
});
