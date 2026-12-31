// @vitest-environment jsdom
/**
 * What the Cost Center answers, through the real page and HTTP client; the clock stands at
 * 12 November 2026. The range's cost is the answer, a model without a price is named as left out of
 * it, the list under the chart puts what cost most first, and filters that hide everything can be
 * cleared from where it says so.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type {
  ProjectSummary,
  UsageBucket,
  UsageModelSeries,
  UsageResponse,
} from "@prismshadow/penguin-server/api";
import { chartsSoon } from "@prismshadow/penguin-library-observability/web";
import { UsagePage } from "@prismshadow/penguin-library-observability/web/usage/usage-page";
import {
  LocaleProvider,
  ProjectProvider,
  S,
  ThemeProvider,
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

beforeAll(async () => {
  chartsSoon();
  await vi.dynamicImportSettled();
});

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
});

describe("the requests no conversation asked for", () => {
  it("have a row of their own by Agent, so that the rows add up to the answer", async () => {
    const usage = answer([model("priced", 12, 1000), model("image", 3, 0)]);
    const [scout] = usage.byAgentSeries;
    const root = await page({
      ...usage,
      byAgentSeries: [{ ...scout!, requests: [0, 4, 0], cost: [null, 12, null] }],
    });
    expect(text(root, "stat-value")).toEqual(["$15.00"]);
    expect(rows(root)).toEqual([
      ["scout", "$12.00"],
      [S.usage.outsideConversations, "$3.00"],
    ]);
    await press(root, S.usage.requests);
    expect(rows(root)).toEqual([
      ["scout", "4"],
      [S.usage.outsideConversations, "4"],
    ]);
  });
});

describe("what is not there", () => {
  const drawsNothing = (root: Element) => {
    expect(root.querySelector("table")).toBeNull();
    expect(root.querySelector('[role="radio"]')).toBeNull();
  };
  const used = [{ provider: "made-up", modelId: "dear" }];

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
