/**
 * Behavior tests for the dense text-first multi-line TUI status footer:
 * L1 identity/path/title/branch truncation, L2 localized permissions + Pi metrics,
 * L3 TPS sparkline/speed/timing + compact hints, live running agents group,
 * accessible light/dark/basic/NO_COLOR theme palettes, and full-field cache/resize reactivity.
 *
 * Scenarios:
 * - Given full metadata (model + effort, home-abbreviated workspace, session title, git branch,
 *   Pi token/cache/cost/context metrics, and TPS sparkline/speed/timing) at 80x24, 96x24, and
 *   120x30, FooterBar renders 3 aligned lines with a 2-col left gutter and dim `·` separators,
 *   retaining all four L1 identity segments at 80 cols with readable branch, differentiating
 *   `last CH` (`最近 CH`) from cumulative `R/W` on L2, and showing tok/s (`~` when estimated) +
 *   sparkline + muted `TTFT` + `μ` + hints on L3 (omitting bare elapsed and gating `p10`/`p95`
 *   to `>= 96` cols).
 * - Given no speed/timing data or fewer than 3 positive speed samples, FooterBar omits empty
 *   sparklines/meters and gates `μ`/`p10`/`p95` behind `>= 3` samples while keeping `tok/s` and
 *   `TTFT`; at 48 cols, actionable `CH`/cost/ctx/TPS take priority over verbose hints without
 *   overflowing columns or unbalancing parens.
 * - Given all four approval modes (`allow-all`, `always-ask`, `read-only`, `deny-all`) in `en` and
 *   `zh`, FooterBar renders readable localized labels with explicit danger wording for `allow-all`
 *   and distinct high-contrast theme styling across dark/light/256/basic and zero ANSI under NO_COLOR.
 * - Given active background agents (including parent idle and agents awaiting approval), FooterBar
 *   renders a Claude-like live group (`N running agents · /tasks` + up to 2 indented rows with
 *   waiting agents prioritized), capping rows on short terminals and collapsing cleanly on overlays.
 * - Given updates to any FooterState, UsageSummary, or FooterAgent field (or terminal width/height
 *   resize), FooterBar invalidates its render cache and reflects every change immediately.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import {
  FOOTER_FULL_MIN_ROWS,
  FOOTER_TWO_ROW_MIN_ROWS,
  FooterBar,
  shortenWorkspacePath,
} from "../src/tui/screen/footer.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { FooterAgent, FooterState, UsageSummary } from "../src/tui/screen/types.js";

const ANSI_SGR_RE = /\x1b\[[0-9;]*m/;

afterEach(() => {
  vi.unstubAllEnvs();
});

function expectWithinWidth(lines: readonly string[], width: number): void {
  for (const line of lines) {
    expect(visibleWidth(line)).toBeLessThanOrEqual(width);
  }
}

describe("TUI dense text-first footer layout, telemetry, agents, themes, and cache", () => {
  const fullTelemetryState: FooterState = {
    agent: "default",
    model: "claude-opus-4 (anthropic)",
    thinkingLevel: "high",
    workspace: "/Users/dev/Developer/penguin-harness-wt/tui",
    title: "Redesign footer telemetry and live agents",
    branch: "feat/tui-footer",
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
      tpsEstimated: true,
      ttftMs: 420,
      speedTrend: [22, 38, 49, 55, 61, 58, 64, 62],
      tpsMean: 58,
      tpsP10: 38,
      tpsP95: 81,
      elapsed: "18s",
    },
  };

  it("renders L1/L2/L3 at 80x24 and 120x30 with all four L1 fields, simultaneous Pi metrics, and sparkline speed stats", () => {
    vi.stubEnv("HOME", "/Users/dev");
    const copy = getScreenCopy("en");
    const footer = new FooterBar(fullTelemetryState, createScreenTheme(false), copy, () => 24);

    // 80x24: all 4 L1 segments show cleanly via intelligent truncation with readable branch.
    const at80 = footer.render(80);
    expect(at80).toHaveLength(3);
    expectWithinWidth(at80, 80);
    for (const line of at80) expect(line.startsWith("  ")).toBe(true);

    expect(at80[0]).toContain("claude-opus-4 high");
    expect(at80[0]).toContain("~/…/tui");
    expect(at80[0]).toContain("Redesign footer");
    expect(at80[0]).toContain("feat/tui-footer");
    expect(at80[0]).toContain(" · ");

    expect(at80[1]).toContain("Read-only");
    expect(at80[1]).toContain("↑19k");
    expect(at80[1]).toContain("↓1.2k");
    expect(at80[1]).not.toContain("R16k");
    expect(at80[1]).toContain("CH 83.1%");
    expect(at80[1]).toContain("$0.14");
    expect(at80[1]!.endsWith("ctx 19k/1M (2%)")).toBe(true);
    expect(visibleWidth(at80[1]!)).toBeLessThanOrEqual(78);

    expect(at80[2]).toMatch(/~62\.4 tok\/s [▁▂▃▄▅▆▇█]{5,8}/);
    expect(at80[2]).toContain("TTFT 420ms");
    expect(at80[2]).toContain("μ58");
    expect(at80[2]!.indexOf("~62.4 tok/s")).toBeLessThan(at80[2]!.indexOf("TTFT 420ms"));
    expect(at80[2]!.indexOf("TTFT 420ms")).toBeLessThan(at80[2]!.indexOf("μ58"));
    expect(at80[2]).not.toContain("p10");
    expect(at80[2]).not.toContain("p95");
    expect(at80[2]).not.toContain("18s");
    expect(at80[2]!.endsWith("F1 help")).toBe(true);
    expect(visibleWidth(at80[2]!)).toBe(78);

    // Percentiles stay omitted at 95 cols and appear starting at 96 cols.
    const at95 = footer.render(95);
    expectWithinWidth(at95, 95);
    expect(at95[2]).toContain("μ58");
    expect(at95[2]).not.toContain("p10");
    expect(at95[2]).not.toContain("p95");

    const at96 = footer.render(96);
    expectWithinWidth(at96, 96);
    expect(at96[2]).toContain("μ58");
    expect(at96[2]).toContain("p10 38");
    expect(at96[2]).toContain("p95 81");
    expect(at96[2]).toContain("TTFT 420ms");

    // 120 cols uses balanced left/right anchors with 2-col gutters both edges and full Pi telemetry.
    const at120 = footer.render(120);
    expect(at120).toHaveLength(3);
    expectWithinWidth(at120, 120);
    for (const line of at120) expect(visibleWidth(line)).toBeLessThanOrEqual(118);
    expect(visibleWidth(at120[0]!)).toBe(118);
    expect(visibleWidth(at120[2]!)).toBe(118);
    expect(at120[0]).toContain("claude-opus-4 high · ~/Developer/penguin-harness-wt/tui");
    expect(at120[0]!.endsWith("Redesign footer telemetry and live agents · feat/tui-footer")).toBe(
      true,
    );
    expect(at120[1]).toContain("Read-only");
    expect(at120[1]).toContain("R16k");
    expect(at120[1]).toContain("W3k");
    expect(at120[1]).toContain("last CH 83.1%");
    expect(at120[1]!.endsWith("ctx 19k/1M (2%)")).toBe(true);
    expect(at120[2]).toMatch(/~62\.4 tok\/s [▁▂▃▄▅▆▇█]{8}/);
    expect(at120[2]).toContain("TTFT 420ms");
    expect(at120[2]).toContain("μ58");
    expect(at120[2]).toContain("p10 38");
    expect(at120[2]).toContain("p95 81");
    expect(at120[2]!.indexOf("~62.4 tok/s")).toBeLessThan(at120[2]!.indexOf("TTFT 420ms"));
    expect(at120[2]!.indexOf("TTFT 420ms")).toBeLessThan(at120[2]!.indexOf("μ58"));
    expect(at120[2]).toContain("/ commands");
    expect(at120[2]).toContain("/permissions");
    expect(at120[2]).not.toContain("18s");
    expect(at120[2]!.endsWith("F1 help")).toBe(true);

    // Colored L2/L3 keeps R/W, TTFT, and μ muted while last CH and tok/s stay strong; zh labels `最近 CH` at wide.
    const colored120 = new FooterBar(
      fullTelemetryState,
      createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" }),
      copy,
      () => 24,
    ).render(120);
    expect(colored120[1]).toContain("\x1b[2mR16k\x1b[0m");
    expect(colored120[1]).toContain("\x1b[2mW3k\x1b[0m");
    expect(colored120[1]).toContain("last CH 83.1%");
    expect(colored120[2]).toContain("\x1b[2mTTFT 420ms\x1b[0m");
    expect(stripTerminalSequences(colored120[2]!)).toMatch(
      /~62\.4 tok\/s [▁▂▃▄▅▆▇█]{8}  TTFT 420ms/,
    );
    expect(colored120[2]).toContain("\x1b[2mμ58\x1b[0m");
    expect(colored120[2]).not.toContain("\x1b[2m~62.4 tok/s");
    const zh120 = new FooterBar(
      fullTelemetryState,
      createScreenTheme(false),
      getScreenCopy("zh"),
      () => 24,
    ).render(120);
    expectWithinWidth(zh120, 120);
    expect(zh120[1]).toContain("R16k");
    expect(zh120[1]).toContain("最近 CH 83.1%");

    // 140 cols also restores muted (provider) alongside full path, title, and branch.
    const at140 = footer.render(140);
    expectWithinWidth(at140, 140);
    expect(at140[0]).toContain("claude-opus-4 high (anthropic)");

    // 48 cols preserves actionable context (compact CH/cost/ctx) and speed (~tok/s + sparkline) over verbose hints.
    const at48 = footer.render(48);
    expect(at48).toHaveLength(3);
    expectWithinWidth(at48, 48);
    expect(at48[0]).toContain("claude-opus-4 high");
    expect(at48[0]).toContain("feat/tui-footer");
    expect(at48[1]).toContain("Read-only");
    expect(at48[1]).toContain("CH 83.1%");
    expect(at48[1]).not.toContain("R16k");
    expect(at48[1]).not.toContain("last CH");
    expect(at48[1]).toContain("$0.14");
    expect(at48[1]).toContain("ctx 2%");
    expect(at48[2]).toMatch(/~62\.4 tok\/s [▁▂▃▄▅▆▇█]+/);
    expect(at48[2]).not.toContain("/permissions");
    expect(at48[2]).not.toContain("p10");
    expect(at48[2]).not.toContain("p95");
  });

  it("omits speed meters before data, marks stale context with ~, and avoids double token counters", () => {
    vi.stubEnv("HOME", "/Users/dev");
    const copy = getScreenCopy("en");
    const footer = new FooterBar(
      {
        agent: "default",
        model: "gpt-5",
        workspace: "/Users/dev/wt/tui",
        branch: "main",
        approvalMode: "read-only",
        usage: {
          contextTokens: 12_000,
          contextWindow: 200_000,
          contextStale: true,
          totalTokens: 50_000,
          costLabel: "~$0.03+",
          speedTrend: [],
        },
      },
      createScreenTheme(false),
      copy,
      () => 24,
    );

    const lines = footer.render(80);
    expect(lines).toHaveLength(3);
    expectWithinWidth(lines, 80);
    expect(lines[0]).toContain("~/wt/tui");
    expect(lines[1]).toContain("~$0.03+");
    expect(lines[1]).toContain("ctx ~12k/200k (6%)");
    expect(lines[1]).not.toContain("tokens 50k");
    expect(lines.join("\n")).not.toMatch(/[▁▂▃▄▅▆▇█]/);
    expect(lines.join("\n")).not.toContain("tok/s");
    expect(lines[2]!.endsWith("F1 help")).toBe(true);
    expect(shortenWorkspacePath("/Users/dev")).toBe("~");

    // Mean and percentiles stay hidden until at least 3 positive speed samples exist.
    const statsBase: UsageSummary = {
      tps: 52,
      ttftMs: 350,
      tpsMean: 46,
      tpsP10: 40,
      tpsP95: 58,
      speedTrend: [0, 40, 52],
    };
    footer.update({ agent: "default", model: "gpt-5", usage: statsBase }, "idle", copy);
    const twoSamples = footer.render(120).at(-1)!;
    expect(twoSamples).toContain("52 tok/s");
    expect(twoSamples).toContain("TTFT 350ms");
    expect(twoSamples).not.toContain("μ46");
    expect(twoSamples).not.toContain("p10");
    expect(twoSamples).not.toContain("p95");

    footer.update(
      { agent: "default", model: "gpt-5", usage: { ...statsBase, speedTrend: [40, 52, 60] } },
      "idle",
      copy,
    );
    const threeSamples = footer.render(120).at(-1)!;
    expect(threeSamples).toContain("μ46");
    expect(threeSamples).toContain("p10 40");
    expect(threeSamples).toContain("p95 58");
  });

  it("renders all four localized permission modes with explicit unsafe allow-all and distinct dark/light/basic/NO_COLOR palettes", () => {
    const en = getScreenCopy("en");
    const zh = getScreenCopy("zh");
    const modeExpectations: ReadonlyArray<readonly [string, string, string]> = [
      ["allow-all", "Allow all (unsafe)", "全部放行(危险)"],
      ["always-ask", "Ask every tool", "逐个询问"],
      ["read-only", "Read-only", "只读放行"],
      ["deny-all", "Deny all", "全部拒绝"],
    ];

    const darkTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const lightTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "light" });
    const basicTheme = createScreenTheme(true, { colorDepth: "basic", appearance: "dark" });
    const noColorTheme = createScreenTheme(false);

    const darkPermStyles = new Set<string>();
    const lightPermStyles = new Set<string>();

    for (const [mode, enLabel, zhLabel] of modeExpectations) {
      const state: FooterState = {
        agent: "default",
        model: "claude-opus-4 (anthropic)",
        thinkingLevel: "high",
        workspace: "/Users/dev/wt/tui",
        title: "Audit modes",
        branch: "feat/tui",
        approvalMode: mode,
      };
      const enDark = new FooterBar(state, darkTheme, en, () => 24).render(100);
      const enLight = new FooterBar(state, lightTheme, en, () => 24).render(100);
      const enBasic = new FooterBar(state, basicTheme, en, () => 24).render(100);
      const enPlain = new FooterBar(state, noColorTheme, en, () => 24).render(100);
      const zhPlain = new FooterBar(state, noColorTheme, zh, () => 24).render(100);

      expect(stripTerminalSequences(enDark[1]!)).toContain(enLabel);
      expect(zhPlain[1]).toContain(zhLabel);

      // Extract SGR sequence before each mode label to verify distinct per-mode & light/dark colors.
      const darkMatch = new RegExp(`(\x1b\\[[0-9;]+m)${enLabel.replace(/[()]/g, "\\$&")}`).exec(
        enDark[1]!,
      );
      const lightMatch = new RegExp(`(\x1b\\[[0-9;]+m)${enLabel.replace(/[()]/g, "\\$&")}`).exec(
        enLight[1]!,
      );
      expect(darkMatch?.[1]).toBeDefined();
      expect(lightMatch?.[1]).toBeDefined();
      expect(darkMatch![1]).not.toBe(lightMatch![1]);
      darkPermStyles.add(darkMatch![1]!);
      lightPermStyles.add(lightMatch![1]!);

      // Basic 16-color uses ANSI SGR without 256/truecolor 38;5 / 38;2 codes.
      expect(enBasic[0]).toMatch(ANSI_SGR_RE);
      expect(enBasic.join("\n")).not.toMatch(/\x1b\[[0-9;]*38;[25];/);
      // NO_COLOR emits zero ANSI SGR sequences.
      for (const line of enPlain) expect(line).not.toMatch(ANSI_SGR_RE);
    }

    expect(darkPermStyles.size).toBe(4);
    expect(lightPermStyles.size).toBe(4);

    // Verify L1 fields receive four distinct theme colors (model, path, title, branch) on dark & light.
    const l1Dark = new FooterBar(fullTelemetryState, darkTheme, en, () => 120).render(120)[0]!;
    const l1Light = new FooterBar(fullTelemetryState, lightTheme, en, () => 120).render(120)[0]!;
    const darkCodes = new Set(l1Dark.match(/\x1b\[[0-9;]*38;2;[0-9;]+m/g) ?? []);
    const lightCodes = new Set(l1Light.match(/\x1b\[[0-9;]*38;2;[0-9;]+m/g) ?? []);
    expect(darkCodes.size).toBe(4);
    expect(lightCodes.size).toBe(4);
    for (const code of darkCodes) expect(lightCodes.has(code)).toBe(false);
  });

  it("renders a Claude-like live agents group (supporting parent idle and awaiting approval) and caps rows on short terminals", () => {
    const copy = getScreenCopy("en");
    const agents: readonly FooterAgent[] = [
      {
        id: "a1",
        label: "researcher",
        detail: "read_file src/auth.ts",
        toolCount: 4,
        tokens: 12_400,
      },
      { id: "a2", label: "reviewer", detail: "grep_search footer", toolCount: 2, tokens: 5_100 },
      { id: "a3", label: "tester", detail: "exec_command vitest", waiting: true },
    ];
    let rows = 24;
    const footer = new FooterBar(
      { agent: "default", model: "claude-opus-4", approvalMode: "read-only", agents },
      createScreenTheme(false),
      copy,
      () => rows,
    );

    // Parent idle still renders the live group header + up to 2 indented rows, prioritizing awaiting approval.
    const idleFull = footer.render(80);
    expectWithinWidth(idleFull, 80);
    expect(idleFull[0]).toBe("  3 running agents · /tasks");
    expect(idleFull[1]!.startsWith("    ")).toBe(true);
    expect(idleFull[1]).toContain("tester");
    expect(idleFull[1]).toContain("awaiting approval");
    expect(idleFull[2]!.startsWith("    ")).toBe(true);
    expect(idleFull[2]).toContain("researcher");
    expect(idleFull[2]).toContain("4 tools");
    expect(idleFull[2]).toContain("12.4k tok");
    // 3rd agent capped cleanly (header + 2 indented rows + steady 3-line footer = 6 total rows).
    expect(idleFull.join("\n")).not.toContain("reviewer");
    expect(idleFull).toHaveLength(6);

    // Short terminal (18..21 rows) caps agent group to 1 summary header row with waiting count.
    rows = FOOTER_FULL_MIN_ROWS - 1;
    const shortLines = footer.render(80);
    expectWithinWidth(shortLines, 80);
    expect(shortLines[0]).toContain("3 running agents");
    expect(shortLines[0]).toContain("1 awaiting approval");
    expect(shortLines[0]).toContain("/tasks");
    expect(shortLines.length).toBeLessThanOrEqual(3);

    // Short 48x17 terminal with an active child keeps /tasks, permission, ctx, and inline speed.
    rows = 17;
    footer.update(
      {
        agent: "default",
        model: "claude-opus-4",
        approvalMode: "read-only",
        usage: { contextTokens: 19_000, contextWindow: 1_000_000, tps: 62.4, tpsEstimated: true },
        agents: [agents[0]!],
      },
      "idle",
      copy,
    );
    const shortNarrow = footer.render(48);
    expectWithinWidth(shortNarrow, 48);
    expect(shortNarrow).toHaveLength(3);
    expect(shortNarrow[0]).toContain("/tasks");
    expect(shortNarrow[2]).toContain("Read-only");
    expect(shortNarrow[2]).toContain("ctx 19k/1M (2%)");
    expect(shortNarrow[2]).toContain("~62.4 tok/s");

    // Compact terminal (< 16 rows) collapses to 1 line with compact agent count signal.
    rows = FOOTER_TWO_ROW_MIN_ROWS - 1;
    footer.update(
      { agent: "default", model: "claude-opus-4", approvalMode: "read-only", agents },
      "idle",
      copy,
    );
    const compactLines = footer.render(80);
    expect(compactLines).toHaveLength(1);
    expect(compactLines[0]).toContain("3 agents");

    // Overlay suppresses agent rows and stays 1 line even at tall height.
    rows = 30;
    footer.update(
      { agent: "default", model: "claude-opus-4", approvalMode: "read-only", agents },
      "overlay",
      copy,
    );
    const overlayLines = footer.render(80);
    expect(overlayLines).toHaveLength(1);
    expect(overlayLines[0]).not.toContain("/tasks");
  });

  it("reacts to changes in every supplied FooterState/UsageSummary/FooterAgent field and terminal resizes", () => {
    const copy = getScreenCopy("en");
    let rows = 24;
    const baseUsage: UsageSummary = {
      inputTokens: 1000,
      outputTokens: 200,
      cacheRead: 500,
      cacheWrite: 500,
      cacheHitPercent: 50,
      costUsd: 0.02,
      contextTokens: 1000,
      contextWindow: 100_000,
      tps: 40,
      tpsEstimated: false,
      ttftMs: 500,
      speedTrend: [20, 40],
      tpsMean: 30,
      tpsP10: 20,
      tpsP95: 45,
      elapsed: "4s",
    };
    const base: FooterState = {
      agent: "default",
      model: "claude-opus-4",
      thinkingLevel: "medium",
      workspace: "/srv/app/repo",
      title: "Initial title",
      branch: "main",
      approvalMode: "read-only",
      usage: baseUsage,
      agents: [{ id: "a1", label: "worker", detail: "read_file a.ts", toolCount: 1, tokens: 400 }],
    };

    const footer = new FooterBar(base, createScreenTheme(false), copy, () => rows);
    const initial = footer.render(120);
    // Identical state + size hits render cache (same array reference).
    expect(footer.render(120)).toBe(initial);

    const mutations: readonly FooterState[] = [
      { ...base, title: "Updated title" },
      { ...base, branch: "feat/cache-check" },
      { ...base, approvalMode: "allow-all" },
      { ...base, usage: { ...baseUsage, cacheHitPercent: 91.2 } },
      { ...base, usage: { ...baseUsage, tps: 75, tpsEstimated: true } },
      { ...base, usage: { ...baseUsage, speedTrend: [20, 40, 80] } },
      { ...base, usage: { ...baseUsage, ttftMs: 1200 } },
      { ...base, usage: { ...baseUsage, contextStale: true } },
      { ...base, usage: { ...baseUsage, costLabel: "unpriced" } },
      {
        ...base,
        agents: [
          { id: "a1", label: "worker", detail: "edit_file b.ts", toolCount: 2, waiting: true },
        ],
      },
    ];

    let prev = initial;
    for (const next of mutations) {
      footer.update(next, "idle", copy);
      const rendered = footer.render(120);
      expect(rendered).not.toBe(prev);
      expect(rendered.join("\n")).not.toBe(prev.join("\n"));
      prev = rendered;
    }

    // Width and height resize both invalidate and adapt without explicit invalidate().
    const resizedW = footer.render(80);
    expect(resizedW).not.toBe(prev);
    expectWithinWidth(resizedW, 80);

    rows = FOOTER_TWO_ROW_MIN_ROWS - 1;
    const resizedH = footer.render(80);
    expect(resizedH).toHaveLength(1);
  });
});
