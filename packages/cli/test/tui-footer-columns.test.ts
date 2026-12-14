/**
 * Stable column alignment for the full-height TUI footer metrics and speed rows.
 *
 * - Given full-height widths 80, 120, and 184 in en and zh, when token counts, cache hit,
 *   cost (including absent -> known), and context tokens update across digit boundaries,
 *   then every prefix-labeled marker (↑, ↓, R, W, CH, $, ctx/上下文) stays at a fixed
 *   visible column with values adjacent to markers and no trailing whitespace.
 * - Given full-height widths 80, 120, and 184 in en and zh, when speed, sparkline length
 *   (1..8), TTFT timings, and distribution stats vary, then tok/s stays right-aligned on
 *   the left before the sparkline and TTFT, μ, p10, and p95 start at fixed visible columns.
 * - Given a streaming turn lifecycle, when only TTFT is present, when TPS appears without
 *   a trend, when a trend grows, or when TTFT is absent alongside stats, then TPS has no
 *   leading sparkline hole, tok/s stays fixed as the trend appears, and TTFT and stats stay
 *   anchored at their reserved columns.
 * - Given narrow full-height widths 48-79 (and ultra-narrow < 48), when metrics and
 *   sparkline trend lengths 1..8 update, then compact bounded slots keep CH, $, ctx, tok/s,
 *   sparkline, and TTFT stable and growing sparklines never move the speed reading.
 */

import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { FooterBar } from "../src/tui/screen/footer.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { FooterState, ScreenLocale, UsageSummary } from "../src/tui/screen/types.js";

const SPARK_RE = /[▁▂▃▄▅▆▇█]/;
const TIMING_VALUES = [9, 999, 1000, 10001] as const;
const CH_VALUES = [5, 90.1, 100] as const;
const COST_VALUES: readonly (number | undefined)[] = [undefined, 0.001, 0.1, 10.44];
const CTX_VALUES = [9, 8000, 100002] as const;
const SPEED_VALUES = [9, 42.3, 999, 1000] as const;
const TREND_SAMPLES = [12, 28, 45, 34, 62, 51, 78, 66] as const;

function renderFooter(
  usage: UsageSummary,
  width: number,
  locale: ScreenLocale = "en",
  overrides: Partial<FooterState> = {},
): readonly string[] {
  const theme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
  const copy = getScreenCopy(locale);
  const state: FooterState = {
    agent: "main",
    model: "claude-sonnet-4-6",
    workspace: "/repo/penguin-harness",
    branch: "feat/tui",
    approvalMode: "always-ask",
    usage,
    ...overrides,
  };
  const bar = new FooterBar(state, theme, copy, () => 24);
  const lines = bar.render(width);
  for (const line of lines) {
    const plain = stripTerminalSequences(line);
    expect(visibleWidth(plain)).toBeLessThanOrEqual(width);
    expect(plain).not.toMatch(/ +$/);
  }
  return lines.map((line) => stripTerminalSequences(line));
}

function colOf(line: string, marker: string): number {
  const idx = line.indexOf(marker);
  expect(
    idx,
    `expected ${JSON.stringify(marker)} in ${JSON.stringify(line)}`,
  ).toBeGreaterThanOrEqual(0);
  return visibleWidth(line.slice(0, idx));
}

function sparkColOf(line: string): number {
  const idx = line.search(SPARK_RE);
  expect(idx, `expected sparkline in ${JSON.stringify(line)}`).toBeGreaterThanOrEqual(0);
  return visibleWidth(line.slice(0, idx));
}

function expectConstantCols(rows: readonly string[], markers: readonly string[]): void {
  for (const marker of markers) {
    const cols = rows.map((row) => colOf(row, marker));
    expect(new Set(cols).size, `marker ${JSON.stringify(marker)} moved: ${cols.join(",")}`).toBe(1);
  }
}

describe("footer numeric column alignment", () => {
  it.each([
    { locale: "en" as const, width: 80, ctx: "ctx", ch: "CH", wide: false },
    { locale: "en" as const, width: 120, ctx: "ctx", ch: "last CH", wide: true },
    { locale: "en" as const, width: 184, ctx: "ctx", ch: "last CH", wide: true },
    { locale: "zh" as const, width: 80, ctx: "上下文", ch: "CH", wide: false },
    { locale: "zh" as const, width: 120, ctx: "上下文", ch: "最近 CH", wide: true },
    { locale: "zh" as const, width: 184, ctx: "上下文", ch: "最近 CH", wide: true },
  ])(
    "keeps prefix-labeled metric markers at fixed visible columns at $width cols ($locale)",
    ({ locale, width, ctx, ch, wide }) => {
      const base: UsageSummary = {
        inputTokens: 9,
        outputTokens: 9,
        cacheRead: 9,
        cacheWrite: 9,
        cacheHitPercent: 5,
        costUsd: undefined,
        contextTokens: 9,
        contextWindow: 200_000,
      };
      const variants: UsageSummary[] = [
        ...TIMING_VALUES.map((n) => ({
          ...base,
          inputTokens: n,
          outputTokens: n,
          cacheRead: n,
          cacheWrite: n,
          costUsd: 0.04,
        })),
        ...CH_VALUES.map((cacheHitPercent) => ({ ...base, cacheHitPercent, costUsd: 0.04 })),
        ...COST_VALUES.map((costUsd) => ({ ...base, costUsd })),
        ...CTX_VALUES.map((contextTokens) => ({ ...base, contextTokens, costUsd: 0.04 })),
        // No context window ("ctx 8k") and missing output token beside R/W.
        { ...base, contextTokens: 8000, contextWindow: undefined, costUsd: 0.04 },
        { ...base, outputTokens: undefined, costUsd: 0.04 },
      ];

      const row2s = variants.map((u) => renderFooter(u, width, locale)[1]!);
      const markers = wide ? ["↑", "R", "W", ch, ctx] : ["↑", ch, ctx];
      expectConstantCols(row2s, markers);

      // ↓ stays fixed across all variants that include outputTokens.
      expectConstantCols(row2s.slice(0, -1), ["↓"]);

      // $ stays fixed across all priced variants, while CH and ctx never shift from absent -> known.
      const pricedRows = COST_VALUES.filter((c) => c !== undefined).map(
        (costUsd) => renderFooter({ ...base, costUsd }, width, locale)[1]!,
      );
      expectConstantCols(pricedRows, ["$", ch, ctx]);
      const unpricedRow = renderFooter({ ...base, costUsd: undefined }, width, locale)[1]!;
      expect(colOf(unpricedRow, ch)).toBe(colOf(pricedRows[0]!, ch));
      expect(colOf(unpricedRow, ctx)).toBe(colOf(pricedRows[0]!, ctx));

      // Values stay directly adjacent to markers (no leading-pad gaps between label and digits).
      expect(row2s[2]).toContain("↑1k");
      expect(row2s[2]).toContain("↓1k");
      expect(row2s.at(-2)).toContain(`${ctx} 8k`);
      expect(pricedRows[1]).toContain("$0.10");
    },
  );

  it.each([
    { locale: "en" as const, width: 80, hasPctl: false },
    { locale: "en" as const, width: 120, hasPctl: true },
    { locale: "en" as const, width: 184, hasPctl: true },
    { locale: "zh" as const, width: 80, hasPctl: false },
    { locale: "zh" as const, width: 120, hasPctl: true },
    { locale: "zh" as const, width: 184, hasPctl: true },
  ])(
    "right-aligns TPS before sparkline and anchors TTFT and stats at $width cols ($locale)",
    ({ locale, width, hasPctl }) => {
      const variants: UsageSummary[] = [];
      for (let i = 0; i < TIMING_VALUES.length; i += 1) {
        const speed = SPEED_VALUES[i]!;
        variants.push({
          tps: speed,
          tpsEstimated: i === 1,
          ttftMs: TIMING_VALUES[i]!,
          speedTrend: TREND_SAMPLES.slice(0, i + 3),
          tpsMean: speed,
          tpsP10: speed,
          tpsP95: speed,
        });
      }
      // Sweep full 1..8 sparkline lengths and sub-second rounding boundary (999.6ms -> 1s).
      for (let len = 1; len <= 8; len += 1) {
        variants.push({
          tps: 42.3,
          ttftMs: len === 1 ? 999.6 : 1000,
          speedTrend: TREND_SAMPLES.slice(0, len),
          tpsMean: 42.3,
          tpsP10: 31.2,
          tpsP95: 74.5,
        });
      }

      const row3s = variants.map((u) => renderFooter(u, width, locale)[2]!);
      expectConstantCols(row3s, ["tok/s", "TTFT"]);
      expect(new Set(row3s.map(sparkColOf)).size).toBe(1);

      // Speed reading is placed first on the left, sparkline second, then TTFT.
      const sample = row3s[0]!;
      expect(colOf(sample, "tok/s")).toBeLessThan(sparkColOf(sample));
      expect(sparkColOf(sample)).toBeLessThan(colOf(sample, "TTFT"));

      // Rows with >= 3 samples show μ (and p10/p95 at >= 96 cols) at fixed columns.
      const statsRows = row3s.filter((r) => r.includes("μ"));
      expect(statsRows.length).toBeGreaterThanOrEqual(8);
      expectConstantCols(statsRows, hasPctl ? ["μ", "p10", "p95"] : ["μ"]);
    },
  );

  it("avoids an initial sparkline hole and anchors TTFT, sparkline, and stats across turn lifecycle", () => {
    const onlyTtft = renderFooter({ ttftMs: 999 }, 120)[2]!;
    const onlyTps = renderFooter({ tps: 42.3, tpsEstimated: true }, 120)[2]!;
    const tpsAndTtft = renderFooter({ tps: 42.3, ttftMs: 1000 }, 120)[2]!;
    const withOneBar = renderFooter({ tps: 42.3, ttftMs: 1000, speedTrend: [42] }, 120)[2]!;
    const withFullStats = renderFooter(
      {
        tps: 1000,
        ttftMs: 10001,
        speedTrend: TREND_SAMPLES,
        tpsMean: 45.2,
        tpsP10: 28,
        tpsP95: 78,
      },
      120,
    )[2]!;
    const statsNoTtft = renderFooter(
      { tps: 42.3, speedTrend: TREND_SAMPLES, tpsMean: 45.2, tpsP10: 28, tpsP95: 78 },
      120,
    )[2]!;
    const sparkOnly = renderFooter({ speedTrend: [10, 40, 80] }, 120)[2]!;

    // No blank sparkline gap on the left when TPS has no trend yet.
    expect(onlyTps.startsWith("  ~42.3 tok/s")).toBe(true);

    // tok/s stays fixed as trend and stats appear.
    expectConstantCols([onlyTps, tpsAndTtft, withOneBar, withFullStats, statsNoTtft], ["tok/s"]);

    // TTFT stays anchored whether alone, with TPS only, or with a growing sparkline.
    expectConstantCols([onlyTtft, tpsAndTtft, withOneBar, withFullStats], ["TTFT"]);

    // Sparkline stays in its second slot even before TPS arrives, and stats stay anchored without TTFT.
    expect(sparkColOf(sparkOnly)).toBe(sparkColOf(withOneBar));
    expectConstantCols([withFullStats, statsNoTtft], ["μ", "p10", "p95"]);
  });

  it.each([
    { locale: "en" as const, width: 48, ctx: "ctx", hint: "F1 help", hasMean: false },
    { locale: "en" as const, width: 60, ctx: "ctx", hint: "F1 help", hasMean: true },
    { locale: "en" as const, width: 72, ctx: "ctx", hint: "F1 help", hasMean: true },
    { locale: "zh" as const, width: 48, ctx: "上下文", hint: "F1 帮助", hasMean: false },
    { locale: "zh" as const, width: 60, ctx: "上下文", hint: "F1 帮助", hasMean: true },
    { locale: "zh" as const, width: 72, ctx: "上下文", hint: "F1 帮助", hasMean: true },
  ])(
    "keeps compact bounded columns stable at $width cols ($locale) as metrics and sparkline grow",
    ({ locale, width, ctx, hint, hasMean }) => {
      const metricVariants: UsageSummary[] = [
        { cacheHitPercent: 5, costUsd: undefined, contextTokens: 9, contextWindow: 200_000 },
        { cacheHitPercent: 90.1, costUsd: 0.001, contextTokens: 8000, contextWindow: 200_000 },
        { cacheHitPercent: 100, costUsd: 0.1, contextTokens: 50_000, contextWindow: 200_000 },
        { cacheHitPercent: 100, costUsd: 10.44, contextTokens: 100002, contextWindow: 200_000 },
      ];
      const row2s = metricVariants.map((u) => renderFooter(u, width, locale)[1]!);
      expectConstantCols(row2s, ["CH", ctx]);
      expectConstantCols(row2s.slice(1), ["$"]);

      const onlyTtft = renderFooter({ ttftMs: 9 }, width, locale)[2]!;
      const speedRows = [0, 1, 3, 5, 8].map(
        (len, idx) =>
          renderFooter(
            {
              tps: SPEED_VALUES[idx % SPEED_VALUES.length]!,
              ttftMs: TIMING_VALUES[idx % TIMING_VALUES.length]!,
              speedTrend: TREND_SAMPLES.slice(0, len),
              tpsMean: 42.3,
              tpsP10: 25,
              tpsP95: 80,
            },
            width,
            locale,
          )[2]!,
      );
      expectConstantCols(speedRows, ["tok/s", "TTFT"]);
      expect(colOf(onlyTtft, "TTFT")).toBe(colOf(speedRows[0]!, "TTFT"));

      const withSpark = speedRows.slice(1);
      expect(new Set(withSpark.map(sparkColOf)).size).toBe(1);
      expect(colOf(withSpark[0]!, "tok/s")).toBeLessThan(sparkColOf(withSpark[0]!));

      // Anchor hint stays visible and percentiles stay omitted below 96 cols.
      for (const row of speedRows) {
        expect(row).toContain(hint);
        expect(row).not.toContain("p10");
      }
      if (hasMean) expectConstantCols(speedRows.slice(2), ["μ"]);
      else expect(speedRows.every((r) => !r.includes("μ"))).toBe(true);
    },
  );

  it("places speed before sparkline below 48 cols so growing sparkline never moves speed", () => {
    const rows = [0, 1, 3, 5].map(
      (len) => renderFooter({ tps: 42.3, speedTrend: TREND_SAMPLES.slice(0, len) }, 36)[2]!,
    );
    expectConstantCols(rows, ["tok/s"]);
    expect(colOf(rows[1]!, "tok/s")).toBeLessThan(sparkColOf(rows[1]!));
  });
});
