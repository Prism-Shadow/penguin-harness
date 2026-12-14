/**
 * Behavior tests for balanced left/right footer anchors, zero horizontal/vertical jitter
 * across live frame transitions at 184/120/80 cols, and separated agent-group rendering.
 *
 * Scenarios:
 * - Given wide (184/120) and standard (80) viewports with bilingual metadata matching a real
 *   session, L1/L2/L3 use balanced left/right anchors with symmetric 2-col gutters on both edges.
 * - Given normal height (>= 22) once an active model is present, FooterBar keeps a steady 3-line
 *   height (with hints filling L3 rather than leaving it blank) across pending ready model (no
 *   usage), idle, flash, busy, first TTFT, streaming, and repeated request gaps, while setup
 *   (no active model), short, narrow, and overlays stay compact and usable.
 * - Given live metric transitions at 184, 120, and 80 cols (changing token/cost/ctx/tps/TTFT
 *   lengths, price absent -> known, sparkline growing 0 -> 8 bars, and μ/p10/p95 appearing at
 *   sample 3), every stable field keeps its column position without twitching or fake placeholders.
 * - Given `separateAgents = true`, `render()` omits agent rows below the composer while
 *   `renderAgents()` returns the agent group only when applicable (full/short idle/busy) and
 *   returns `[]` on compact, overlay, approval, exit-confirm, or empty agents (preserving compact
 *   inline agent counts in `render()`).
 */
import { visibleWidth } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import {
  FOOTER_FULL_MIN_ROWS,
  FOOTER_TWO_ROW_MIN_ROWS,
  FooterBar,
} from "../src/tui/screen/footer.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { FooterAgent, FooterState, UsageSummary } from "../src/tui/screen/types.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

function rightEdgeOf(line: string, needle: string): number {
  const idx = line.indexOf(needle);
  expect(idx, `expected "${needle}" in "${line}"`).toBeGreaterThanOrEqual(0);
  return visibleWidth(line.slice(0, idx + needle.length));
}

function leftEdgeOf(line: string, needle: string): number {
  const idx = line.indexOf(needle);
  expect(idx, `expected "${needle}" in "${line}"`).toBeGreaterThanOrEqual(0);
  return visibleWidth(line.slice(0, idx));
}

describe("TUI footer balanced anchors, steady transitions, anti-jitter, and separateAgents", () => {
  it("anchors L1/L2/L3 left and right with symmetric 2-col gutters at 184, 120, and 80 cols", () => {
    vi.stubEnv("HOME", "/Users/dev");
    const state: FooterState = {
      agent: "default",
      model: "deepseek-flash (deepseek)",
      thinkingLevel: "high",
      workspace: "/Users/dev/Developer/penguin-harness",
      title: "阅读代码并讲解项目",
      branch: "ui-rewrite",
      approvalMode: "read-only",
      usage: {
        inputTokens: 19_000,
        outputTokens: 1_200,
        cacheRead: 16_000,
        cacheWrite: 3_000,
        cacheHitPercent: 83.1,
        costUsd: 0.14,
        contextTokens: 19_000,
        contextWindow: 1_000_000,
        tps: 62.4,
        ttftMs: 420,
        speedTrend: [22, 38, 49, 55, 61, 58, 64, 62],
        tpsMean: 58,
        tpsP10: 38,
        tpsP95: 81,
      },
    };
    const footer = new FooterBar(state, createScreenTheme(false), getScreenCopy("en"), () => 24);

    const ctxOffsetsFromRight: number[] = [];
    for (const width of [184, 120] as const) {
      const lines = footer.render(width);
      expect(lines).toHaveLength(3);
      for (const line of lines) {
        expect(line.startsWith("  ")).toBe(true);
        expect(visibleWidth(line)).toBeLessThanOrEqual(width - 2);
      }
      expect(visibleWidth(lines[0]!)).toBe(width - 2);
      expect(visibleWidth(lines[2]!)).toBe(width - 2);
      expect(
        lines[0]!.startsWith("  deepseek-flash high (deepseek) · ~/Developer/penguin-harness"),
      ).toBe(true);
      expect(lines[0]!.endsWith("阅读代码并讲解项目 · ui-rewrite")).toBe(true);
      expect(lines[1]!.startsWith("  Read-only · ")).toBe(true);
      expect(lines[1]).toContain("R16k");
      expect(lines[1]).toContain("last CH 83.1%");
      expect(lines[1]!.endsWith("ctx 19k/1M (2%)")).toBe(true);
      ctxOffsetsFromRight.push(width - 2 - leftEdgeOf(lines[1]!, "ctx 19k/1M (2%)"));
      expect(lines[2]).toMatch(/62\.4 tok\/s [▁▂▃▄▅▆▇█]{8}/);
      expect(leftEdgeOf(lines[2]!, "62.4 tok/s")).toBeLessThan(leftEdgeOf(lines[2]!, "TTFT 420ms"));
      expect(leftEdgeOf(lines[2]!, "TTFT 420ms")).toBeLessThan(leftEdgeOf(lines[2]!, "μ58"));
      expect(lines[2]!.endsWith("F1 help")).toBe(true);
    }

    const at80 = footer.render(80);
    expect(at80).toHaveLength(3);
    for (const line of at80) {
      expect(line.startsWith("  ")).toBe(true);
      expect(visibleWidth(line)).toBeLessThanOrEqual(78);
    }
    expect(visibleWidth(at80[0]!)).toBe(78);
    expect(visibleWidth(at80[2]!)).toBe(78);
    expect(at80[0]!.startsWith("  deepseek-flash high · ")).toBe(true);
    expect(at80[0]!.endsWith("阅读代码并讲解项目 · ui-rewrite")).toBe(true);
    expect(at80[1]).toContain("Read-only");
    expect(at80[1]).toContain("CH 83.1%");
    expect(at80[1]).toContain("$0.14");
    expect(at80[1]!.endsWith("ctx 19k/1M (2%)")).toBe(true);
    expect(78 - leftEdgeOf(at80[1]!, "ctx 19k/1M (2%)")).toBe(ctxOffsetsFromRight[0]);
    expect(ctxOffsetsFromRight[1]).toBe(ctxOffsetsFromRight[0]);
    expect(at80[2]).toMatch(/62\.4 tok\/s [▁▂▃▄▅▆▇█]{5,8}/);
    expect(leftEdgeOf(at80[2]!, "62.4 tok/s")).toBeLessThan(leftEdgeOf(at80[2]!, "TTFT 420ms"));
    expect(at80[2]).toContain("TTFT 420ms");
    expect(at80[2]!.endsWith("F1 help")).toBe(true);
  });

  it("keeps a steady 3-line height across pending/idle/flash/busy/TTFT/stream/gap transitions without blank L3", () => {
    const copy = getScreenCopy("en");
    let rows = 22;
    const footer = new FooterBar(
      { agent: "default", workspace: "/Users/dev/repo", approvalMode: "read-only" },
      createScreenTheme(false),
      copy,
      () => rows,
    );

    // Setup without an active model stays compact (2 lines).
    expect(footer.render(120)).toHaveLength(2);

    const ready: FooterState = {
      agent: "default",
      model: "deepseek-flash (deepseek)",
      thinkingLevel: "high",
      workspace: "/Users/dev/repo",
      approvalMode: "read-only",
    };

    const frames: ReadonlyArray<{
      readonly state: FooterState;
      readonly mode: "idle" | "busy";
      readonly flash?: { readonly text: string };
    }> = [
      { state: ready, mode: "idle" },
      { state: ready, mode: "idle", flash: { text: "Switched model." } },
      { state: ready, mode: "idle" },
      { state: ready, mode: "busy" },
      { state: { ...ready, usage: { ttftMs: 420 } }, mode: "busy" },
      {
        state: {
          ...ready,
          usage: {
            inputTokens: 900,
            outputTokens: 60,
            contextTokens: 900,
            contextWindow: 1_000_000,
            ttftMs: 420,
            tps: 24,
            speedTrend: [24],
          },
        },
        mode: "busy",
      },
      {
        state: {
          ...ready,
          usage: {
            inputTokens: 19_000,
            outputTokens: 1_200,
            contextTokens: 19_000,
            contextWindow: 1_000_000,
            cacheHitPercent: 83.1,
            costUsd: 0.14,
            ttftMs: 420,
            tps: 62.4,
            speedTrend: [24, 48, 62],
            tpsMean: 44.7,
            tpsP10: 24,
            tpsP95: 62,
          },
        },
        mode: "idle",
      },
      // Repeated request gap: next request busy with cleared live TTFT/tps.
      {
        state: {
          ...ready,
          usage: {
            inputTokens: 19_000,
            outputTokens: 1_200,
            contextTokens: 19_000,
            contextWindow: 1_000_000,
            cacheHitPercent: 83.1,
            costUsd: 0.14,
          },
        },
        mode: "busy",
      },
    ];

    for (const width of [184, 120, 80] as const) {
      for (const frame of frames) {
        footer.update(frame.state, frame.mode, copy, {}, frame.flash ?? null);
        const lines = footer.render(width);
        expect(lines).toHaveLength(3);
        expect(lines[2]!.trim().length).toBeGreaterThan(0);
        for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }

    // Short height collapses cleanly to 2 lines; overlay stays 1 line.
    rows = FOOTER_FULL_MIN_ROWS - 1;
    footer.update(ready, "idle", copy);
    expect(footer.render(80)).toHaveLength(2);
    rows = 24;
    footer.update(ready, "overlay", copy);
    expect(footer.render(80)).toHaveLength(1);
  });

  it("prevents horizontal twitch when values change length, price appears, trend grows, or stats unlock at 184/120/80 cols", () => {
    const copy = getScreenCopy("en");
    const base: FooterState = {
      agent: "default",
      model: "deepseek-flash (deepseek)",
      thinkingLevel: "high",
      workspace: "/Users/dev/repo",
      title: "Audit",
      branch: "ui-rewrite",
      approvalMode: "allow-all",
    };

    const u1: UsageSummary = {
      inputTokens: 850,
      outputTokens: 50,
      cacheRead: 0,
      cacheWrite: 500,
      cacheHitPercent: 8.5,
      contextTokens: 850,
      contextWindow: 1_000_000,
      ttftMs: 80,
    };
    const u2: UsageSummary = {
      ...u1,
      costUsd: 0.14,
      tps: 9.2,
      speedTrend: [9.2],
    };
    const u3: UsageSummary = {
      inputTokens: 19_500,
      outputTokens: 12_300,
      cacheRead: 16_400,
      cacheWrite: 3_200,
      cacheHitPercent: 100,
      costUsd: 12.34,
      contextTokens: 125_000,
      contextWindow: 1_000_000,
      ttftMs: 1200,
      tps: 128,
      tpsEstimated: true,
      speedTrend: [9.2, 48, 86, 102, 114, 120, 125, 128],
      tpsMean: 91.5,
      tpsP10: 20,
      tpsP95: 128,
    };

    for (const width of [184, 120, 80] as const) {
      const footer = new FooterBar(
        { ...base, usage: u1 },
        createScreenTheme(false),
        copy,
        () => 24,
      );
      const f1 = footer.render(width);
      footer.update({ ...base, usage: u2 }, "busy", copy);
      const f2 = footer.render(width);
      footer.update({ ...base, usage: u3 }, "busy", copy);
      const f3 = footer.render(width);

      // No fake placeholders when cost, tps, or sparkline are absent on frame 1.
      expect(f1[1]).not.toContain("$0.00");
      expect(f1[2]).not.toContain("tok/s");
      expect(f1[2]).not.toMatch(/[▁▂▃▄▅▆▇█]/);

      // L2: prefix-labeled token counters, CH (across price absent -> known), cost, and ctx keep fixed left edges.
      expect(leftEdgeOf(f1[1]!, "↑850")).toBe(leftEdgeOf(f3[1]!, "↑19.5k"));
      expect(leftEdgeOf(f1[1]!, "↓50")).toBe(leftEdgeOf(f3[1]!, "↓12.3k"));
      if (width >= 112) {
        expect(leftEdgeOf(f1[1]!, "R0")).toBe(leftEdgeOf(f3[1]!, "R16.4k"));
        expect(leftEdgeOf(f1[1]!, "W500")).toBe(leftEdgeOf(f3[1]!, "W3.2k"));
      }
      const ch1 = width >= 112 ? "last CH 8.5%" : "CH 8.5%";
      const ch3 = width >= 112 ? "last CH 100%" : "CH 100%";
      expect(leftEdgeOf(f1[1]!, ch1)).toBe(leftEdgeOf(f2[1]!, ch1));
      expect(leftEdgeOf(f1[1]!, ch1)).toBe(leftEdgeOf(f3[1]!, ch3));
      expect(leftEdgeOf(f2[1]!, "$0.14")).toBe(leftEdgeOf(f3[1]!, "$12.34"));
      expect(leftEdgeOf(f1[1]!, "ctx 850/1M (0%)")).toBe(leftEdgeOf(f3[1]!, "ctx 125k/1M (13%)"));

      // L3: tok/s sits before sparkline with fixed right edge; TTFT keeps a fixed left edge through trend growth & stats unlock.
      expect(rightEdgeOf(f2[2]!, "9.2 tok/s")).toBe(rightEdgeOf(f3[2]!, "~128 tok/s"));
      expect(f2[2]).toMatch(/9\.2 tok\/s [▁▂▃▄▅▆▇█]/);
      expect(f3[2]).toMatch(/~128 tok\/s [▁▂▃▄▅▆▇█]{8}/);
      expect(leftEdgeOf(f1[2]!, "TTFT 80ms")).toBe(leftEdgeOf(f2[2]!, "TTFT 80ms"));
      expect(leftEdgeOf(f1[2]!, "TTFT 80ms")).toBe(leftEdgeOf(f3[2]!, "TTFT 1.2s"));
      expect(rightEdgeOf(f3[2]!, "~128 tok/s")).toBeLessThan(leftEdgeOf(f3[2]!, "TTFT 1.2s"));
      expect(leftEdgeOf(f3[2]!, "TTFT 1.2s")).toBeLessThan(leftEdgeOf(f3[2]!, "μ91.5"));
    }
  });

  it("supports separateAgents=true and renderAgents(width) while keeping compact inline agent counts", () => {
    const copy = getScreenCopy("en");
    const agents: readonly FooterAgent[] = [
      { id: "a1", label: "researcher", detail: "read_file footer.ts", toolCount: 2, tokens: 3200 },
      { id: "a2", label: "tester", detail: "vitest", waiting: true },
    ];
    let rows = 24;
    const state: FooterState = {
      agent: "default",
      model: "claude-opus-4",
      approvalMode: "read-only",
      agents,
    };
    const separated = new FooterBar(state, createScreenTheme(false), copy, () => rows, true);

    // Full height: render() omits agent rows below composer; renderAgents() returns header + detail rows (cached).
    const body = separated.render(100);
    expect(body).toHaveLength(3);
    expect(body.join("\n")).not.toContain("running agents");
    const agentLines = separated.renderAgents(100);
    expect(agentLines).toHaveLength(3);
    expect(separated.renderAgents(100)).toBe(agentLines);
    expect(agentLines[0]).toBe("  2 running agents · /tasks");
    expect(agentLines[1]).toContain("tester");

    // Short height: renderAgents() collapses to 1 summary row; render() stays 2 lines without agents.
    rows = FOOTER_FULL_MIN_ROWS - 1;
    expect(separated.renderAgents(100)).toHaveLength(1);
    expect(separated.renderAgents(100)[0]).toContain("1 awaiting approval");
    expect(separated.render(100)).toHaveLength(2);
    expect(separated.render(100).join("\n")).not.toContain("/tasks");

    // Compact height: renderAgents() returns [] while compact render() keeps inline agent count.
    rows = FOOTER_TWO_ROW_MIN_ROWS - 1;
    expect(separated.renderAgents(100)).toEqual([]);
    const compact = separated.render(100);
    expect(compact).toHaveLength(1);
    expect(compact[0]).toContain("2 agents");

    // Overlays, approvals, exit-confirm, and empty agent list all yield [] from renderAgents().
    rows = 24;
    for (const mode of ["overlay", "approval", "exit-confirm"] as const) {
      separated.update(state, mode, copy);
      expect(separated.renderAgents(100)).toEqual([]);
    }
    separated.update({ ...state, agents: [] }, "idle", copy);
    expect(separated.renderAgents(100)).toEqual([]);
  });
});
