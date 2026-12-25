/**
 * Stability tests for micro-width (<48 cols) footer telemetry rendering.
 *
 * Scenarios:
 * - Widths 35..47 with changing digits across tps, ttft, ctx, cost (and CH present) keep a stable
 *   metric set (speed left, ctx | cost right) and locked label/suffix/separator columns.
 * - TTFT is stably admitted whenever its fixed budget consistently fits (e.g., tps + ttft + ctx
 *   without cost at 37..47, or ttft + ctx + cost without tps at 35..47), without inventing zeros.
 * - Empty usage, genuine zero values, CJK settled speed / unpriced labels, ANSI color, and NO_COLOR
 *   preserve display-column stability and existing formatting contracts.
 * - Tiny widths (<35 cols) degrade gracefully without overflowing.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { formatUsageSummary } from "../src/screen/footer-format.js";
import { renderMetricsRow } from "../src/screen/footer-metrics.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type { ScreenLocale, UsageSummary } from "../src/screen/types.js";

const ANSI_SGR_RE = /\x1b\[[0-9;]*m/;

function renderRow(
  width: number,
  usage: UsageSummary | undefined,
  locale: ScreenLocale = "en",
  color = false,
): string {
  const theme = color
    ? createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" })
    : createScreenTheme(false);
  const formatted = formatUsageSummary(usage, getScreenCopy(locale), theme);
  return renderMetricsRow(width, formatted, theme, locale);
}

function displayCol(line: string, token: string): number {
  const plain = stripTerminalSequences(line);
  const idx = plain.indexOf(token);
  expect(
    idx,
    `expected ${JSON.stringify(token)} in ${JSON.stringify(plain)}`,
  ).toBeGreaterThanOrEqual(0);
  return visibleWidth(plain.slice(0, idx));
}

describe("TUI footer micro-width telemetry stability", () => {
  it("keeps metric selection and column positions locked across widths 35..47 as digits change", () => {
    const ticks: readonly UsageSummary[] = [
      { tps: 5, ttftMs: 8, cacheHitPercent: 95, contextPercent: 7, costUsd: 0.01 },
      {
        tps: 42.3,
        tpsEstimated: true,
        ttftMs: 85,
        cacheHitPercent: 95,
        contextPercent: 42,
        costUsd: 0.018,
      },
      {
        tps: 261,
        tpsEstimated: true,
        ttftMs: 339,
        cacheHitPercent: 100,
        contextPercent: 100,
        costLabel: "$12.34+",
      },
      {
        tps: 1200,
        tpsEstimated: true,
        ttftMs: 1200,
        cacheHitPercent: 100,
        contextPercent: 100,
        contextStale: true,
        costUsd: 0.00005,
      },
    ];

    for (let width = 35; width <= 47; width += 1) {
      const rows = ticks.map((usage) => renderRow(width, usage));
      const base = rows[0]!;
      const tpsCol = displayCol(base, "tok/s");
      const pctCol = displayCol(base, "%");
      const pipeCol = displayCol(base, " | ");
      const rightEdge = visibleWidth(base);

      for (const row of rows) {
        expect(visibleWidth(row)).toBeLessThanOrEqual(width);
        expect(row).not.toMatch(ANSI_SGR_RE);
        expect(row).toContain("tok/s");
        expect(row).toContain("ctx");
        expect(row).toContain("$");
        expect(row).not.toContain("TTFT");
        expect(row).not.toContain("CH");
        expect(displayCol(row, "tok/s")).toBe(tpsCol);
        expect(displayCol(row, "%")).toBe(pctCol);
        expect(displayCol(row, " | ")).toBe(pipeCol);
        expect(visibleWidth(row)).toBe(rightEdge);
      }
    }
  });

  it("admits TTFT stably when its fixed width budget consistently fits", () => {
    const tpsTtftCtxTicks: readonly UsageSummary[] = [
      { tps: 5, ttftMs: 8, contextPercent: 7 },
      { tps: 42.3, tpsEstimated: true, ttftMs: 85, contextPercent: 42 },
      { tps: 261, tpsEstimated: true, ttftMs: 339, contextPercent: 100 },
      { tps: 1200, tpsEstimated: true, ttftMs: 1200, contextPercent: 100, contextStale: true },
    ];

    // Without cost, tps | TTFT (24) + gap (1) + ctx (8) = 33 inner cols -> fits at 37..47.
    for (const width of [37, 42, 47] as const) {
      const rows = tpsTtftCtxTicks.map((usage) => renderRow(width, usage));
      const base = rows[0]!;
      const tpsCol = displayCol(base, "tok/s");
      const pipeCol = displayCol(base, " | ");
      const ttftCol = displayCol(base, "TTFT");
      const pctCol = displayCol(base, "%");

      for (const row of rows) {
        expect(visibleWidth(row)).toBeLessThanOrEqual(width);
        expect(row).not.toContain("$");
        expect(displayCol(row, "tok/s")).toBe(tpsCol);
        expect(displayCol(row, " | ")).toBe(pipeCol);
        expect(displayCol(row, "TTFT")).toBe(ttftCol);
        expect(displayCol(row, "%")).toBe(pctCol);
      }
    }

    // At 35..36 without cost, TTFT cannot fit the worst-case budget so it stays omitted consistently.
    for (const width of [35, 36] as const) {
      const rows = tpsTtftCtxTicks.map((usage) => renderRow(width, usage));
      const tpsCol = displayCol(rows[0]!, "tok/s");
      const pctCol = displayCol(rows[0]!, "%");
      for (const row of rows) {
        expect(visibleWidth(row)).toBeLessThanOrEqual(width);
        expect(row).not.toContain("TTFT");
        expect(displayCol(row, "tok/s")).toBe(tpsCol);
        expect(displayCol(row, "%")).toBe(pctCol);
      }
    }

    // Without tps, TTFT (10) + gap (1) + ctx | cost (19) = 30 inner cols -> fits across 35..47.
    const ttftOnlyTicks: readonly UsageSummary[] = [
      { ttftMs: 8, contextPercent: 7, costUsd: 0.01 },
      { ttftMs: 339, contextPercent: 42, costUsd: 0.018 },
      { ttftMs: 1200, contextPercent: 100, contextStale: true, costUsd: 0.00005 },
    ];
    for (const width of [35, 41, 47] as const) {
      const rows = ttftOnlyTicks.map((usage) => renderRow(width, usage));
      const base = rows[0]!;
      const ttftCol = displayCol(base, "TTFT");
      const pctCol = displayCol(base, "%");
      const pipeCol = displayCol(base, " | ");
      const rightEdge = visibleWidth(base);

      for (const row of rows) {
        expect(visibleWidth(row)).toBeLessThanOrEqual(width);
        expect(displayCol(row, "TTFT")).toBe(ttftCol);
        expect(displayCol(row, "%")).toBe(pctCol);
        expect(displayCol(row, " | ")).toBe(pipeCol);
        expect(visibleWidth(row)).toBe(rightEdge);
      }
    }
  });

  it("preserves empty unknown markers, genuine zeros, CJK column alignment, and color/no-color parity", () => {
    for (const width of [35, 40, 47] as const) {
      const empty = renderRow(width, undefined);
      const live = renderRow(width, { tps: 42, contextPercent: 42, costUsd: 0.018 });
      expect(visibleWidth(empty)).toBeLessThanOrEqual(width);
      expect(empty).toContain("ctx—");
      expect(empty).toContain("$—");
      expect(empty).not.toContain("0");
      expect(empty).not.toContain("tok/s");
      expect(displayCol(empty, " | ")).toBe(displayCol(live, " | "));
    }

    const zeros = renderRow(40, { ttftMs: 0, contextPercent: 0, costUsd: 0 });
    expect(zeros).toContain("TTFT 0ms");
    expect(zeros).toContain("ctx0%");
    expect(zeros).toContain("$0.00");
    expect(zeros).not.toContain("tok/s");
    expect(zeros).not.toContain("—");

    const zhTicks: readonly UsageSummary[] = [
      { tps: 5, tpsLast: true, contextPercent: 7, costLabel: "未定价" },
      { tps: 42.3, tpsEstimated: true, tpsLast: true, contextPercent: 42, costLabel: "未定价" },
      { tps: 261, tpsEstimated: true, tpsLast: true, contextPercent: 100, costLabel: "未定价" },
    ];
    for (const width of [35, 40, 47] as const) {
      const rows = zhTicks.map((usage) => renderRow(width, usage, "zh"));
      const base = rows[0]!;
      const speedCol = displayCol(base, "/s");
      const pctCol = displayCol(base, "%");
      const pipeCol = displayCol(base, " | ");
      const costCol = displayCol(base, "未定价");

      for (const row of rows) {
        expect(visibleWidth(row)).toBeLessThanOrEqual(width);
        expect(displayCol(row, "/s")).toBe(speedCol);
        expect(displayCol(row, "%")).toBe(pctCol);
        expect(displayCol(row, " | ")).toBe(pipeCol);
        expect(displayCol(row, "未定价")).toBe(costCol);
      }
    }

    const sample: UsageSummary = {
      tps: 42.3,
      tpsEstimated: true,
      contextPercent: 42,
      costUsd: 0.018,
    };
    const plain = renderRow(40, sample, "en", false);
    const colored = renderRow(40, sample, "en", true);
    expect(plain).not.toMatch(ANSI_SGR_RE);
    expect(colored).toMatch(ANSI_SGR_RE);
    expect(stripTerminalSequences(colored)).toBe(plain);
    expect(visibleWidth(colored)).toBeLessThanOrEqual(40);
  });

  it("degrades gracefully at tiny widths below 35 without overflowing", () => {
    const full: UsageSummary = {
      tps: 42.3,
      tpsEstimated: true,
      ttftMs: 339,
      cacheHitPercent: 95,
      contextPercent: 42,
      costLabel: "$0.018+",
    };

    for (const width of [1, 4, 8, 12, 16, 20, 28, 34] as const) {
      const row = renderRow(width, full);
      const empty = renderRow(width, undefined);
      expect(row.length).toBeGreaterThan(0);
      expect(empty.length).toBeGreaterThan(0);
      expect(visibleWidth(row)).toBeLessThanOrEqual(width);
      expect(visibleWidth(empty)).toBeLessThanOrEqual(width);
    }

    const clippedCost = renderRow(5, full);
    expect(visibleWidth(clippedCost)).toBeLessThanOrEqual(5);
    expect(clippedCost.endsWith("+")).toBe(true);

    const at34 = renderRow(34, full);
    expect(visibleWidth(at34)).toBeLessThanOrEqual(34);
    expect(at34).toContain("~42.3 tok/s");
    expect(at34).toContain("ctx42%");
    expect(at34).toContain("$0.018+");
  });
});
