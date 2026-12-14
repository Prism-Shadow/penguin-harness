/**
 * Behavior tests for short-height (16–20 rows) footer stability without horizontal jitter.
 *
 * Scenarios:
 * - Given live metric width changes at 48x18 and 80x18, FooterBar keeps 2 rows within width,
 *   retains permission, CH, ctx, speed (and cost/help where physically possible) without CH
 *   flickering or neighbors jumping horizontally as token, CH, cost, ctx, and speed widths change.
 */
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { FooterBar } from "../src/tui/screen/footer.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { FooterState, UsageSummary } from "../src/tui/screen/types.js";

function leftEdgeOf(line: string, needle: string): number {
  const idx = line.indexOf(needle);
  expect(idx, `expected "${needle}" in "${line}"`).toBeGreaterThanOrEqual(0);
  return visibleWidth(line.slice(0, idx));
}

function rightEdgeOf(line: string, needle: string): number {
  const idx = line.indexOf(needle);
  expect(idx, `expected "${needle}" in "${line}"`).toBeGreaterThanOrEqual(0);
  return visibleWidth(line.slice(0, idx + needle.length));
}

describe("TUI short-height footer stability", () => {
  it("keeps 2 rows and stable field columns at 48x18 and 80x18 across live metric width changes", () => {
    const copy = getScreenCopy("en");
    const base: FooterState = {
      agent: "default",
      model: "claude-opus-4",
      workspace: "/repo/app",
      branch: "feat/tui",
      approvalMode: "allow-all",
    };
    const u1: UsageSummary = {
      inputTokens: 850,
      outputTokens: 50,
      cacheHitPercent: 8.5,
      contextTokens: 850,
      contextWindow: 1_000_000,
    };
    const u2: UsageSummary = { ...u1, costUsd: 0.14, tps: 9.2 };
    const u3: UsageSummary = {
      inputTokens: 19_500,
      outputTokens: 12_300,
      cacheRead: 16_400,
      cacheWrite: 3_200,
      cacheHitPercent: 100,
      costUsd: 12.34,
      contextTokens: 125_000,
      contextWindow: 1_000_000,
      tps: 128,
      tpsEstimated: true,
    };

    const renderFrames = (width: number) => {
      const footer = new FooterBar(
        { ...base, usage: u1 },
        createScreenTheme(false),
        copy,
        () => 18,
      );
      const f1 = footer.render(width);
      footer.update({ ...base, usage: u2 }, "busy", copy);
      const f2 = footer.render(width);
      footer.update({ ...base, usage: u3 }, "busy", copy);
      const f3 = footer.render(width);
      footer.update({ ...base, usage: { ...u3, tps: undefined } }, "idle", copy);
      const f4 = footer.render(width);
      for (const frame of [f1, f2, f3, f4]) {
        expect(frame).toHaveLength(2);
        for (const line of frame) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
        expect(frame[1]).toContain("Allow all!");
        expect(frame[1]).not.toContain("↑");
      }
      return [f1[1]!, f2[1]!, f3[1]!, f4[1]!] as const;
    };

    // 48x18: CH, ctx, and tok/s never flicker or shift; cost shows when speed is absent.
    const [n1, n2, n3, n4] = renderFrames(48);
    expect(leftEdgeOf(n1, "CH 8.5%")).toBe(leftEdgeOf(n2, "CH 8.5%"));
    expect(leftEdgeOf(n2, "CH 8.5%")).toBe(leftEdgeOf(n3, "CH 100%"));
    expect(leftEdgeOf(n1, "ctx 0%")).toBe(leftEdgeOf(n2, "ctx 0%"));
    expect(leftEdgeOf(n2, "ctx 0%")).toBe(leftEdgeOf(n3, "ctx 13%"));
    expect(rightEdgeOf(n2, "9.2 tok/s")).toBe(rightEdgeOf(n3, "~128 tok/s"));
    expect(n4).toContain("CH 100%");
    expect(n4).toContain("$12.34");
    expect(n4).toContain("ctx 13%");

    // 80x18: permission, CH, cost, full ctx, tok/s, and F1 help all stay fixed in place.
    const [s1, s2, s3, s4] = renderFrames(80);
    expect(leftEdgeOf(s1, "CH 8.5%")).toBe(leftEdgeOf(s2, "CH 8.5%"));
    expect(leftEdgeOf(s2, "CH 8.5%")).toBe(leftEdgeOf(s3, "CH 100%"));
    expect(leftEdgeOf(s2, "$0.14")).toBe(leftEdgeOf(s3, "$12.34"));
    expect(leftEdgeOf(s1, "ctx 850/1M (0%)")).toBe(leftEdgeOf(s2, "ctx 850/1M (0%)"));
    expect(leftEdgeOf(s2, "ctx 850/1M (0%)")).toBe(leftEdgeOf(s3, "ctx 125k/1M (13%)"));
    expect(rightEdgeOf(s2, "9.2 tok/s")).toBe(rightEdgeOf(s3, "~128 tok/s"));
    expect(rightEdgeOf(s1, "F1 help")).toBe(rightEdgeOf(s2, "F1 help"));
    expect(rightEdgeOf(s2, "F1 help")).toBe(rightEdgeOf(s3, "F1 help"));
    expect(rightEdgeOf(s3, "F1 help")).toBe(rightEdgeOf(s4, "F1 help"));

    // 60x18: missing cost reserves its slot so ctx and tok/s stay fixed when cost arrives.
    const mid = new FooterBar({ ...base, usage: u1 }, createScreenTheme(false), copy, () => 18);
    mid.update({ ...base, usage: { ...u1, tps: 9.2 } }, "busy", copy);
    const m1 = mid.render(60);
    mid.update({ ...base, usage: u2 }, "busy", copy);
    const m2 = mid.render(60);
    expect(m1).toHaveLength(2);
    expect(m2).toHaveLength(2);
    expect(visibleWidth(m1[1]!)).toBeLessThanOrEqual(60);
    expect(visibleWidth(m2[1]!)).toBeLessThanOrEqual(60);
    expect(leftEdgeOf(m1[1]!, "CH 8.5%")).toBe(leftEdgeOf(m2[1]!, "CH 8.5%"));
    expect(leftEdgeOf(m1[1]!, "ctx 0%")).toBe(leftEdgeOf(m2[1]!, "ctx 0%"));
    expect(rightEdgeOf(m1[1]!, "9.2 tok/s")).toBe(rightEdgeOf(m2[1]!, "9.2 tok/s"));
    expect(m2[1]).toContain("$0.14");
  });
});
