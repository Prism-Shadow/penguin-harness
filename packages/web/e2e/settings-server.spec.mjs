/**
 * Settings › Server in a browser: the proxy's address and switches, and the speed test under them.
 * No provider is ever asked: the test's answers are made here, on the app's socket, which its calls
 * ride (api-socket.mjs), and on plain HTTP.
 *
 * - Given the page, nobody has been asked for anything and no provider is listed; the test asks
 *   each provider once, their card opens under the button's, and no result moves anything, on a
 *   phone's width too.
 * - Given an address with a password, typed key by key, the box masks it as soon as the address is
 *   one with a password, goes on taking keys where the caret is, and the page never shows it, not
 *   when what stands around the mask is deleted either. It takes keys while a save is on its way
 *   too, however long the server needs, and what was typed then stays as an edit.
 * - Given any width from 1440 to 320 px and either language, no provider's name or result is cut
 *   or touches the other.
 *
 * The page is one of the eight (settings-map.ts); a build that still has the old ones skips this.
 */
import { test, expect } from "@playwright/test";
import { watchApi } from "./api-socket.mjs";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const RESULTS = '[data-slot="probe-results"]';
const row = (page, anchor) => page.locator(`[data-settings-anchor="${anchor}"]`);

let asked;
/** What the answers wait for. */
let hold;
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
  hold = undefined;
  const answer = (path) => {
    const provider = path.split("/").pop();
    asked.push(provider);
    const outcome = provider === "gemini" ? "timeout" : "reachable";
    return { probe: { provider, url: "", outcome, ms: 187 } };
  };
  await page.route("**/api/admin/settings/proxy-probe/*", async (route) => {
    const json = answer(route.request().url());
    await hold;
    await route.fulfill({ json });
  });
  api = await watchApi(page);
  api.answer("POST", /^\/api\/admin\/settings\/proxy-probe\//, async (call) => {
    const body = answer(call.path);
    await hold;
    return { status: 200, body };
  });
  await page.goto(`${BASE}/settings/server`);
  await expect(page.locator("h1").first()).toBeVisible();
  test.skip(!page.url().endsWith("/server"));
  await expect(row(page, "proxy-app").getByRole("switch")).toBeEnabled();
}

test.use({ contextOptions: { reducedMotion: "reduce" }, viewport: { width: 1280, height: 900 } });

test.afterEach(async ({ page }) => {
  await page.request.put(`${BASE}/api/admin/settings`, {
    headers: { origin: BASE },
    data: { proxyUrl: null, proxyForApp: true, proxyForAgent: true },
  });
});

/** How far under the address a row stands (the test's: its button): a click may scroll the page. */
const place = async (page, anchor) => {
  const [address, part] = await Promise.all(
    [row(page, "proxy-address"), anchor ? row(page, anchor) : testButton(page)].map((it) =>
      it.boundingBox(),
    ),
  );
  return part.y - address.y;
};
const testButton = (page) => row(page, "proxy-probe").locator("button[aria-busy]");

for (const width of [1280, 390])
  test(`the test asks nobody before it is pressed, and its results move nothing, at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    expect(asked).toEqual([]);
    await expect(page.locator(RESULTS)).toHaveCount(0);
    const before = await place(page);
    let release;
    hold = new Promise((resolve) => (release = resolve));
    await testButton(page).click();
    await expect(page.locator(`${RESULTS} li`)).toHaveCount(6);
    // The row above the card stays as it was; what is under it has made room once.
    expect(await place(page)).toBe(before);
    const under = await place(page, "agent-api");
    release();
    await expect(row(page, "proxy-probe").locator("span[role=status]")).toContainText("5");
    expect(asked.sort()).toEqual(["anthropic", "bigmodel", "deepseek", "gemini", "openai", "zai"]);
    const said = (status) =>
      page.locator(`${RESULTS} [data-status="${status}"][data-slot="status"]`);
    await expect(said("success")).toHaveCount(5);
    await expect(said("error")).toHaveCount(1);
    expect(await place(page)).toBe(before);
    expect(await place(page, "agent-api")).toBe(under);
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

/** What is wrong with the list as it is laid out: cut or outside, or a name and its result touching. */
function faults(list) {
  const found = [];
  const room = list.getBoundingClientRect();
  for (const line of list.querySelectorAll("li")) {
    const said = line.textContent;
    for (const part of [line, ...line.querySelectorAll("*:not(svg, svg *, .sr-only)")])
      if (part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0)
        found.push(`cut: ${said}`);
    const [name, result] = [line.children[1], line.children[2]].map((part) => {
      const words = document.createRange();
      words.selectNodeContents(part);
      return words.getBoundingClientRect();
    });
    if (result.right > room.right || name.left < room.left) found.push(`outside: ${said}`);
    if (result.top < name.bottom && result.left < name.right + 4) found.push(`touching: ${said}`);
  }
  return found;
}

for (const lang of ["zh", "en"])
  test(`the results hold at every width, in ${lang}`, async ({ page }) => {
    test.setTimeout(120_000);
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await page.request.put(`${BASE}/api/me/prefs`, { headers: { origin: BASE }, data: { lang } });
    await open(page, { proxyForAgent: false, proxyUrl: "http://proxy.long-name.example.com:8080" });
    await row(page, "proxy-probe").locator("button[aria-busy]").click();
    await expect(row(page, "proxy-probe").locator("span[role=status]")).toContainText("5");
    for (let width = 1440; width >= 320; width -= 40) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise(requestAnimationFrame));
      expect(await page.locator(RESULTS).evaluate(faults), `at ${width}`).toEqual([]);
    }
  });
