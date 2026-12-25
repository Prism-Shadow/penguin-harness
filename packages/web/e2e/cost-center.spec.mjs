/**
 * The Cost Center in a browser, with the answers of a made-up month.
 *
 * - Given any width from 1440 down to 390 px, in Chinese and English, nothing on the page runs past
 *   it, the page does not scroll sideways, and neither the answer, the switches nor the parts of
 *   one row lie over each other, every name in the list can be read, and the answer's label stands
 *   whole on one line, whatever the switches beside it and the range.
 * - Given a window of 900 to 1440 px, in Chinese and English, whatever the chart shows, the filters,
 *   the answer, its switches, the chart and the list's head stand at one height with the sidebar
 *   open and folded.
 * - Given a model whose long name has no room, its row still shows how the name ends.
 * - Given a window narrowed until the legend needs a second line, it stays clear of the dates.
 * - Given a range in which two days had use, the axis still runs over the whole range.
 * - Given the address the usage had in Settings, the Cost Center opens, with its answer, switches
 *   and list.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { foldSidebar } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
// More than the chart names, so that it draws the last ones together and the list marks them.
// Their requests and costs come to a day's, and so do the models'.
const AGENTS = [
  { agentId: "general", requests: 18, cost: 1200 },
  { agentId: "customer-correspondence-and-sales-assistant", requests: 15, cost: 1000 },
  { agentId: "night", requests: 12, cost: 800 },
  { agentId: "reviewer", requests: 6, cost: 400 },
  { agentId: "archivist", requests: 6, cost: 400 },
  { agentId: "tides", requests: 3, cost: 200 },
];
const MODELS = [
  {
    provider: "made-up",
    modelId: "made-up-large-with-a-long-name-2026-12",
    requests: 40,
    cost: 4000,
  },
  { provider: "made-up", modelId: "small", requests: 20, cost: null },
];
const DAY = { requests: 60, cost: 4000 };
const TOKENS_A_REQUEST = 125_000;

/** Every day from `from` to `to`. */
function daysOf(from, to) {
  const days = [];
  for (let at = Date.parse(from); at <= Date.parse(to); at += 86_400_000)
    days.push(new Date(at).toISOString().slice(0, 10));
  return days;
}

/** The answer to one read: use on the range's third and fifth day, by every Agent on every model. */
function usage(query) {
  const days = daysOf(query.get("from"), query.get("to"));
  const used = (i) => i === 2 || i === 4;
  const each = (value) => days.map((_, i) => (used(i) ? value : 0));
  const entity = ({ requests, cost }) => ({
    requests: each(requests),
    completed: each(requests * 0.9),
    denominator: each(requests),
    tokens: each(requests * TOKENS_A_REQUEST),
    cost: days.map((_, i) => (used(i) ? cost : null)),
    hasUncosted: true,
  });
  const bucket = (n) => ({
    total: n * DAY.requests * TOKENS_A_REQUEST,
    requests: n * DAY.requests,
    cost: n === 0 ? null : n * DAY.cost,
    hasUncosted: true,
    toolRequests: 0,
    toolCost: null,
  });
  return {
    summary: { today: bucket(0), last7d: bucket(2), total: bucket(2) },
    groupBy: "date",
    groups: [],
    granularity: "day",
    series: days.map((day, i) => ({
      bucket: day,
      cacheRead: used(i) ? 6_000_000 : 0,
      cacheWrite: used(i) ? 1_000_000 : 0,
      output: used(i) ? 500_000 : 0,
      total: used(i) ? 7_500_000 : 0,
      cost: used(i) ? DAY.cost : null,
      requests: used(i) ? 60 : 0,
      completed: used(i) ? 54 : 0,
      denominator: used(i) ? 60 : 0,
    })),
    byAgentSeries: AGENTS.map((agent) => ({ agentId: agent.agentId, ...entity(agent) })),
    byModelSeries: MODELS.map(({ provider, modelId, ...day }) => ({
      provider,
      modelId,
      ...entity(day),
      hasUncosted: day.cost === null,
    })),
    tools: [],
    agentIds: AGENTS.map(({ agentId }) => agentId),
    models: MODELS.map(({ provider, modelId }) => ({ provider, modelId })),
    errors: { total: 0, unexpected: 0, topCode: null, recent: [], rows: 0 },
  };
}

test.use({ contextOptions: { reducedMotion: "reduce" } });

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  const socket = await watchSocket(page);
  socket.answer("GET", /^\/api\/projects\/[^/]+\/usage\?/, ({ path }) => ({
    status: 200,
    body: usage(new URL(path, BASE).searchParams),
  }));
});

const answer = (page) => page.locator('[data-slot="stat-value"]:visible');
const switches = (page) => page.locator('[data-slot="segmented"]:visible');
const list = (page) => page.locator("table:visible");

/** What runs past the page's sides, and which parts of it lie over one another. */
function faults() {
  const root = document.querySelector("[data-pane-scroller]");
  const shown = (el) => el.checkVisibility() && el.getBoundingClientRect().width > 1;
  const box = (el) => el.getBoundingClientRect();
  const name = (el) => `${el.dataset.slot ?? el.tagName} "${el.textContent.slice(0, 24)}"`;
  const sides = box(root);
  const parts = [
    ...root.querySelectorAll('button, [data-slot^="stat"], [data-slot="segmented"], td, th'),
  ].filter(shown);
  const past = parts.filter(
    (el) => box(el).left < sides.left - 0.5 || box(el).right > sides.right + 0.5,
  );
  const over = [];
  const apart = (group) =>
    group.forEach((a, i) =>
      group.slice(i + 1).forEach((b) => {
        const [p, q] = [box(a), box(b)];
        const wide = Math.min(p.right, q.right) - Math.max(p.left, q.left);
        const high = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        if (wide > 0.5 && high > 0.5) over.push(`${name(a)} over ${name(b)}`);
      }),
    );
  apart(
    [
      ...root.querySelectorAll(
        '[data-slot="stat"] > :not([data-slot="stat-action"]), [data-slot="segmented"]',
      ),
    ].filter(shown),
  );
  for (const row of root.querySelectorAll("tbody tr"))
    apart([...row.querySelectorAll('td > span, td [data-slot="usage-bar"]')].filter(shown));
  // What the answer is about stands whole on one line, beside the switches or over them.
  const label = [...root.querySelectorAll('[data-slot="stat-label-text"]')]
    .filter(shown)
    .filter(
      (el) =>
        el.scrollWidth > el.clientWidth + 1 ||
        box(el).height > parseFloat(getComputedStyle(el).lineHeight) * 1.5,
    );
  // A name that is cut keeps room for a few letters.
  const unread = [...root.querySelectorAll('tbody [data-slot="truncate"]')].filter(
    (el) => el.clientWidth < Math.min(el.scrollWidth - 1, 64),
  );
  // A figure is as wide as its words, which its cell may be too narrow for.
  const cut = [...root.querySelectorAll("td.text-end, th.text-end")]
    .filter(shown)
    .filter((cell) => cell.scrollWidth > cell.clientWidth + 1);
  return {
    past: past.map(name),
    over,
    cut: cut.map(name),
    unread: [...label, ...unread].map(name),
    sideways: root.scrollWidth - root.clientWidth,
  };
}

for (const lang of ["zh", "en"]) {
  test(`keeps to its width from 1440 down to 390 px (${lang})`, async ({ page }) => {
    test.setTimeout(180_000);
    await setAccountPrefs(page.request, { lang });
    await page.goto(`${BASE}/usage`);
    await expect(answer(page)).toBeVisible();
    const pick = (at, nth) => switches(page).nth(at).getByRole("radio").nth(nth).click();
    const range = async (nth) => {
      await page.getByRole("combobox", { name: /^(日期范围|Date range)$/ }).click();
      await page.getByRole("option").nth(nth).click();
      await expect(answer(page)).toBeVisible();
    };
    for (const [by, show] of [
      ["Agent", () => pick(1, 0)],
      ["model", () => pick(1, 1)],
      // The widest switches: Tokens by kind.
      ["kind", () => pick(0, 1).then(() => pick(1, 2))],
      ["kind, 30 days", () => range(3)],
      ["kind, a custom range", () => range(5)],
    ]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await show();
      for (const width of [
        1440, 1280, 1100, 1000, 920, 900, 880, 860, 840, 768, 640, 560, 540, 520, 430, 390,
      ]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(250);
        expect
          .soft(await page.evaluate(faults), `${width} px, by ${by}`)
          .toEqual({ past: [], over: [], cut: [], unread: [], sideways: 0 });
      }
    }
  });
}

/** How far down the page each part of it stands, above the list's rows or above the legend. */
function heights(until) {
  const root = document.querySelector("[data-pane-scroller]");
  const end = root.querySelector(until);
  const from = root.getBoundingClientRect().top - root.scrollTop;
  const found = {};
  for (const el of root.querySelectorAll(
    'button, a, [data-slot^="stat-"], [data-slot="segmented"], ' +
      '[data-slot="chart"], [data-slot="chart-key"], [data-slot="section-title"], th',
  )) {
    if (!el.checkVisibility() || end.compareDocumentPosition(el) !== 2) continue;
    // The picture that covers a chart while it is drawn anew.
    if (el.closest("[inert]") !== null) continue;
    // A column the list has room for in one of the two states only.
    if (el.tagName === "TH" && el !== el.parentElement.firstElementChild) continue;
    const name = `${el.dataset.slot ?? el.tagName} "${el.textContent.slice(0, 24)}"`;
    found[`${name} ${Object.keys(found).length}`] = Math.round(
      el.getBoundingClientRect().top - from,
    );
  }
  return found;
}

for (const lang of ["zh", "en"]) {
  test(`stands at one height with the sidebar open and folded (${lang})`, async ({ page }) => {
    test.setTimeout(180_000);
    await setAccountPrefs(page.request, { lang });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/usage`);
    await expect(answer(page)).toBeVisible();
    // By cost and Agent, then by Tokens and their kinds, which has the widest switches.
    for (const kinds of [false, true]) {
      if (kinds) {
        await switches(page).nth(0).getByRole("radio").nth(1).click();
        await switches(page).nth(1).getByRole("radio").nth(2).click();
      }
      for (const width of [1440, 1280, 1024, 900]) {
        await page.setViewportSize({ width, height: 900 });
        await foldSidebar(page, false);
        await page.waitForTimeout(400);
        // A legend of long names needs a second line in a narrow card, and moves what is under it.
        const until = width === 900 && !kinds ? '[data-slot="chart-key"]' : "tbody";
        const open = await page.evaluate(heights, until);
        expect(Object.keys(open).length, "parts").toBeGreaterThan(12);
        await foldSidebar(page, true);
        await page.waitForTimeout(400);
        const folded = await page.evaluate(heights, until);
        expect.soft(folded, `${width} px${kinds ? ", by kind" : ""}`).toEqual(open);
      }
    }
  });
}

test("a long model's name is cut in the middle, and its end stays", async ({ page }) => {
  await setAccountPrefs(page.request, { lang: "zh" });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`${BASE}/usage`);
  await switches(page).nth(1).getByRole("radio").nth(1).click();
  const cell = list(page).first().locator("tbody tr").first().locator("td").first();
  const name = cell.locator('[data-slot="truncate"]');
  await expect(name).toContainText(MODELS[0].modelId);
  // Where the name's last characters are drawn: inside the cell, not past the edge that cuts it.
  const { end, edge, whole } = await name.evaluate((el) => {
    const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let last = null;
    while (texts.nextNode()) if (texts.currentNode.data.trim()) last = texts.currentNode;
    const range = document.createRange();
    range.setStart(last, last.length - 1);
    range.setEnd(last, last.length);
    const parts = [el, ...el.querySelectorAll("*")];
    return {
      end: range.getBoundingClientRect().right,
      edge: el.getBoundingClientRect().right,
      whole: parts.every((part) => part.scrollWidth <= part.clientWidth + 1),
    };
  });
  expect(whole, "the name has no room as a whole").toBe(false);
  expect(end).toBeLessThanOrEqual(edge + 1);
});

test("the legend keeps clear of the dates when the window is narrowed", async ({ page }) => {
  await setAccountPrefs(page.request, { lang: "zh" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/usage`);
  const key = page.locator('[data-slot="chart-key"]:visible');
  await expect(key).toBeVisible();
  const oneLine = (await key.boundingBox()).height;
  await page.setViewportSize({ width: 390, height: 900 });
  await expect.poll(async () => (await key.boundingBox()).height).toBeGreaterThan(oneLine);
  const ends = await page
    .locator(".recharts-xAxis .recharts-cartesian-axis-tick")
    .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().bottom));
  expect(ends.length).toBeGreaterThan(0);
  expect((await key.boundingBox()).y).toBeGreaterThan(Math.max(...ends));
});

test("draws the whole range, not only the days with use", async ({ page }) => {
  await setAccountPrefs(page.request, { lang: "en" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/usage`);
  await expect(answer(page)).toBeVisible();
  // Seven days at this width have room for seven labels.
  await expect(page.locator(".recharts-xAxis .recharts-cartesian-axis-tick")).toHaveCount(7);
});

test("opens at the address it had in Settings", async ({ page }) => {
  await setAccountPrefs(page.request, { lang: "en" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${BASE}/settings/usage`);
  await expect(page).toHaveURL(/\/usage$/);
  await expect(page).not.toHaveURL(/settings/);
  await expect(answer(page)).toBeVisible();
  await expect(switches(page).first()).toBeVisible();
  // One line more than Agents: it marks those the chart draws together.
  await expect(list(page).locator("td:last-child")).toHaveCount(AGENTS.length + 1);
});
