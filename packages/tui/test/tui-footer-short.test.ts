/**
 * Behavior tests for short-height (`<= 20` rows, 16–20) merged-header + stable-stats footer.
 *
 * Scenarios:
 * - Given short height (18 rows) across 48, 80, 120, 160, and 220 cols, FooterBar merges Row 1
 *   and Row 2 into a single header row retaining model, danger permission, waiting approval, and
 *   `Esc interrupt` while keeping Row 2 as the zero-jitter global telemetry bar across live metric
 *   width changes.
 * - Given a transient flash on a short terminal (18 rows), the flash replaces only the right-side
 *   shortcuts on Row 1 while keeping permission, waiting approval, and Row 2 stats undisplaced.
 */
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { FooterBar } from "../src/screen/footer.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type { FooterState, UsageSummary } from "../src/screen/types.js";

const TREND_20 = Array.from({ length: 20 }, (_, i) => 120 + i * 10);

function rightEdgeOf(line: string, pattern: RegExp): number {
  const m = pattern.exec(line);
  expect(m, `expected ${pattern} in "${line}"`).not.toBeNull();
  return visibleWidth(line.slice(0, m!.index + m![0].length));
}

function leftEdgeOf(line: string, pattern: RegExp): number {
  const m = pattern.exec(line);
  expect(m, `expected ${pattern} in "${line}"`).not.toBeNull();
  return visibleWidth(line.slice(0, m!.index));
}

describe("TUI short-height (<= 20 rows) footer stability and flash isolation", () => {
  it("merges Row 1+2 into Row 1 with interrupt & waiting approval and keeps Row 2 stats motionless across 48/80/120/160/220", () => {
    const copy = getScreenCopy("en");
    const base: FooterState = {
      agent: "default",
      model: "claude-opus-4",
      workspace: "/repo/app",
      branch: "feat/tui",
      approvalMode: "allow-all",
      agents: [{ id: "a1", label: "worker", waiting: true }],
    };
    const u1: UsageSummary = {
      inputTokens: 850,
      outputTokens: 50,
      cacheRead: 100,
      cacheWrite: 750,
      cacheHitPercent: 12,
      contextTokens: 850,
      contextWindow: 1_000_000,
      ttftMs: 80,
    };
    const u2: UsageSummary = { ...u1, costUsd: 0.018, tps: 9.2, tpsEstimated: true };
    const u3: UsageSummary = {
      inputTokens: 785_000,
      outputTokens: 15_300,
      cacheRead: 737_000,
      cacheWrite: 48_300,
      cacheHitPercent: 100,
      costUsd: 12.34,
      contextTokens: 125_000,
      contextWindow: 1_000_000,
      tps: 261,
      tpsEstimated: false,
      ttftMs: 1200,
      speedTrend: TREND_20,
      tpsMean: 215,
      tpsP10: 139,
      tpsP95: 301,
    };

    for (const width of [48, 80, 120, 160, 220] as const) {
      const footer = new FooterBar(
        { ...base, usage: u1 },
        createScreenTheme(false),
        copy,
        () => 18,
        true,
      );
      const frames: string[][] = [];
      footer.update({ ...base, usage: u1 }, "busy", copy, { interruptible: true });
      frames.push([...footer.render(width)]);
      footer.update({ ...base, usage: u2 }, "busy", copy, { interruptible: true });
      frames.push([...footer.render(width)]);
      footer.update({ ...base, usage: u3 }, "busy", copy, { interruptible: true });
      frames.push([...footer.render(width)]);
      footer.update({ ...base, usage: { ...u3, tps: undefined } }, "idle", copy);
      frames.push([...footer.render(width)]);

      for (const frame of frames) {
        expect(frame).toHaveLength(2);
        for (const line of frame) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
        expect(frame[0]).toMatch(/Allow all(!|\s*\(unsafe\))/);
        expect(frame[0]).toMatch(/1 (waiting|awaiting approval)/);
      }
      // Busy frames retain Esc interrupt on Row 1 even at 48x18.
      expect(frames[0]![0]).toContain("Esc interrupt");
      expect(frames[1]![0]).toContain("Esc interrupt");
      expect(frames[2]![0]).toContain("Esc interrupt");
      // Idle frame retains F1 help on Row 1.
      expect(frames[3]![0]).toContain("F1 help");

      // Row 2 stats omit absent speed placeholders, use ` | ` separators, and keep fixed cluster anchors.
      const row2s = frames.map((f) => f[1]!);
      for (const row of row2s) {
        expect(row).toContain(" | ");
        expect(row).not.toContain(" · ");
      }
      expect(row2s[0]).toContain("$—");
      expect(row2s[0]).not.toContain("tok/s");
      expect(row2s[3]).not.toContain("tok/s");
      if (width < 80) {
        expect(
          new Set(row2s.map((r) => rightEdgeOf(r, /tok\/s|TTFT \d+(?:\.\d+)?(?:ms|s)/))).size,
        ).toBe(1);
      } else {
        expect(new Set([row2s[1]!, row2s[2]!].map((r) => rightEdgeOf(r, /tok\/s/))).size).toBe(1);
        expect(new Set(row2s.map((r) => leftEdgeOf(r, /↑[0-9.]+[kM]?/))).size).toBe(1);
        expect(new Set(row2s.map((r) => leftEdgeOf(r, /↓[0-9.]+[kM]?/))).size).toBe(1);
        expect(new Set(row2s.map((r) => leftEdgeOf(r, /TTFT /))).size).toBe(1);
      }
      if (width >= 120) {
        expect(new Set(row2s.map((r) => leftEdgeOf(r, /R[0-9.]+[kM]?/))).size).toBe(1);
        expect(new Set(row2s.map((r) => leftEdgeOf(r, /W[0-9.]+[kM]?/))).size).toBe(1);
        expect(new Set(row2s.map((r) => leftEdgeOf(r, / \| /))).size).toBe(1);
      }
      expect(new Set(row2s.map((r) => leftEdgeOf(r, /(?:last )?CH \d+%/))).size).toBe(1);
      expect(new Set(row2s.map((r) => rightEdgeOf(r, /ctx[^\s]+(?: \d+%)?/))).size).toBe(1);
      expect(new Set(row2s.map((r) => visibleWidth(r))).size).toBe(1);

      if (width >= 160) {
        expect(row2s[2]).toContain("n20");
        expect(row2s[2]).toContain("p10 139");
        expect(row2s[2]).toContain("p95 301");
      } else {
        expect(row2s[2]).not.toContain("n20");
      }
    }
  });

  it("replaces only Row 1 right shortcuts on flash in short mode without displacing Row 2 stats or waiting approvals", () => {
    const copy = getScreenCopy("en");
    const state: FooterState = {
      agent: "default",
      model: "claude-opus-4",
      approvalMode: "allow-all",
      agents: [{ id: "a1", label: "worker", waiting: true }],
      usage: {
        inputTokens: 19_000,
        outputTokens: 1_200,
        cacheHitPercent: 85,
        costUsd: 0.14,
        contextTokens: 19_000,
        contextWindow: 1_000_000,
        tps: 62,
        ttftMs: 300,
      },
    };
    const footer = new FooterBar(state, createScreenTheme(false), copy, () => 18, true);
    const before = footer.render(80);
    footer.update(state, "idle", copy, {}, { text: "Copied response.", tone: "success" });
    const during = footer.render(80);

    expect(during).toHaveLength(2);
    expect(during[0]).toMatch(/Allow all(!|\s*\(unsafe\))/);
    expect(during[0]).toMatch(/1 (waiting|awaiting approval)/);
    expect(during[0]).toContain("Copied response.");
    expect(during[0]).not.toContain("F1 help");
    // Row 2 stats are byte-for-byte unchanged during flash.
    expect(during[1]).toBe(before[1]);
  });
});
