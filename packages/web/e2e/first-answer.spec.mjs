/**
 * What a page shows before its first answer, and what is left of it afterwards.
 *
 * - Given a company's overview whose details are late, when they come, then the heading and the scroller are the
 *   ones that stood there, and the tiles come where their places were.
 * - Given Terminals before the Project is known, then the page says it is loading, not that the tool is missing,
 *   and the heading, the search field and what was typed into it stay as the Project comes.
 * - Given an Agent's settings whose config is late, then the Agent's name and the tabs stand already, and stay.
 * - Given the Task Manager on a second visit, before its first answer, at every width and text size, in both
 *   languages, then the list begins where its place was: nothing above it changes its height.
 * - Given its first read failed, when Retry is pressed from the keyboard, then the button keeps the focus while
 *   it reads, and the page has it once the answer is there.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { shellPages } from "./shell-pages.mjs";

/** Signs in with one of everything, and returns the page called `name`. */
async function pageCalled(page, user, name) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const entry = (await shellPages(page, user, "password123")).find((one) => one.name === name);
  await setAccountPrefs(page.request, { workMode: entry.mode });
  return entry;
}

/** Holds back the server's answers to the calls `test` accepts; the returned function lets them go. */
async function holdBack(page, test) {
  const socket = await watchSocket(page);
  const go = Promise.withResolvers();
  socket.answerLate(test, () => go.promise);
  return Object.assign(() => go.resolve(), { socket });
}

/** Marks what stands now, and says which of it is still there. */
const PARTS = { heading: "h1", scroller: '[data-slot="page-frame"], [data-pane-scroller]' };
const mark = (page, parts = PARTS) =>
  page.evaluate((parts) => {
    window.marked = Object.entries(parts).map(([name, selector]) => [
      name,
      [...document.querySelectorAll(selector)].find((el) =>
        el.checkVisibility({ visibilityProperty: true }),
      ),
    ]);
    return window.marked.filter(([, el]) => el !== undefined).map(([name]) => name);
  }, parts);
const kept = (page) =>
  page.evaluate(() => window.marked.filter(([, el]) => el?.isConnected).map(([name]) => name));

test("a company's overview keeps its heading and scroller as its details come", async ({
  page,
}) => {
  const entry = await pageCalled(page, "first_overview", "company overview");
  const go = await holdBack(page, ({ path }) => /\/organizations\/[^/]+(\/chart)?$/.test(path));
  await page.goto(entry.path);
  await expect(page.locator("h1").filter({ visible: true })).toContainText("Folding");
  await expect(page.locator('[data-slot="skeleton"]').first()).toBeVisible();
  const tiles = async () => {
    const out = {};
    for (const width of [1440, 1100, 768, 600, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(500);
      out[width] = await page
        .locator('[data-slot="stat-group"]')
        .evaluate((el) => Math.round(el.offsetHeight));
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    return out;
  };
  const places = await tiles();
  expect(await mark(page)).toEqual(["heading", "scroller"]);
  go();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
  expect(await kept(page)).toEqual(["heading", "scroller"]);
  expect(await tiles()).toEqual(places);
});

test("Terminals says nothing false before the Project is known", async ({ page }) => {
  const entry = await pageCalled(page, "first_terminals", "terminals");
  const go = await holdBack(
    page,
    ({ method, path }) => method === "GET" && path === "/api/projects",
  );
  await page.goto(entry.path);
  const heading = page.locator("h1").filter({ visible: true });
  await expect(heading).toHaveText("命令行终端");
  await expect(page.getByText("这个工具现在打不开")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "加载中" })).toBeVisible();
  const search = page.locator("section").getByRole("searchbox").or(page.locator("section input"));
  await search.first().fill("harbour");
  expect(await mark(page, { heading: "h1", section: "section" })).toEqual(["heading", "section"]);
  go();
  await expect(page.getByRole("status").filter({ hasText: "加载中" })).toHaveCount(0);
  expect(await kept(page)).toEqual(["heading", "section"]);
  await expect(search.first()).toHaveValue("harbour");
});

test("an Agent's settings have their heading and tabs before the config", async ({ page }) => {
  const entry = await pageCalled(page, "first_agent", "agent");
  const go = await holdBack(
    page,
    ({ method, path }) => method === "GET" && /\/agents\/[^/]+\/config$/.test(path),
  );
  await page.goto(entry.path);
  const heading = page.locator("h1").filter({ visible: true });
  await expect(heading).toBeVisible();
  const tabs = page.getByRole("tablist").first();
  await expect(tabs).toBeVisible();
  // The Project's list of Agents knows the name.
  const name = "General Agent";
  await expect(heading).toHaveText(name);
  expect(await mark(page, { heading: "h1", tabs: '[role="tablist"]' })).toEqual([
    "heading",
    "tabs",
  ]);
  const at = async () => Math.round((await tabs.boundingBox()).y);
  const stood = await at();
  go();
  await expect(page.locator('[data-slot="skeleton"]').filter({ visible: true })).toHaveCount(0);
  expect(await kept(page)).toEqual(["heading", "tabs"]);
  await expect(heading).toHaveText(name);
  expect(await at()).toBe(stood);
});

for (const [lang, textSize] of [
  ["zh", "md"],
  ["en", "md"],
  ["zh", "xl"],
  ["en", "xl"],
])
  test(`the Task Manager's list begins where its place was, ${lang} ${textSize}`, async ({
    page,
  }) => {
    const entry = await pageCalled(page, `first_tasks_${lang}_${textSize}`, "tasks");
    await setAccountPrefs(page.request, { lang, textSize });
    // The page keeps the places of the last visit.
    await page.goto(entry.path);
    await expect(page.locator("[data-task-rows]")).toBeVisible();
    const go = await holdBack(page, ({ path }) => path.startsWith("/api/me/tasks"));
    await page.reload();
    // The last block of the page: the list, or its place.
    const tops = async () => {
      const out = {};
      for (const width of [1440, 1100, 900, 768, 600, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(500);
        out[width] = await page
          .locator("[data-pane-scroller]")
          .evaluate((el) => Math.round(el.lastElementChild.offsetTop));
      }
      return out;
    };
    await expect(page.locator('[data-slot="skeleton"]').first()).toBeVisible();
    const places = await tops();
    await page.setViewportSize({ width: 1440, height: 900 });
    go();
    await expect(page.locator("[data-task-rows]")).toBeVisible();
    expect(await tops()).toEqual(places);
  });

test("Retry keeps the focus, and hands it to the page that comes", async ({ page }) => {
  const entry = await pageCalled(page, "first_retry", "tasks");
  const socket = await watchSocket(page);
  const works = socket.answer("GET", /^\/api\/me\/tasks/, {
    status: 500,
    body: { error: { code: "internal", message: "out of order" } },
  });
  await page.goto(entry.path);
  const retry = page.getByRole("button", { name: "重试" });
  await expect(retry).toBeVisible();
  works();
  const go = Promise.withResolvers();
  socket.answerLate(
    ({ path }) => path.startsWith("/api/me/tasks"),
    () => go.promise,
  );
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(retry).toHaveAttribute("aria-busy", "true");
  await expect(retry).toBeFocused();
  go.resolve();
  await expect(page.locator("[data-task-rows]")).toBeFocused();
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => document.activeElement.closest("[data-task-rows]") !== null),
  ).toBe(true);
});
