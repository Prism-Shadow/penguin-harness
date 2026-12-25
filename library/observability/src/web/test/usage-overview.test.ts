// @vitest-environment jsdom
/**
 * What the Cost Center answers, through the real page and HTTP client; the clock stands at
 * 12 November 2026. jsdom lays nothing out, so the drawn chart is usage-rate-lines.test.ts's.
 *
 * - Given models with a price, the range's cost is the answer, once; a model without a price is
 *   named as left out, with a link to that model's price.
 * - Given no model has a price, the Tokens are the answer, no figure is a dash, and the bars and the
 *   list count Tokens.
 * - Given the span before the range had use, one line says how the two compare; given it had none,
 *   there is no such line.
 * - Given two models, the list under the chart puts the one that cost most first, and the switch
 *   changes what both are split by. Tokens can also be split by their kind, most first too, with the
 *   cache hit rate under the kind it belongs to and no empty figure under the others.
 * - Given no error, there is no errors card; given one, there is.
 * - Given more parts than the chart names, the list has a line before those the chart draws together,
 *   and none for one alone, which the chart calls by its name.
 * - Given nothing to show, the page says so once and draws neither the chart nor the list: nothing was
 *   ever used, nothing in this range, or nothing with these filters, which one button clears.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type {
  ProjectSummary,
  UsageBucket,
  UsageModelSeries,
  UsageResponse,
} from "@prismshadow/penguin-server/api";
import { UsagePage } from "@prismshadow/penguin-library-observability/web/usage/usage-page";
import {
  LocaleProvider,
  ProjectProvider,
  S,
  ThemeProvider,
  zh,
} from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const PROJECT: ProjectSummary = {
  projectId: "p1",
  role: "member",
  ownerUserId: "admin",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const DAYS = ["2026-11-10", "2026-11-11", "2026-11-12"];

function model(modelId: string, cost: number | null, tokens: number): UsageModelSeries {
  return {
    provider: "made-up",
    modelId,
    requests: [0, 4, 0],
    completed: [0, 3, 0],
    denominator: [0, 4, 0],
    tokens: [0, tokens, 0],
    cost: [null, cost, null],
    hasUncosted: cost === null,
  };
}

function answer(models: UsageModelSeries[], errors = 0): UsageResponse {
  const sum = (pick: (m: UsageModelSeries) => number) => models.reduce((n, m) => n + pick(m), 0);
  const cost = models.reduce<number | null>((total, m) => {
    const own = m.cost[1] ?? null;
    return own === null ? total : (total ?? 0) + own;
  }, null);
  const tokens = sum((m) => m.tokens[1]!);
  const requests = sum((m) => m.requests[1]!);
  const completed = sum((m) => m.completed[1]!);
  const all: UsageBucket = {
    total: tokens,
    requests,
    cost,
    hasUncosted: models.some((m) => m.hasUncosted),
    toolRequests: 0,
    toolCost: null,
  };
  const none: UsageBucket = { ...all, total: 0, requests: 0, cost: null, hasUncosted: false };
  return {
    summary: { today: none, last7d: all, total: all },
    groupBy: "date",
    groups: [],
    granularity: "day",
    series: DAYS.map((bucket, i) => ({
      bucket,
      cacheRead: i === 1 ? tokens * 0.75 : 0,
      cacheWrite: i === 1 ? tokens * 0.25 : 0,
      output: 0,
      total: i === 1 ? tokens : 0,
      cost: i === 1 ? cost : null,
      requests: i === 1 ? requests : 0,
      completed: i === 1 ? completed : 0,
      denominator: i === 1 ? requests : 0,
    })),
    byAgentSeries:
      models.length === 0
        ? []
        : [
            {
              agentId: "scout",
              requests: [0, requests, 0],
              completed: [0, completed, 0],
              denominator: [0, requests, 0],
              tokens: [0, tokens, 0],
              cost: [null, cost, null],
              hasUncosted: all.hasUncosted,
            },
          ],
    byModelSeries: models,
    tools: [],
    agentIds: models.length === 0 ? [] : ["scout"],
    models: models.map(({ provider, modelId }) => ({ provider, modelId })),
    errors: {
      total: errors,
      unexpected: errors,
      rows: errors,
      topCode: null,
      recent: Array.from({ length: errors }, () => ({
        ts: "2026-11-11T09:00:00.000Z",
        firstTs: "2026-11-11T09:00:00.000Z",
        source: "llm",
        code: "http_529",
        kind: "unexpected",
        message: "Overloaded",
        count: 1,
      })),
    },
  };
}

async function page(usage: UsageResponse, at = "/usage"): Promise<HTMLElement> {
  stubFetch((req) => {
    if (req.path === "/api/me/prefs") return json({ prefs: {} });
    if (req.path === "/api/projects") return json({ projects: [PROJECT] });
    if (req.path === "/api/projects/p1/agents") return json({ agents: [] });
    if (req.path === "/api/projects/p1/usage/errors") return json({ items: [], total: 0, rows: 0 });
    if (req.path === "/api/projects/p1/usage") return json(usage);
    return apiError(404, "not_found");
  });
  const { container } = await mount(
    h(
      LocaleProvider,
      null,
      h(
        MemoryRouter,
        { initialEntries: [at] },
        h(ThemeProvider, null, h(ProjectProvider, null, h(UsagePage))),
      ),
    ),
  );
  await waitFor(() => container.querySelector('[data-slot="stat"], [data-slot="empty"]') !== null);
  return container;
}

const text = (root: Element, slot: string) =>
  [...root.querySelectorAll(`[data-slot="${slot}"]`)].map((el) => el.textContent);
/** The list's rows: the name, then the figure they are ranked by. */
const rows = (root: Element) =>
  [...root.querySelectorAll("tbody tr")]
    .filter((row) => row.querySelector('[data-slot="truncate"]'))
    .map((row) => [
      row.querySelector('td:first-child [data-slot="truncate"]')!.textContent,
      row.querySelector("td:last-child")!.textContent,
    ]);
const press = (root: Element, name: string) =>
  click(
    [...root.querySelectorAll<HTMLElement>('[role="radio"]')].find(
      (option) => option.textContent === name,
    )!,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 12, 14, 37) });
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  localStorage.setItem("penguin.lang", "en");
  localStorage.setItem("penguin.lastProjectId", PROJECT.projectId);
});
afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("the Cost Center's answer", () => {
  it("is the range's cost, and names the model that is left out of it", async () => {
    const root = await page(answer([model("priced", 12, 1000), model("free", null, 9000)]));
    expect(text(root, "stat-value")).toEqual(["$12.00"]);
    expect(root.textContent).toContain(S.usage.unpricedLeftOut(1, "free"));
    expect(root.querySelector("a[href]")?.textContent).toBe(S.usage.setPrice);
    expect(root.querySelector("a[href]")?.getAttribute("href")).toBe(
      "/models?provider=made-up&model=free&price=1",
    );
  });

  it("is the Tokens while nothing has a price, without a dash", async () => {
    const root = await page(answer([model("free", null, 9000)]));
    expect(text(root, "stat-value")).toEqual([`9k${S.usage.tokens}`]);
    expect(root.textContent).toContain(S.usage.unpriced(1, "free"));
    expect(root.textContent).not.toContain("—");
    expect(root.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toBe(
      S.usage.tokens,
    );
  });
});

describe("how the range compares with the one before", () => {
  const compared = async (cost: number, earlier: number | null) => {
    const usage = answer([model("priced", cost, 1000)]);
    const { total } = usage.summary;
    usage.summary.before = { ...total, cost: earlier, total: earlier === null ? 0 : 1000 };
    const said = text(await page(usage), "stat-value").join(" ");
    await unmountAll();
    return said;
  };
  it.each([
    [12, 10, "20% more than the 7 days before"],
    [8, 10, "20% less than the 7 days before"],
    [10.2, 10, "About the same as the 7 days before"],
    [32, 10, "3.2 times the 7 days before"],
  ])("says of %d after %d: %s", async (cost, earlier, words) => {
    expect(await compared(cost, earlier)).toContain(words);
  });

  it("says nothing when nothing was used before", async () => {
    expect(await compared(12, null)).not.toContain("before");
  });
});

describe("what it went to", () => {
  it("lists what cost most first, by the same switch as the chart", async () => {
    const root = await page(answer([model("cheap", 1, 9000), model("dear", 12, 1000)]));
    expect(rows(root)).toEqual([["scout", "$13.00"]]);
    await press(root, S.usage.byModel);
    expect(rows(root)).toEqual([
      ["dear", "$12.00"],
      ["cheap", "$1.00"],
    ]);
    // By Tokens the order turns round.
    await press(root, S.usage.tokens);
    expect(rows(root).map(([name]) => name)).toEqual(["cheap", "dear"]);
  });

  it("spaces a Latin word from the Chinese of its heading, and only that", () => {
    expect(zh.usage.rankTitle(zh.usage.byAgent)).toBe("按 Agent 排行");
    expect(zh.usage.rankTitle(zh.usage.byModel)).toBe("按模型排行");
    expect(zh.usage.chartName("成本", zh.usage.byAgent)).toBe("每段时间的成本，按 Agent");
  });

  it("marks where the parts begin that the chart draws together", async () => {
    const models = Array.from({ length: 7 }, (_, i) => model(`m${i}`, 20 - i, 1000));
    const root = await page(answer(models));
    await press(root, S.usage.byModel);
    const lines = [...root.querySelectorAll("tbody tr")];
    const rest = lines.filter((row) => !row.querySelector('[data-slot="truncate"]'));
    expect(rest.map((row) => row.textContent)).toEqual([S.usage.legendOther(3)]);
    expect(lines.indexOf(rest[0]!)).toBe(4);
    expect(rows(root)).toHaveLength(7);
  });

  it("marks no tail of one", async () => {
    const root = await page(
      answer(Array.from({ length: 5 }, (_, i) => model(`m${i}`, 20 - i, 1000))),
    );
    await press(root, S.usage.byModel);
    expect(root.querySelectorAll("tbody tr")).toHaveLength(5);
  });

  it("splits Tokens by kind too, with the cache hit rate, and no other measure", async () => {
    const root = await page(answer([model("dear", 12, 1000)]));
    const options = () =>
      [...root.querySelectorAll('[role="radio"]')].map((option) => option.textContent);
    expect(options()).not.toContain(S.usage.byKind);
    await press(root, S.usage.tokens);
    await press(root, S.usage.byKind);
    expect(rows(root).map(([name]) => name)).toEqual([
      S.usage.colCacheRead,
      S.usage.colCacheWrite,
      S.usage.colOutput,
    ]);
    const under = [...root.querySelectorAll("tbody td:first-child")].map((cell) =>
      cell.textContent!.includes(S.usage.legendHitRate),
    );
    expect(under).toEqual([true, false, false]);
    expect(root.querySelector("tbody")!.textContent).toContain("75%");
    await press(root, S.common.cost);
    expect(rows(root)).toEqual([["scout", "$12.00"]]);
  });
});

describe("what is not there", () => {
  it("has an errors card only when there is an error", async () => {
    const calm = await page(answer([model("dear", 12, 1000)]));
    expect(text(calm, "card-title")).toEqual([]);
    await unmountAll();
    const failed = await page(answer([model("dear", 12, 1000)], 1));
    expect(text(failed, "card-title")).toEqual([S.usage.errors]);
  });

  const drawsNothing = (root: Element) => {
    expect(root.querySelector("table")).toBeNull();
    expect(root.querySelector('[role="radio"]')).toBeNull();
  };
  const used = [{ provider: "made-up", modelId: "dear" }];

  it("says that nothing was ever used, without a word about filters", async () => {
    const root = await page(answer([]));
    expect(text(root, "empty-title")).toEqual([S.usage.emptyEverTitle]);
    expect(root.querySelector('[data-slot="empty"] button')).toBeNull();
    drawsNothing(root);
  });

  it("says that this range has none", async () => {
    const root = await page({ ...answer([]), models: used });
    expect(text(root, "empty-title")).toEqual([S.usage.emptyRangeTitle]);
    expect(root.querySelector('[data-slot="empty"] button')).toBeNull();
  });

  it("clears the filters that hide it all", async () => {
    const root = await page({ ...answer([]), models: used }, "/usage?agentId=scout");
    expect(text(root, "empty-title")).toEqual([S.usage.emptyFilteredTitle]);
    drawsNothing(root);
    const button = root.querySelector<HTMLElement>('[data-slot="empty"] button')!;
    expect(button.textContent).toBe(S.usage.clearFilters);
    await click(button);
    await waitFor(() => text(root, "empty-title")[0] === S.usage.emptyRangeTitle);
  });
});
