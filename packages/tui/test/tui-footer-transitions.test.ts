/**
 * Behavior tests for balanced left/right footer anchors, zero horizontal/vertical jitter
 * across live frame transitions at 48/80/120/160/220 cols, flash never displacing stats,
 * and separated agent-group rendering.
 *
 * Scenarios:
 * - Given widths 48, 80, 120, 160, and 220 with bilingual metadata, Row 1 and Row 2 use
 *   balanced left/right anchors with symmetric 2-col gutters, while Row 3 keeps fixed-slot
 *   telemetry strictly within width.
 * - Given normal height (>= 21) once an active model is present, FooterBar keeps a steady 3-line
 *   height across pending ready model (no usage), idle, flash (without displacing Row 3 stats),
 *   busy, first TTFT, live streaming `~tok/s`, settled `tok/s`, repeated request gaps, and n20
 *   quantiles, while setup (no active model), short (<= 20), compact (< 16), and overlays adapt.
 * - Given live metric transitions at 48, 80, 120, 160, and 220 cols (unknown cost `$—` + absent
 *   speed -> known price + live `~tok/s` -> large + `+` cost + settled `tok/s` + n20), every
 *   present label, right edge, and ` | ` separator stays motionless with zero horizontal twitch.
 * - Given `separateAgents = true`, `render()` omits agent detail rows below the composer while
 *   `renderAgents()` returns the agent group only when applicable (full/short idle/busy) and
 *   returns `[]` on compact, overlay, approval, exit-confirm, or empty agents (preserving compact
 *   inline agent counts in `render()`).
 */
import { visibleWidth } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { FOOTER_FULL_MIN_ROWS, FOOTER_TWO_ROW_MIN_ROWS, FooterBar } from "../src/screen/footer.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type { FooterAgent, FooterState, UsageSummary } from "../src/screen/types.js";

const TREND_20 = Array.from({ length: 20 }, (_, i) => 60 + i * 10);

afterEach(() => {
  vi.unstubAllEnvs();
});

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

describe("TUI footer balanced anchors, steady transitions, anti-jitter, and separateAgents", () => {
  it("anchors Row 1 and Row 2 with symmetric 2-col gutters and renders Row 3 metrics across 48/80/120/160/220", () => {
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
        cacheHitPercent: 83,
        costUsd: 0.14,
        contextTokens: 19_000,
        contextWindow: 1_000_000,
        tps: 62.4,
        tpsEstimated: false,
        ttftMs: 420,
        speedTrend: TREND_20,
        tpsMean: 155,
        tpsP10: 79,
        tpsP95: 241,
      },
    };
    const footer = new FooterBar(state, createScreenTheme(false), getScreenCopy("en"), () => 24);

    for (const width of [48, 80, 120, 160, 220] as const) {
      const lines = footer.render(width);
      expect(lines).toHaveLength(3);
      for (const line of lines) {
        expect(line.startsWith("  ")).toBe(true);
        expect(visibleWidth(line)).toBeLessThanOrEqual(width - 2);
      }
      if (width >= 80) {
        expect(visibleWidth(lines[0]!)).toBe(width - 2);
      } else {
        // Narrow Row 1 drops title/branch first so model and path stay clear.
        expect(lines[0]).toContain("deepseek-flash high");
        expect(lines[0]).toContain("penguin-harness");
      }
      expect(visibleWidth(lines[1]!)).toBe(width - 2);
      expect(lines[1]!.startsWith("  Read-only")).toBe(true);
      expect(lines[1]!.endsWith("F1 help")).toBe(true);
      expect(lines[2]).toContain(" | ");
      expect(lines[2]).not.toContain(" · ");
      expect(lines[2]).toContain("CH 83%");
      expect(lines[2]).toContain("62.4 tok/s");
      expect(lines[2]).toContain("$0.14");

      if (width >= 80) {
        expect(lines[2]).toContain("↑19k");
        expect(lines[2]).toContain("↓1.2k");
        expect(lines[2]).toContain("TTFT 420ms");
        expect(lines[2]).toContain("ctx19k/1M 2%");
      } else {
        expect(lines[2]).toContain("ctx2%");
        expect(lines[2]).not.toContain("TTFT");
      }
      if (width >= 120) {
        expect(lines[2]).toContain("R16k");
        expect(lines[2]).toContain("W3k");
        expect(lines[2]).toContain(" | last CH 83%");
        expect(lines[2]).toMatch(/62\.4 tok\/s [▁▂▃▄▅▆▇█]{8}/);
      }
      if (width >= 160) {
        expect(
          lines[0]!.startsWith("  deepseek-flash high (deepseek) · ~/Developer/penguin-harness"),
        ).toBe(true);
        expect(lines[0]!.endsWith("阅读代码并讲解项目 · ui-rewrite")).toBe(true);
        expect(lines[2]).toContain("μ155");
        expect(lines[2]).toContain("p10 79");
        expect(lines[2]).toContain("p95 241");
        expect(lines[2]).toContain("n20");
      } else {
        expect(lines[2]).not.toContain("n20");
      }
    }
  });

  it("keeps steady 3-line height across pending/idle/flash/busy/live/settled/gap transitions and never displaces stats on flash", () => {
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

    const settledUsage: UsageSummary = {
      inputTokens: 19_000,
      outputTokens: 1_200,
      cacheRead: 16_000,
      cacheWrite: 3_000,
      contextTokens: 19_000,
      contextWindow: 1_000_000,
      cacheHitPercent: 83,
      costUsd: 0.14,
      ttftMs: 420,
      tps: 62.4,
      tpsEstimated: false,
      speedTrend: TREND_20,
      tpsMean: 155,
      tpsP10: 79,
      tpsP95: 241,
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
            tpsEstimated: true,
          },
        },
        mode: "busy",
      },
      { state: { ...ready, usage: settledUsage }, mode: "idle" },
      {
        state: { ...ready, usage: settledUsage },
        mode: "idle",
        flash: { text: "Copied response." },
      },
      // Repeated request gap: next request busy with cleared live TTFT/tps.
      {
        state: {
          ...ready,
          usage: {
            inputTokens: 19_000,
            outputTokens: 1_200,
            cacheRead: 16_000,
            cacheWrite: 3_000,
            contextTokens: 19_000,
            contextWindow: 1_000_000,
            cacheHitPercent: 83,
            costUsd: 0.14,
            speedTrend: TREND_20,
            tpsMean: 155,
            tpsP10: 79,
            tpsP95: 241,
          },
        },
        mode: "busy",
      },
    ];

    for (const width of [48, 80, 120, 160, 220] as const) {
      let settledStatsRow = "";
      for (const frame of frames) {
        footer.update(frame.state, frame.mode, copy, {}, frame.flash ?? null);
        const lines = footer.render(width);
        expect(lines).toHaveLength(3);
        expect(lines[2]!.trim().length).toBeGreaterThan(0);
        for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);

        if (!frame.state.usage) {
          expect(lines[2]!.trim()).toMatch(/^ctx— \| +\$—$/);
        }
        if (frame.state.usage === settledUsage && !frame.flash) {
          settledStatsRow = lines[2]!;
        } else if (frame.state.usage === settledUsage && frame.flash) {
          // Flash sits on Row 2 right and leaves Row 3 stats byte-for-byte identical.
          expect(lines[1]).toContain(frame.flash.text);
          expect(lines[1]).toContain("Read-only");
          expect(lines[2]).toBe(settledStatsRow);
        }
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

  it("prevents horizontal twitch when values change length, price appears, trend grows, or n20 unlocks at 48/80/120/160/220", () => {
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
      cacheHitPercent: 9,
      contextTokens: 850,
      contextWindow: 1_000_000,
      ttftMs: 80,
    };
    const u2: UsageSummary = {
      ...u1,
      costUsd: 0.14,
      tps: 9.2,
      tpsEstimated: true,
      speedTrend: [9.2],
    };
    const u3: UsageSummary = {
      inputTokens: 19_500,
      outputTokens: 12_300,
      cacheRead: 16_400,
      cacheWrite: 3_200,
      cacheHitPercent: 100,
      costLabel: "$12.34+",
      contextTokens: 125_000,
      contextWindow: 1_000_000,
      ttftMs: 1200,
      tps: 128,
      tpsEstimated: false,
      speedTrend: TREND_20,
      tpsMean: 155,
      tpsP10: 79,
      tpsP95: 241,
    };

    for (const width of [48, 80, 120, 160, 220] as const) {
      const footer = new FooterBar(
        { ...base, usage: u1 },
        createScreenTheme(false),
        copy,
        () => 24,
      );
      const f1 = footer.render(width);
      footer.update({ ...base, usage: u2 }, "busy", copy);
      const f2 = footer.render(width);
      footer.update({ ...base, usage: u3 }, "idle", copy);
      const f3 = footer.render(width);

      // Frame 1 distinguishes unknown cost (`$—`) without faking `$0.00`, speed, or sparklines.
      expect(f1[2]).not.toContain("$0.00");
      expect(f1[2]).toContain("$—");
      expect(f1[2]).not.toContain("tok/s");
      expect(f1[2]).not.toMatch(/[▁▂▃▄▅▆▇█]/);
      for (const row of [f1[2]!, f2[2]!, f3[2]!]) {
        expect(row).toContain(" | ");
        expect(row).not.toContain(" · ");
      }

      // Every cluster anchor stays frozen across all 3 frames.
      expect(visibleWidth(f1[2]!)).toBe(visibleWidth(f2[2]!));
      expect(visibleWidth(f2[2]!)).toBe(visibleWidth(f3[2]!));
      expect(leftEdgeOf(f1[2]!, /(?:last )?CH 9%/)).toBe(leftEdgeOf(f3[2]!, /(?:last )?CH 100%/));

      if (width < 80) {
        expect(rightEdgeOf(f1[2]!, /TTFT 80ms/)).toBe(rightEdgeOf(f2[2]!, /tok\/s/));
        expect(rightEdgeOf(f2[2]!, /tok\/s/)).toBe(rightEdgeOf(f3[2]!, /tok\/s/));
        expect(rightEdgeOf(f1[2]!, /ctx0%/)).toBe(rightEdgeOf(f3[2]!, /ctx13%/));
      } else {
        expect(rightEdgeOf(f2[2]!, /tok\/s/)).toBe(rightEdgeOf(f3[2]!, /tok\/s/));
        expect(leftEdgeOf(f1[2]!, /↑850/)).toBe(leftEdgeOf(f3[2]!, /↑19\.5k/));
        expect(leftEdgeOf(f1[2]!, /↓50/)).toBe(leftEdgeOf(f3[2]!, /↓12\.3k/));
        expect(leftEdgeOf(f1[2]!, /TTFT 80ms/)).toBe(leftEdgeOf(f3[2]!, /TTFT 1\.2s/));
        expect(rightEdgeOf(f1[2]!, /ctx850\/1M 0%/)).toBe(rightEdgeOf(f3[2]!, /ctx125k\/1M 13%/));
      }
      if (width >= 120) {
        expect(leftEdgeOf(f1[2]!, /R0/)).toBe(leftEdgeOf(f3[2]!, /R16\.4k/));
        expect(leftEdgeOf(f1[2]!, /W500/)).toBe(leftEdgeOf(f3[2]!, /W3\.2k/));
        expect(leftEdgeOf(f1[2]!, / \| /)).toBe(leftEdgeOf(f3[2]!, / \| /));
        expect(leftEdgeOf(f2[2]!, /[▁▂▃▄▅▆▇█]/)).toBe(leftEdgeOf(f3[2]!, /[▁▂▃▄▅▆▇█]/));
      }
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

    // Full height: render() omits agent list rows; renderAgents() returns header + detail rows (cached).
    const body = separated.render(100);
    expect(body).toHaveLength(3);
    expect(body.join("\n")).not.toContain("running agents");
    expect(body.join("\n")).not.toContain("/tasks");
    // Row 2 still retains waiting-approval signal so high-priority approvals stay visible.
    expect(body[1]).toContain("1 awaiting approval");
    const agentLines = separated.renderAgents(100);
    expect(agentLines).toHaveLength(3);
    expect(separated.renderAgents(100)).toBe(agentLines);
    expect(agentLines[0]).toBe("  2 running agents · /tasks");
    expect(agentLines[1]).toContain("tester");

    // Short height: renderAgents() collapses to 1 summary row; render() stays 2 lines without /tasks.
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
