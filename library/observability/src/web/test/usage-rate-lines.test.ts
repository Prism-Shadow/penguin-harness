// @vitest-environment jsdom
/**
 * The Cost Center's rate lines on a live page (usage/usage-charts.tsx, chart-parts.tsx), drawn by
 * Recharts. jsdom lays nothing out, so the suite gives every element the size a card would have,
 * and a text label the size of a short word; the charts draw only once they have measured it.
 *
 * - A rate reads against the right-hand axis at its value, a line joins only neighbouring rates, and
 *   an entity whose every request was aborted has no line at all.
 * - A bucket with no cache traffic breaks the cache hit-rate curve instead of drawing it at the top.
 * - Until the plot's code is there, its room is kept over the legend.
 * - From the keyboard, the Token chart opens a whole bucket's bubble, with a dash where there is
 *   nothing to rate.
 */
import { createElement, type ComponentType } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import {
  RequestsChart,
  TokenBarChart,
  chartsSoon,
} from "@prismshadow/penguin-library-observability/web/usage/usage-charts";
import { bucketFullLabel, LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const CARD = { width: 480, height: 240 };
const LABEL = { width: 24, height: 12 };

/** Has an element's observers told that it is `width` px wide. */
let resized: ((target: Element, width: number) => void)[] = [];

beforeEach(() => {
  resized = [];
  // The provider reads the language from here; the bubble's head is asserted in English.
  localStorage.setItem("penguin.lang", "en");
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    // Recharts measures a tick label in a span and as it is drawn; everything else is the card.
    const { width, height } = /^(span|text)$/i.test(this.tagName) ? LABEL : CARD;
    return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height } as DOMRect;
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly done: ResizeObserverCallback) {}
      observe(target: Element) {
        const tell = (width: number) =>
          this.done(
            [{ target, contentRect: { ...CARD, width } } as unknown as ResizeObserverEntry],
            this as unknown as ResizeObserver,
          );
        resized.push((el, width) => {
          if (el === target) tell(width);
        });
        tell(CARD.width);
      }
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.removeAttribute("style");
});

/** The charts write their dates in the UI language (useLocale), so they mount inside the provider. */
function inLocale<P extends object>(chart: ComponentType<P>, props: P) {
  return createElement(LocaleProvider, null, createElement(chart, props));
}

function point(i: number, over: Partial<UsageSeriesPoint> = {}): UsageSeriesPoint {
  return {
    bucket: `2026-11-${String(10 + i).padStart(2, "0")}`,
    requests: 2,
    completed: 2,
    denominator: 2,
    cacheRead: 30,
    cacheWrite: 10,
    output: 20,
    total: 60,
    cost: null,
    ...over,
  };
}

/** One model's requests chart over these per-bucket success counts and denominators. */
async function requests(completed: number[], denominator: number[], breaks: number[] = []) {
  const series = completed.map((_, i) => point(i));
  const { container } = await mount(
    inLocale(RequestsChart, {
      label: "Requests by model",
      series,
      entities: [
        { label: "model-a", requests: series.map((p) => p.requests), completed, denominator },
      ],
      granularity: "day",
      breaks,
    }),
  );
  return container;
}

/** The places a path visits, one list for each stroke it begins. */
const strokes = (path: Element | null) =>
  (path?.getAttribute("d") ?? "")
    .split("M")
    .slice(1)
    .map((stroke) => stroke.split("L").map((at) => at.split(",").map((n) => parseFloat(n))));

/** What the chart's rate lines draw: the runs a stroke joins, and the middle of every point. */
function rates(root: Element) {
  const lines = [...root.querySelectorAll(".usage-line")];
  return {
    runs: lines.flatMap((line) => strokes(line.querySelector('[data-mark="line"]'))),
    points: lines.flatMap((line) =>
      strokes(line.querySelector('[data-mark="points"]')).map(([start]) => start!),
    ),
  };
}

/** The bars' paths, bottom-up, one for each series. */
const bars = (root: Element) => [
  ...root.querySelectorAll<SVGPathElement>('[data-slot="chart-bar"]'),
];

/** The right-hand axis tick whose label sits closest to `y`. */
function nearestRightTick(root: Element, y: number): string | undefined {
  const ticks = [...root.querySelectorAll(".recharts-cartesian-axis-tick-value")].filter((t) =>
    t.textContent?.endsWith("%"),
  );
  return ticks
    .map((t) => ({ label: t.textContent!, d: Math.abs(Number(t.getAttribute("y")) - y) }))
    .sort((a, b) => a.d - b.d)[0]?.label;
}

it("keeps the plot's room over the legend until its code is there", async () => {
  const { container: root } = await mount(
    inLocale(TokenBarChart, { label: "Tokens", series: [point(0)], granularity: "day" }),
  );
  expect(root.querySelector("[data-settled-width] .h-56")).not.toBeNull();
  expect(root.querySelector('[data-slot="chart-key"]')?.children).toHaveLength(4);
  expect(root.querySelector("svg")).toBeNull();
});

/** Has the plot's code there before the charts are drawn. */
async function plotIsThere() {
  chartsSoon();
  await vi.dynamicImportSettled();
}

describe("the success-rate lines", () => {
  beforeAll(plotIsThere);

  it.each([
    [0, "0%"],
    [1, "50%"],
    [2, "100%"],
  ])("draws %i successes out of two in a lone bucket as a point at %s", async (ok, tick) => {
    const chart = await requests([ok], [2]);
    const { runs, points } = rates(chart);
    expect(runs).toHaveLength(0);
    expect(points).toHaveLength(1);
    expect(nearestRightTick(chart, points[0]![1]!)).toBe(tick);
  });

  it("joins only neighbouring rates, leaving idle buckets and skipped intervals open", async () => {
    // Rated, nothing to rate, rated | skipped | rated, rated.
    const chart = await requests([2, 0, 0, 1, 2], [2, 0, 2, 2, 2], [2]);
    const { runs, points } = rates(chart);
    // One stroke, over the last two; a point on every measured rate, joined or alone.
    expect(runs.map((run) => run.length)).toEqual([2]);
    expect(points).toHaveLength(4);
  });

  it("draws no line for an entity whose every request was aborted", async () => {
    const chart = await requests([0, 0], [0, 0]);
    expect(bars(chart)[0]!.getAttribute("d")).not.toBe("");
    expect(rates(chart)).toEqual({ runs: [], points: [] });
  });
});

describe("the cache hit-rate curve", () => {
  beforeAll(plotIsThere);

  const series = [
    point(0),
    point(1),
    point(2, { cacheRead: 0, cacheWrite: 0, total: 20 }),
    point(3),
    point(4),
  ];

  async function tokens(points = series) {
    const { container } = await mount(
      inLocale(TokenBarChart, { label: "Token trend", series: points, granularity: "day" }),
    );
    return container;
  }

  it("breaks at a bucket with no cache traffic instead of crossing it at the top", async () => {
    const chart = await tokens();
    const { runs, points } = rates(chart);
    expect(runs.map((run) => run.length)).toEqual([2, 2]);
    expect(points).toHaveLength(4);
  });

  it("opens a bucket's bubble from the keyboard, with a dash where there is no hit rate", async () => {
    const chart = await tokens();
    const svg = chart.querySelector("svg")!;

    const press = (key: string) =>
      run(() => svg.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
    // The kit's tooltip content inside Recharts' tooltip box: empty while the bubble is shut.
    const bubble = () => chart.querySelector(".recharts-tooltip-wrapper")?.textContent ?? "";

    // Focus opens the first bucket; the arrows walk from there.
    await run(() => svg.focus());
    await press("ArrowRight");
    await press("ArrowRight");
    // The head names the bucket in the UI language (bucketFullLabel), never as an ISO date.
    expect(bubble()).toContain(bucketFullLabel("day", series[2]!.bucket, "en"));
    expect(bubble()).toContain(`${S.usage.legendHitRate}—`);

    await press("Escape");
    expect(bubble()).toBe("");
  });
});
