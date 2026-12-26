// @vitest-environment jsdom
/**
 * Off-peak price refresh on the real models page (models-page.tsx).
 *
 * - Given a DeepSeek catalog row and a mid-priced rival in the same group, when the page stays
 *   open from 00:59 UTC to 01:01 UTC (06:29 to 06:31 in UTC+05:30, crossing Beijing 09:00), then
 *   card price, discount badge, and price-sorted card order all update together without refresh.
 * - Given a hidden tab whose timer missed the boundary, re-sorting via search keeps price, badge,
 *   and order on one reading; returning via visibilitychange or focus updates all three together.
 * - Given non-whole-hour `offPeak` offsets (UTC+05:45, UTC-03:30), each refreshes on its own hour.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type { ModelInfo, ProjectSummary } from "@prismshadow/penguin-server/api";
import { DEEPSEEK_OFF_PEAK, catalogEntryFor } from "@prismshadow/penguin-server/model-catalog";
import { toastStore } from "@prismshadow/penguin-ui";
import {
  AuthProvider,
  LocaleProvider,
  ProjectProvider,
  ThemeProvider,
  en,
  setActiveStrings,
  zh,
} from "@prismshadow/penguin-web/internal";
import { cardPriceLine } from "@prismshadow/penguin-library-model/web/models/card-price";
import { ModelsPage } from "@prismshadow/penguin-library-model/web/models/models-page";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { mount, type, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const PROJECT: ProjectSummary = {
  projectId: "p1",
  name: "P1",
  role: "owner",
  ownerUserId: "admin",
  createdAt: "2026-01-01T00:00:00Z",
};
const NONE = { baseUrlSource: "none", clientTypeSource: "none", apiKeySource: "none" } as const;
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
const DS = catalogEntryFor("deepseek", "deepseek-flash")!;
const DS_PEAK = {
  cacheRead: DS.pricing!.cache_read,
  cacheWrite: DS.pricing!.cache_write,
  output: DS.pricing!.output,
};
const DS_OFF = {
  cacheRead: round6(DS_PEAK.cacheRead * (1 - DEEPSEEK_OFF_PEAK.rate)),
  cacheWrite: round6(DS_PEAK.cacheWrite * (1 - DEEPSEEK_OFF_PEAK.rate)),
  output: round6(DS_PEAK.output * (1 - DEEPSEEK_OFF_PEAK.rate)),
};
const BETWEEN = 1 - DEEPSEEK_OFF_PEAK.rate / 2;
const DS_ROW: ModelInfo = {
  provider: "deepseek",
  modelId: "deepseek-flash",
  displayName: "DeepSeek V4.1 Flash",
  contextWindow: DS.contextWindow,
  pricing: DS_PEAK,
  isDefault: false,
  effective: NONE,
};
const DS_RIVAL: ModelInfo = {
  provider: "deepseek",
  modelId: "deepseek-rival",
  displayName: "DeepSeek Rival",
  contextWindow: DS.contextWindow,
  isDefault: false,
  effective: NONE,
  pricing: {
    cacheRead: DS_PEAK.cacheRead * BETWEEN,
    cacheWrite: DS_PEAK.cacheWrite * BETWEEN,
    output: DS_PEAK.output * BETWEEN,
  },
};
const customRow = (id: string, name: string, utcOffsetMinutes: number): ModelInfo => ({
  provider: "custom",
  modelId: id,
  displayName: name,
  contextWindow: 128000,
  isDefault: false,
  effective: NONE,
  pricing: { cacheRead: 2, cacheWrite: 4, output: 10 },
  offPeak: { rate: 0.5, utcOffsetMinutes, peakDays: [1, 2, 3, 4, 5], peakHours: [[9, 12]] },
});

const flush = async (n = 10) => {
  for (let i = 0; i < n; i += 1)
    await act(async () => {
      await Promise.resolve();
    });
};
const cards = () => [
  ...document.querySelectorAll<HTMLElement>('[data-slot="cards"] [data-slot="card"]'),
];
const cardTitles = () => cards().map((el) => el.querySelector('[data-slot="name"]')?.textContent);
const cardOf = (name: string) =>
  cards().find((el) => el.querySelector('[data-slot="name"]')?.textContent === name);
const priceOf = (name: string) => cardOf(name)?.querySelector('[data-slot="price"]')?.textContent;
const searchInput = () =>
  document.querySelector<HTMLInputElement>(`input[placeholder="${en.models.searchPlaceholder}"]`)!;
const setVisibility = (state: DocumentVisibilityState) =>
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state });

function expectDeepSeekState(mode: "off" | "peak") {
  expect(priceOf("DeepSeek V4.1 Flash")).toBe(
    cardPriceLine(mode === "off" ? DS_OFF : DS_PEAK, "USD"),
  );
  if (mode === "off") {
    expect(cardOf("DeepSeek V4.1 Flash")?.textContent).toContain(en.models.discountBadge(50));
    expect(cardTitles()).toEqual(["DeepSeek V4.1 Flash", "DeepSeek Rival"]);
  } else {
    expect(cardOf("DeepSeek V4.1 Flash")?.textContent).not.toContain(en.models.discountBadge(50));
    expect(cardTitles()).toEqual(["DeepSeek Rival", "DeepSeek V4.1 Flash"]);
  }
}

async function openPage(models: ModelInfo[], search: string) {
  stubFetch((req) => {
    if (req.path === "/api/me") return json(ADMIN_ME);
    if (req.path === "/api/me/prefs") return json({ prefs: {} });
    if (req.path === "/api/projects") return json({ projects: [PROJECT] });
    if (req.path === "/api/projects/p1/agents") return json({ agents: [] });
    if (req.path === "/api/projects/p1/usage/model-totals") return json({ totals: [] });
    if (req.path === "/api/projects/p1/models/tool-bindings") return json({ bindings: [] });
    if (req.path === "/api/projects/p1/models" && req.method === "GET")
      return json({ providers: {}, models });
    return apiError(404, "not_found");
  });
  await mount(
    h(
      MemoryRouter,
      null,
      h(
        LocaleProvider,
        null,
        h(ThemeProvider, null, h(AuthProvider, null, h(ProjectProvider, null, h(ModelsPage)))),
      ),
    ),
  );
  await flush(12);
  await type(searchInput(), search);
  await flush(8);
}

const origVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("penguin.lang", "en");
  localStorage.setItem("penguin.currency", "USD");
  toastStore.setState({ items: [] });
  setVisibility("visible");
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
});
afterEach(async () => {
  await unmountAll();
  if (origVisibility) Object.defineProperty(document, "visibilityState", origVisibility);
  else Reflect.deleteProperty(document, "visibilityState");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("models page off-peak boundary refresh", () => {
  it("updates card price, badge, and price-sorted order at Beijing 09:00 without refreshing", async () => {
    // 2026-08-31 Monday: 00:59Z = 06:29 IST = 08:59 Beijing -> 01:01Z = 06:31 IST = 09:01 Beijing.
    vi.setSystemTime(new Date("2026-08-31T00:59:00.000Z"));
    await openPage([DS_ROW, DS_RIVAL], "deepseek");
    expectDeepSeekState("off");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60_000);
    });
    expectDeepSeekState("peak");
  });

  it("keeps one reading until return, then updates price, badge, and order on visibilitychange and focus", async () => {
    vi.setSystemTime(new Date("2026-08-31T00:59:00.000Z"));
    await openPage([DS_ROW, DS_RIVAL], "deepseek");
    expectDeepSeekState("off");

    // Simulate a suspended tab: clock jumps past 09:00 Beijing without the timer firing.
    setVisibility("hidden");
    vi.setSystemTime(new Date("2026-08-31T01:01:00.000Z"));
    await type(searchInput(), "deep");
    await flush(4);
    expectDeepSeekState("off");

    // Returning via visibilitychange advances price, badge, and order together.
    setVisibility("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expectDeepSeekState("peak");

    // Returning via focus past Beijing 12:00 (04:01Z) flips all three back to off-peak.
    vi.setSystemTime(new Date("2026-08-31T04:01:00.000Z"));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expectDeepSeekState("off");
  });

  it("re-arms on visible return before the boundary when the wall clock jumped forward", async () => {
    // Open at 00:30Z (30 min before Beijing 09:00), jump wall clock to 00:59Z without advancing
    // timers, then refocus; the timer must re-arm for 01:00Z instead of keeping its 30m countdown.
    vi.setSystemTime(new Date("2026-08-31T00:30:00.000Z"));
    await openPage([DS_ROW, DS_RIVAL], "deepseek");
    expectDeepSeekState("off");

    vi.setSystemTime(new Date("2026-08-31T00:59:00.000Z"));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expectDeepSeekState("off");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expectDeepSeekState("peak");
  });

  it.each([
    ["UTC+05:45", 345, "2026-08-31T03:14:00.000Z", "nepal-model", "Nepal Scheduled", "nepal"],
    [
      "UTC-03:30",
      -210,
      "2026-08-31T12:29:00.000Z",
      "nl-model",
      "Newfoundland Scheduled",
      "newfoundland",
    ],
  ])(
    "refreshes a synced %s schedule at its own hour boundary",
    async (_zone, offset, beforeIso, id, name, query) => {
      vi.setSystemTime(new Date(beforeIso));
      await openPage([customRow(id, name, offset)], query);
      expect(priceOf(name)).toBe(cardPriceLine({ cacheRead: 1, cacheWrite: 2, output: 5 }, "USD"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2 * 60_000);
      });
      expect(priceOf(name)).toBe(cardPriceLine({ cacheRead: 2, cacheWrite: 4, output: 10 }, "USD"));
    },
  );
});
