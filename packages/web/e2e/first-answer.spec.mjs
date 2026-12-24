/**
 * What a page shows before its first answer, and what is left of it afterwards.
 *
 * - Given a company's overview whose details are late, when they come, then the heading and the scroller are the
 *   ones that stood there, and the tiles come where their places were.
 *   What stood there already doesn't fade. After Retry from the keyboard the page has the focus.
 * - Given a company's overview opened by its address, before the list of organizations is read, then its name, line and
 *   button are only kept places, and the mission comes where the first place under them stood.
 * - Given a brand-new organization on a phone, when the list comes, then its mission stands in one place from its first
 *   frame on.
 * - Given an organization at work, when its details come, then nothing above or among the tiles moves, at any width.
 * - Given an Agent before the list and the config say who it is, then its title and tabs are only kept places.
 * - Given Terminals before the Project is known, then the page says it is loading, not that the tool is missing,
 *   and the heading, the search field and what was typed into it stay as the Project comes.
 * - Given an Agent's settings whose config is late, then the Agent's name and the tabs stand already, and stay.
 * - Given an Agent whose config fails before the list is read, then the title is the page's, then the Agent's name, and
 *   the way back and the lines beside it stay. An Agent that doesn't exist isn't called by its id twice.
 * - Given that failure, when Retry is pressed from the keyboard, then it keeps the focus and the message stands while it
 *   reads, and the header has the focus once the answer is there, also when that is that the Agent is gone. An Agent
 *   that doesn't exist has no Retry.
 * - Given a page says for good that something failed or isn't there, then no grey place stands in it: an Agent, an
 *   overview and the Task Manager.
 * - Given no Project at all, then an Agent's address says so instead of loading for good.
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

/** The grey places on the page itself: the sidebar beside it may still be reading its own. */
const greyInPage = (page) =>
  page
    .locator(':is(main, h1, [data-slot="page-frame"]) [data-slot="skeleton"]')
    .filter({ visible: true });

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
  // What stood there already doesn't fade: the mission is drawn in full in every frame.
  await page.evaluate(() => {
    const mission = document.querySelector('[data-slot="clamped-text"]');
    window.faintest = 1;
    const look = () => {
      let seen = mission.isConnected ? 1 : 0;
      for (let el = mission; el !== null; el = el.parentElement)
        seen *= Number(getComputedStyle(el).opacity);
      window.faintest = Math.min(window.faintest, seen);
      requestAnimationFrame(look);
    };
    look();
  });
  go();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.faintest)).toBe(1);
  expect(await kept(page)).toEqual(["heading", "scroller"]);
  expect(await tiles()).toEqual(places);
});

/** The tops of what stands on the overview, at a wide and a phone's width. */
async function overviewTops(page) {
  const out = {};
  for (const width of [1440, 768, 440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(500);
    out[width] = await page
      .locator('[data-slot="page-frame"]')
      .filter({ visible: true })
      .evaluate((frame) => {
        const top = (el) => (el ? Math.round(el.getBoundingClientRect().top) : null);
        return {
          line: top(frame.querySelector('[data-slot="page-header-description"]')),
          under: top(frame.querySelector(".\\@container > :first-child")),
          tiles: top(frame.querySelector('[data-slot="stat-group"]')),
        };
      });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  return out;
}

test("an organization at work stands still from the first frame to its details", async ({
  page,
}) => {
  const entry = await pageCalled(page, "first_at_work", "company overview");
  // Nobody but the CEO, and a board that holds one closed ticket: at work, though nothing is open.
  const [, project, organization] = entry.path.match(/\/org\/([^/]+)\/([^/]+)/);
  const tickets = `/api/projects/${project}/organizations/${organization}/tickets`;
  const filed = await page.request.post(tickets, {
    data: { title: "Fold ten boats", goal: "Ten boats stand on the quay." },
  });
  expect(filed.ok(), await filed.text()).toBe(true);
  const closed = await page.request.post(`${tickets}/${(await filed.json()).ticketId}/move`, {
    data: { status: "rejected", reason: "Paper is out." },
  });
  expect(closed.ok(), await closed.text()).toBe(true);
  const list = Promise.withResolvers();
  const details = Promise.withResolvers();
  const socket = await watchSocket(page);
  socket.answerLate(
    ({ method, path }) => method === "GET" && /\/organizations$/.test(path),
    () => list.promise,
  );
  socket.answerLate(
    ({ path }) => /\/organizations\/[^/]+(\/chart)?$/.test(path),
    () => details.promise,
  );
  await page.goto(entry.path);
  const heading = page.locator("h1").filter({ visible: true });
  await expect(heading).toContainText("加载中");
  await expect(heading).not.toContainText("概览");
  const places = await overviewTops(page);
  list.resolve();
  await expect(heading).toContainText("Folding");
  const known = await overviewTops(page);
  for (const width of Object.keys(places)) {
    expect(places[width].tiles, "no tile stands where the mission will be").toBe(null);
    expect([known[width].line, known[width].under], width).toEqual([
      places[width].line,
      places[width].under,
    ]);
  }
  // The button works before the details are there.
  await expect(page.getByRole("button", { name: "打开 CEO 工位" })).toBeEnabled();
  details.resolve();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await overviewTops(page)).toEqual(known);
});

test("a brand-new organization's mission stands in one place on a phone", async ({ page }) => {
  const entry = await pageCalled(page, "first_brand_new", "company overview");
  await page.setViewportSize({ width: 390, height: 844 });
  const go = await holdBack(
    page,
    ({ method, path }) => method === "GET" && /\/organizations(\/|$)/.test(path),
  );
  await page.goto(entry.path);
  await expect(page.locator("h1").filter({ visible: true })).toContainText("加载中");
  await page.evaluate(() => {
    window.tops = [];
    const look = () => {
      const mission = document.querySelector('[data-slot="clamped-text"]');
      const top = mission && Math.round(mission.getBoundingClientRect().top);
      if (mission && window.tops.at(-1) !== top) window.tops.push(top);
      requestAnimationFrame(look);
    };
    look();
  });
  go();
  await expect(page.getByRole("button", { name: "打开 CEO 工位" })).toBeVisible();
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => window.tops)).toHaveLength(1);
});

test("the overview's Retry hands the focus to the page that comes", async ({ page }) => {
  const entry = await pageCalled(page, "first_org_retry", "company overview");
  const socket = await watchSocket(page);
  const works = socket.answer("GET", /\/organizations\/[^/]+\/chart$/, {
    status: 500,
    body: { error: { code: "internal", message: "out of order" } },
  });
  await page.goto(entry.path);
  const retry = page.locator('[data-slot="page-frame"]').getByRole("button", { name: "重试" });
  await expect(retry).toBeVisible();
  works();
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(retry).toHaveCount(0);
  await expect(page.locator("[data-slot=page-frame] [tabindex='-1']:focus")).toHaveCount(1);
});

test("an Agent that is not known yet has no name and no tabs", async ({ page }) => {
  await pageCalled(page, "first_system", "agent");
  const list = Promise.withResolvers();
  const config = Promise.withResolvers();
  const socket = await watchSocket(page);
  socket.answerLate(
    ({ path }) => /\/agents(\?.*)?$/.test(path),
    () => list.promise,
  );
  socket.answerLate(
    ({ path }) => /\/agents\/[^/]+\/config$/.test(path),
    () => config.promise,
  );
  await page.goto("/agents/system_agent");
  const heading = page.locator("h1").filter({ visible: true });
  await expect(heading).toContainText("加载中");
  await expect(heading).not.toContainText("system_agent");
  await expect(page.getByRole("tab")).toHaveCount(0);
  const place = page.locator('[data-slot="skeleton"]:has([data-slot="tabs"])');
  const stood = await place.boundingBox();
  list.resolve();
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(heading).toHaveText("系统");
  const came = await page.locator('[data-slot="tabs"]').first().boundingBox();
  expect([came.y, came.height].map(Math.round)).toEqual([stood.y, stood.height].map(Math.round));
  config.resolve();
  await expect(page.locator('[data-slot="skeleton"]').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveCount(2);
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

test("an Agent whose settings can't be read keeps its header", async ({ page }) => {
  await pageCalled(page, "first_agent_fails", "agent");
  const heading = page.locator("h1").filter({ visible: true });
  const idLine = page.locator('[data-slot="page-header-description"]').filter({ visible: true });
  await page.goto("/agents/default_agent");
  await expect(heading).toHaveText("General Agent");
  const stood = (await idLine.boundingBox()).y;

  const list = Promise.withResolvers();
  const socket = await watchSocket(page);
  socket.answerLate(
    ({ path }) => /\/agents(\?.*)?$/.test(path),
    () => list.promise,
  );
  socket.answer("GET", /\/agents\/default_agent\/config$/, {
    status: 500,
    body: { error: { code: "internal", message: "out of order" } },
  });
  await page.reload();
  await expect(page.getByText("无法打开这个 Agent")).toBeVisible();
  await expect(heading).toHaveText("Agent 设置");
  await expect(greyInPage(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "返回 Agent 列表" })).toHaveCount(1);
  expect((await idLine.boundingBox()).y).toBe(stood);
  list.resolve();
  await expect(heading).toHaveText("General Agent");
  expect((await idLine.boundingBox()).y).toBe(stood);

  // One that doesn't exist: its id is on the line under the title, not in it.
  await page.goto("/agents/nobody");
  await expect(page.getByText("找不到这个 Agent")).toBeVisible();
  await expect(heading).toHaveText("Agent 设置");
  await expect(idLine).toHaveText("nobody");
  await expect(greyInPage(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "重试" })).toHaveCount(0);
});

test("an Agent's Retry keeps the message and the focus until the answer comes", async ({
  page,
}) => {
  await pageCalled(page, "first_agent_retry", "agent");
  const socket = await watchSocket(page);
  const config = /\/agents\/default_agent\/config$/;
  const refused = { status: 500, body: { error: { code: "internal", message: "out of order" } } };
  const works = socket.answer("GET", config, refused);
  await page.goto("/agents/default_agent");
  const failed = page.getByText("无法打开这个 Agent");
  const retry = page.locator('[data-slot="empty"]').getByRole("button", { name: "重试" });
  await retry.focus();
  // Refused again: the message stands in every frame, and the button is where it was.
  await page.evaluate(() => {
    window.gone = 0;
    const look = () => {
      if (!document.body.innerText.includes("无法打开这个 Agent")) window.gone += 1;
      window.looking = requestAnimationFrame(look);
    };
    look();
  });
  await page.keyboard.press("Enter");
  await expect(retry).toHaveAttribute("aria-disabled", "true");
  await expect(retry).not.toHaveAttribute("aria-disabled", "true");
  await expect(retry).toBeFocused();
  expect(await page.evaluate(() => (cancelAnimationFrame(window.looking), window.gone))).toBe(0);
  works();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tablist").first()).toBeVisible();
  await expect(failed).toHaveCount(0);
  const top = page.locator("[tabindex='-1']:focus");
  await expect(top).toHaveCount(1);
  // The way back and the id under the title: the title itself stands in the top bar at this width.
  await expect(top).toContainText("default_agent");
});

test("an Agent's Retry that finds the Agent gone leaves the focus in the header", async ({
  page,
}) => {
  await pageCalled(page, "first_agent_gone", "agent");
  const socket = await watchSocket(page);
  const config = /\/agents\/default_agent\/config$/;
  const answer = (status, code) => ({ status, body: { error: { code, message: "no" } } });
  const refused = socket.answer("GET", config, answer(500, "internal"));
  await page.goto("/agents/default_agent");
  const retry = page.locator('[data-slot="empty"]').getByRole("button", { name: "重试" });
  await retry.focus();
  refused();
  socket.answer("GET", config, answer(404, "agent_not_found"));
  await page.keyboard.press("Enter");
  await expect(page.getByText("找不到这个 Agent")).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(page.locator("[tabindex='-1']:focus")).toContainText("default_agent");
});

test("an overview whose details fail before the list has no grey name", async ({ page }) => {
  const entry = await pageCalled(page, "first_org_fails", "company overview");
  await page.setViewportSize({ width: 390, height: 844 });
  const list = Promise.withResolvers();
  const socket = await watchSocket(page);
  socket.answerLate(
    ({ method, path }) => method === "GET" && /\/organizations$/.test(path),
    () => list.promise,
  );
  socket.answer("GET", /\/organizations\/[^/]+(\/chart)?$/, {
    status: 500,
    body: { error: { code: "internal", message: "out of order" } },
  });
  await page.goto(entry.path);
  await expect(page.locator('[data-slot="page-frame"] [data-slot="empty"]')).toBeVisible();
  const heading = page.locator("h1").filter({ visible: true });
  await expect(heading).toHaveText("概览");
  await expect(greyInPage(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "打开 CEO 工位" })).toHaveCount(0);
  list.resolve();
  await expect(heading).toContainText("Folding");
  await expect(greyInPage(page)).toHaveCount(0);
});

test("without a Project, an Agent's address says so", async ({ page }) => {
  await pageCalled(page, "first_no_project", "agent");
  const socket = await watchSocket(page);
  socket.answer("GET", "/api/projects", { status: 200, body: { projects: [] } });
  await page.goto("/agents/default_agent");
  await expect(page.getByRole("button", { name: "新建 Project" }).last()).toBeVisible();
  await expect(page.locator('[data-slot="skeleton"]').filter({ visible: true })).toHaveCount(0);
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
  await expect(greyInPage(page)).toHaveCount(0);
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
