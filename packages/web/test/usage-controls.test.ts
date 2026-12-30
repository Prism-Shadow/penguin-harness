/**
 * The cost center's controls and series shaping (features/usage/usage-controls.ts).
 *
 * - A calendar preset ends today and spans its day count inclusively; a trailing preset yields
 *   instant bounds plus the local dates they span; a range counts both ends.
 * - The range picks the precision: one per preset, a custom range scaling day → week → month,
 *   never more buckets than the server returns, timestamp precisions only for trailing presets.
 * - A bucket key reads short on the axis and in full in the bubble, in the UI language (no ISO
 *   fragments).
 * - A named entity's colour slot is keyed to the entity through the Project-wide order, so a
 *   filter only removes series.
 * - The requests chart keeps its top entities and folds a tail of two or more into one summed,
 *   counted tail (success counts included); a tail of one keeps its name; by default every named
 *   series fits the palette.
 * - Series sum column by column; a bucket with nothing to rate has no rate (neither 0 nor a
 *   number), and a rate line breaks there and at every axis break; a lone rate stands alone.
 */
import { KIND_COLORS, kindColorOf, type KindColor } from "@prismshadow/penguin-kit";
import { describe, expect, it } from "vitest";
import type { UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import {
  bucketAxisLabel,
  bucketFullLabel,
  CHART_SLOTS,
  defaultGranularity,
  entitySlots,
  foldEntitySeries,
  hitRateValues,
  isoDate,
  presetDefaultGranularity,
  presetRange,
  presetTsWindow,
  rangeDays,
  rateRuns,
  rateSeries,
  sumCounts,
  MAX_NAMED_SERIES,
} from "../src/lib/usage-controls";

const point = (over: Partial<UsageSeriesPoint>): UsageSeriesPoint => ({
  bucket: "2026-08-20",
  cacheRead: 0,
  cacheWrite: 0,
  output: 0,
  total: 0,
  cost: null,
  requests: 0,
  completed: 0,
  denominator: 0,
  ...over,
});

describe("presetRange / presetTsWindow / rangeDays", () => {
  it("a calendar preset ends today and spans its day count inclusively", () => {
    const today = new Date(2026, 7, 20); // 2026-08-20 local
    expect(presetRange("7d", today)).toEqual({ from: "2026-08-14", to: "2026-08-20" });
    expect(presetRange("30d", today)).toEqual({ from: "2026-07-22", to: "2026-08-20" });
    expect(presetRange("90d", today)).toEqual({ from: "2026-05-23", to: "2026-08-20" });
    expect(isoDate(today)).toBe("2026-08-20");
  });

  it("a trailing preset yields instant bounds plus the local dates they span", () => {
    const now = new Date(2026, 7, 20, 0, 30); // 00:30 local: the trailing day crosses midnight
    const hour = presetTsWindow("1h", now);
    expect(hour.toTs).toBe(now.toISOString());
    expect(Date.parse(hour.toTs) - Date.parse(hour.fromTs)).toBe(3_600_000);
    expect(hour.to).toBe("2026-08-20");
    expect(hour.from).toBe("2026-08-19");
    const day = presetTsWindow("1d", now);
    expect(Date.parse(day.toTs) - Date.parse(day.fromTs)).toBe(86_400_000);
    expect(day.from).toBe("2026-08-19");
  });

  it("rangeDays counts both ends; nonsense ranges count as 1", () => {
    expect(rangeDays("2026-08-14", "2026-08-20")).toBe(7);
    expect(rangeDays("2026-08-20", "2026-08-20")).toBe(1);
    expect(rangeDays("2026-08-21", "2026-08-20")).toBe(1);
    expect(rangeDays("oops", "2026-08-20")).toBe(1);
  });
});

describe("the range picks the precision (there is no precision control)", () => {
  /**
   * How many buckets a preset's own window produces at its derived precision.
   * The server rejects anything over 500 (usage-service caps the zero-fill
   * skeleton), and with the precision control gone the page has to be
   * incapable of asking for a rejected combination in the first place.
   */
  const MAX_BUCKETS = 500;
  const buckets: Record<string, number> = {
    "1h": 61, // 60 minutes, both ends inclusive
    "1d": 25, // 24 hours, both ends inclusive
    "7d": 7,
    "30d": 30,
    "90d": 90,
  };

  it("each preset derives exactly one precision", () => {
    expect(presetDefaultGranularity("1h", 1)).toBe("minute");
    expect(presetDefaultGranularity("1d", 1)).toBe("hour");
    expect(presetDefaultGranularity("7d", 7)).toBe("day");
    expect(presetDefaultGranularity("30d", 30)).toBe("day");
    expect(presetDefaultGranularity("90d", 90)).toBe("day");
  });

  it("a custom range scales with its length: day, then week, then month", () => {
    expect(presetDefaultGranularity("custom", 1)).toBe("day");
    expect(presetDefaultGranularity("custom", 92)).toBe("day");
    expect(presetDefaultGranularity("custom", 93)).toBe("week");
    expect(presetDefaultGranularity("custom", 190)).toBe("week");
    expect(presetDefaultGranularity("custom", 191)).toBe("month");
    expect(defaultGranularity(365)).toBe("month");
  });

  it("no preset can ask the server for more buckets than it will return", () => {
    for (const [preset, count] of Object.entries(buckets)) {
      expect(count).toBeLessThanOrEqual(MAX_BUCKETS);
    }
    // Custom ranges are bounded by their own derivation: day only up to a
    // quarter (92 buckets), then week (a year is 53), then month.
    expect(Math.ceil(92 / 1)).toBeLessThanOrEqual(MAX_BUCKETS);
    expect(Math.ceil(190 / 7) + 1).toBeLessThanOrEqual(MAX_BUCKETS);
    expect(Math.ceil((365 * 5) / 30)).toBeLessThanOrEqual(MAX_BUCKETS);
  });

  it("only the trailing presets reach the precisions that need timestamp bounds", () => {
    // minute always, and hour when a window is given, are enumerated between
    // instants server-side — so exactly the two presets that send fromTs/toTs.
    const needsWindow = (g: string) => g === "minute" || g === "hour";
    expect(needsWindow(presetDefaultGranularity("1h", 1))).toBe(true);
    expect(needsWindow(presetDefaultGranularity("1d", 1))).toBe(true);
    for (const [preset, days] of [
      ["7d", 7],
      ["30d", 30],
      ["90d", 90],
      ["custom", 45],
      ["custom", 400],
    ] as const) {
      expect(needsWindow(presetDefaultGranularity(preset, days))).toBe(false);
    }
  });
});

describe("bucket labels", () => {
  it("axis form is short and in the UI language: hours as HH:mm, days as the app's month-day form", () => {
    expect(bucketAxisLabel("minute", "2026-08-20T09:05", "en")).toBe("09:05");
    expect(bucketAxisLabel("hour", "2026-08-20T09:00", "zh")).toBe("09:00");
    expect(bucketAxisLabel("day", "2026-12-09", "en")).toBe("Dec 9");
    expect(bucketAxisLabel("day", "2026-12-09", "zh")).toBe("12月9日");
    expect(bucketAxisLabel("week", "2026-08-17", "en")).toBe("Aug 17");
    expect(bucketAxisLabel("month", "2026-08", "en")).toBe("Aug 2026");
    expect(bucketAxisLabel("month", "2026-08", "zh")).toBe("2026年8月");
  });

  it("tooltip head names the day in locale form, with the time for a minute or hour bucket", () => {
    expect(bucketFullLabel("day", "2026-12-10", "en")).toBe("Dec 10");
    expect(bucketFullLabel("day", "2026-12-10", "zh")).toBe("12月10日");
    expect(bucketFullLabel("hour", "2026-12-10T14:00", "en")).toBe("Dec 10, 14:00");
    expect(bucketFullLabel("minute", "2026-12-10T14:05", "zh")).toBe("12月10日 14:05");
    expect(bucketFullLabel("week", "2026-08-17", "zh")).toBe("8月17日");
    expect(bucketFullLabel("month", "2026-08", "en")).toBe("Aug 2026");
    // No raw ISO fragment survives in any form.
    for (const locale of ["en", "zh"] as const) {
      expect(bucketFullLabel("day", "2026-12-10", locale)).not.toMatch(/\d{4}-\d{2}/);
      expect(bucketAxisLabel("day", "2026-12-10", locale)).not.toMatch(/\d{2}-\d{2}/);
    }
  });
});

describe("entitySlots", () => {
  const order = ["claude", "deepseek-flash", "deepseek-search", "gpt-image"];
  /** Colours by name, so that a case says which two things share one. */
  const own: Record<string, KindColor> = {
    claude: "violet",
    "deepseek-flash": "blue",
    "deepseek-search": "blue",
    "gpt-image": "pink",
  };
  const colorOf = (key: string) => own[key] ?? kindColorOf(key);
  const colors = (keys: string[], of = colorOf) =>
    entitySlots(keys, order, of).map((slot) => KIND_COLORS[slot]);

  it("an entity has the colour it has on a tag or in a list", () => {
    expect(colors(["gpt-image", "claude", "deepseek-flash"])).toEqual(["pink", "violet", "blue"]);
    expect(entitySlots(["any-model"], order)).toEqual([
      KIND_COLORS.indexOf(kindColorOf("any-model")),
    ]);
  });

  it("of two with one colour, the later in the Project-wide order takes a free one", () => {
    expect(colors(["deepseek-search", "deepseek-flash", "claude"])).toEqual([
      "teal",
      "blue",
      "violet",
    ]);
  });

  it("a filter leaves the colour of whatever has its own", () => {
    const drawn = ["gpt-image", "claude", "deepseek-flash", "deepseek-search"];
    expect(colors(drawn)).toEqual(["pink", "violet", "blue", "teal"]);
    expect(colors(drawn.slice(1))).toEqual(["violet", "blue", "teal"]);
  });

  it("an entity missing from the order comes after it", () => {
    expect(colors(["new", "claude"], () => "violet")).toEqual(["blue", "violet"]);
  });

  it("as many as are drawn by name never share a colour", () => {
    const keys = Array.from({ length: MAX_NAMED_SERIES }, (_, i) => `m-${i}`);
    const slots = entitySlots(keys, keys, () => "teal");
    expect(new Set(slots).size).toBe(MAX_NAMED_SERIES);
    expect(slots.every((s) => s >= 0 && s < CHART_SLOTS)).toBe(true);
  });

  it("foldEntitySeries keeps each named entity's slot", () => {
    const folded = foldEntitySeries(
      [{ label: "x", slot: 3, requests: [1], completed: [1], denominator: [1] }],
      (n) => `other:${n}`,
    );
    expect(folded[0]!.slot).toBe(3);
  });

  it("foldEntitySeries draws named series in slot order, the tail last; no slots keep their order", () => {
    const c = (label: string, slot?: number) => ({
      label,
      ...(slot === undefined ? {} : { slot }),
      requests: [1],
      completed: [1],
      denominator: [1],
    });
    const folded = foldEntitySeries(
      [c("flash", 1), c("claude", 0), c("gpt", 3), c("search", 2), c("t1"), c("t2")],
      (n) => `other:${n}`,
      4,
    );
    expect(folded.map((s) => s.label)).toEqual(["claude", "flash", "search", "gpt", "other:2"]);
    expect(folded.map((s) => s.slot)).toEqual([0, 1, 2, 3, undefined]);
    expect(
      foldEntitySeries([c("b"), c("a"), c("c")], (n) => `other:${n}`).map((s) => s.label),
    ).toEqual(["b", "a", "c"]);
  });
});

describe("foldEntitySeries", () => {
  /** An entity's counts, spelled out per bucket: requests, of which `completed`, over `denominator` rated ones. */
  const e = (label: string, requests: number[], completed = requests, denominator = requests) => ({
    label,
    requests,
    completed,
    denominator,
  });

  it("top entities keep their own series; a tail of two or more folds into one summed, counted tail", () => {
    const folded = foldEntitySeries(
      [
        e("a", [5, 5]),
        e("b", [4, 0]),
        e("c", [1, 2]),
        e("d", [1, 1]),
        e("e", [1, 0]),
        e("f", [0, 1]),
      ],
      (n) => `other:${n}`,
      4,
    );
    expect(folded.map((x) => x.label)).toEqual(["a", "b", "c", "d", "other:2"]);
    // The label carries the fold count, so the chart never implies the head is everything.
    expect(folded[4]).toEqual({
      label: "other:2",
      requests: [1, 1],
      completed: [1, 1],
      denominator: [1, 1],
      other: true,
    });
  });

  it("the tail sums success counts too, so its line is the combined rate rather than one entity's", () => {
    const folded = foldEntitySeries(
      [
        e("a", [1]),
        e("b", [1]),
        e("c", [1]),
        e("d", [1]),
        e("e", [4], [1], [4]),
        e("f", [4], [3], [4]),
      ],
      (n) => `other:${n}`,
      4,
    );
    expect(folded[4]!.completed).toEqual([4]);
    expect(folded[4]!.denominator).toEqual([8]);
    expect(rateSeries(folded[4]!)).toEqual([50]);
  });

  it("a tail of exactly one keeps its name (a mystery bucket of one is worse than a fifth label)", () => {
    const folded = foldEntitySeries(
      [e("a", [1]), e("b", [1]), e("c", [1]), e("d", [1]), e("e", [2])],
      (n) => `other:${n}`,
      4,
    );
    expect(folded[4]).toEqual({
      label: "e",
      requests: [2],
      completed: [2],
      denominator: [2],
      other: true,
    });
  });

  it("no tail, no fold", () => {
    expect(foldEntitySeries([e("a", [1])], (n) => `other:${n}`, 4)).toEqual([
      { label: "a", requests: [1], completed: [1], denominator: [1] },
    ]);
    expect(foldEntitySeries([], (n) => `other:${n}`, 4)).toEqual([]);
  });

  it("by default keeps a chart's cap of named series, and folds the rest", () => {
    const many = Array.from({ length: MAX_NAMED_SERIES + 3 }, (_, i) => e(`e${i}`, [1]));
    const folded = foldEntitySeries(many, (n) => `other:${n}`);
    expect(folded.filter((series) => !series.other)).toHaveLength(MAX_NAMED_SERIES);
    expect(folded.at(-1)).toMatchObject({ label: "other:3", other: true });
  });
});

describe("sumCounts", () => {
  it("adds the drawn series column by column: the stack's height and the counts behind its combined rate", () => {
    const totals = sumCounts([
      { label: "a", requests: [2, 0], completed: [1, 0], denominator: [2, 0] },
      { label: "b", requests: [1, 3], completed: [1, 3], denominator: [1, 3] },
    ]);
    expect(totals).toEqual({ requests: [3, 3], completed: [2, 3], denominator: [3, 3] });
    expect(rateSeries(totals)).toEqual([(2 / 3) * 100, 100]);
  });

  it("no series at all sums to nothing (an empty chart, not a crash)", () => {
    expect(sumCounts([])).toEqual({ requests: [], completed: [], denominator: [] });
  });
});

describe("rate values", () => {
  it("per-entity success rate is percent of the non-aborted denominator", () => {
    expect(rateSeries({ completed: [3, 1, 0], denominator: [4, 1, 2] })).toEqual([75, 100, 0]);
  });

  it("a bucket with nothing to rate has no rate at all — null, which is neither the 0 of 'failed everything' nor a number the table may print", () => {
    expect(rateSeries({ completed: [0, 2, 0], denominator: [0, 2, 0] })).toEqual([null, 100, null]);
    // A real 0 survives as 0: requests were made and every one of them failed.
    expect(rateSeries({ completed: [0], denominator: [3] })).toEqual([0]);
  });

  it("cache hit rate is percent of read/(read+write); a bucket with no cache traffic has no rate either", () => {
    expect(
      hitRateValues([
        point({ cacheRead: 3, cacheWrite: 1 }),
        point({}),
        point({ cacheRead: 0, cacheWrite: 5 }),
      ]),
    ).toEqual([75, null, 0]);
  });

  it("a rate line joins neighbouring rates, keeps a lone rate at either end, and breaks where there is nothing to rate", () => {
    expect(rateRuns([100])).toEqual([[0]]);
    expect(rateRuns([0])).toEqual([[0]]);
    expect(rateRuns([null, null])).toEqual([]);
    expect(rateRuns([100, null, 50, 0, null, 0])).toEqual([[0], [2, 3], [5]]);
  });

  it("a rate line also breaks where the axis skipped an interval", () => {
    expect(rateRuns([100, 0, 50, 100], [0, 2])).toEqual([[0], [1, 2], [3]]);
  });
});
