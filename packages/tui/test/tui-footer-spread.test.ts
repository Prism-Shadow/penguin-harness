/**
 * UX & layout contract tests for the 3-cluster fixed-anchor bottom telemetry row
 * (`packages/tui/src/screen/footer-metrics.ts`):
 *
 * - Given widths 48, 80, 100, 120, 160, and 220 cols, when active telemetry renders, Left
 *   (tokens/cache), Center (speed/spark/TTFT/optional stats), and Right (ctx + cost) spread
 *   across the full usable width with cost flush to the right gutter, subdued ASCII ` | `
 *   separators between distinct metrics, zero orphan pipes, and zero horizontal jitter.
 * - Given `n = 0..20` speed samples at 160 and 220 cols, when `TTFT` sits directly beside the
 *   sparkline before optional `μ | p10 | p95 n20`, then `tok/s`, `spark`, `TTFT`, `μ`, `ctx`,
 *   and `$` stay locked with no orphan `|` for `n < 20`.
 * - Given `>= 120` vs `< 120` cols in `en` and `zh`, cache hit renders `last CH` / `上次 CH`
 *   at `>= 120` and compact `CH` below `120` while preserving `theme.footer.cacheHit` coloring.
 * - Given `FooterBar` at full, short, and compact heights (48x13), locale wiring renders `上次 CH`
 *   in `zh`, retains `Esc interrupt` / `Esc 中断` on compact busy rows, and preserves ` | `
 *   separators between compact metrics where feasible.
 * - Given empty usage (`undefined`), narrow widths (48..80), and micro widths (`< 48` down to 1),
 *   the row avoids a sea of dashes, retains ` | ` where feasible, aligns empty `ctx—` with active
 *   `ctx`, and preserves `+` partial and `~` estimated markers without overflow.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { FooterBar } from "../src/screen/footer.js";
import { formatUsageSummary } from "../src/screen/footer-format.js";
import {
  METRICS_FULL_MIN_COLS,
  METRICS_NARROW_MIN_COLS,
  METRICS_SPARK_MIN_COLS,
  METRICS_STANDARD_MIN_COLS,
  METRICS_WIDE_MIN_COLS,
  renderMetricsRow,
} from "../src/screen/footer-metrics.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type { FooterState, ScreenLocale, UsageSummary } from "../src/screen/types.js";

const SPARK_RE = /[▁▂▃▄▅▆▇█]/;
const TREND_20 = Array.from({ length: 20 }, (_, i) => 120 + i * 15);
const DARK_THEME = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });

function renderPlain(
  usage: UsageSummary | undefined,
  width: number,
  locale?: ScreenLocale,
): string {
  const copy = getScreenCopy(locale ?? "en");
  const formatted = formatUsageSummary(usage, copy, DARK_THEME);
  const raw = locale
    ? renderMetricsRow(width, formatted, DARK_THEME, locale)
    : renderMetricsRow(width, formatted, DARK_THEME);
  const plain = stripTerminalSequences(raw);
  expect(visibleWidth(plain)).toBeLessThanOrEqual(width);
  expect(plain).not.toMatch(/ +$/);
  return plain;
}

function leftCol(line: string, pattern: RegExp): number {
  const match = pattern.exec(line);
  expect(match, `expected ${pattern} in ${JSON.stringify(line)}`).not.toBeNull();
  return visibleWidth(line.slice(0, match!.index));
}

function rightCol(line: string, pattern: RegExp): number {
  const match = pattern.exec(line);
  expect(match, `expected ${pattern} in ${JSON.stringify(line)}`).not.toBeNull();
  return visibleWidth(line.slice(0, match!.index + match![0].length));
}

function expectConstant(cols: readonly number[], label: string): void {
  expect(new Set(cols).size, `${label} shifted: ${cols.join(",")}`).toBe(1);
}

describe("footer metrics 3-cluster fixed-anchor spread", () => {
  const mockUsageN8: UsageSummary = {
    inputTokens: 785_000,
    outputTokens: 15_400,
    cacheRead: 737_000,
    cacheWrite: 48_300,
    cacheHitPercent: 100,
    costUsd: 0.019,
    contextTokens: 66_600,
    contextWindow: 1_000_000,
    tps: 292,
    tpsEstimated: true,
    ttftMs: 339,
    speedTrend: [290, 210, 180, 220, 260, 310, 350, 330],
    tpsMean: 331,
  };

  it("spreads 3 clusters across full usable width at 48/80/100/120/160/220 with cost flush right and subdued pipe separators", () => {
    expect(METRICS_NARROW_MIN_COLS).toBe(48);
    expect(METRICS_STANDARD_MIN_COLS).toBe(80);
    expect(METRICS_SPARK_MIN_COLS).toBe(100);
    expect(METRICS_WIDE_MIN_COLS).toBe(120);
    expect(METRICS_FULL_MIN_COLS).toBe(160);

    for (const width of [48, 80, 100, 120, 160, 220] as const) {
      const formatted = formatUsageSummary(mockUsageN8, getScreenCopy("en"), DARK_THEME);
      const colored = renderMetricsRow(width, formatted, DARK_THEME, "en");
      expect(colored).toContain(DARK_THEME.footer.separator(" | "));
      const line = stripTerminalSequences(colored);
      // Symmetric 2-col gutters: starts at col 2 and ends flush at col width - 2.
      expect(line.startsWith("  ")).toBe(true);
      expect(line[2]).not.toBe(" ");
      expect(visibleWidth(line)).toBe(width - 2);
      expect(line.endsWith("$0.019")).toBe(true);
      expect(line).toContain(" | ");
      expect(line).not.toContain(" · ");

      // Center speed cluster sits clearly separated between left and right clusters.
      const leftEnd = rightCol(line, /CH \d+%/);
      const tpsStart = leftCol(line, /~292 tok\/s/);
      const ctxStart = leftCol(line, /ctx/);
      const costStart = leftCol(line, /\$0\.019/);
      expect(leftEnd).toBeLessThan(tpsStart);
      expect(tpsStart).toBeLessThan(ctxStart);
      expect(ctxStart).toBeLessThan(costStart);

      if (width >= 100) {
        expect(line).toMatch(/~292 tok\/s [▁▂▃▄▅▆▇█]{8} \| TTFT 339ms/);
      }
      if (width >= 160) {
        // Center cluster is genuinely centered across the wide viewport, not clustered on the left.
        expect(tpsStart).toBeGreaterThan(leftEnd + 10);
        expect(ctxStart - rightCol(line, /n8/)).toBeGreaterThan(10);
      }
    }
  });

  it("places TTFT directly beside spark before optional stats with no hole for n < 20 and zero jitter across n = 0..20", () => {
    for (const width of [160, 220] as const) {
      const counts = [0, 1, 2, 3, 8, 19, 20] as const;
      const rows = counts.map((n) =>
        renderPlain(
          {
            ...mockUsageN8,
            speedTrend: TREND_20.slice(0, n),
            tpsMean: 331,
            tpsP10: 210,
            tpsP95: 410,
          },
          width,
          "en",
        ),
      );

      // For n8, spark is followed by ` | ` and TTFT, then ` | ` and μ/n (no orphan pipes).
      const rowN8 = rows[4]!;
      expect(rowN8).toMatch(/~292 tok\/s [▁▂▃▄▅▆▇█]{8} \| TTFT 339ms \| μ331 n8/);
      expect(rowN8).not.toContain("p10");
      expect(rowN8).not.toContain("p95");

      // At n20, p10 and p95 unlock after μ separated by subdued ` | `.
      const rowN20 = rows[6]!;
      expect(rowN20).toMatch(
        /~292 tok\/s [▁▂▃▄▅▆▇█]{8} \| TTFT 339ms \| μ331 +\| p10 210 +\| p95 410 +n20/,
      );

      // Every anchor remains motionless across the entire 0 -> 20 progression.
      expectConstant(
        rows.map((r) => rightCol(r, /tok\/s/)),
        `tok/s@${width}`,
      );
      expectConstant(
        rows.slice(1).map((r) => leftCol(r, SPARK_RE)),
        `spark@${width}`,
      );
      expectConstant(
        rows.map((r) => leftCol(r, /TTFT/)),
        `TTFT@${width}`,
      );
      expectConstant(
        rows.slice(3).map((r) => leftCol(r, /μ\d+/)),
        `μ@${width}`,
      );
      expectConstant(
        rows.map((r) => rightCol(r, /ctx[^\s]+ \d+%/)),
        `ctx@${width}`,
      );
      expectConstant(
        rows.map((r) => visibleWidth(r)),
        `cost-gutter@${width}`,
      );
    }
  });

  it("keeps fixed anchors motionless across value digit changes, absent->known cost, and stale/partial markers", () => {
    const variants: readonly UsageSummary[] = [
      {
        inputTokens: 9,
        outputTokens: 9,
        cacheRead: 9,
        cacheWrite: 9,
        cacheHitPercent: 5,
        costUsd: undefined,
        contextTokens: 9,
        contextWindow: 200_000,
        tps: 9.2,
        ttftMs: 9,
        speedTrend: TREND_20.slice(0, 1),
      },
      {
        inputTokens: 19_500,
        outputTokens: 1_200,
        cacheRead: 16_400,
        cacheWrite: 3_100,
        cacheHitPercent: 84,
        costLabel: "~$0.03+",
        contextTokens: 12_400,
        contextWindow: 200_000,
        contextStale: true,
        tps: 62.4,
        tpsEstimated: true,
        ttftMs: 999,
        speedTrend: TREND_20.slice(0, 5),
        tpsMean: 58,
      },
      {
        inputTokens: 785_000,
        outputTokens: 15_400,
        cacheRead: 737_000,
        cacheWrite: 48_300,
        cacheHitPercent: 100,
        costUsd: 12.34,
        contextTokens: 66_600,
        contextWindow: 1_000_000,
        tps: 1000,
        ttftMs: 10_001,
        speedTrend: TREND_20,
        tpsMean: 331,
        tpsP10: 210,
        tpsP95: 410,
      },
    ];

    for (const width of [48, 80, 120, 160, 220] as const) {
      const rows = variants.map((u) => renderPlain(u, width, "en"));

      expectConstant(
        rows.map((r) => visibleWidth(r)),
        `cost-gutter@${width}`,
      );
      expectConstant(
        rows.map((r) => rightCol(r, /ctx~?[^\s]+(?: \d+%)?/)),
        `ctx@${width}`,
      );
      expectConstant(
        rows.map((r) => rightCol(r, /tok\/s/)),
        `tok/s@${width}`,
      );
      expectConstant(
        rows.map((r) => leftCol(r, /(?:last )?CH /)),
        `CH@${width}`,
      );

      if (width >= 80) {
        expectConstant(
          rows.map((r) => leftCol(r, /↑/)),
          `↑@${width}`,
        );
        expectConstant(
          rows.map((r) => leftCol(r, /↓/)),
          `↓@${width}`,
        );
        expectConstant(
          rows.map((r) => leftCol(r, /TTFT/)),
          `TTFT@${width}`,
        );
      }
      if (width >= 120) {
        expectConstant(
          rows.map((r) => leftCol(r, /R/)),
          `R@${width}`,
        );
        expectConstant(
          rows.map((r) => leftCol(r, /W/)),
          `W@${width}`,
        );
        expectConstant(
          rows.map((r) => leftCol(r, SPARK_RE)),
          `spark@${width}`,
        );
      }
    }
  });

  it("renders explicit last CH / 上次 CH at >= 120 cols and compact CH below 120 while preserving CH color", () => {
    for (const width of [120, 160, 220] as const) {
      const en = renderPlain(mockUsageN8, width, "en");
      const zh = renderPlain(mockUsageN8, width, "zh");
      expect(en).toContain("last CH 100%");
      expect(zh).toContain("上次 CH 100%");

      // Omitting optional locale always defaults to en (no CJK sniffing).
      const defaultEn = renderPlain({ ...mockUsageN8, costLabel: "未定价" }, width);
      expect(defaultEn).toContain("last CH 100%");
      expect(defaultEn).not.toContain("上次 CH");

      // Colored output preserves theme.footer.cacheHit("CH 100%") ANSI span.
      const formatted = formatUsageSummary(mockUsageN8, getScreenCopy("en"), DARK_THEME);
      const colored = renderMetricsRow(width, formatted, DARK_THEME, "en");
      expect(colored).toContain(DARK_THEME.footer.cacheHit("CH 100%"));
    }

    for (const width of [48, 80, 119] as const) {
      const en = renderPlain(mockUsageN8, width, "en");
      const zh = renderPlain(mockUsageN8, width, "zh");
      expect(en).toContain("CH 100%");
      expect(en).not.toContain("last CH");
      expect(zh).toContain("CH 100%");
      expect(zh).not.toContain("上次 CH");
    }
  });

  it("passes copy.locale from FooterBar so zh paid usage renders 上次 CH (not last CH) across full and short tiers", () => {
    const paidState: FooterState = {
      agent: "main",
      model: "gemini-2.5-pro (google)",
      thinkingLevel: "high",
      workspace: "/workspace/penguin-tui-demo",
      branch: "feat/tui",
      approvalMode: "always-ask",
      usage: mockUsageN8,
    };

    for (const rows of [24, 18] as const) {
      const zhBar = new FooterBar(paidState, DARK_THEME, getScreenCopy("zh"), () => rows);
      const enBar = new FooterBar(paidState, DARK_THEME, getScreenCopy("en"), () => rows);
      for (const width of [120, 160, 220] as const) {
        const zhStats = stripTerminalSequences(zhBar.render(width).at(-1)!);
        const enStats = stripTerminalSequences(enBar.render(width).at(-1)!);
        expect(visibleWidth(zhStats)).toBe(width - 2);
        expect(zhStats).toContain("上次 CH 100%");
        expect(zhStats).not.toContain("last CH");
        expect(zhStats.endsWith("$0.019")).toBe(true);
        expect(enStats).toContain("last CH 100%");
        expect(enStats).not.toContain("上次 CH");
      }
    }

    // No-active-model setup state with metrics still passes locale into Row 3.
    const noModelState: FooterState = {
      agent: "main",
      workspace: "/workspace/penguin-tui-demo",
      usage: mockUsageN8,
    };
    const noModelZh = new FooterBar(noModelState, DARK_THEME, getScreenCopy("zh"), () => 24);
    const noModelRow = stripTerminalSequences(noModelZh.render(160).at(-1)!);
    expect(noModelRow).toContain("上次 CH 100%");
    expect(noModelRow).not.toContain("last CH");
  });

  it("retains Esc interrupt hint on compact 48x13 footer alongside merged model, permission, and remote", () => {
    const busyState: FooterState = {
      agent: "main",
      model: "claude-opus-4 (anthropic)",
      approvalMode: "allow-all",
      remote: true,
      usage: {
        contextTokens: 19_000,
        contextWindow: 1_000_000,
        costUsd: 0.14,
      },
    };

    const enBar = new FooterBar(busyState, DARK_THEME, getScreenCopy("en"), () => 13);
    enBar.update(busyState, "busy", getScreenCopy("en"), { interruptible: true });
    const enLines = enBar.render(48);
    expect(enLines).toHaveLength(1);
    const enPlain = stripTerminalSequences(enLines[0]!);
    expect(visibleWidth(enPlain)).toBeLessThanOrEqual(48);
    expect(enPlain).toContain("Esc interrupt");
    expect(enPlain).toContain("Allow all!");
    expect(enPlain).toContain("remote");
    expect(enPlain).toContain("claude");

    const zhBar = new FooterBar(busyState, DARK_THEME, getScreenCopy("zh"), () => 13);
    zhBar.update(busyState, "busy", getScreenCopy("zh"), { interruptible: true });
    const zhLines = zhBar.render(48);
    expect(zhLines).toHaveLength(1);
    const zhPlain = stripTerminalSequences(zhLines[0]!);
    expect(visibleWidth(zhPlain)).toBeLessThanOrEqual(48);
    expect(zhPlain).toContain("Esc 中断");
    expect(zhPlain).toContain("全放行!");
    expect(zhPlain).toContain("远程");
    expect(zhPlain).toContain("claude-opus-4");
    // Compact single-line footer on wide screens retains subdued ` | ` between distinct metrics.
    const compactWideBar = new FooterBar(
      { ...busyState, usage: { ...busyState.usage, tps: 62.4 } },
      DARK_THEME,
      getScreenCopy("en"),
      () => 13,
    );
    const compactWidePlain = stripTerminalSequences(compactWideBar.render(120)[0]!);
    expect(compactWidePlain).toContain("$0.14 | ctx19k/1M 2% | 62.4 tok/s");
  });

  it("avoids a sea of dashes when no metrics or timing data exist at all and aligns empty ctx right edge with active ctx", () => {
    for (const width of [16, 32, 34, 35, 47, 48, 80, 100, 120, 160, 220] as const) {
      const line = renderPlain(undefined, width, "en");
      expect(line.trim().length).toBeGreaterThan(0);
      expect(line.trim()).toMatch(/^ctx— \| +\$—$/);
      const dashCount = (line.match(/—/g) ?? []).length;
      expect(dashCount).toBeLessThanOrEqual(2);
      expect(line).not.toContain("↑—");
      expect(line).not.toContain("↓—");
      expect(line).not.toContain("R—");
      expect(line).not.toContain("W—");
      expect(line).not.toContain("CH —");
      expect(line).not.toContain("tok/s");
      expect(line).not.toContain("TTFT");
      expect(visibleWidth(line)).toBe(width - 2);
      expect(line.endsWith("$—")).toBe(true);

      if (width >= 35) {
        const active = renderPlain(mockUsageN8, width, "en");
        expect(rightCol(line, /ctx—/)).toBe(rightCol(active, /ctx~?[^\s]+(?: \d+%)?/));
      } else {
        expect(line.trim()).toBe("ctx— | $—");
      }
    }
  });

  it("never overflows, drops cost/TTFT, or hides '+' partial and '~' estimated markers on narrow widths", () => {
    const denseMarkers: UsageSummary = {
      inputTokens: 99_900,
      outputTokens: 99_900,
      cacheRead: 88_800,
      cacheWrite: 11_100,
      cacheHitPercent: 100,
      costLabel: "~$123.45+",
      contextTokens: 99_900,
      contextWindow: 200_000,
      contextStale: true,
      tps: 123.4,
      tpsEstimated: true,
      ttftMs: 999,
      speedTrend: TREND_20.slice(0, 8),
      tpsMean: 120,
    };

    // Standard narrow (80) and mid-narrow (58..79) keep cost, TTFT, ~, and + intact with zero overflow.
    for (const width of [58, 64, 72, 80, 89, 90] as const) {
      const line = renderPlain(denseMarkers, width, "en");
      expect(visibleWidth(line)).toBe(width - 2);
      expect(line).toContain("~$123.45+");
      expect(line).toContain("TTFT 999ms");
      expect(line).toContain("~123 tok/s");
      expect(line).toContain("ctx~");
    }

    // 48-col narrow preserves cost, ~, and + without clipping context/cost markers.
    const at48 = renderPlain({ ...denseMarkers, contextLabel: "100%+" }, 48, "en");
    expect(visibleWidth(at48)).toBe(46);
    expect(at48).toContain("~$123.45+");
    expect(at48).toContain("ctx~100%+");
    expect(at48).toContain("~123 tok/s");

    // When only TTFT has arrived at 48 cols (no TPS yet), TTFT stays visible instead of vanishing.
    const onlyTtft48 = renderPlain(
      { ttftMs: 339, contextPercent: 7, costLabel: "~$0.03+" },
      48,
      "en",
    );
    expect(onlyTtft48).toContain("TTFT 339ms");
    expect(onlyTtft48).toContain("~$0.03+");
    expect(onlyTtft48).toContain("ctx7%");
  });

  it("fits cleanly on micro widths (< 48 down to 1 col) while prioritizing cost and preserving '~' and '+'", () => {
    const partialUsage: UsageSummary = {
      ...mockUsageN8,
      costLabel: "~$0.03+",
      contextStale: true,
    };
    for (const width of [47, 40, 35, 34, 32, 24, 18, 16, 12, 8, 6, 4, 2, 1] as const) {
      const line = renderPlain(partialUsage, width, "en");
      expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      if (width >= 12) {
        expect(line).toContain("~$0.03+");
        expect(line.endsWith("~$0.03+")).toBe(true);
      }
      if (width >= 35) {
        expect(line).toContain("ctx~7% |  ~$0.03+");
      } else if (width >= 24) {
        expect(line).toContain("ctx~7% | ~$0.03+");
      }
      if (width >= 18) {
        expect(line).toContain("ctx~7%");
      }
      if (width >= 4) {
        expect(line).toContain("~");
      }
    }

    // Even when forced to truncate a cost-only micro row, both '~' and '+' stay visible.
    const clippedCost = renderPlain({ costLabel: "~$0.03+" }, 6, "en");
    expect(visibleWidth(clippedCost)).toBeLessThanOrEqual(6);
    expect(clippedCost).toContain("~");
    expect(clippedCost).toContain("+");
  });
});
