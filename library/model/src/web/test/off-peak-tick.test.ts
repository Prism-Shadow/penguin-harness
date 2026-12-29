// @vitest-environment jsdom
/**
 * Off-peak price refresh on the models page (models-page.tsx).
 *
 * - Given a provider sorted by price, a scheduled catalog row and a mid-priced rival, crossing the schedule's hour boundary
 *   updates the row's price, discount badge, and price-sorted order together without page refresh.
 * - Given a hidden tab whose timer missed a boundary, filtering keeps one shared reading; visible
 *   return (`visibilitychange` or `focus`) updates all three and re-arms from the wall clock.
 * - Given multiple non-whole-hour `offPeak` schedules (`UTC+05:45`, `UTC-03:30`), each wakes on
 *   its own hour boundary in order; an unscheduled page arms no timer.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type { ModelInfo } from "@prismshadow/penguin-server/api";
import { offPeakAt } from "@prismshadow/penguin-server/model-catalog";
import {
  AuthProvider,
  LocaleProvider,
  ProjectProvider,
  ThemeProvider,
  discountedPrice,
  en,
  setActiveStrings,
  zh,
} from "@prismshadow/penguin-web/internal";
import { MODEL_GROUP_SORTS_KEY } from "@prismshadow/penguin-library-model/web/models/model-sort";
import { rowPrice } from "@prismshadow/penguin-library-model/web/models/model-price";
import { ModelsPage } from "@prismshadow/penguin-library-model/web/models/models-page";
import { type RowState } from "../models/model-rows";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, type, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  listPriceRow,
  peakInstant,
  scheduledEntry,
} from "@prismshadow/penguin-web/test-helpers/off-peak";
import { PROJECT } from "@prismshadow/penguin-web/test-helpers/project-settings";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const NONE = { baseUrlSource: "none", clientTypeSource: "none", apiKeySource: "none" } as const;
const ENTRY = scheduledEntry();
const TO_PEAK_MS = peakInstant(ENTRY.offPeakDiscount).getTime();
let toOffMs = TO_PEAK_MS;
while (!offPeakAt(ENTRY.offPeakDiscount, new Date(toOffMs))) toOffMs += HOUR_MS;

const PEAK_RATES = {
  cacheRead: ENTRY.pricing.cache_read,
  cacheWrite: ENTRY.pricing.cache_write,
  output: ENTRY.pricing.output,
};
const DISCOUNT = discountedPrice(listPriceRow(ENTRY), new Date(TO_PEAK_MS - MINUTE_MS))!;
const MID = 1 - ENTRY.offPeakDiscount.rate / 2;
const ENTRY_NAME = ENTRY.displayName ?? ENTRY.modelId;
const row = (patch: Partial<ModelInfo> & Pick<ModelInfo, "provider" | "modelId">): ModelInfo => ({
  contextWindow: ENTRY.contextWindow,
  pricing: PEAK_RATES,
  isDefault: false,
  effective: NONE,
  ...patch,
});
const ENTRY_ROW = row({
  provider: ENTRY.provider,
  modelId: ENTRY.modelId,
  displayName: ENTRY_NAME,
});
const RIVAL_ROW = row({
  provider: ENTRY.provider,
  modelId: `${ENTRY.modelId}-rival`,
  displayName: "Mid Rival",
  pricing: {
    cacheRead: PEAK_RATES.cacheRead * MID,
    cacheWrite: PEAK_RATES.cacheWrite * MID,
    output: PEAK_RATES.output * MID,
  },
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const modelRows = () => [...document.querySelectorAll<HTMLElement>("[data-model]")];
const nameOf = (el: HTMLElement) =>
  el.querySelector('[data-slot="table-row-button"]')?.textContent ?? "";
const rowOf = (name: string) => modelRows().find((el) => nameOf(el) === name);
/** What the price column shows: what the price saves, then the line, without their hover notes. */
const priceOf = (name: string) => {
  const cell = rowOf(name)?.querySelector("td:last-child")?.cloneNode(true) as Element | undefined;
  for (const note of cell?.querySelectorAll(".sr-only") ?? []) note.remove();
  return cell?.textContent ?? "";
};
/** The line a row of these rates shows when no discount applies. */
const lineOf = (rates: { cacheRead: number; cacheWrite: number; output: number }) => {
  const price = rowPrice(
    {
      provider: "custom",
      modelId: "line",
      cacheRead: String(rates.cacheRead),
      cacheWrite: String(rates.cacheWrite),
      output: String(rates.output),
    } as unknown as RowState,
    "USD",
  );
  if (typeof price !== "object") throw new Error("the rates have no price");
  return price.billed.join(" / ");
};
const searchInput = () =>
  document.querySelector<HTMLInputElement>(`input[placeholder="${en.models.searchPlaceholder}"]`)!;
const setVisibility = (value: DocumentVisibilityState) =>
  Object.defineProperty(document, "visibilityState", { configurable: true, value });

function expectScheduledState(mode: "off" | "peak") {
  const badge = en.models.discountBadge(DISCOUNT.percent);
  expect(priceOf(ENTRY_NAME)).toContain(lineOf(mode === "off" ? DISCOUNT.billed : PEAK_RATES));
  expect(priceOf(ENTRY_NAME).includes(badge)).toBe(mode === "off");
  expect(modelRows().map(nameOf)).toEqual(
    mode === "off" ? [ENTRY_NAME, "Mid Rival"] : ["Mid Rival", ENTRY_NAME],
  );
}

async function openPage(models: ModelInfo[], search: string) {
  stubFetch((req) => {
    if (req.path === "/api/me") return json(ADMIN_ME);
    if (req.path === "/api/me/prefs") return json({ prefs: {} });
    if (req.path === "/api/projects") return json({ projects: [PROJECT] });
    if (req.path === "/api/projects/p1/agents") return json({ agents: [] });
    if (req.path === "/api/projects/p1/usage/model-totals") return json({ totals: [] });
    if (req.path === "/api/projects/p1/models/tool-bindings") return json({ bindings: [] });
    if (req.path === "/api/projects/p1/models") return json({ providers: {}, models });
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
  await advance(0);
  if (search) {
    await type(searchInput(), search);
    await advance(0);
  }
}

const origVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("penguin.lang", "en");
  localStorage.setItem("penguin.currency", "USD");
  localStorage.setItem(MODEL_GROUP_SORTS_KEY, JSON.stringify({ [ENTRY.provider]: "price-asc" }));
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
  it("updates price, badge, and sort order on the schedule's hour boundary without refreshing", async () => {
    vi.setSystemTime(new Date(TO_PEAK_MS - MINUTE_MS));
    await openPage([ENTRY_ROW, RIVAL_ROW], ENTRY.provider);
    expectScheduledState("off");
    await advance(2 * MINUTE_MS);
    expectScheduledState("peak");
  });

  it("holds one reading while hidden, syncs on return, and re-arms after a pre-boundary clock jump", async () => {
    vi.setSystemTime(new Date(TO_PEAK_MS - 30 * MINUTE_MS));
    await openPage([ENTRY_ROW, RIVAL_ROW], ENTRY.provider);
    expectScheduledState("off");

    vi.setSystemTime(new Date(TO_PEAK_MS - MINUTE_MS));
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expectScheduledState("off");
    await advance(MINUTE_MS);
    expectScheduledState("peak");

    setVisibility("hidden");
    vi.setSystemTime(new Date(toOffMs + MINUTE_MS));
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await type(searchInput(), ENTRY.provider.slice(0, 3));
    await advance(0);
    expectScheduledState("peak");

    setVisibility("visible");
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expectScheduledState("off");
    vi.setSystemTime(new Date(TO_PEAK_MS + 7 * 24 * HOUR_MS + MINUTE_MS));
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expectScheduledState("peak");
  });

  it("wakes across multiple non-whole-hour synced schedules and arms no timer when unscheduled", async () => {
    const [offLine, peakLine] = [
      lineOf({ cacheRead: 1, cacheWrite: 2, output: 5 }),
      lineOf({ cacheRead: 2, cacheWrite: 4, output: 10 }),
    ];
    const synced = (modelId: string, displayName: string, utcOffsetMinutes: number, from: number) =>
      row({
        provider: "custom",
        modelId,
        displayName,
        pricing: { cacheRead: 2, cacheWrite: 4, output: 10 },
        offPeak: { rate: 0.5, utcOffsetMinutes, peakDays: [1], peakHours: [[from, from + 3]] },
      });
    vi.setSystemTime(new Date("2026-08-31T03:14:00.000Z"));
    await openPage(
      [synced("m-345", "Synced +05:45", 345, 9), synced("m-neg210", "Synced -03:30", -210, 0)],
      "synced",
    );
    expect(priceOf("Synced +05:45")).toContain(offLine);
    expect(priceOf("Synced -03:30")).toContain(offLine);
    await advance(2 * MINUTE_MS);
    expect(priceOf("Synced +05:45")).toContain(peakLine);
    expect(priceOf("Synced -03:30")).toContain(offLine);
    await advance(15 * MINUTE_MS);
    expect(priceOf("Synced +05:45")).toContain(peakLine);
    expect(priceOf("Synced -03:30")).toContain(peakLine);

    await unmountAll();
    await openPage([row({ provider: "custom", modelId: "plain", displayName: "Plain" })], "");
    expect(vi.getTimerCount()).toBe(0);
  });
});
