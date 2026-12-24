/**
 * Settings › Server in a browser: the picture of who goes through the proxy, and the test beside it.
 * No provider is ever asked: the test's answers are made here, on the app's socket, which its calls
 * ride (api-socket.mjs), and on plain HTTP.
 *
 * - Given the page, nobody has been asked for anything; the test asks each provider once, and its
 *   result stands at the provider's name without moving what is under the picture.
 * - Given a switch, its line changes from one way to the other and nothing on the page moves.
 * - Given an address with a password, typed key by key, the box masks it as soon as the address is
 *   one with a password, goes on taking keys where the caret is, and the page never shows it.
 * - Given any width from 1440 to 320 px and either language, no name is cut, no box lies over
 *   another one, and each line of the drawing ends at the middle of the box it leads to.
 *
 * The page is one of the eight (settings-map.ts); a build that still has the old ones skips this.
 */
import { test, expect } from "@playwright/test";
import { watchApi } from "./api-socket.mjs";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const ROUTE = '[data-slot="proxy-route"]';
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
  api.answer("POST", /^\/api\/admin\/settings\/proxy-probe\//, (call) => ({
    status: 200,
    body: answer(call.path),
  }));
  await page.goto(`${BASE}/settings/server`);
  await expect(page.locator("h1").first()).toBeVisible();
  test.skip((await page.locator(ROUTE).count()) === 0 && !page.url().endsWith("/server"));
  await expect(page.locator(`${ROUTE} [data-shown]`).first()).toBeAttached();
  await expect(row(page, "proxy-app").getByRole("switch")).toBeEnabled();
}

test.use({ contextOptions: { reducedMotion: "reduce" }, viewport: { width: 1280, height: 900 } });

test.afterEach(async ({ page }) => {
  await page.request.put(`${BASE}/api/admin/settings`, {
    headers: { origin: BASE },
    data: { proxyUrl: null, proxyForApp: true, proxyForAgent: true },
  });
});

/** How far under the picture's top the address stands: a click may scroll the page. */
const place = async (page) => {
  const [route, address] = await Promise.all(
    [page.locator(ROUTE), row(page, "proxy-address")].map((part) => part.boundingBox()),
  );
  return address.y - route.y;
};

test("the test asks nobody before it is pressed, and moves nothing", async ({ page }) => {
  await open(page);
  expect(asked).toEqual([]);
  const button = row(page, "proxy-probe").locator("button[aria-busy]");
  const before = await place(page);
  await button.click();
  await expect(row(page, "proxy-probe").getByRole("status")).toContainText("5");
  expect(asked.sort()).toEqual(["anthropic", "bigmodel", "deepseek", "gemini", "openai", "zai"]);
  await expect(page.locator(`${ROUTE} [data-status="success"][data-slot="status"]`)).toHaveCount(5);
  await expect(page.locator(`${ROUTE} [data-status="error"][data-slot="status"]`)).toHaveCount(1);
  expect(await place(page)).toBe(before);
});

test("a switch turns its line and moves nothing", async ({ page }) => {
  await open(page);
  const before = await place(page);
  const ways = (who) =>
    page
      .locator(`${ROUTE} [data-line="${who}"][data-shown]`)
      .evaluateAll((lines) => [...new Set(lines.map((line) => line.dataset.way))].join());
  for (const [anchor, who, other] of [
    ["proxy-agent", "agents", "app"],
    ["proxy-app", "app", "agents"],
  ]) {
    const rest = await ways(other);
    await row(page, anchor).getByRole("switch").click();
    await expect.poll(() => ways(who)).toBe("direct");
    expect(await ways(other)).toBe(rest);
    await expect(row(page, anchor).getByRole("switch")).toBeEnabled();
    expect(await place(page)).toBe(before);
  }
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
  await page.locator('[data-slot="inset-group-footer"]:not([hidden]) button').last().click();
  await expect(page.locator('[data-slot="proxy-hub"]')).toContainText("127.0.0.1:7890");
  const saved = api.sent("PUT", /^\/api\/admin\/settings$/).map((call) => call.body);
  expect(saved).toEqual([{ proxyUrl: "http://me:anders@127.0.0.1:7890" }]);
  expect(await page.content()).not.toMatch(/geheim|anders/);
});

/** What is wrong with the picture as it is laid out: cut names, boxes over each other, loose lines. */
function faults(route) {
  const found = [];
  // On a narrow page it is a list, without the proxy's box and the lines.
  const boxes = [...route.querySelectorAll("[data-box]")]
    .filter((el) => el.getClientRects().length > 0)
    .map((el) => [el, el.getBoundingClientRect()]);
  const room = route.getBoundingClientRect();
  for (const [el, box] of boxes) {
    const name = el.textContent;
    for (const part of [el, ...el.querySelectorAll("*:not(svg, svg *, .sr-only)")])
      if (part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0)
        found.push(`cut: ${name}`);
    if (box.left < room.left || box.right > room.right) found.push(`outside: ${name}`);
    for (const [other, its] of boxes)
      if (
        other !== el &&
        box.left < its.right &&
        its.left < box.right &&
        box.top < its.bottom &&
        its.top < box.bottom
      )
        found.push(`over each other: ${name} / ${other.textContent}`);
  }
  for (const line of route.querySelectorAll("path[data-shown]")) {
    if (line.closest("svg").getClientRects().length === 0) continue;
    const to = line.getScreenCTM();
    const end = line.getPointAtLength(line.getTotalLength()).matrixTransform(to);
    const near = boxes.some(
      ([, box]) =>
        Math.abs(end.x - box.left) < 2 && Math.abs(end.y - (box.top + box.bottom) / 2) < 2,
    );
    if (!near) found.push(`${line.dataset.line} ${line.dataset.way} ends at ${end.x},${end.y}`);
  }
  return found;
}

for (const lang of ["zh", "en"])
  test(`the picture holds at every width, in ${lang}`, async ({ page }) => {
    test.setTimeout(120_000);
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await page.request.put(`${BASE}/api/me/prefs`, { headers: { origin: BASE }, data: { lang } });
    await open(page, { proxyForAgent: false, proxyUrl: "http://proxy.long-name.example.com:8080" });
    await row(page, "proxy-probe").locator("button[aria-busy]").click();
    await expect(row(page, "proxy-probe").getByRole("status")).toContainText("5");
    for (let width = 1440; width >= 320; width -= 40) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise(requestAnimationFrame));
      expect(await page.locator(ROUTE).evaluate(faults), `at ${width}`).toEqual([]);
    }
  });
