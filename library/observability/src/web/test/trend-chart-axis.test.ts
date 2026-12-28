// @vitest-environment jsdom
/**
 * The cost trend chart's y axis (usage/trend-chart.tsx), on a live chart. jsdom lays nothing
 * out, so the suite gives every element the width a card would have; the chart draws only once
 * it has measured it.
 *
 * - Given a range whose highest cost is below a few tenths of a cent, every y-axis tick reads a
 *   different figure, its decimals following the tick step, in dollars and in yuan.
 * - Given an ordinary range, the ticks read as every other amount does (at most three decimals).
 * - Given long amounts, small or large, in dollars or in yuan, the axis has room for its longest
 *   label whole.
 * - Given the keyboard on a tiny range, a point's bubble keeps the amounts' format, not the axis's.
 * - Given a range that cost nothing, the axis is a single plain zero, in dollars and in yuan.
 * - Given a cost line, the ground under it is as faint as Recharts' own area: 60 % of its gradient.
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import { TrendChart } from "@prismshadow/penguin-library-observability/web/usage/trend-chart";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const CARD = { width: 480, height: 240 };
const LABEL = { width: 24, height: 12 };
const LETTER = 7;

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  // Recharts (the kit's Chart) measures a tick label in a span and, for the axis's width, as it is
  // drawn: as wide as its letters. Everything else is the card.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const { width, height } =
      this.tagName === "text"
        ? { width: LETTER * this.textContent!.length, height: LABEL.height }
        : this.tagName === "SPAN"
          ? LABEL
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

function point(i: number, cost: number): UsageSeriesPoint {
  return {
    bucket: `2026-11-${String(10 + i).padStart(2, "0")}`,
    requests: 1,
    completed: 1,
    denominator: 1,
    cacheRead: 30,
    cacheWrite: 10,
    output: 20,
    total: 60,
    cost,
  };
}

async function chart(costs: number[], currency: "USD" | "CNY" = "USD") {
  // The chart reads the language on screen (its date labels), as everywhere in the app.
  const { container } = await mount(
    createElement(
      LocaleProvider,
      null,
      createElement(TrendChart, {
        label: "Cost trend",
        series: costs.map((c, i) => point(i, c)),
        granularity: "day",
        currency,
      }),
    ),
  );
  return container;
}

/** The y-axis labels, bottom to top: the axis tick texts that carry the currency symbol. */
function yLabels(root: Element): string[] {
  return [...root.querySelectorAll(".recharts-cartesian-axis-tick-value")]
    .filter((t) => /^[<>-]*[$¥]/.test(t.textContent ?? ""))
    .sort((a, b) => Number(b.getAttribute("y")) - Number(a.getAttribute("y")))
    .map((t) => t.textContent!);
}

describe("the cost trend chart's y axis", () => {
  it("gives every tick of a tiny range its own figure, decimals following the step", async () => {
    const labels = yLabels(await chart([0.0005, 0.002, 0.0012]));
    expect(labels).toEqual(["$0", "$0.0005", "$0.0010", "$0.0015", "$0.0020"]);
  });

  it("does the same in yuan, after conversion", async () => {
    // $0.0004 is ¥0.0028 at the top, so the step is ¥0.0007.
    const labels = yLabels(await chart([0.0001, 0.0004], "CNY"));
    expect(labels).toEqual(["¥0", "¥0.0007", "¥0.0014", "¥0.0021", "¥0.0028"]);
  });

  it("reads an ordinary range as every other amount reads", async () => {
    expect(yLabels(await chart([3, 12, 7]))).toEqual(["$0", "$3.00", "$6.00", "$9.00", "$12.00"]);
    expect(yLabels(await chart([0.2, 0.8]))).toEqual([
      "$0",
      "$0.200",
      "$0.400",
      "$0.600",
      "$0.800",
    ]);
    expect(yLabels(await chart([150, 400]))).toEqual(["$0", "$100", "$200", "$300", "$400"]);
  });

  it.each([
    ["small", [0.0002, 0.00125], "USD"],
    ["small", [0.00001, 0.00006], "CNY"],
    ["large", [300_000, 1_200_000], "USD"],
    ["large", [300_000, 1_200_000], "CNY"],
  ] as const)("has room for its longest label: %s amounts, %j %s", async (_, costs, currency) => {
    const root = await chart([...costs], currency);
    const longest = Math.max(...yLabels(root).map((label) => label.length));
    expect(longest).toBeGreaterThanOrEqual(7);
    const plot = root.querySelector(".recharts-cartesian-grid-horizontal line")!;
    expect(Number(plot.getAttribute("x1"))).toBeGreaterThan(longest * LETTER);
  });

  it("keeps the amounts' format in a point's bubble", async () => {
    const root = await chart([0.0004, 0.002]);
    const svg = root.querySelector("svg")!;
    const press = (key: string) =>
      run(() => svg.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
    // The kit's tooltip content inside Recharts' tooltip box; focus opens the first point.
    const bubble = () => root.querySelector(".recharts-tooltip-wrapper")?.textContent ?? "";

    await run(() => svg.focus());
    expect(bubble()).toContain("<$0.001");
    await press("ArrowRight");
    expect(bubble()).toContain("$0.002");
    expect(bubble()).not.toContain("$0.0020");
  });

  it("labels a range that cost nothing with a single zero", async () => {
    expect(yLabels(await chart([0, 0]))).toEqual(["$0"]);
    expect(yLabels(await chart([0, 0, 0], "CNY"))).toEqual(["¥0"]);
  });
});

describe("the ground under the cost line", () => {
  it("is as faint as an area of Recharts", async () => {
    const area = (await chart([3, 12, 7])).querySelector('[data-mark="area"]')!;
    expect(area.getAttribute("fill")).toMatch(/^url\(#/);
    expect(area.getAttribute("fill-opacity")).toBe("0.6");
  });
});
