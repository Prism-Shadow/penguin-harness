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
 * - Given a bucket's three token counts, its bars stand on one another in proportion.
 * - Given a card that changes its width, the drawn plot is stretched to it and the axis words stay
 *   undistorted, each at the place it names. The legend stands outside the plot, so it can wrap to
 *   any number of lines without meeting the dates.
 * - Given a bucket with no cache traffic, the cache hit-rate curve breaks there instead of
 *   crossing it at the top of the axis.
 * - Given the keyboard, the Token chart opens a whole bucket's bubble, which prints a dash for a
 *   bucket with nothing to rate, and Esc closes it. A bucket without use says so and nothing else.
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

describe("the success-rate lines", () => {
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

  it("links bars to the legend and dims every unrelated rate segment until leave", async () => {
    const chart = await tokens();
    const items = chart.querySelectorAll<HTMLElement>('[data-slot="chart-key"] li');
    const opacity = () => bars(chart).map((bar) => bar.getAttribute("fill-opacity"));
    const rate = () =>
      chart.querySelector('.usage-line [data-mark="line"]')!.getAttribute("stroke-opacity");
    const mouse = (node: Element, event: string) =>
      run(() => node.dispatchEvent(new MouseEvent(event, { bubbles: true })));

    expect(items).toHaveLength(4);
    await mouse(items[0]!, "mouseover");
    expect(opacity()).toEqual(["1", "0.25", "0.25"]);
    expect(rate()).toBe("0.25");
    await mouse(items[0]!, "mouseout");
    expect(opacity()).toEqual(["1", "1", "1"]);
    expect(rate()).toBe("1");

    await mouse(bars(chart)[1]!, "mouseover");
    expect(items[1]!.hasAttribute("data-active")).toBe(true);
    expect(opacity()).toEqual(["0.25", "1", "0.25"]);
    await mouse(bars(chart)[1]!, "mouseout");
    expect(chart.querySelector("[data-dimmed]")).toBeNull();

    await run(() => items[3]!.focus());
    expect(opacity()).toEqual(["0.25", "0.25", "0.25"]);
    expect(rate()).toBe("1");
    await run(() => items[3]!.blur());
    expect(opacity()).toEqual(["1", "1", "1"]);
  });

  it("has its legend after the plot, not in it", async () => {
    const chart = await tokens();
    const key = chart.querySelector('[data-slot="chart-key"]')!;
    const plot = chart.querySelector("[data-settled-width]")!;
    expect(plot.contains(key)).toBe(false);
    expect(plot.compareDocumentPosition(key)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(chart.querySelector(".recharts-legend-wrapper")).toBeNull();
  });

  it("breaks at a bucket with no cache traffic instead of crossing it at the top", async () => {
    const chart = await tokens();
    const { runs, points } = rates(chart);
    expect(runs.map((run) => run.length)).toEqual([2, 2]);
    expect(points).toHaveLength(4);
  });

  it("follows its card's width: the plot is stretched, the words around it are only moved", async () => {
    // Long enough that the chart is not drawn anew in the middle of the check.
    document.documentElement.style.setProperty("--duration-spring-effects-fast", "60s");
    const chart = await tokens();
    const grid = chart.querySelector(".recharts-cartesian-grid-horizontal line")!;
    const [start, end] = ["x1", "x2"].map((name) => Number(grid.getAttribute(name))) as [
      number,
      number,
    ];
    const style = (el: Element | undefined | null) => (el as HTMLElement | SVGElement).style;
    const axis = (word: (el: Element) => boolean) =>
      [...chart.querySelectorAll(".recharts-yAxis-tick-labels text")]
        .find(word)!
        .closest(".recharts-yAxis-tick-labels");
    const right = axis((el) => el.textContent === "100%");
    const left = axis((el) => Number(el.getAttribute("x")) < start);
    const dates = [...chart.querySelectorAll(".recharts-xAxis-tick-labels > g")];
    const card = chart.querySelector("[data-settled-width]")!.parentElement!;

    await run(() => resized.forEach((tell) => tell(card, CARD.width + 60)));
    const wide = 1 + 60 / (end - start);
    for (const part of [".usage-marks", ".recharts-cartesian-grid"])
      expect(style(chart.querySelector(part)).transform).toBe(
        `translateX(${start * (1 - wide)}px) scaleX(${wide})`,
      );
    expect(style(right).transform).toBe("translateX(60px)");
    expect(style(left).transform).toBe("");
    expect(dates).not.toHaveLength(0);
    for (const date of dates) {
      const share = (Number(date.querySelector("text")!.getAttribute("x")) - start) / (end - start);
      expect(style(date).transform).toBe(`translateX(${60 * share}px)`);
    }

    await run(() => resized.forEach((tell) => tell(card, CARD.width)));
    expect(style(chart.querySelector(".usage-marks")).transform).toBe("");
    expect(style(right).transform).toBe("");
  });

  it("stacks a bucket's bars without a gap, each as high as its share", async () => {
    const chart = await tokens();
    // output 20, cache write 10, cache read 30: top and foot of each one's first bar.
    const edges = bars(chart).map((bar) => {
      const d = bar.getAttribute("d")!.split("Z")[0]!;
      const foot = Number(/V([\d.]+)H/.exec(d)![1]);
      const tops = [...d.matchAll(/[M,]([\d.]+)(?=[HA])/g)].map((m) => Number(m[1]));
      return { top: Math.min(...tops), foot };
    });
    const [output, write, read] = edges as [
      { top: number; foot: number },
      { top: number; foot: number },
      { top: number; foot: number },
    ];
    expect(write.foot).toBe(output.top);
    expect(read.foot).toBe(write.top);
    const unit = (output.foot - output.top) / 20;
    expect(unit).toBeGreaterThan(0);
    expect((write.foot - write.top) / unit).toBeCloseTo(10, 1);
    expect((read.foot - read.top) / unit).toBeCloseTo(30, 1);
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

  it("says that a bucket had no use, in place of a row of zeros for everyone", async () => {
    const idle = { ...series[1]!, cacheRead: 0, cacheWrite: 0, output: 0, total: 0, requests: 0 };
    const chart = await tokens([series[0]!, idle, series[2]!]);
    const svg = chart.querySelector("svg")!;
    await run(() => svg.focus());
    await run(() =>
      svg.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })),
    );
    expect(chart.querySelector(".recharts-tooltip-wrapper")?.textContent).toBe(
      `${bucketFullLabel("day", idle.bucket, "en")}${S.usage.noUse}`,
    );
  });
});
