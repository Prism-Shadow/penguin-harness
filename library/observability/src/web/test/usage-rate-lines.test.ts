// @vitest-environment jsdom
/**
 * The Cost Center's rate lines on a live page (usage/usage-charts.tsx, chart-parts.tsx), drawn by
 * Recharts. jsdom lays nothing out, so the suite gives every element the size a card would have,
 * and a text label the size of a short word; the charts draw only once they have measured it.
 *
 * - Given a success rate measured in one bucket only, the chart draws a point, and it reads
 *   against the right-hand axis at its value: 0%, 50% and 100%.
 * - Given idle buckets and a skipped interval, a success-rate line joins only neighbouring rates
 *   and leaves the rest open, with a point on every rate it measured; an entity whose every request was aborted draws its bars and no
 *   line at all.
 * - Given a bucket with no cache traffic, the cache hit-rate curve breaks there instead of
 *   crossing it at the top of the axis.
 * - Given the keyboard, the Token chart opens a whole bucket's bubble, which prints a dash for a
 *   bucket with nothing to rate, and Esc closes it.
 */
import { createElement, type ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import {
  RequestsChart,
  TokenBarChart,
} from "@prismshadow/penguin-library-observability/web/usage/usage-charts";
import { bucketFullLabel, LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const CARD = { width: 480, height: 240 };
const LABEL = { width: 24, height: 12 };
const LEGEND = { width: 480, height: 20 };

beforeEach(() => {
  // The provider reads the language from here; the bubble's head is asserted in English.
  localStorage.setItem("penguin.lang", "en");
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    // Recharts measures a tick label in a span and the legend under the plot; everything else
    // is the card.
    const { width, height } =
      this.tagName === "SPAN"
        ? LABEL
        : this.closest(".recharts-legend-wrapper") !== null
          ? LEGEND
          : CARD;
    return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height } as DOMRect;
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly done: ResizeObserverCallback) {}
      observe(target: Element) {
        this.done(
          [{ target, contentRect: CARD } as unknown as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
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

/** A lone rate draws as its point alone; a run of rates as a stroke through its points. */
const marks = (root: Element, part: "point" | "series") =>
  [
    ...root.querySelectorAll(part === "point" ? ".usage-rate-point" : ".usage-rate-run"),
  ] as SVGElement[];

/** Where the chart's one rate dot sits: Recharts draws a line's dots in a layer of their own. */
const dotY = (root: Element) =>
  Number(root.querySelector(".recharts-line-dot")!.getAttribute("cy"));

/** The right-hand axis tick whose label sits closest to `y`. */
function nearestRightTick(root: Element, y: number): string | undefined {
  const ticks = [...root.querySelectorAll(".recharts-cartesian-axis-tick-value")].filter((t) =>
    t.textContent?.endsWith("%"),
  );
  return ticks
    .map((t) => ({ label: t.textContent!, d: Math.abs(Number(t.getAttribute("y")) - y) }))
    .sort((a, b) => a.d - b.d)[0]?.label;
}

describe("the success-rate lines", () => {
  it.each([
    [0, "0%"],
    [1, "50%"],
    [2, "100%"],
  ])("draws %i successes out of two in a lone bucket as a point at %s", async (ok, tick) => {
    const chart = await requests([ok], [2]);
    expect(marks(chart, "point")).toHaveLength(1);
    expect(marks(chart, "series")).toHaveLength(0);
    expect(nearestRightTick(chart, dotY(chart))).toBe(tick);
  });

  it("joins only neighbouring rates, leaving idle buckets and skipped intervals open", async () => {
    // Rated, nothing to rate, rated | skipped | rated, rated.
    const chart = await requests([2, 0, 0, 1, 2], [2, 0, 2, 2, 2], [2]);
    expect(marks(chart, "point")).toHaveLength(2);
    expect(marks(chart, "series")).toHaveLength(1);
    // A point on every measured rate, joined or alone: four rates, four points.
    expect(chart.querySelectorAll(".recharts-line-dot")).toHaveLength(4);
  });

  it("draws no line for an entity whose every request was aborted", async () => {
    const chart = await requests([0, 0], [0, 0]);
    expect(chart.querySelector(".recharts-bar-rectangle")).not.toBeNull();
    expect(marks(chart, "point")).toHaveLength(0);
    expect(marks(chart, "series")).toHaveLength(0);
  });
});

describe("the cache hit-rate curve", () => {
  const series = [
    point(0),
    point(1),
    point(2, { cacheRead: 0, cacheWrite: 0, total: 20 }),
    point(3),
    point(4),
  ];

  async function tokens() {
    const { container } = await mount(
      inLocale(TokenBarChart, { label: "Token trend", series, granularity: "day" }),
    );
    return container;
  }

  it("links bars to the legend and dims every unrelated rate segment until leave", async () => {
    const chart = await tokens();
    const items = chart.querySelectorAll<HTMLElement>(".recharts-legend-wrapper [tabindex]");
    const bars = chart.querySelectorAll(".recharts-bar");
    const opacity = () =>
      [...bars].map((bar) =>
        bar.querySelector(".recharts-bar-rectangle path")?.getAttribute("fill-opacity"),
      );
    const rates = () =>
      marks(chart, "series").map((line) =>
        line.querySelector("path")?.getAttribute("stroke-opacity"),
      );
    const mouse = (node: Element, event: string) =>
      run(() => node.dispatchEvent(new MouseEvent(event, { bubbles: true })));

    expect(items).toHaveLength(4);
    await mouse(items[0]!, "mouseover");
    expect(opacity()).toEqual(["1", "0.25", "0.25"]);
    expect(rates()).toEqual(["0.25", "0.25"]);
    await mouse(items[0]!, "mouseout");
    expect(opacity()).toEqual(["1", "1", "1"]);
    expect(rates()).toEqual(["1", "1"]);

    await mouse(bars[1]!.querySelector(".recharts-bar-rectangle path")!, "mouseover");
    expect(items[1]!.hasAttribute("data-active")).toBe(true);
    expect(opacity()).toEqual(["0.25", "1", "0.25"]);
    await mouse(bars[1]!.querySelector(".recharts-bar-rectangle path")!, "mouseout");
    expect(chart.querySelector("[data-dimmed]")).toBeNull();

    await run(() => items[3]!.focus());
    expect(opacity()).toEqual(["0.25", "0.25", "0.25"]);
    expect(rates()).toEqual(["1", "1"]);
    await run(() => items[3]!.blur());
    expect(opacity()).toEqual(["1", "1", "1"]);
  });

  it("breaks at a bucket with no cache traffic instead of crossing it at the top", async () => {
    const chart = await tokens();
    expect(marks(chart, "series")).toHaveLength(2);
    expect(marks(chart, "point")).toHaveLength(0);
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
