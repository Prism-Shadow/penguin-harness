/**
 * Regression test for stable Row 2 footer shortcuts across live streaming metric arrivals on Row 3.
 *
 * - Given an active model at full height across 48, 80, 120, 160, and 220 cols in en and zh
 *   (idle with/without tool output and interruptible busy), when Row 3 usage progresses from
 *   empty through TTFT, live `~tok/s`, settled `tok/s`, sparkline, and n20 quantiles, then Row 2
 *   keeps identical shortcut text and starting column without shifting or dropping `Esc interrupt`
 *   (busy), `Ctrl+L` / `/permissions` (where width allows), or `F1 help`, while setup without an
 *   active model preserves full shortcuts.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { FooterBar, type FooterContext, type FooterHintMode } from "../src/screen/footer.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type { FooterState, ScreenLocale, UsageSummary } from "../src/screen/types.js";

const TREND_20 = Array.from({ length: 20 }, (_, i) => 40 + i * 2);

const STREAM_PHASES: readonly (UsageSummary | undefined)[] = [
  undefined,
  { ttftMs: 420 },
  { tps: 62.4, tpsEstimated: true, ttftMs: 420 },
  {
    inputTokens: 785_000,
    outputTokens: 15_300,
    cacheRead: 737_000,
    cacheWrite: 48_300,
    cacheHitPercent: 100,
    costUsd: 0.018,
    contextTokens: 66_600,
    contextWindow: 1_000_000,
    tps: 62.4,
    tpsEstimated: false,
    ttftMs: 420,
    speedTrend: TREND_20,
    tpsMean: 59,
    tpsP10: 44,
    tpsP95: 76,
  },
];

describe("footer Row 2 shortcut stability", () => {
  it("keeps Row 2 shortcut text and columns frozen across Row 3 streaming arrivals at 48/80/120/160/220 (en/zh)", () => {
    const theme = createScreenTheme(false);
    const base: FooterState = {
      agent: "default",
      model: "claude-opus-4 (anthropic)",
      workspace: "/repo/penguin-harness",
      approvalMode: "read-only",
    };
    const modes: ReadonlyArray<{ readonly mode: FooterHintMode; readonly ctx: FooterContext }> = [
      { mode: "idle", ctx: { hasToolOutput: true, toolsExpanded: false } },
      { mode: "idle", ctx: { hasToolOutput: false } },
      { mode: "busy", ctx: { interruptible: true, hasToolOutput: true } },
    ];

    for (const locale of ["en", "zh"] as const satisfies readonly ScreenLocale[]) {
      const copy = getScreenCopy(locale);
      const anchor = locale === "en" ? "F1 help" : "F1 帮助";
      const interrupt = locale === "en" ? "Esc interrupt" : "Esc 中断";

      for (const width of [48, 80, 120, 160, 220] as const) {
        for (const { mode, ctx } of modes) {
          const bar = new FooterBar(base, theme, copy, () => 24);
          let expectedRow2 = "";

          for (const usage of STREAM_PHASES) {
            bar.update(usage ? { ...base, usage } : base, mode, copy, ctx);
            const lines = bar.render(width);
            expect(lines).toHaveLength(3);
            const row2 = stripTerminalSequences(lines[1]!);
            expect(visibleWidth(row2)).toBeLessThanOrEqual(width);

            if (!expectedRow2) {
              expectedRow2 = row2;
              expect(row2.endsWith(anchor)).toBe(true);
              if (mode === "busy") expect(row2).toContain(interrupt);
              if (mode === "idle" && width >= 80 && locale === "en") {
                expect(row2).toContain("Ctrl+L model");
              }
              if (mode === "idle" && width >= 120) {
                expect(row2).toContain("/permissions");
              }
            } else {
              // Row 2 is completely isolated from Row 3 metrics -> byte-for-byte identical.
              expect(row2).toBe(expectedRow2);
            }
          }
        }
      }

      // Setup (no active model) keeps the full shortcut bar at 80 cols.
      const setupBar = new FooterBar(
        { agent: "default", workspace: "/repo/penguin-harness" },
        theme,
        copy,
        () => 24,
      );
      setupBar.update({ agent: "default", workspace: "/repo/penguin-harness" }, "idle", copy, {
        hasToolOutput: true,
        toolsExpanded: false,
      });
      const setupRow2 = stripTerminalSequences(setupBar.render(80)[1]!);
      expect(setupRow2).toContain("Ctrl+L");
      expect(setupRow2).toContain("Ctrl+O");
      expect(setupRow2).toContain("/permissions");
      expect(setupRow2.endsWith(anchor)).toBe(true);
    }
  });
});
