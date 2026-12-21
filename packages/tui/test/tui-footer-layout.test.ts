/**
 * Behavior tests for the 3-row semantic TUI status footer:
 * Row 1 identity/path/title/branch (narrow prioritizes model & path),
 * Row 2 localized permissions/waiting-approval/status + contextual shortcuts (Esc interrupt while busy),
 * Row 3 single-row global telemetry (`↑/↓ R/W | CH | tok/s spark μ p10 p95 n20 | TTFT | ctx | $`)
 * with width-tiered collapse at 48/80/120/160/220, real n20 quantile gating, unified `~`/`+`/`—`
 * vs true `0` markers, semantic dark/light/256/basic/NO_COLOR palettes, live agents group, and
 * full-field cache/resize reactivity.
 *
 * Scenarios:
 * - Given full telemetry with 20 real speed samples at 48, 80, 120, 160, and 220 cols, Row 1 keeps
 *   identity colors and prioritizes model + path on narrow screens, Row 2 keeps permissions and
 *   shortcuts, and Row 3 collapses cleanly by width tier (160+/220 full stats with n20, 120 drops
 *   μ/p10/p95/n20, 80 drops R/W and sparkline, 48 keeps tok/s | CH | ctx% | $).
 * - Given empty usage, true zero values, stale context, partial `+` billing, and 0/2/12/20 speed
 *   samples, Row 3 strictly distinguishes unknown `—` from true `0`, marks estimates with `~`,
 *   hides `μ`/`n` below 3 samples, shows `μ n<k>` while hiding percentiles below 20 samples, and
 *   unlocks `p10`/`p95`/`n20` only at 20 real samples.
 * - Given all four approval modes (`allow-all`, `always-ask`, `read-only`, `deny-all`) in `en` and
 *   `zh`, plus semantic metric colors (mint green CH, cyan speed/sparkline, lavender ctx, gold cost),
 *   FooterBar renders distinct accessible dark/light/256/basic palettes and zero ANSI under NO_COLOR.
 * - Given active background agents (including parent idle and waiting approvals), FooterBar renders
 *   the live agents group above and preserves waiting-approval badges on Row 2 and short Row 1,
 *   capping detail rows on short terminals and collapsing cleanly on overlays.
 * - Given mutations to any FooterState, UsageSummary, or FooterAgent field (or terminal resize),
 *   FooterBar invalidates its render cache and reflects every change immediately.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { toolCall, userText, withOrigin } from "@prismshadow/penguin-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { projectFooterAgents } from "../src/footer-agents.js";
import { getScreenCopy } from "../src/screen/copy.js";
import {
  FOOTER_FULL_MIN_ROWS,
  FOOTER_TWO_ROW_MIN_ROWS,
  FooterBar,
  shortenWorkspacePath,
} from "../src/screen/footer.js";
import { createScreenTheme } from "../src/screen/theme.js";
import type { FooterAgent, FooterState, UsageSummary } from "../src/screen/types.js";

const ANSI_SGR_RE = /\x1b\[[0-9;]*m/;
const TREND_20 = Array.from({ length: 20 }, (_, i) => 220 + i * 10);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function expectWithinWidth(lines: readonly string[], width: number): void {
  for (const line of lines) {
    expect(visibleWidth(line)).toBeLessThanOrEqual(width);
  }
}

describe("TUI semantic 3-row footer layout, telemetry, agents, themes, and cache", () => {
  const fullTelemetryState: FooterState = {
    agent: "default",
    model: "claude-opus-4 (anthropic)",
    thinkingLevel: "high",
    workspace: "/Users/dev/Developer/penguin-harness-wt/tui",
    title: "Redesign footer telemetry and live agents",
    branch: "feat/tui-footer",
    approvalMode: "read-only",
    usage: {
      inputTokens: 785_000,
      outputTokens: 15_300,
      cacheRead: 737_000,
      cacheWrite: 48_300,
      cacheHitPercent: 100,
      costUsd: 0.018,
      contextTokens: 66_600,
      contextWindow: 1_000_000,
      tps: 261,
      tpsEstimated: true,
      ttftMs: 339,
      speedTrend: TREND_20,
      tpsMean: 331,
      tpsP10: 267,
      tpsP95: 410,
      elapsed: "18s",
    },
  };

  it("renders Row 1 identity, Row 2 controls/shortcuts, and width-tiered Row 3 telemetry across 48/80/120/160/220", () => {
    vi.stubEnv("HOME", "/Users/dev");
    const copy = getScreenCopy("en");
    const footer = new FooterBar(fullTelemetryState, createScreenTheme(false), copy, () => 24);

    // 160 & 220 cols: full metrics including R/W split, sparkline, μ/p10/p95/n20, TTFT, ctx, $.
    for (const width of [160, 220] as const) {
      const lines = footer.render(width);
      expect(lines).toHaveLength(3);
      expectWithinWidth(lines, width);
      for (const line of lines) {
        expect(line.startsWith("  ")).toBe(true);
        expect(visibleWidth(line)).toBeLessThanOrEqual(width - 2);
      }
      expect(lines[0]).toContain(
        "claude-opus-4 high (anthropic) · ~/Developer/penguin-harness-wt/tui",
      );
      expect(
        lines[0]!.endsWith("Redesign footer telemetry and live agents · feat/tui-footer"),
      ).toBe(true);
      expect(lines[1]).toContain("Read-only");
      expect(lines[1]).toContain("Ctrl+L model");
      expect(lines[1]).toContain("/ commands");
      expect(lines[1]).toContain("/permissions");
      expect(lines[1]!.endsWith("F1 help")).toBe(true);
      expect(lines[2]).toContain("↑785k");
      expect(lines[2]).toContain("↓15.3k");
      expect(lines[2]).toContain("R737k");
      expect(lines[2]).toContain("W48.3k");
      expect(lines[2]).toContain("CH 100%");
      expect(lines[2]).toMatch(/~261 tok\/s [▁▂▃▄▅▆▇█]{8}/);
      expect(lines[2]).toContain("μ331");
      expect(lines[2]).toContain("p10 267");
      expect(lines[2]).toContain("p95 410");
      expect(lines[2]).toContain("n20");
      expect(lines[2]).toContain("TTFT 339ms");
      expect(lines[2]).toContain("ctx66.6k/1M 7%");
      expect(lines[2]).toContain("$0.018");
      expect(lines[2]).not.toContain("18s");
    }

    // 120 cols: collapses speed distribution stats (μ/p10/p95/n20) while keeping R/W and sparkline.
    const at120 = footer.render(120);
    expect(at120).toHaveLength(3);
    expectWithinWidth(at120, 120);
    expect(at120[0]).toContain("claude-opus-4 high · ~/Developer/penguin-harness-wt/tui");
    expect(at120[1]!.endsWith("F1 help")).toBe(true);
    expect(at120[2]).toContain("↑785k");
    expect(at120[2]).toContain("R737k");
    expect(at120[2]).toContain("W48.3k");
    expect(at120[2]).toContain("CH 100%");
    expect(at120[2]).toMatch(/~261 tok\/s [▁▂▃▄▅▆▇█]{8}/);
    expect(at120[2]).toContain("TTFT 339ms");
    expect(at120[2]).toContain("ctx66.6k/1M 7%");
    expect(at120[2]).toContain("$0.018");
    expect(at120[2]).not.toContain("μ");
    expect(at120[2]).not.toContain("p10");
    expect(at120[2]).not.toContain("p95");
    expect(at120[2]).not.toContain("n20");

    // 80 cols: collapses R/W split and sparkline, retaining ↑/↓, CH, speed, TTFT, ctx, $.
    const at80 = footer.render(80);
    expect(at80).toHaveLength(3);
    expectWithinWidth(at80, 80);
    expect(at80[0]).toContain("claude-opus-4 high");
    expect(at80[0]).toContain("~/…/tui");
    expect(at80[0]).toContain("feat/tui-footer");
    expect(at80[1]).toContain("Read-only");
    expect(at80[1]!.endsWith("F1 help")).toBe(true);
    expect(at80[2]).toContain("↑785k");
    expect(at80[2]).toContain("↓15.3k");
    expect(at80[2]).not.toContain("R737k");
    expect(at80[2]).not.toContain("W48.3k");
    expect(at80[2]).not.toMatch(/[▁▂▃▄▅▆▇█]/);
    expect(at80[2]).toContain("CH 100%");
    expect(at80[2]).toContain("~261 tok/s");
    expect(at80[2]).toContain("TTFT 339ms");
    expect(at80[2]).toContain("ctx66.6k/1M 7%");
    expect(at80[2]).toContain("$0.018");

    // 48 cols: retains tok/s | CH | ctx% | $ on Row 3, and prioritizes model + path on Row 1.
    const at48 = footer.render(48);
    expect(at48).toHaveLength(3);
    expectWithinWidth(at48, 48);
    expect(at48[0]).toContain("claude-opus-4 high");
    expect(at48[0]).toContain("~/…/tui");
    expect(at48[1]).toContain("Read-only");
    expect(at48[1]!.endsWith("F1 help")).toBe(true);
    expect(at48[2]).toContain("~261 tok/s");
    expect(at48[2]).toContain("CH 100%");
    expect(at48[2]).toContain("ctx7%");
    expect(at48[2]).toContain("$0.018");
    expect(at48[2]).not.toContain("↑");
    expect(at48[2]).not.toContain("TTFT");
    expect(at48[2]).not.toMatch(/[▁▂▃▄▅▆▇█]/);

    // Extra-narrow Row 1 drops title and branch before path, keeping model + path visible.
    const narrow34 = footer.render(34);
    expectWithinWidth(narrow34, 34);
    expect(narrow34[0]).toContain("claude-opus-4");
    expect(narrow34[0]).toContain("tui");
    expect(narrow34[0]).not.toContain("feat/tui-footer");
  });

  it("distinguishes unknown — from true 0, marks estimates with ~ and partial billing with +, and gates quantiles behind real n20", () => {
    vi.stubEnv("HOME", "/Users/dev");
    const copy = getScreenCopy("en");
    const footer = new FooterBar(
      {
        agent: "default",
        model: "gpt-5",
        workspace: "/Users/dev/wt/tui",
        branch: "main",
        approvalMode: "read-only",
      },
      createScreenTheme(false),
      copy,
      () => 24,
    );

    // Unknown state renders clean right-anchored `ctx—  $—` without dash clutter or fake ctx0% / $0.00.
    const emptyRow = footer.render(160)[2]!;
    expect(emptyRow).toContain("ctx—");
    expect(emptyRow).toContain("$—");
    expect(emptyRow).not.toContain("↑—");
    expect(emptyRow).not.toContain("— tok/s");
    expect(emptyRow).not.toContain("ctx0%");
    expect(emptyRow).not.toContain("$0.00");
    expect(emptyRow).not.toMatch(/[▁▂▃▄▅▆▇█]/);
    expect(shortenWorkspacePath("/Users/dev")).toBe("~");

    // Partial usage with unknown R/W, cache hit, and cost marks missing fields explicitly with `—`.
    footer.update(
      {
        agent: "default",
        model: "gpt-5",
        usage: {
          inputTokens: 850,
          outputTokens: 50,
          contextTokens: 850,
          contextWindow: 1_000_000,
        },
      },
      "idle",
      copy,
    );
    const partialRow = footer.render(160)[2]!;
    expect(partialRow).toContain("↑850");
    expect(partialRow).toContain("↓50");
    expect(partialRow).toContain("R—");
    expect(partialRow).toContain("W—");
    expect(partialRow).toContain("last CH —");
    expect(partialRow).toContain("ctx850/1M 0%");
    expect(partialRow).toContain("$—");

    // Genuine zero values render explicitly as 0 / 0% / 0ms / $0.00, distinct from `—`.
    footer.update(
      {
        agent: "default",
        model: "gpt-5",
        usage: {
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
      },
      "idle",
      copy,
    );
    const zeroRow = footer.render(160)[2]!;
    expect(zeroRow).toContain("↑0");
    expect(zeroRow).toContain("↓0");
    expect(zeroRow).toContain("R0");
    expect(zeroRow).toContain("W0");
    expect(zeroRow).toContain("last CH 0%");
    expect(zeroRow).toContain("TTFT 0ms");
    expect(zeroRow).toContain("ctx0/1M 0%");
    expect(zeroRow).toContain("$0.00");
    expect(zeroRow).not.toContain("tok/s");

    // Stale context uses `~`, partial billing preserves `+`, and redundant totalTokens stays omitted.
    footer.update(
      {
        agent: "default",
        model: "gpt-5",
        usage: {
          contextTokens: 12_000,
          contextWindow: 200_000,
          contextStale: true,
          totalTokens: 50_000,
          costLabel: "$0.018+",
          speedTrend: [],
        },
      },
      "idle",
      copy,
    );
    const staleRow = footer.render(80)[2]!;
    expect(staleRow).toContain("ctx~12k/200k 6%");
    expect(staleRow).toContain("$0.018+");
    expect(staleRow).not.toContain("tokens 50k");

    // Sample count gating: <3 hides μ/p10/p95/n; 3..19 shows μ + real n<k> without p10/p95; 20 unlocks p10/p95/n20.
    const statsBase: UsageSummary = {
      tps: 52,
      tpsEstimated: false,
      ttftMs: 350,
      tpsMean: 46,
      tpsP10: 40,
      tpsP95: 58,
      speedTrend: [0, 40, 52],
    };
    footer.update({ agent: "default", model: "gpt-5", usage: statsBase }, "idle", copy);
    const twoSamples = footer.render(160)[2]!;
    expect(twoSamples).toContain("52 tok/s");
    expect(twoSamples).not.toContain("~52 tok/s");
    expect(twoSamples).toContain("TTFT 350ms");
    expect(twoSamples).not.toContain("μ46");
    expect(twoSamples).not.toContain("p10");
    expect(twoSamples).not.toContain("p95");
    expect(twoSamples).not.toContain("n2");

    footer.update(
      {
        agent: "default",
        model: "gpt-5",
        usage: { ...statsBase, speedTrend: TREND_20.slice(0, 12) },
      },
      "idle",
      copy,
    );
    const twelveSamples = footer.render(160)[2]!;
    expect(twelveSamples).toContain("μ46");
    expect(twelveSamples).toContain("n12");
    expect(twelveSamples).not.toContain("p10");
    expect(twelveSamples).not.toContain("p95");
    expect(twelveSamples).not.toContain("n20");

    footer.update(
      { agent: "default", model: "gpt-5", usage: { ...statsBase, speedTrend: TREND_20 } },
      "idle",
      copy,
    );
    const twentySamples = footer.render(160)[2]!;
    expect(twentySamples).toContain("μ46");
    expect(twentySamples).toContain("p10 40");
    expect(twentySamples).toContain("p95 58");
    expect(twentySamples).toContain("n20");
  });

  it("renders localized permission modes and semantic Row 1/Row 3 color palettes across dark, light, basic, and NO_COLOR", () => {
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

    // Row 1 has 4 distinct identity colors (gold model, green path, peach title, lavender branch).
    const dark160 = new FooterBar(fullTelemetryState, darkTheme, en, () => 24).render(160);
    const light160 = new FooterBar(fullTelemetryState, lightTheme, en, () => 24).render(160);
    const darkL1Codes = new Set(dark160[0]!.match(/\x1b\[[0-9;]*38;2;[0-9;]+m/g) ?? []);
    const lightL1Codes = new Set(light160[0]!.match(/\x1b\[[0-9;]*38;2;[0-9;]+m/g) ?? []);
    expect(darkL1Codes.size).toBe(4);
    expect(lightL1Codes.size).toBe(4);
    for (const code of darkL1Codes) expect(lightL1Codes.has(code)).toBe(false);

    // Row 3 has 4 distinct metric colors (mint green CH, cyan speed/spark/stats, lavender ctx, gold $)
    // while tokens and TTFT stay default foreground.
    const darkL3Codes = new Set(dark160[2]!.match(/\x1b\[[0-9;]*38;2;[0-9;]+m/g) ?? []);
    const lightL3Codes = new Set(light160[2]!.match(/\x1b\[[0-9;]*38;2;[0-9;]+m/g) ?? []);
    expect(darkL3Codes.size).toBe(4);
    expect(lightL3Codes.size).toBe(4);
    for (const code of darkL3Codes) expect(lightL3Codes.has(code)).toBe(false);
    expect(dark160[2]).toContain(darkTheme.footer.cacheHit("CH 100%"));
    expect(dark160[2]).toContain(darkTheme.footer.speed("~261 tok/s"));
    expect(dark160[2]).toContain(darkTheme.footer.context("ctx66.6k/1M 7%"));
    expect(dark160[2]).toContain(darkTheme.footer.cost("$0.018"));
    expect(dark160[2]).not.toContain("\x1b[2mTTFT 339ms");

    // zh locale uses localized `上次 CH` and settled `上次` speed labels at 160 cols.
    const zhSettled = new FooterBar(
      {
        ...fullTelemetryState,
        usage: { ...fullTelemetryState.usage!, tpsEstimated: false, tpsLast: true },
      },
      noColorTheme,
      zh,
      () => 24,
    ).render(160);
    expect(zhSettled[2]).toContain("上次 CH 100%");
    expect(zhSettled[2]).toContain("上次 261/s");
  });

  it("renders the live agents group, keeps waiting-approval signals on Row 2 and short Row 1, and caps rows on short/overlay modes", () => {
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
    expect(idleFull.join("\n")).not.toContain("reviewer");
    expect(idleFull).toHaveLength(6);
    // Row 2 retains waiting approval count alongside permission mode.
    expect(idleFull[4]).toContain("Read-only");
    expect(idleFull[4]).toContain("1 awaiting approval");

    // Short terminal (16..20 rows) caps agent group to 1 summary row + 2-row merged footer.
    rows = FOOTER_FULL_MIN_ROWS - 1;
    const shortLines = footer.render(80);
    expectWithinWidth(shortLines, 80);
    expect(shortLines[0]).toContain("3 running agents");
    expect(shortLines[0]).toContain("1 awaiting approval");
    expect(shortLines[0]).toContain("/tasks");
    expect(shortLines).toHaveLength(3);
    expect(shortLines[1]).toContain("claude-opus-4");
    expect(shortLines[1]).toContain("Read-only");

    // Short 48x17 terminal with an active child keeps /tasks, merged header, and Row 2 metrics.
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
    expect(shortNarrow[1]).toContain("claude-opus-4");
    expect(shortNarrow[1]).toContain("Read-only");
    expect(shortNarrow[2]).toContain("~62.4 tok/s");
    expect(shortNarrow[2]).toContain("ctx2%");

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
    const initial = footer.render(160);
    expect(footer.render(160)).toBe(initial);

    const mutations: readonly FooterState[] = [
      { ...base, title: "Updated title" },
      { ...base, branch: "feat/cache-check" },
      { ...base, approvalMode: "allow-all" },
      { ...base, usage: { ...baseUsage, cacheHitPercent: 91 } },
      { ...base, usage: { ...baseUsage, tps: 75, tpsEstimated: true } },
      { ...base, usage: { ...baseUsage, speedTrend: [20, 40, 80] } },
      { ...base, usage: { ...baseUsage, speedTrend: TREND_20 } },
      { ...base, usage: { ...baseUsage, ttftMs: 1200 } },
      { ...base, usage: { ...baseUsage, contextStale: true } },
      { ...base, usage: { ...baseUsage, costLabel: "$0.02+" } },
      {
        ...base,
        agents: [
          {
            id: "a1",
            label: "worker",
            task: "Audit auth",
            detail: "read_file a.ts",
            toolCount: 1,
            tokens: 400,
          },
        ],
      },
      {
        ...base,
        agents: [
          {
            id: "a1",
            label: "worker",
            task: "Audit auth",
            detail: "read_file a.ts",
            toolCount: 1,
            tokens: 400,
            startedAtMs: Date.now() - 12_000,
          },
        ],
      },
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
      const rendered = footer.render(160);
      expect(rendered).not.toBe(prev);
      expect(rendered.join("\n")).not.toBe(prev.join("\n"));
      prev = rendered;
    }

    const resizedW = footer.render(80);
    expect(resizedW).not.toBe(prev);
    expectWithinWidth(resizedW, 80);

    rows = FOOTER_TWO_ROW_MIN_ROWS - 1;
    const resizedH = footer.render(80);
    expect(resizedH).toHaveLength(1);
  });

  it("renders task + action at left, right-aligned dim-piped live elapsed/tools/tokens, waiting priority, CJK widths, and live ticks without transcript changes", () => {
    vi.useFakeTimers();
    const baseMs = Date.parse("2026-12-16T00:00:00.000Z");
    const skewNowMs = baseMs + 10 * 60 * 1000;
    vi.setSystemTime(skewNowMs);

    const en = getScreenCopy("en");
    const zh = getScreenCopy("zh");
    const colorTheme = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
    const plainTheme = createScreenTheme(false);

    // 1. Wide layout with color: left = label · task · action; right = elapsed | tools | tokens with dim " | ".
    const wideAgents: readonly FooterAgent[] = [
      {
        id: "a1",
        label: "researcher",
        task: "Audit auth middleware",
        detail: "read_file src/auth.ts",
        toolCount: 4,
        tokens: 12_400,
        startedAtMs: skewNowMs - 12_000,
      },
      {
        id: "a2",
        label: "deployer",
        task: "Deploy staging release",
        detail: "waiting approval: exec_command",
        toolCount: 3,
        tokens: 2_400,
        startedAtMs: skewNowMs - 65_000,
        waiting: true,
      },
    ];
    const colorFooter = new FooterBar(
      { agent: "default", model: "claude-opus-4", agents: wideAgents },
      colorTheme,
      en,
      () => 24,
      true,
    );
    const nonAgentBefore = colorFooter.render(100);
    const wideRows = colorFooter.renderAgents(100);
    expect(wideRows).toHaveLength(3);
    expectWithinWidth(wideRows, 100);
    // Waiting child sorts first, preserves task + waiting action, and right-aligns metrics flush to right gutter.
    const waitPlain = stripTerminalSequences(wideRows[1]!);
    const runPlain = stripTerminalSequences(wideRows[2]!);
    expect(visibleWidth(waitPlain)).toBe(98);
    expect(visibleWidth(runPlain)).toBe(98);
    expect(waitPlain).toContain(
      "deployer · Deploy staging release · waiting approval: exec_command",
    );
    expect(waitPlain.endsWith("1m5s | 3 tools | 2.4k tok")).toBe(true);
    expect(runPlain).toContain("researcher · Audit auth middleware · read_file src/auth.ts");
    expect(runPlain.endsWith("12s | 4 tools | 12.4k tok")).toBe(true);
    expect(wideRows[1]).toContain("\x1b[2m | \x1b[0m");
    expect(wideRows[2]).toContain("\x1b[2m | \x1b[0m");

    // 2. Live elapsed tick WITHOUT update() or transcript changes: same-second stays cached, next second advances,
    //    and non-agent footer rows stay completely cached when separateAgents=true.
    vi.advanceTimersByTime(400);
    expect(colorFooter.renderAgents(100)).toBe(wideRows);
    vi.advanceTimersByTime(3_000);
    const tickedRows = colorFooter.renderAgents(100);
    expect(tickedRows).not.toBe(wideRows);
    expect(stripTerminalSequences(tickedRows[1]!).endsWith("1m8s | 3 tools | 2.4k tok")).toBe(true);
    expect(stripTerminalSequences(tickedRows[2]!).endsWith("15s | 4 tools | 12.4k tok")).toBe(true);
    expect(colorFooter.render(100)).toBe(nonAgentBefore);

    // 3. Narrow 48-col layout: full waiting approval action takes priority over task and metrics; 56 cols keeps elapsed.
    const narrowWaitBar = new FooterBar(
      { agent: "default", model: "claude-opus-4", agents: [wideAgents[1]!] },
      plainTheme,
      en,
      () => 24,
      true,
    );
    const narrowWaitRows = narrowWaitBar.renderAgents(48);
    expectWithinWidth(narrowWaitRows, 48);
    expect(narrowWaitRows[1]).toContain("deployer");
    expect(narrowWaitRows[1]).toContain("waiting approval: exec_command");
    expect(narrowWaitRows[1]).not.toContain("Deploy staging");
    expect(narrowWaitRows[1]).not.toContain("1m8s");
    const widerWaitRows = narrowWaitBar.renderAgents(56);
    expectWithinWidth(widerWaitRows, 56);
    expect(widerWaitRows[1]).toContain("waiting approval: exec_command");
    expect(widerWaitRows[1]!.endsWith("1m8s")).toBe(true);

    // 4. End-to-end transcript projection -> FooterBar tick under clock skew with zero transcript mutation.
    const at = <M extends { timestamp: string }>(offsetMs: number, msg: M): M => ({
      ...msg,
      timestamp: new Date(baseMs + offsetMs).toISOString(),
    });
    const tr = new Transcript();
    tr.handle(
      withOrigin(
        at(0, userText("Caller agent: default_agent. Inspect auth flow", "parent_agent")),
        "sess-tick-1",
      ),
    );
    tr.handle(
      withOrigin(
        at(
          15_000,
          toolCall({
            name: "read_file",
            arguments: JSON.stringify({ file_path: "src/auth.ts" }),
            toolCallId: "tick-1",
          }),
        ),
        "sess-tick-1",
      ),
    );
    tr.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: "sess-tick-1", subagentId: "auditor", running: true }],
    });
    const projected = projectFooterAgents(tr, "en");
    const embeddedFooter = new FooterBar(
      { agent: "default", model: "claude-opus-4", agents: projected },
      plainTheme,
      en,
      () => 24,
    );
    const beforeTick = embeddedFooter.render(90);
    expect(beforeTick[1]).toContain("auditor · Inspect auth flow · read_file src/auth.ts");
    expect(beforeTick[1]!.endsWith("15s | 1 tool")).toBe(true);
    vi.advanceTimersByTime(4_000);
    // No transcript mutation, no projectFooterAgents call, no footer.update() call -> elapsed ticks to 19s.
    expect(projectFooterAgents(tr, "en")).toBe(projected);
    const afterTick = embeddedFooter.render(90);
    expect(afterTick[1]!.endsWith("19s | 1 tool")).toBe(true);

    // 5. CJK widths, sanitization, waiting priority, and NO_COLOR across 48/60/80 cols.
    const zhAgents: readonly FooterAgent[] = [
      {
        id: "zh-wait",
        label: "安全审查",
        task: "检查\x1b]0;PWN\x07鉴权中间件并补充测试\u202e",
        detail: "等待审批：exec_command",
        toolCount: 4,
        tokens: 8_200,
        startedAtMs: Date.now() - 25_000,
        waiting: true,
      },
      {
        id: "zh-run",
        label: "代码分析",
        task: "梳理底部状态栏与子代理布局逻辑",
        detail: "思考中",
        toolCount: 2,
        tokens: 3_500,
        startedAtMs: Date.now() - 9_000,
      },
    ];
    const zhFooter = new FooterBar(
      { agent: "default", model: "claude-opus-4", agents: zhAgents },
      plainTheme,
      zh,
      () => 24,
      true,
    );
    for (const width of [48, 60, 80] as const) {
      const rowsZh = zhFooter.renderAgents(width);
      expect(rowsZh).toHaveLength(3);
      for (const line of rowsZh) {
        expect(line).not.toMatch(ANSI_SGR_RE);
        expect(line).not.toMatch(/PWN|\u202e/);
        expect(visibleWidth(line)).toBeLessThanOrEqual(width - 2);
      }
      expect(rowsZh[1]).toContain("安全审查");
      expect(rowsZh[1]).toContain("等待审批");
      expect(rowsZh[2]).toContain("代码分析");
    }
    const zh80 = zhFooter.renderAgents(80);
    expect(zh80[1]!.endsWith("25s | 4 次工具 | 8.2k tok")).toBe(true);
    expect(zh80[2]).toContain("思考中");
    expect(zh80[2]!.endsWith("9s | 2 次工具 | 3.5k tok")).toBe(true);
  });
});
