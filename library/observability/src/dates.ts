/**
 * Local date and time-series bucket helpers, backed by TC39 Temporal so calendar-day
 * arithmetic (`PlainDate`) and timestamp bucket enumeration (`ZonedDateTime` +
 * `getTimeZoneTransition`) stay aligned across DST gaps, half-hour offsets, and IANA updates.
 */
import { Temporal } from "temporal-polyfill";

/** Time-series precision for the usage series (mirrors the API's UsageGranularity). */
export type BucketGranularity = "minute" | "hour" | "day" | "week" | "month";

const pad2 = (n: number): string => String(n).padStart(2, "0");

const zdtOf = (epochNs: bigint, tz: string): Temporal.ZonedDateTime =>
  new Temporal.Instant(epochNs).toZonedDateTimeISO(tz);

const localZdt = (date: Date): Temporal.ZonedDateTime =>
  Temporal.Instant.fromEpochMilliseconds(date.getTime()).toZonedDateTimeISO(
    Temporal.Now.timeZoneId(),
  );

const zdtBucketKey = (zdt: Temporal.ZonedDateTime, g: "minute" | "hour"): string =>
  `${zdt.toPlainDate().toString()}T${pad2(zdt.hour)}:${g === "hour" ? "00" : pad2(zdt.minute)}`;

const dayEdgeNs = (ymd: string, tz: string, end: boolean): bigint =>
  Temporal.PlainDate.from(ymd)
    .toPlainDateTime(end ? "23:59:59.999999999" : "00:00:00")
    .toZonedDateTime(tz, { disambiguation: end ? "later" : "earlier" }).epochNanoseconds;

/** Format a Date as a server-local `YYYY-MM-DD`. */
export function formatLocalDate(date: Date): string {
  return localZdt(date).toPlainDate().toString();
}

/** Subtract N calendar days from `date` in the server's local time zone. */
export function localDateMinusDays(date: Date, days: number): string {
  return localZdt(date).toPlainDate().subtract({ days }).toString();
}

/** Format a local hour bucket key: `yyyy-mm-ddThh:00`. */
export function formatLocalHourKey(date: Date): string {
  return zdtBucketKey(localZdt(date), "hour");
}

/** Format a local minute bucket key: `yyyy-mm-ddThh:mm`. */
export function formatLocalMinuteKey(date: Date): string {
  return zdtBucketKey(localZdt(date), "minute");
}

/**
 * Normalize a millisecond-precision ISO-8601 instant within years `1973..2999` (in both UTC and
 * the server's local time zone) to `YYYY-MM-DDTHH:mm:ss.sssZ` matching SQLite's `ts` columns.
 */
export function normalizeIsoInstant(iso: string): string | null {
  try {
    const inst = Temporal.Instant.from(iso);
    if (inst.epochNanoseconds % 1_000_000n !== 0n) return null;
    const utcYear = inst.toZonedDateTimeISO("UTC").year;
    const localYear = inst.toZonedDateTimeISO(Temporal.Now.timeZoneId()).year;
    if (utcYear < 1973 || utcYear > 2999 || localYear < 1973 || localYear > 2999) return null;
    return inst.toString({ smallestUnit: "millisecond", roundingMode: "trunc" });
  } catch {
    return null;
  }
}

/** Map a raw SQL group key to the exact Temporal bucket key the series enumerators emit. */
export function resolveSeriesBucketKey(
  granularity: BucketGranularity,
  rawKey: string,
  tz = Temporal.Now.timeZoneId(),
): string {
  if (granularity === "day" || granularity === "month") return rawKey;
  if (granularity === "week") return localWeekStart(rawKey);
  return zdtBucketKey(Temporal.Instant.from(rawKey).toZonedDateTimeISO(tz), granularity);
}

function enumerateEpochNsBuckets(
  startNs: bigint,
  endInclusiveNs: bigint,
  granularity: "minute" | "hour",
  cap: number,
  tz: string,
  dateFilter?: (dateStr: string) => boolean,
): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  const step = granularity === "hour" ? { hours: 1 } : { minutes: 1 };
  for (let t = startNs; t <= endInclusiveNs && keys.length <= cap;) {
    const cur = zdtOf(t, tz);
    if (!dateFilter || dateFilter(cur.toPlainDate().toString())) {
      const key = zdtBucketKey(cur, granularity);
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
    const nextWallNs =
      cur
        .toPlainDateTime()
        .round({ smallestUnit: granularity, roundingMode: "floor" })
        .add(step)
        .toZonedDateTime("UTC").epochNanoseconds - BigInt(cur.offsetNanoseconds);
    const nextTz = cur.getTimeZoneTransition("next");
    t =
      nextTz !== null && nextTz.epochNanoseconds < nextWallNs
        ? nextTz.epochNanoseconds
        : nextWallNs;
  }
  return keys;
}

/**
 * All minute/hour bucket keys covering an inclusive timestamp window, ascending —
 * stepping across local unit boundaries and IANA offset transitions, stopping one key past `cap`.
 */
export function enumerateTsBuckets(
  fromTs: Date | string,
  toTs: Date | string,
  granularity: "minute" | "hour",
  cap = Infinity,
  fromDate?: string,
  toDate?: string,
): string[] {
  if (fromDate !== undefined && toDate !== undefined && fromDate > toDate) return [];
  const tz = Temporal.Now.timeZoneId();
  const toNs = (v: Date | string) =>
    typeof v === "string"
      ? Temporal.Instant.from(v).epochNanoseconds
      : BigInt(v.getTime()) * 1_000_000n;
  let startNs = toNs(fromTs);
  let endNs = toNs(toTs);
  if (fromDate !== undefined) {
    const minNs = dayEdgeNs(fromDate, tz, false);
    if (minNs > startNs) startNs = minNs;
  }
  if (toDate !== undefined) {
    const maxNs = dayEdgeNs(toDate, tz, true);
    if (maxNs < endNs) endNs = maxNs;
  }
  const dateFilter =
    fromDate !== undefined || toDate !== undefined
      ? (d: string) =>
          (fromDate === undefined || d >= fromDate) && (toDate === undefined || d <= toDate)
      : undefined;
  return enumerateEpochNsBuckets(startNs, endNs, granularity, cap, tz, dateFilter);
}

/** Minimum and maximum server-local `YYYY-MM-DD` calendar dates covered by `[fromTs, toTs]`. */
export function localDateSpanOfTsWindow(
  fromTs: string,
  toTs: string,
): { from: string; to: string } {
  const tz = Temporal.Now.timeZoneId();
  const start = Temporal.Instant.from(fromTs).toZonedDateTimeISO(tz);
  const end = Temporal.Instant.from(toTs).toZonedDateTimeISO(tz);
  const dates = [start.toPlainDate(), end.toPlainDate()];
  const next = start.getTimeZoneTransition("next");
  if (next && next.epochNanoseconds <= end.epochNanoseconds) dates.push(next.toPlainDate());
  const prev = zdtOf(end.epochNanoseconds + 1n, tz).getTimeZoneTransition("previous");
  if (prev && prev.epochNanoseconds - 1n >= start.epochNanoseconds) {
    dates.push(zdtOf(prev.epochNanoseconds - 1n, tz).toPlainDate());
  }
  dates.sort(Temporal.PlainDate.compare);
  return { from: dates[0]!.toString(), to: dates.at(-1)!.toString() };
}

/** Monday of the ISO week containing the given local date (`yyyy-mm-dd` in, `yyyy-mm-dd` out). */
export function localWeekStart(date: string): string {
  const d = Temporal.PlainDate.from(date);
  return d.subtract({ days: d.dayOfWeek - 1 }).toString();
}

/** Month bucket key: `yyyy-mm`. */
export function localMonthKey(date: string): string {
  return Temporal.PlainDate.from(date).toPlainYearMonth().toString();
}

/**
 * All bucket keys covering the inclusive local-date range, in ascending order,
 * stopping one key past `cap`.
 */
export function enumerateBuckets(
  from: string,
  to: string,
  granularity: Exclude<BucketGranularity, "minute">,
  cap = Infinity,
): string[] {
  if (from > to) return [];
  if (granularity === "hour") {
    const tz = Temporal.Now.timeZoneId();
    return enumerateEpochNsBuckets(
      dayEdgeNs(from, tz, false),
      dayEdgeNs(to, tz, true),
      "hour",
      cap,
      tz,
      (d) => d >= from && d <= to,
    );
  }
  const keys: string[] = [];
  if (granularity === "month") {
    const endYm = Temporal.PlainDate.from(to).toPlainYearMonth();
    for (
      let ym = Temporal.PlainDate.from(from).toPlainYearMonth();
      Temporal.PlainYearMonth.compare(ym, endYm) <= 0 && keys.length <= cap;
      ym = ym.add({ months: 1 })
    ) {
      keys.push(ym.toString());
    }
    return keys;
  }
  const stepDays = granularity === "week" ? 7 : 1;
  const endDate = Temporal.PlainDate.from(to);
  for (
    let d = Temporal.PlainDate.from(granularity === "week" ? localWeekStart(from) : from);
    Temporal.PlainDate.compare(d, endDate) <= 0 && keys.length <= cap;
    d = d.add({ days: stepDays })
  ) {
    keys.push(d.toString());
  }
  return keys;
}
