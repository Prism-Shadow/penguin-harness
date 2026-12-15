/**
 * Regression tests for the 8-column footer cost slot (`formatSessionCost` -> `FooterBar` at 80×24):
 * - Server-reported tiny costs (`$0.0001234`, `$0.00001234+`) compact to `<$0.001` / `<$0.001+`
 *   in the footer when >8 chars without mutating `formatSessionCost` source fields.
 * - Real `$0` (`$0.00` / `$0.00+`), `unpriced` / `未定价`, and `+` partial markers stay intact.
 * - Large sums (>8 chars) compact conservatively within 8 columns for both `costLabel` and `costUsd`.
 * - Transitioning across tiny, normal (`$0.02`), zero, unpriced, and large costs at 80×24 keeps
 *   `↑`, `↓`, `CH`, `tok/s`, `TTFT`, `ctx`, and right-anchored cost columns motionless with no lost metrics.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import {
  formatSessionCost,
  mergeFooterUsageCost,
  type SessionCostRow,
} from "../src/footer-data.js";
import { getScreenCopy } from "../src/screen/copy.js";
import { FooterBar } from "../src/screen/footer.js";
import { formatUsageSummary } from "../src/screen/footer-format.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type { FooterState, ScreenLocale, UsageSummary } from "../src/screen/types.js";

const BASE_USAGE: UsageSummary = {
  inputTokens: 19_000,
  outputTokens: 1_200,
  cacheRead: 16_000,
  cacheWrite: 3_000,
  cacheHitPercent: 83.1,
  contextTokens: 19_000,
  contextWindow: 1_000_000,
  tps: 62.4,
  ttftMs: 420,
};

function colOf(line: string, marker: string): number {
  const idx = line.indexOf(marker);
  expect(
    idx,
    `expected ${JSON.stringify(marker)} in ${JSON.stringify(line)}`,
  ).toBeGreaterThanOrEqual(0);
  return visibleWidth(line.slice(0, idx));
}

function renderRow3(usage: UsageSummary, locale: ScreenLocale = "en"): string {
  const copy = getScreenCopy(locale);
  const theme = createScreenTheme(false);
  const state: FooterState = {
    agent: "default",
    model: "claude-sonnet-4-6",
    workspace: "/repo/app",
    approvalMode: "read-only",
    usage,
  };
  const bar = new FooterBar(state, theme, copy, () => 24);
  const lines = bar.render(80);
  expect(lines).toHaveLength(3);
  const row3 = stripTerminalSequences(lines[2]!);
  expect(visibleWidth(row3)).toBeLessThanOrEqual(80);
  expect(row3).not.toMatch(/ +$/);
  return row3;
}

describe("footer 8-col cost slot compaction and column stability", () => {
  it("compacts tiny and large formatSessionCost labels in FooterBar at 80x24 without CH/TTFT/ctx/USD jitter", () => {
    // Source fields from formatSessionCost stay unmodified.
    expect(formatSessionCost({ cost: 0.0001234, hasUncosted: false }, "en")).toEqual({
      costUsd: 0.0001234,
      costLabel: "$0.0001234",
    });
    expect(formatSessionCost({ cost: 0.00001234, hasUncosted: true }, "en")).toEqual({
      costUsd: 0.00001234,
      costLabel: "$0.00001234+",
    });
    expect(formatSessionCost({ cost: 0, hasUncosted: false }, "en")).toEqual({ costUsd: 0 });
    expect(formatSessionCost({ cost: null, hasUncosted: true }, "en")).toEqual({
      costLabel: "unpriced",
    });
    expect(formatSessionCost({ cost: null, hasUncosted: true }, "zh")).toEqual({
      costLabel: "未定价",
    });

    const cases: readonly {
      readonly row: SessionCostRow;
      readonly locale?: ScreenLocale;
      readonly expectedCost: string;
    }[] = [
      { row: { cost: 0.02, hasUncosted: false }, expectedCost: "$0.02" },
      { row: { cost: 0.0001234, hasUncosted: false }, expectedCost: "<$0.001" },
      { row: { cost: 0.00001234, hasUncosted: true }, expectedCost: "<$0.001+" },
      { row: { cost: 0.00012, hasUncosted: false }, expectedCost: "$0.00012" },
      { row: { cost: 0.00012, hasUncosted: true }, expectedCost: "<$0.001+" },
      { row: { cost: 0, hasUncosted: false }, expectedCost: "$0.00" },
      { row: { cost: 0, hasUncosted: true }, expectedCost: "$0.00+" },
      { row: { cost: null, hasUncosted: true }, locale: "en", expectedCost: "unpriced" },
      { row: { cost: null, hasUncosted: true }, locale: "zh", expectedCost: "未定价" },
      { row: { cost: 1234.56, hasUncosted: true }, expectedCost: "$1235+" },
      { row: { cost: 12345.67, hasUncosted: false }, expectedCost: "$12346" },
      { row: { cost: 123456.78, hasUncosted: true }, expectedCost: "$123457+" },
      { row: { cost: 1_234_567.89, hasUncosted: true }, expectedCost: "$1.23M+" },
    ];

    const rows: string[] = [];
    const copyEn = getScreenCopy("en");
    const theme = createScreenTheme(false);
    const bar = new FooterBar(
      {
        agent: "default",
        model: "claude-sonnet-4-6",
        workspace: "/repo/app",
        approvalMode: "read-only",
        usage: BASE_USAGE,
      },
      theme,
      copyEn,
      () => 24,
    );

    for (const c of cases) {
      const locale = c.locale ?? "en";
      const copy = getScreenCopy(locale);
      const costDisplay = formatSessionCost(c.row, locale);
      const usage = mergeFooterUsageCost(BASE_USAGE, costDisplay)!;

      const formatted = formatUsageSummary(usage, copy, theme);
      expect(formatted.cost?.plain).toBe(c.expectedCost);
      expect(visibleWidth(formatted.cost!.plain)).toBeLessThanOrEqual(8);

      bar.update(
        {
          agent: "default",
          model: "claude-sonnet-4-6",
          workspace: "/repo/app",
          approvalMode: "read-only",
          usage,
        },
        "idle",
        copy,
      );
      const row3 = stripTerminalSequences(bar.render(80)[2]!);
      expect(visibleWidth(row3)).toBe(78);
      expect(row3).toContain("↑19k");
      expect(row3).toContain("↓1.2k");
      expect(row3).toContain("CH 83%");
      expect(row3).toContain("62.4 tok/s");
      expect(row3).toContain("TTFT 420ms");
      expect(row3).toContain("ctx19k/1M 2%");
      expect(row3.endsWith(c.expectedCost)).toBe(true);
      rows.push(row3);
    }

    for (const marker of ["↑", "↓", "CH", "tok/s", "TTFT", "ctx"]) {
      const cols = rows.map((line) => colOf(line, marker));
      expect(new Set(cols).size, `marker ${marker} shifted: ${cols.join(",")}`).toBe(1);
    }
  });

  it("keeps costUsd fallback within 8 columns across zero, sub-cent, normal, and huge sums", () => {
    const copy = getScreenCopy("en");
    const theme = createScreenTheme(false);
    const fallbackCases: readonly [number, string][] = [
      [0, "$0.00"],
      [0.00001234, "<$0.0001"],
      [0.0001234, "$0.0001"],
      [0.02, "$0.02"],
      [9999.99, "$9999.99"],
      [12345.67, "$12346"],
      [12_345_678.9, "$12.35M"],
      [1e18, ">$999T"],
    ];

    const rows: string[] = [];
    for (const [costUsd, expected] of fallbackCases) {
      const usage: UsageSummary = { ...BASE_USAGE, costUsd };
      const formatted = formatUsageSummary(usage, copy, theme);
      expect(formatted.cost?.plain).toBe(expected);
      expect(visibleWidth(formatted.cost!.plain)).toBeLessThanOrEqual(8);

      const row3 = renderRow3(usage);
      expect(visibleWidth(row3)).toBe(78);
      expect(row3.endsWith(expected)).toBe(true);
      rows.push(row3);
    }

    for (const marker of ["↑", "↓", "CH", "tok/s", "TTFT", "ctx"]) {
      const cols = rows.map((line) => colOf(line, marker));
      expect(new Set(cols).size, `fallback marker ${marker} shifted: ${cols.join(",")}`).toBe(1);
    }
  });
});
