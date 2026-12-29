/**
 * format.ts unit tests: Token/duration humanized abbreviations match the CLI convention.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cacheHitRate,
  computeTps,
  formatAverage,
  formatBytes,
  formatDateTime,
  formatMessageTime,
  formatMoney,
  formatMonthDay,
  formatPercent,
  formatRelativeDate,
  formatRelativeDays,
  formatRelativeLong,
  formatRelativeShort,
  formatShortDateTime,
  formatTps,
  formatYearMonthDay,
  humanizeDuration,
  humanizeTokens,
  countTicks,
  moneyTicks,
} from "../src/lib/format";

it.each(["zh", "en"] as const)(
  "a date with its time reads as the browser writes it: %s",
  (locale) => {
    const browser = new Intl.DateTimeFormat(locale === "en" ? "en-US" : "zh-CN", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    // A day and an hour further each time.
    for (let i = 0; i < 365; i += 1) {
      const at = new Date(2026, 0, 1 + i, i % 24, (i * 7) % 60);
      // Some browsers put a narrow space before AM and PM.
      expect(formatMessageTime(at.getTime(), locale)).toBe(browser.format(at).replace(/\s/gu, " "));
    }
    expect(formatMessageTime(Number.NaN, locale)).toBe("");
  },
);

describe("humanizeTokens", () => {
  it("below 1000 unchanged", () => {
    expect(humanizeTokens(0)).toBe("0");
    expect(humanizeTokens(999)).toBe("999");
  });

  it("thousands abbreviated, dropping a trailing .0", () => {
    expect(humanizeTokens(1000)).toBe("1k");
    expect(humanizeTokens(1234)).toBe("1.2k");
    expect(humanizeTokens(4000)).toBe("4k");
  });

  it("millions abbreviated", () => {
    expect(humanizeTokens(1_500_000)).toBe("1.5M");
    expect(humanizeTokens(2_000_000)).toBe("2M");
  });

  it("billions abbreviated — a lifetime model total reaches them", () => {
    expect(humanizeTokens(1_000_000_000)).toBe("1B");
    expect(humanizeTokens(17_700_000_000)).toBe("17.7B");
    // The boundary belongs to M, so the two tiers cannot both claim it.
    expect(humanizeTokens(999_900_000)).toBe("999.9M");
  });

  it("negatives keep the sign (context shrink)", () => {
    expect(humanizeTokens(-1200)).toBe("-1.2k");
    expect(humanizeTokens(-500)).toBe("-500");
  });

  it("a value that rounds up to 1000 carries into the next unit", () => {
    // Picking the unit from the raw value would print 1000k / 1000M.
    expect(humanizeTokens(999_950)).toBe("1M");
    expect(humanizeTokens(999_950_000)).toBe("1B");
    expect(humanizeTokens(-999_950)).toBe("-1M");
    // Just below the carry the unit is unchanged.
    expect(humanizeTokens(999_949)).toBe("999.9k");
  });
});

describe("humanizeDuration", () => {
  it("ms/s/min conversion", () => {
    expect(humanizeDuration(820)).toBe("820ms");
    expect(humanizeDuration(2300)).toBe("2.3s");
    expect(humanizeDuration(5100)).toBe("5.1s");
    expect(humanizeDuration(63000)).toBe("1m3s");
    expect(humanizeDuration(130000)).toBe("2m10s");
  });

  it("compact (narrow screens) drops the tenths from 10s up, keeps them below", () => {
    expect(humanizeDuration(12700, { compact: true })).toBe("13s");
    expect(humanizeDuration(59400, { compact: true })).toBe("59s");
    expect(humanizeDuration(1700, { compact: true })).toBe("1.7s");
    expect(humanizeDuration(820, { compact: true })).toBe("820ms");
    expect(humanizeDuration(63000, { compact: true })).toBe("1m3s");
  });

  it("a seconds remainder that rounds to 60 carries into the minute", () => {
    // Rounding the remainder against floored minutes would read 1m60s / 59m60s.
    expect(humanizeDuration(119_500)).toBe("2m0s");
    expect(humanizeDuration(119_700)).toBe("2m0s");
    expect(humanizeDuration(179_600)).toBe("3m0s");
    expect(humanizeDuration(3_599_700)).toBe("60m0s");
    // Below the carry the remainder still rounds normally.
    expect(humanizeDuration(119_400)).toBe("1m59s");
  });

  it("compact promotes a sub-minute value that rounds to 60s into the minute form", () => {
    expect(humanizeDuration(59_600, { compact: true })).toBe("1m0s");
    // Without compact the tenths are kept, so there is nothing to carry.
    expect(humanizeDuration(59_600)).toBe("59.6s");
  });
});

describe("formatMoney", () => {
  it("no pricing shows —", () => {
    expect(formatMoney(null)).toBe("—");
    expect(formatMoney(undefined)).toBe("—");
  });

  it("defaults to USD, decimal places scale with magnitude and never exceed three", () => {
    expect(formatMoney(0)).toBe("$0");
    expect(formatMoney(0.1234)).toBe("$0.123");
    expect(formatMoney(0.0012)).toBe("$0.001");
    expect(formatMoney(0.0015)).toBe("$0.002");
    expect(formatMoney(1.234)).toBe("$1.23");
    expect(formatMoney(1.5)).toBe("$1.50");
    expect(formatMoney(150)).toBe("$150");
  });

  it("a nonzero cost below a tenth of a cent reads <$0.001, never zero", () => {
    expect(formatMoney(0.0009428)).toBe("<$0.001");
    expect(formatMoney(0.0000123)).toBe("<$0.001");
    expect(formatMoney(-0.0004)).toBe(">-$0.001");
  });

  it("a figure that rounds up to the next tier takes that tier's places", () => {
    expect(formatMoney(0.9996)).toBe("$1.00");
    expect(formatMoney(99.996)).toBe("$100");
  });

  it("CNY converted at 1:7, the tenth-of-a-cent bound applied after conversion", () => {
    expect(formatMoney(0, "CNY")).toBe("¥0");
    expect(formatMoney(1, "CNY")).toBe("¥7.00");
    expect(formatMoney(0.01, "CNY")).toBe("¥0.070");
    // $0.00014 is below the bound in dollars but ¥0.00098 is still below it in yuan…
    expect(formatMoney(0.00014, "CNY")).toBe("<¥0.001");
    // …while $0.0002 (<$0.001) is ¥0.0014, above it.
    expect(formatMoney(0.0002)).toBe("<$0.001");
    expect(formatMoney(0.0002, "CNY")).toBe("¥0.001");
  });
});

describe("formatPercent", () => {
  it("rounds to a whole percent (cache hit rate)", () => {
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(0.714)).toBe("71%");
    expect(formatPercent(0.716)).toBe("72%");
    expect(formatPercent(1)).toBe("100%");
  });

  it("null / non-finite (zero input, hit rate undefined) shows —", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(undefined)).toBe("—");
    expect(formatPercent(Number.NaN)).toBe("—");
    expect(formatPercent(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("cacheHitRate (shared by the Trace summaries and the Cost center's cacheRead bubble)", () => {
  it("cacheRead ÷ (cacheRead + cacheWrite)", () => {
    expect(cacheHitRate(50, 50)).toBe(0.5);
    expect(cacheHitRate(75, 25)).toBe(0.75);
    expect(cacheHitRate(100, 0)).toBe(1);
    expect(cacheHitRate(0, 100)).toBe(0); // all writes, no hits: 0 is a real value, not the guard
  });

  it("renders via formatPercent as a whole percent", () => {
    expect(formatPercent(cacheHitRate(1, 2))).toBe("33%"); // 33.3… rounds down
    expect(formatPercent(cacheHitRate(2, 1))).toBe("67%"); // 66.6… rounds up
    expect(formatPercent(cacheHitRate(999, 1))).toBe("100%"); // 99.9 rounds to 100% at whole-percent precision
  });

  it("denominator 0 (no cache activity) yields null: the bubble omits the line, formatPercent shows —", () => {
    expect(cacheHitRate(0, 0)).toBeNull();
    expect(formatPercent(cacheHitRate(0, 0))).toBe("—");
  });
});

describe("formatAverage (the Trace summary's tool calls per round)", () => {
  it("keeps one decimal place, so an average never reads as the count beside it", () => {
    expect(formatAverage(17, 5)).toBe("3.4");
    expect(formatAverage(12, 3)).toBe("4.0");
    expect(formatAverage(0, 3)).toBe("0.0"); // rounds with no tool call at all: a real average
    expect(formatAverage(10, 3)).toBe("3.3"); // 3.33… rounds down
    expect(formatAverage(20, 3)).toBe("6.7"); // 6.66… rounds up
  });

  it("count 0 (an empty Trace) leaves the average undefined and shows —", () => {
    expect(formatAverage(0, 0)).toBe("—");
    expect(formatAverage(7, 0)).toBe("—");
  });
});

describe("formatBytes", () => {
  it("byte abbreviation", () => {
    expect(formatBytes(812)).toBe("812B");
    expect(formatBytes(3481)).toBe("3.4KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2MB");
  });

  it("a figure that would reach 1,000 goes on in the next unit", () => {
    expect(formatBytes(1000)).toBe("1KB");
    expect(formatBytes(1000.5 * 1024)).toBe("1MB");
    expect(formatBytes(1000.5 * 1024 * 1024)).toBe("1GB");
    expect(formatBytes(1_500 * 1024 ** 3)).toBe("1500GB");
    expect(formatBytes(1024 * 1024 - 6)).toBe("1MB");
    expect(formatBytes(1024 * 1024 * 1024 - 800)).toBe("1GB");
    // Just below the carry the unit is unchanged.
    expect(formatBytes(999)).toBe("999B");
    expect(formatBytes(999.9 * 1024)).toBe("999.9KB");
    expect(formatBytes(999.96 * 1024)).toBe("1MB");
  });
});

describe("computeTps", () => {
  it("output tokens ÷ LLM seconds (known-value check)", () => {
    expect(computeTps(900, 3000)).toBe(300); // 900 / 3s
    expect(computeTps(1500, 2000)).toBe(750); // 1500 / 2s
  });

  it("llmMs ≤ 0 (no timing) returns null, avoiding division by zero", () => {
    expect(computeTps(900, 0)).toBeNull();
    expect(computeTps(900, -5)).toBeNull();
  });
});

describe("formatTps", () => {
  it("below 1000 keeps one decimal place (dropping a trailing .0)", () => {
    expect(formatTps(42.53)).toBe("42.5 tok/s");
    expect(formatTps(120)).toBe("120 tok/s");
    expect(formatTps(300)).toBe("300 tok/s");
    expect(formatTps(999.9)).toBe("999.9 tok/s");
  });

  it("1000 and above abbreviates by k / M magnitude (same convention as humanizeTokens)", () => {
    expect(formatTps(1000)).toBe("1k tok/s");
    expect(formatTps(37_783.4)).toBe("37.8k tok/s");
    expect(formatTps(1_200_000)).toBe("1.2M tok/s");
  });

  it("null / non-finite shows —", () => {
    expect(formatTps(null)).toBe("—");
    expect(formatTps(undefined)).toBe("—");
    expect(formatTps(Number.NaN)).toBe("—");
    expect(formatTps(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("formatRelativeDays", () => {
  // Fix "now" to local 2026-07-15 12:00; day difference is computed by local calendar day.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 15, 12, 0, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("same day is today, regardless of the hour", () => {
    expect(formatRelativeDays(new Date(2026, 6, 15, 0, 5).toISOString(), "zh")).toBe("今天");
    expect(formatRelativeDays(new Date(2026, 6, 15, 23, 59).toISOString(), "en")).toBe("today");
  });

  it("one day back is yesterday, earlier by calendar-day difference as n days ago (across months)", () => {
    expect(formatRelativeDays(new Date(2026, 6, 14, 23, 0).toISOString(), "zh")).toBe("昨天");
    expect(formatRelativeDays(new Date(2026, 6, 14, 1, 0).toISOString(), "en")).toBe("yesterday");
    expect(formatRelativeDays(new Date(2026, 6, 10, 8, 0).toISOString(), "zh")).toBe("5 天前");
    expect(formatRelativeDays(new Date(2026, 5, 5, 8, 0).toISOString(), "en")).toBe("40 days ago");
  });

  it("future time (clock skew) falls back to the absolute time", () => {
    const future = new Date(2026, 6, 20, 8, 5).toISOString();
    expect(formatRelativeDays(future, "zh")).toBe(formatDateTime(future));
    expect(formatRelativeDays(future, "zh")).toBe("2026-07-20 08:05");
  });

  it("parse failure returns the input unchanged", () => {
    expect(formatRelativeDays("not-a-date", "zh")).toBe("not-a-date");
  });
});

/**
 * Run `fn` as a reader in `tz`. Node re-reads `process.env.TZ` per call, so this pins the
 * zone a date assertion depends on instead of inheriting the test box's — the ambient zone
 * would make a local-vs-UTC bug invisible on a UTC runner and loud everywhere else.
 */
function withTimeZone(tz: string, fn: () => void): void {
  const real = process.env.TZ;
  process.env.TZ = tz;
  try {
    fn();
  } finally {
    if (real === undefined) delete process.env.TZ;
    else process.env.TZ = real;
  }
}

describe("formatRelativeShort", () => {
  // Fix "now" (the sidebar row's compact last-active time is measured from it).
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 15, 12, 0, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const at = (mo: number, d: number, h: number, mi: number) =>
    new Date(2026, mo, d, h, mi).toISOString();

  it("under a minute reads as just-now", () => {
    expect(formatRelativeShort(new Date(2026, 6, 15, 11, 59, 30).toISOString(), "zh")).toBe("刚刚");
    expect(formatRelativeShort(at(6, 15, 12, 0), "en")).toBe("now");
  });

  it("minute / hour / day steps, floored: zh dictionary wording, en ultra-short", () => {
    expect(formatRelativeShort(at(6, 15, 11, 55), "zh")).toBe("5 分钟前");
    expect(formatRelativeShort(at(6, 15, 11, 1), "en")).toBe("59m");
    expect(formatRelativeShort(at(6, 15, 9, 30), "zh")).toBe("2 小时前");
    expect(formatRelativeShort(at(6, 14, 12, 30), "en")).toBe("23h");
    expect(formatRelativeShort(at(6, 14, 11, 0), "zh")).toBe("1 天前");
    expect(formatRelativeShort(at(6, 9, 12, 0), "en")).toBe("6d");
  });

  it("a week or older — and future times (clock skew) — fall back to the absolute month-day", () => {
    expect(formatRelativeShort(at(6, 1, 0, 0), "zh")).toBe("7月1日");
    expect(formatRelativeShort(at(0, 2, 0, 0), "en")).toBe("Jan 2");
    expect(formatRelativeShort(at(6, 20, 0, 0), "en")).toBe("Jul 20");
  });

  it("that month-day is the reader's own calendar day, not the timestamp's UTC day", () => {
    // One instant, two readers. Its UTC day (the 5th) is the Shanghai reader's 6th, and
    // reading the date straight off the `...Z` string would hand both of them the 5th.
    const iso = "2026-06-05T23:00:00.000Z";
    withTimeZone("Asia/Shanghai", () => {
      expect(formatRelativeShort(iso, "zh")).toBe("6月6日");
    });
    withTimeZone("America/New_York", () => {
      expect(formatRelativeShort(iso, "en")).toBe("Jun 5");
    });
  });

  it("unparsable input yields the empty string (the row hides the slot instead of showing garbage)", () => {
    expect(formatRelativeShort("not-a-date", "zh")).toBe("");
    expect(formatRelativeShort("", "en")).toBe("");
  });
});

describe("formatRelativeLong (a fact in a dialog: when a machine was last checked)", () => {
  // Local wall-clock times, each read when its case runs: the clock and the times it measures
  // must share one time zone, and a case may run under another than the file was loaded in
  // (on Windows, the zone `withTimeZone` set can outlive it).
  const at = (mo: number, d: number, h: number, mi: number, s = 0) =>
    new Date(2026, mo, d, h, mi, s).toISOString();
  const noon = () => new Date(2026, 6, 15, 12, 0, 0).getTime();

  it("under a minute reads as just now", () => {
    expect(formatRelativeLong(at(6, 15, 11, 59, 30), "zh", noon())).toBe("刚刚");
    expect(formatRelativeLong(at(6, 15, 12, 0), "en", noon())).toBe("just now");
  });

  it("minutes, hours and days in words, floored, one of a unit said in the singular", () => {
    expect(formatRelativeLong(at(6, 15, 11, 57), "zh", noon())).toBe("3 分钟前");
    expect(formatRelativeLong(at(6, 15, 11, 59), "en", noon())).toBe("1 minute ago");
    expect(formatRelativeLong(at(6, 15, 11, 1), "en", noon())).toBe("59 minutes ago");
    expect(formatRelativeLong(at(6, 15, 9, 30), "zh", noon())).toBe("2 小时前");
    expect(formatRelativeLong(at(6, 15, 11, 0), "en", noon())).toBe("1 hour ago");
    expect(formatRelativeLong(at(6, 14, 11, 0), "zh", noon())).toBe("1 天前");
    expect(formatRelativeLong(at(6, 9, 12, 0), "en", noon())).toBe("6 days ago");
  });

  it("a week or older — and a future time (clock skew) — is the absolute date and time", () => {
    expect(formatRelativeLong(at(6, 8, 12, 0), "zh", noon())).toBe("2026-07-08 12:00");
    expect(formatRelativeLong(at(6, 15, 12, 5), "en", noon())).toBe("2026-07-15 12:05");
  });

  it("unparsable input yields the empty string", () => {
    expect(formatRelativeLong("not-a-date", "zh", noon())).toBe("");
    expect(formatRelativeLong("", "en", noon())).toBe("");
  });

  describe("with no clock given", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(noon());
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("measures from the present", () => {
      expect(formatRelativeLong(at(6, 15, 11, 57), "en")).toBe("3 minutes ago");
    });
  });
});

describe("formatShortDateTime (the time beside how long ago a machine was last checked)", () => {
  it("is the reader's own month, day and time, zero-padded, without the year", () => {
    // One instant, two readers: its UTC day (the 5th) is the Shanghai reader's 6th.
    const iso = "2026-06-05T23:04:00.000Z";
    withTimeZone("Asia/Shanghai", () => {
      expect(formatShortDateTime(iso)).toBe("06-06 07:04");
    });
    withTimeZone("America/New_York", () => {
      expect(formatShortDateTime(iso)).toBe("06-05 19:04");
    });
  });

  it("unparsable input comes back unchanged", () => {
    expect(formatShortDateTime("not-a-date")).toBe("not-a-date");
  });
});

describe("formatRelativeDate (semantic update time on Skill cards)", () => {
  // Fix "now" to local 2026-07-15 12:00 (same convention as formatRelativeDays).
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 15, 12, 0, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("same day is updated today, regardless of the hour", () => {
    expect(formatRelativeDate(new Date(2026, 6, 15, 0, 5).toISOString(), "zh")).toBe("今天更新");
    expect(formatRelativeDate(new Date(2026, 6, 15, 23, 59).toISOString(), "en")).toBe(
      "updated today",
    );
  });

  it("one day back is updated yesterday, earlier as updated n days ago by calendar-day difference (across months)", () => {
    expect(formatRelativeDate(new Date(2026, 6, 14, 23, 0).toISOString(), "zh")).toBe("昨天更新");
    expect(formatRelativeDate(new Date(2026, 6, 14, 1, 0).toISOString(), "en")).toBe(
      "updated yesterday",
    );
    expect(formatRelativeDate(new Date(2026, 6, 10, 8, 0).toISOString(), "zh")).toBe("5 天前更新");
    expect(formatRelativeDate(new Date(2026, 5, 5, 8, 0).toISOString(), "en")).toBe(
      "updated 40 days ago",
    );
  });

  it("future time (clock skew) falls back to the date itself (without the updated wording)", () => {
    expect(formatRelativeDate("2026-07-20", "zh")).toBe("2026-07-20");
  });

  it("parse failure returns the input unchanged", () => {
    expect(formatRelativeDate("not-a-date", "zh")).toBe("not-a-date");
    expect(formatRelativeDate("", "en")).toBe("");
  });
});

describe("formatMonthDay (version-line 'last updated' date)", () => {
  it("formats a date-only string per locale, matching the owner-specified wording", () => {
    expect(formatMonthDay("2026-07-26", "en")).toBe("Jul 26");
    expect(formatMonthDay("2026-07-26", "zh")).toBe("7月26日");
    expect(formatMonthDay("2026-01-05", "en")).toBe("Jan 5");
    expect(formatMonthDay("2026-12-31", "zh")).toBe("12月31日");
  });

  it("reads only the date part of a full ISO timestamp — no timezone round-trip that could shift a day", () => {
    expect(formatMonthDay("2026-07-01T00:00:00Z", "en")).toBe("Jul 1");
    expect(formatMonthDay("2026-05-05T12:00:00Z", "zh")).toBe("5月5日");
  });

  it("returns unparsable or out-of-range input unchanged", () => {
    expect(formatMonthDay("not-a-date", "en")).toBe("not-a-date");
    expect(formatMonthDay("2026-7-26", "zh")).toBe("2026-7-26"); // not the zero-padded wire format
    expect(formatMonthDay("2026-07-26x", "en")).toBe("2026-07-26x");
    expect(formatMonthDay("2026-13-01", "en")).toBe("2026-13-01");
    expect(formatMonthDay("2026-00-10", "zh")).toBe("2026-00-10");
  });
});

describe("formatYearMonthDay (a release's date in the release notes)", () => {
  it("a release date reads as the month, day and year in each language", () => {
    expect(formatYearMonthDay("2026-09-15", "en")).toBe("Sep 15, 2026");
    expect(formatYearMonthDay("2026-09-15", "zh")).toBe("2026年9月15日");
    expect(formatYearMonthDay("not-a-date", "en")).toBe("not-a-date");
    expect(formatYearMonthDay("2026-13-01", "zh")).toBe("2026-13-01");
  });
});

describe("countTicks", () => {
  it("steps in round whole numbers", () => {
    expect(countTicks(580)).toEqual([0, 200, 400, 600]);
    expect(countTicks(110)).toEqual([0, 25, 50, 75, 100, 125]);
    expect(countTicks(11)).toEqual([0, 5, 10, 15]);
    expect(countTicks(1)).toEqual([0, 1]);
    expect(countTicks(0)).toEqual([0, 1]);
  });
});

describe("moneyTicks", () => {
  const labels = (peak: number, currency: "USD" | "CNY") => {
    const { ticks, label } = moneyTicks(peak, currency);
    return ticks.map(label);
  };
  it("steps in round amounts of the currency that is shown", () => {
    // 14.6 USD are 102.2 CNY.
    expect(labels(14.6, "CNY")).toEqual(["¥0", "¥25", "¥50", "¥75", "¥100", "¥125"]);
    expect(labels(14.6, "USD")).toEqual(["$0", "$5", "$10", "$15"]);
    expect(labels(0.0042, "USD")).toEqual(["$0", "$0.001", "$0.002", "$0.003", "$0.004", "$0.005"]);
    expect(labels(12, "USD")).toEqual(["$0", "$2.5", "$5.0", "$7.5", "$10.0", "$12.5"]);
    expect(labels(0, "CNY")).toEqual(["¥0"]);
  });
  it("reaches the peak with at most five steps", () => {
    for (let peak = 0.0001; peak < 1e6; peak *= 1.7) {
      const { ticks, label } = moneyTicks(peak, "CNY");
      expect(ticks.at(-1)!).toBeGreaterThanOrEqual(peak * (1 - 1e-6));
      expect(ticks.length).toBeLessThanOrEqual(6);
      expect(new Set(ticks.map(label)).size).toBe(ticks.length);
    }
  });
});
