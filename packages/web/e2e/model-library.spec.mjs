/**
 * The Models page as a list beside its page, in a browser:
 *
 * - A Project with no key shows the usual providers to connect. A press without a key says so at the
 *   field; with one, the provider moves to those that can be used.
 * - What is open is open again after a reload, a search aside.
 * - A provider's row is dragged to another place in its part of the list, and stays there.
 * - A provider added by its address and key, from the header's menu, joins the list.
 * - What was opened stays on screen when the page gets narrow, with what was typed in it.
 * - On a narrow page there is the list, then the provider with the way back, and the keyboard goes
 *   with it.
 */
import { createServer } from "node:http";
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const endpoint = createServer((req, res) => {
  if (req.method !== "GET" || req.url !== "/v1/models") {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ object: "list", data: [{ id: "single-test-model", object: "model" }] }));
});
test.beforeAll(async () => {
  await new Promise((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
});
test.afterAll(async () => {
  await new Promise((resolve) => endpoint.close(resolve));
});

const entry = (page, id) => page.locator(`[data-group="${id}"] button`);
const pane = (page, id) => page.locator(`section[data-provider="${id}"]`);
const part = (page, name) => page.getByRole("region", { name, exact: true });

test("a provider is connected by its key, and stays open after a reload", async ({ page }) => {
  await provisionAndLogin(page.request, "modellibrary", "password123");
  await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
  await page.goto("/models");
  const waiting = part(page, "Not connected yet");
  await expect(waiting.locator('[data-group="deepseek"]')).toBeVisible();

  await entry(page, "deepseek").click();
  await expect(entry(page, "deepseek")).toHaveAttribute("aria-current", "true");
  const deepSeek = pane(page, "deepseek");
  await deepSeek.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(deepSeek.getByRole("alert")).toBeVisible();
  const key = deepSeek.getByLabel("API key", { exact: true });
  await expect(key).toBeFocused();
  // A key typed for one provider waits while another one is looked at.
  await key.fill("made-up-key-0000");
  await entry(page, "openai").click();
  await entry(page, "deepseek").click();
  await expect(key).toHaveValue("made-up-key-0000");
  await key.press("Enter");
  // The first connection leads on to the defaults, which it can now serve.
  const defaults = page.getByRole("dialog", { name: "Default model settings" });
  await expect(defaults).toBeVisible();
  // They are the answer themselves: no message lies over their buttons.
  await expect(page.getByText("Connected DeepSeek")).toHaveCount(0);
  // Its rows arrive after it has opened: the first choice has the keyboard then, not the "?".
  await expect(defaults.locator("[data-slot=model-selector-trigger]").first()).toBeFocused();
  await defaults.getByRole("button", { name: "Done" }).click();
  await expect(defaults).toBeHidden();
  await expect(part(page, "Ready to use").locator('[data-group="deepseek"]')).toBeVisible();
  await expect(key).toHaveCount(0);

  await page.reload();
  await expect(deepSeek).toBeVisible();
  const search = page.getByRole("searchbox").first();
  await search.fill("openrouter");
  await expect(deepSeek).toHaveCount(0);
  await search.fill("");
  await expect(deepSeek).toBeVisible();
});

test("a provider's row is put in order by hand, within its part", async ({ page }) => {
  await provisionAndLogin(page.request, "modelorder", "password123");
  await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
  await page.goto("/models");
  const rows = part(page, "Not connected yet").locator('[data-part="open"]');
  const ids = () => rows.evaluateAll((all) => all.map((row) => row.dataset.group));
  const hand = page.locator(".pk-drag-picture");
  await expect(rows.nth(2)).toBeVisible();
  const [first, second, third, ...more] = await ids();
  const shown = page.locator('[data-group] [aria-current="true"]');
  const chosen = await shown.count();
  /** Takes a row by its middle to a height, one step at a time. */
  const take = async (row, y) => {
    const box = await row.boundingBox();
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 8 });
    await expect(hand).toHaveCount(1);
  };
  const top = await rows.nth(0).boundingBox();
  await take(rows.nth(2), top.y + 2);
  await page.mouse.up();
  await expect.poll(ids).toEqual([third, first, second, ...more]);
  await expect(hand).toHaveCount(0);
  // The release opened nothing.
  await expect(shown).toHaveCount(chosen);

  await take(rows.nth(0), top.y + top.height * 2.6);
  await page.keyboard.press("Escape");
  await expect(hand).toHaveCount(0);
  await page.mouse.up();
  await page.reload();
  await expect(rows.nth(2)).toBeVisible();
  expect(await ids()).toEqual([third, first, second, ...more]);

  // At the very end, below the ones that are no favourites, it is still in the list.
  const all = part(page, "Not connected yet");
  const list = await all.boundingBox();
  await take(rows.nth(0), list.y + list.height + 20);
  await page.mouse.up();
  await expect(hand).toHaveCount(0);
  await expect.poll(ids).toHaveLength(more.length + 3);
  expect((await ids()).at(-1)).toBe(third);

  // While a search runs, its answer is no order to arrange.
  await page.getByRole("searchbox").first().fill(third);
  const found = page.locator(`[data-group="${third}"]`).first();
  await expect(found).toBeVisible();
  const box = await found.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 60, { steps: 6 });
  await expect(hand).toHaveCount(0);
  await page.mouse.up();
});

test("a provider added by its address joins the list", async ({ page }) => {
  await provisionAndLogin(page.request, "modeladdress", "password123");
  await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
  await page.goto("/models");
  await page.getByRole("button", { name: "Add provider", exact: true }).click();
  await page.getByRole("menuitem").first().click();
  const form = page.getByRole("dialog", { name: "Add provider" });
  await form.getByRole("textbox", { name: "Provider name" }).fill("Test import");
  // Any words do: the field says what the provider is called in the lists.
  await expect(form.getByText("Shown as test_import")).toBeVisible();
  await form
    .getByRole("textbox", { name: "Custom base URL" })
    .fill(`http://127.0.0.1:${endpoint.address().port}/v1`);
  await form.getByRole("textbox", { name: "API key" }).fill("fixture");
  await form.getByRole("button", { name: /^Protocol:/ }).click();
  await page.getByRole("menuitemradio", { name: /OpenAI Chat Completions/ }).click();
  await form.getByRole("button", { name: "Fetch model list" }).click();
  await form.getByRole("button", { name: "Import 1 model" }).click();
  await expect(form).toBeHidden();
  await entry(page, "test_import").click();
  const imported = pane(page, "test_import");
  await expect(imported.locator("[data-model]")).toHaveCount(1);
  // Deleted while it is open on a narrow page, it leaves the list, not a provider nobody opened.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(imported).toBeVisible();
  await imported.getByRole("button", { name: /^More/ }).click();
  await page.getByRole("menuitem", { name: "Delete provider" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: /^Delete/ })
    .click();
  for (const again of [false, true]) {
    if (again) await page.reload();
    await expect(entry(page, "deepseek")).toBeVisible();
    await expect(entry(page, "test_import")).toHaveCount(0);
    await expect(page.locator("section[data-provider]")).toBeHidden();
  }
});

test("what is open stays when the page gets narrow, with the words typed in it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await provisionAndLogin(page.request, "modelstays", "password123");
  await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
  await page.goto("/models");
  await entry(page, "openai").click();
  const key = pane(page, "openai").getByLabel("API key", { exact: true });
  await key.fill("made-up-key-0000");
  // Hidden by the width, the row that has the keyboard hands it to the way back, and gets it again.
  const back = page.locator('[data-slot="list-detail-back"]');
  await entry(page, "openai").focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(back).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(entry(page, "openai")).toBeFocused();
  // Beside the open sidebar there is room for both at 900 px.
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(entry(page, "openai")).toBeVisible();
  await expect(key).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(entry(page, "openai")).toBeHidden();
  await expect(key).toHaveValue("made-up-key-0000");
  await expect(back).toBeVisible();
  await page.reload();
  await expect(pane(page, "openai")).toBeVisible();
  await back.click();
  await expect(entry(page, "openai")).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(entry(page, "openai")).toHaveAttribute("aria-current", "true");
  await expect(pane(page, "openai")).toBeVisible();
});

test("a narrow page has the list, then the provider with the way back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await provisionAndLogin(page.request, "modelnarrow", "password123");
  await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
  await page.goto("/models");
  await expect(entry(page, "deepseek")).toBeVisible();
  await expect(page.locator("section[data-provider]")).toBeHidden();
  await entry(page, "deepseek").focus();
  await page.keyboard.press("Enter");
  await expect(pane(page, "deepseek")).toBeVisible();
  await expect(entry(page, "deepseek")).toBeHidden();
  const back = page.locator('[data-slot="list-detail-back"]');
  await expect(back).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(entry(page, "deepseek")).toBeFocused();
  // Who went back to the list finds the list again after a chat: the page stays in memory.
  await page.goto("/chat/new");
  await page.evaluate(() => {
    history.pushState(null, "", "/models");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(pane(page, "deepseek")).toBeVisible();
  await back.click();
  await expect(entry(page, "deepseek")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/chat/);
  await page.goForward();
  await expect(entry(page, "deepseek")).toBeVisible();
  await expect(page.locator("section[data-provider]")).toBeHidden();
  // Nothing is wider than the page.
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});
