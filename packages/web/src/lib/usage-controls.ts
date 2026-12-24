/**
 * Pure helpers behind the cost center's global controls (date-range presets +
 * time-series precision) and the series shaping the charts draw — the
 * per-entity counts the requests charts stack, the rate values their lines
 * follow, and the empty-bucket compaction the cost and Token charts apply.
 * No React, unit-tested in test/usage-controls.test.ts.
 *
 * The range picks the precision; there is no separate control for it. The
 * trailing "last hour" window is the only thing that reaches minute buckets (a
 * calendar range cannot — a single day by minute is already 1440 points),
 * "last 24 hours" serves hours, and every calendar range is drawn per day,
 * week or month by its length.
 */
import type { UsageGranularity, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import { cacheHitRate, formatMonthDay } from "./format";

/** Quick range choices; `1h`/`1d` are trailing timestamp windows, the rest calendar ranges (`custom` reveals the range picker its pair is picked in). */
export type RangePreset = "1h" | "1d" | "7d" | "30d" | "90d" | "custom";

/** Calendar-preset day counts (today inclusive). */
const PRESET_DAYS: Record<"7d" | "30d" | "90d", number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

/** Format a Date as a local `yyyy-mm-dd`. */
export function isoDate(d: Date): string {
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The from/to range a calendar preset stands for (today inclusive). */
export function presetRange(
  preset: "7d" | "30d" | "90d",
  today: Date,
): { from: string; to: string } {
  const from = new Date(today);
  from.setDate(from.getDate() - (PRESET_DAYS[preset] - 1));
  return { from: isoDate(from), to: isoDate(today) };
}

/**
 * The trailing timestamp window a `1h`/`1d` preset stands for, computed at
 * load time so a reload keeps trailing "now": the instant bounds plus the
 * local dates they span (the date pair keeps the server's date-column filter
 * effective; the instants refine it).
 */
export function presetTsWindow(
  preset: "1h" | "1d",
  now: Date,
): { fromTs: string; toTs: string; from: string; to: string } {
  const fromDate = new Date(now.getTime() - (preset === "1h" ? 3_600_000 : 86_400_000));
  return {
    fromTs: fromDate.toISOString(),
    toTs: now.toISOString(),
    from: isoDate(fromDate),
    to: isoDate(now),
  };
}

/** Inclusive day count of a `yyyy-mm-dd` range (UTC arithmetic — plain calendar distance, no DST wobble); invalid or reversed ranges count as 1. */
export function rangeDays(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  if (!Number.isFinite(ms) || ms < 0) return 1;
  return Math.round(ms / 86_400_000) + 1;
}

/** The precision a custom range is drawn at: daily up to a quarter, weekly up to half a year, monthly beyond. */
export function defaultGranularity(days: number): UsageGranularity {
  if (days <= 92) return "day";
  if (days <= 190) return "week";
  return "month";
}

/**
 * The precision a range is drawn at. There is no precision control — the range
 * picks it, because only one precision reads well per range and every other
 * choice either fuses into a wall of hairlines or hides the shape.
 *
 * Each result must also be a combination the server accepts: it caps a
 * response at 500 buckets, so the trailing hour goes to minute (61 buckets)
 * and the trailing day to hour (25), while every calendar preset stays on day
 * (90 at the widest). `minute` and window-bounded `hour` additionally require
 * the `fromTs`/`toTs` pair, which is exactly what the two trailing presets send.
 */
export function presetDefaultGranularity(preset: RangePreset, days: number): UsageGranularity {
  if (preset === "1h") return "minute";
  if (preset === "1d") return "hour";
  if (preset === "custom") return defaultGranularity(days);
  return "day";
}

/** A month bucket key (`yyyy-mm`) in the UI language: en `Dec 2026`, zh `2026年12月`. */
function monthLabel(key: string, locale: "zh" | "en"): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  if (!m) return key;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return key;
  return locale === "en" ? `${EN_MONTH_ABBR[month - 1]} ${m[1]}` : `${m[1]}年${month}月`;
}

const EN_MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * Short x-axis form of a bucket key, in the UI language: minute/hour `HH:mm`, day/week the
 * app's month-day form (en `Dec 9`, zh `12月9日`), month `Dec 2026` / `2026年12月`.
 */
export function bucketAxisLabel(g: UsageGranularity, key: string, locale: "zh" | "en"): string {
  // A key without its time (not one the server sends at these precisions) reads as its day.
  if ((g === "minute" || g === "hour") && key.includes("T")) return key.slice(11);
  if (g === "month") return monthLabel(key, locale);
  return formatMonthDay(key, locale);
}

/**
 * Full tooltip-head form of a bucket key, in the UI language: a day or week en `Dec 10` /
 * zh `12月10日`, a minute or hour en `Dec 10, 14:00` / zh `12月10日 14:00`, a month as on the axis.
 */
export function bucketFullLabel(g: UsageGranularity, key: string, locale: "zh" | "en"): string {
  if ((g === "minute" || g === "hour") && key.includes("T")) {
    const day = formatMonthDay(key.slice(0, 10), locale);
    return `${day}${locale === "en" ? "," : ""} ${key.slice(11)}`;
  }
  if (g === "month") return monthLabel(key, locale);
  return formatMonthDay(key, locale);
}

/** One entity's per-bucket request and success counts, index-aligned with the chart's buckets. */
export interface EntityCounts {
  label: string;
  /**
   * The entity's chart colour slot (0-based, `--kind-<slot + 1>`), from a filter-independent
   * order (entitySlots): a filter removes series and never repaints the ones that stay.
   */
  slot?: number;
  requests: number[];
  completed: number[];
  denominator: number[];
  /** What its bars show where that isn't the requests: Tokens or cost, null where it has none. */
  values?: (number | null)[];
}

/** A drawable series of a requests chart: one entity's counts, or the folded tail. */
export interface EntitySeries extends EntityCounts {
  /** The folded tail (drawn in neutral gray, after the named ones). */
  other?: boolean;
}

/** How many entities a requests chart names; the rest fold into one tail, so its lines stay readable. */
export const MAX_NAMED_SERIES = 4;

/**
 * The slots entitySlots hands out: the first six of the kit's colours for kinds (`--kind-1` …
 * `--kind-6`), of which any two can be told apart side by side. A chart draws whichever few of its
 * entities lead, so any two may meet in its stack; the seventh colour does not promise that.
 */
export const CHART_SLOTS = 6;

/**
 * Colour slots for the entities a chart draws by name, keyed to the entity rather than to its
 * place among the drawn ones. `order` is the Project-wide list (the response's `agentIds` /
 * `models`: distinct over the Project, sorted, never filtered), so an entity's slot is its index
 * there, modulo the palette. When two drawn entities land on one slot (more entities in the
 * Project than colours), the one later in `order` takes the next slot no drawn entity holds.
 * Keys missing from `order` come after it. Returns one slot per key, in the keys' order.
 */
export function entitySlots(
  keys: readonly string[],
  order: readonly string[],
  size = CHART_SLOTS,
): number[] {
  const rank = (k: string, i: number) => {
    const at = order.indexOf(k);
    return at >= 0 ? at : order.length + i;
  };
  const byRank = keys.map((k, i) => ({ i, r: rank(k, i) })).sort((a, b) => a.r - b.r);
  const taken = new Set<number>();
  const slots: number[] = new Array<number>(keys.length).fill(0);
  for (const { i, r } of byRank) {
    let slot = r % size;
    // A chart names at most MAX_NAMED_SERIES (< CHART_SLOTS) entities, so a free slot exists.
    for (let step = 0; step < size && taken.has(slot); step++) slot = (slot + 1) % size;
    taken.add(slot);
    slots[i] = slot;
  }
  return slots;
}

/**
 * Shape entity series for stacking: the top `max` entities keep their own
 * color, the rest fold into one neutral tail whose label is built from the
 * number folded — the chart says how many entities it stopped naming instead
 * of quietly presenting the head as the whole picture. Input is already
 * sorted by total requests descending (the server's contract).
 */
export function foldEntitySeries(
  entities: readonly EntityCounts[],
  otherLabel: (folded: number) => string,
  max = MAX_NAMED_SERIES,
): EntitySeries[] {
  const named: EntitySeries[] = entities.slice(0, max).map((s) => ({ ...s }));
  // The top-N pick stays by requests, but the named series are drawn (stack, legend, tooltip) in
  // slot order: colour and position are both keyed to the entity.
  if (named.every((s) => s.slot !== undefined)) named.sort((a, b) => a.slot! - b.slot!);
  const rest = entities.slice(max);
  if (rest.length === 0) return named;
  // A tail of one is not "other": name it (the color is still the neutral one — a label beats a mystery bucket).
  if (rest.length === 1) return [...named, { ...rest[0]!, other: true }];
  return [...named, { ...sumCounts(rest), label: otherLabel(rest.length), other: true }];
}

/** Column sums over a set of series: the stack's height per bucket, and the counts its combined rate comes from. */
export function sumCounts(series: readonly EntityCounts[]): Omit<EntityCounts, "label"> {
  const buckets = series[0]?.requests.length ?? 0;
  const column = (pick: (e: EntityCounts) => number[]) =>
    Array.from({ length: buckets }, (_, i) => series.reduce((s, e) => s + (pick(e)[i] ?? 0), 0));
  // A bucket has no sum only where none of them has a value.
  const values = Array.from({ length: buckets }, (_, i) =>
    series.reduce<number | null>((sum, e) => {
      const v = e.values?.[i] ?? null;
      return v === null ? sum : (sum ?? 0) + v;
    }, null),
  );
  return {
    requests: column((e) => e.requests),
    completed: column((e) => e.completed),
    denominator: column((e) => e.denominator),
    ...(series.some((e) => e.values !== undefined) ? { values } : {}),
  };
}

/**
 * Per-bucket success rate in percent, or **null where there is nothing to
 * rate** (denominator 0 — the entity was idle, or every request it made was
 * aborted). The chart leaves a gap there (rateRuns) and the bubble prints a dash.
 */
export function rateSeries(
  counts: Pick<EntityCounts, "completed" | "denominator">,
): (number | null)[] {
  return counts.denominator.map((d, i) => (d > 0 ? ((counts.completed[i] ?? 0) / d) * 100 : null));
}

/** Per-bucket cache hit rate in percent, null where the bucket had no cache traffic at all — the same "no rate here" as a success rate with an empty denominator. */
export function hitRateValues(series: readonly UsageSeriesPoint[]): (number | null)[] {
  return series.map((p) => {
    const rate = cacheHitRate(p.cacheRead, p.cacheWrite);
    return rate === null ? null : rate * 100;
  });
}

/**
 * How a rate line is drawn: the runs of neighbouring buckets that both have a rate, as bucket
 * indices. A bucket with nothing to rate breaks the line, and so does an axis break (`breaks`,
 * the indices after which the axis skipped an interval), since the two points either side of
 * it are not neighbours in time. A run of one is a lone rate, drawn as a point.
 *
 * The success-rate lines and the cache hit-rate curve share this rule. Drawing an idle
 * interval at the top of the axis would read as "everything succeeded".
 */
export function rateRuns(
  rates: readonly (number | null)[],
  breaks: readonly number[] = [],
): number[][] {
  const skippedAfter = new Set(breaks);
  const runs: number[][] = [];
  let run: number[] = [];
  for (const [i, value] of rates.entries()) {
    if (value === null || skippedAfter.has(i - 1)) run = [];
    if (value === null) continue;
    if (!run.length) runs.push(run);
    run.push(i);
  }
  return runs;
}

/** A time series with its empty buckets dropped: the buckets that survived, where they sat, and where the axis now jumps. */
export interface CompactSeries {
  /** The buckets that recorded something, in order. */
  points: UsageSeriesPoint[];
  /**
   * Where each surviving bucket sat in the original series. The per-entity
   * counts arrive aligned index-for-index with that array, so they have to be
   * re-indexed through this to stay aligned with `points` — see compactCounts.
   */
  kept: number[];
  /** Indices in `points` after which at least one bucket was dropped — where the axis jumps in time. */
  breaks: number[];
}

/**
 * Drop the buckets that recorded nothing. The survivors are handed to
 * makeGeom as the entire series, so the coordinate system spreads them evenly
 * over the plot area on its own: one point sits in the middle of the card,
 * two at a quarter and three quarters, and the divisions subdivide as points
 * are added. Left to right, only what happened — the shape the charts had
 * before the range control existed.
 *
 * Emptiness is a property of the **bucket**, never of one entity in it: an
 * interval where anything at all ran stays, and the entities that did not run
 * in it show their zeros and dashes there. That is what lets every chart on
 * the page compact through this one call and keep one shared axis.
 *
 * `breaks` is what the axis is drawn with, since an axis that skips intervals
 * must not read as a continuous one.
 */
export function compactSeries(series: readonly UsageSeriesPoint[]): CompactSeries {
  const points: UsageSeriesPoint[] = [];
  const kept: number[] = [];
  const breaks: number[] = [];
  let dropping = false;
  series.forEach((p, i) => {
    // Nothing was recorded in this bucket: no request, and no tokens either
    // (a request that spent nothing is still a request, and keeps its bucket).
    if (p.requests === 0 && p.total === 0) {
      dropping = true;
      return;
    }
    // A break belongs *between* two drawn points; buckets dropped before the
    // first one (or after the last) shorten the axis without breaking it.
    if (dropping && points.length > 0) breaks.push(points.length - 1);
    dropping = false;
    kept.push(i);
    points.push(p);
  });
  return { points, kept, breaks };
}

/**
 * Re-index one entity's per-bucket counts onto the compacted bucket list.
 * The server aligns these arrays index-for-index with `series`; dropping
 * buckets from the series without dropping the same positions here would
 * shift every entity's history sideways and silently attribute its counts to
 * the wrong intervals. One `kept` list for the series and for every entity is
 * what makes that impossible.
 */
export function compactCounts(
  counts: Omit<EntityCounts, "label">,
  kept: readonly number[],
): Omit<EntityCounts, "label"> {
  const pick = (values: readonly number[]) => kept.map((i) => values[i] ?? 0);
  return {
    requests: pick(counts.requests),
    completed: pick(counts.completed),
    denominator: pick(counts.denominator),
  };
}
