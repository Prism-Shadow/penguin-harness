/**
 * Stable fixed-anchor column alignment for the bottom global telemetry row across 48, 80, 120,
 * 160, and 220 cols (plus ultra-narrow < 48) in `en` and `zh`.
 *
 * - Given widths 48, 80, 120, 160, and 220 in en and zh, when usage transitions from empty
 *   (`ctx—  $—`) through true zero (`0`), small/large digit boundaries, stale `~` context,
 *   partial `+` cost, live `~tok/s` vs settled `last/上次 .../s`, sparkline lengths 0..8, and
 *   n3..n20 stats unlocking, then every cluster anchor stays at an exact constant visible column
 *   with zero horizontal jitter, zero overlap, and zero trailing whitespace.
 * - Given widths 160 and 220, when real speed sample counts progress 0 -> 1 -> 2 -> 3 -> 19 -> 20,
 *   then `μ` appears at 3 samples with `n<k>` while `p10`/`p95` remain hidden until 20 samples,
 *   and `TTFT`, `ctx`, and `$` never move by a single column across the entire progression.
 * - Given extreme synthetic values and ultra-narrow widths (< 48 down to 4 cols), then every
 *   rendered line stays strictly within `width` without wrap or overflow.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { FooterBar } from "../src/screen/footer.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type { FooterState, ScreenLocale, UsageSummary } from "../src/screen/types.js";

const SPARK_RE = /[▁▂▃▄▅▆▇█]/;
const TREND_20 = Array.from({ length: 20 }, (_, i) => 120 + i * 15);

function renderStatsRow(
  usage: UsageSummary | undefined,
  width: number,
  locale: ScreenLocale = "en",
): string {
  const theme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
  const copy = getScreenCopy(locale);
  const state: FooterState = {
    agent: "main",
    model: "claude-sonnet-4-6",
    workspace: "/repo/penguin-harness",
    branch: "feat/tui",
    approvalMode: "always-ask",
    ...(usage ? { usage } : {}),
  };
  const bar = new FooterBar(state, theme, copy, () => 24);
  const lines = bar.render(width);
  expect(lines).toHaveLength(3);
  for (const line of lines) {
    const plain = stripTerminalSequences(line);
    expect(visibleWidth(plain)).toBeLessThanOrEqual(width);
    expect(plain).not.toMatch(/ +$/);
  }
  return stripTerminalSequences(lines[2]!);
}

function rightEdgeOf(line: string, pattern: RegExp): number {
  const m = pattern.exec(line);
  expect(m, `expected ${pattern} in ${JSON.stringify(line)}`).not.toBeNull();
  return visibleWidth(line.slice(0, m!.index + m![0].length));
}

function leftEdgeOf(line: string, pattern: RegExp): number {
  const m = pattern.exec(line);
  expect(m, `expected ${pattern} in ${JSON.stringify(line)}`).not.toBeNull();
  return visibleWidth(line.slice(0, m!.index));
}

function expectConstant(values: readonly number[], label: string): void {
  expect(new Set(values).size, `${label} moved: ${values.join(",")}`).toBe(1);
}

describe("footer bottom-row fixed-anchor numeric alignment", () => {
  const activeVariants: readonly UsageSummary[] = [
    {
      inputTokens: 0,
      outputTokens: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cacheHitPercent: 0,
      costUsd: 0,
      contextTokens: 0,
      contextWindow: 1_000_000,
      ttftMs: 0,
    },
    {
      inputTokens: 850,
      outputTokens: 50,
      cacheRead: 250,
      cacheWrite: 600,
      cacheHitPercent: 29,
      costUsd: 0.0042,
      contextTokens: 850,
      contextWindow: 200_000,
      tps: 9.2,
      tpsEstimated: true,
      ttftMs: 9,
      speedTrend: TREND_20.slice(0, 1),
      tpsMean: 9.2,
    },
    {
      inputTokens: 19_500,
      outputTokens: 1_200,
      cacheRead: 16_400,
      cacheWrite: 3_100,
      cacheHitPercent: 84,
      costLabel: "$0.018+",
      contextTokens: 12_400,
      contextWindow: 200_000,
      contextStale: true,
      tps: 62.4,
      tpsEstimated: false,
      tpsLast: true,
      ttftMs: 999,
      speedTrend: TREND_20.slice(0, 5),
      tpsMean: 58,
    },
    {
      inputTokens: 785_000,
      outputTokens: 15_300,
      cacheRead: 737_000,
      cacheWrite: 48_300,
      cacheHitPercent: 100,
      costUsd: 12.34,
      contextTokens: 66_600,
      contextWindow: 1_000_000,
      tps: 261,
      tpsEstimated: true,
      ttftMs: 1200,
      speedTrend: TREND_20.slice(0, 12),
      tpsMean: 205,
      tpsP10: 140,
      tpsP95: 290,
    },
    {
      inputTokens: 1_500_000,
      outputTokens: 99_900,
      cacheRead: 1_200_000,
      cacheWrite: 300_000,
      cacheHitPercent: 80,
      costUsd: 0.018,
      contextTokens: 125_000,
      contextWindow: 200_000,
      tps: 1000,
      tpsEstimated: false,
      tpsLast: true,
      ttftMs: 10_001,
      speedTrend: TREND_20,
      tpsMean: 262,
      tpsP10: 149,
      tpsP95: 391,
    },
  ];

  it.each([
    { locale: "en" as const, width: 48 },
    { locale: "en" as const, width: 80 },
    { locale: "en" as const, width: 120 },
    { locale: "en" as const, width: 160 },
    { locale: "en" as const, width: 220 },
    { locale: "zh" as const, width: 48 },
    { locale: "zh" as const, width: 80 },
    { locale: "zh" as const, width: 120 },
    { locale: "zh" as const, width: 160 },
    { locale: "zh" as const, width: 220 },
  ])("keeps every cluster anchor motionless at $width cols ($locale)", ({ locale, width }) => {
    // Empty state anchors `ctx—` and `$—` cleanly at the right cluster slots with zero dash clutter.
    const emptyRow = renderStatsRow(undefined, width, locale);
    expect(emptyRow.trim()).toMatch(/^ctx— +\$—$/);
    expect(emptyRow).not.toContain("|");
    expect(visibleWidth(emptyRow)).toBe(width - 2);

    const rows = activeVariants.map((u) => renderStatsRow(u, width, locale));
    for (const row of rows) expect(row).not.toContain("|");
    // True-zero frame without speed omits `tok/s` instead of showing placeholder dashes.
    expect(rows[0]).not.toContain("tok/s");
    expect(rows[0]).not.toContain("—");

    // Right gutter (`$`) and `ctx` right edge stay locked across empty and every active frame.
    expectConstant(
      rows.map((r) => visibleWidth(r)),
      `lineEnd($)@${width}`,
    );
    expect(visibleWidth(rows[0]!)).toBe(width - 2);
    expectConstant(
      [rightEdgeOf(emptyRow, /ctx—/), ...rows.map((r) => rightEdgeOf(r, /ctx~?[^\s]+(?: \d+%)?/))],
      `ctx@${width}`,
    );

    const chPattern =
      width >= 120 ? (locale === "zh" ? /上次 CH \d+%/ : /last CH \d+%/) : /CH \d+%/;
    expectConstant(
      rows.map((r) => leftEdgeOf(r, chPattern)),
      `CH@${width}`,
    );

    // Speed slot right edge stays locked across live (`tok/s`), settled (`last/上次 .../s`), and narrow TTFT fallback.
    const speedOrFallbackRe =
      width < 80
        ? /(?:~?[0-9.]+ tok\/s|(?:last|上次) ~?[0-9.]+\/s|TTFT \d+(?:\.\d+)?(?:ms|s))/
        : /(?:~?[0-9.]+ tok\/s|(?:last|上次) ~?[0-9.]+\/s)/;
    const speedRows = width < 80 ? rows : rows.slice(1);
    expectConstant(
      speedRows.map((r) => rightEdgeOf(r, speedOrFallbackRe)),
      `speed@${width}`,
    );

    if (width >= 80) {
      expectConstant(
        rows.map((r) => leftEdgeOf(r, /↑[0-9.]+[kM]?/)),
        `↑@${width}`,
      );
      expectConstant(
        rows.map((r) => leftEdgeOf(r, /↓[0-9.]+[kM]?/)),
        `↓@${width}`,
      );
      expectConstant(
        rows.map((r) => leftEdgeOf(r, /TTFT /)),
        `TTFT@${width}`,
      );
      if (width < 120) {
        for (const row of rows) expect(row).not.toContain("·");
      }
    }
    if (width >= 120) {
      expectConstant(
        rows.map((r) => leftEdgeOf(r, /R[0-9.]+[kM]?/)),
        `R@${width}`,
      );
      expectConstant(
        rows.map((r) => leftEdgeOf(r, /W[0-9.]+[kM]?/)),
        `W@${width}`,
      );
      expectConstant(
        rows.map((r) => leftEdgeOf(r, / · /)),
        `dot@${width}`,
      );
      const sparkRows = rows.filter((r) => SPARK_RE.test(r));
      expect(sparkRows.length).toBeGreaterThanOrEqual(3);
      expectConstant(
        sparkRows.map((r) => leftEdgeOf(r, SPARK_RE)),
        `spark@${width}`,
      );
    }
  });

  it("keeps TTFT, ctx, and $ anchored at 160 and 220 cols as real speed samples grow 0 -> 1 -> 3 -> 19 -> 20", () => {
    for (const width of [160, 220] as const) {
      const counts = [0, 1, 2, 3, 8, 19, 20] as const;
      const rows = counts.map((n) =>
        renderStatsRow(
          {
            inputTokens: 10_000,
            outputTokens: 500,
            cacheRead: 8_000,
            cacheWrite: 2_000,
            cacheHitPercent: 80,
            costUsd: 0.05,
            contextTokens: 10_000,
            contextWindow: 1_000_000,
            tps: 180,
            tpsEstimated: false,
            ttftMs: 250,
            speedTrend: TREND_20.slice(0, n),
            tpsMean: 180,
            tpsP10: 140,
            tpsP95: 240,
          },
          width,
        ),
      );

      for (const row of rows) expect(row).not.toContain("|");
      expectConstant(
        rows.map((r) => leftEdgeOf(r, / · /)),
        `dot@${width}`,
      );
      expectConstant(
        rows.map((r) => leftEdgeOf(r, /last CH 80%/)),
        `CH@${width}`,
      );
      expectConstant(
        rows.map((r) => rightEdgeOf(r, /180 tok\/s/)),
        `tok/s@${width}`,
      );
      expectConstant(
        rows.map((r) => leftEdgeOf(r, /TTFT 250ms/)),
        `TTFT@${width}`,
      );
      expectConstant(
        rows.map((r) => rightEdgeOf(r, /ctx10k\/1M 1%/)),
        `ctx@${width}`,
      );
      expectConstant(
        rows.map((r) => rightEdgeOf(r, /\$0\.05/)),
        `$@${width}`,
      );
      expectConstant(
        rows.slice(3).map((r) => leftEdgeOf(r, /μ180/)),
        `μ@${width}`,
      );

      // n < 3 hides μ/p10/p95/n; 3..19 shows μ + n<k> without p10/p95; 20 unlocks p10/p95/n20.
      for (const row of rows.slice(0, 3)) {
        expect(row).not.toContain("μ");
        expect(row).not.toContain("p10");
        expect(row).not.toContain("p95");
      }
      for (const [idx, expectedN] of [
        [3, "n3"],
        [4, "n8"],
        [5, "n19"],
      ] as const) {
        expect(rows[idx]).toContain("μ180");
        expect(rows[idx]).toContain(expectedN);
        expect(rows[idx]).not.toContain("p10");
        expect(rows[idx]).not.toContain("p95");
      }
      expect(rows[6]).toContain("μ180");
      expect(rows[6]).toContain("p10 140");
      expect(rows[6]).toContain("p95 240");
      expect(rows[6]).toContain("n20");
    }
  });

  it("stays strictly within column width for ultra-narrow widths (< 48) and extreme synthetic values", () => {
    const extreme: UsageSummary = {
      inputTokens: 999_999_999_999,
      outputTokens: 999_999_999,
      cacheRead: 888_888_888_888,
      cacheWrite: 111_111_111_111,
      cacheHitPercent: 100,
      costLabel: "$123456.78+",
      contextLabel: "extremely-long-custom-context-label",
      tps: 999_999,
      tpsEstimated: true,
      ttftMs: 999_999,
      speedTrend: TREND_20,
      tpsMean: 999_999,
      tpsP10: 888_888,
      tpsP95: 999_999,
    };
    for (const width of [4, 8, 16, 24, 36, 47, 48, 80, 120, 160, 220] as const) {
      expect(visibleWidth(renderStatsRow(undefined, width))).toBeLessThanOrEqual(width);
      const row = renderStatsRow(extreme, width);
      expect(visibleWidth(row)).toBeLessThanOrEqual(width);
    }
  });
});
