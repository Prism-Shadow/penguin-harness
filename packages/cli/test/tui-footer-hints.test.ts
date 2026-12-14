/**
 * Regression test for stable L3 footer hint budgeting across live streaming metric arrivals.
 *
 * - Given an active model at full height across 80, 120, and 184 cols in en and zh (idle with
 *   and without tool output, plus interruptible busy), when usage progresses from empty through
 *   TPS, TTFT, sparkline, μ, and p10/p95, then the rendered L3 hint cluster keeps identical text
 *   and starting column without shifting or dropping Ctrl+L, /permissions (where space allows),
 *   or busy Esc interrupt, while setup without an active model preserves full hints.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { FooterBar, type FooterContext, type FooterHintMode } from "../src/tui/screen/footer.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { FooterState, ScreenLocale, UsageSummary } from "../src/tui/screen/types.js";

const STREAM_PHASES: readonly (UsageSummary | undefined)[] = [
  undefined,
  { tps: 62.4 },
  { tps: 62.4, ttftMs: 420 },
  {
    tps: 62.4,
    ttftMs: 420,
    speedTrend: [22, 38, 49, 55, 61, 58, 64, 62],
    tpsMean: 58,
    tpsP10: 38,
    tpsP95: 81,
  },
];

describe("footer L3 hint stability", () => {
  it("keeps hint text and column fixed across streaming arrivals at 80/120/184 (en/zh) and preserves setup hints", () => {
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

      for (const width of [80, 120, 184] as const) {
        for (const { mode, ctx } of modes) {
          const bar = new FooterBar(base, theme, copy, () => 24);
          let expectedHints = "";
          let expectedCol = -1;

          for (const usage of STREAM_PHASES) {
            bar.update(usage ? { ...base, usage } : base, mode, copy, ctx);
            const lines = bar.render(width);
            expect(lines).toHaveLength(3);
            const row3 = stripTerminalSequences(lines[2]!);
            expect(visibleWidth(row3)).toBeLessThanOrEqual(width);

            if (expectedCol < 0) {
              expectedHints = row3.trim();
              expectedCol = visibleWidth(row3.slice(0, row3.indexOf(expectedHints)));
              expect(expectedHints.endsWith(anchor)).toBe(true);
              if (mode === "busy") expect(expectedHints).toContain(interrupt);
              if (mode === "idle" && width === 80 && locale === "en" && ctx.hasToolOutput) {
                expect(expectedHints).toContain("Ctrl+L model");
              }
              if (mode === "idle" && (width === 184 || (width === 120 && !ctx.hasToolOutput))) {
                expect(expectedHints).toContain("/permissions");
              }
            } else {
              expect(row3.endsWith(expectedHints)).toBe(true);
              expect(visibleWidth(row3.slice(0, row3.lastIndexOf(expectedHints)))).toBe(
                expectedCol,
              );
            }
          }
        }
      }

      // Setup (no active model) keeps the full hint bar at 80 cols.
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
      const setupBottom = stripTerminalSequences(setupBar.render(80).at(-1)!);
      expect(setupBottom).toContain("Ctrl+L");
      expect(setupBottom).toContain("Ctrl+O");
      expect(setupBottom).toContain("/permissions");
      expect(setupBottom.endsWith(anchor)).toBe(true);
    }
  });
});
