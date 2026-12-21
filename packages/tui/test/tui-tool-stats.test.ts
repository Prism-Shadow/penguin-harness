/**
 * Behavior tests for single-line tool stats formatting (`renderToolStats`).
 *
 * Scenarios:
 * - Given live, settled, background, file, search, MCP, and subagent tool metrics, when rendered,
 *   then status/outcome and elapsed stay grouped left, distinct semantic groups separate with
 *   subdued ASCII `" | "` (never dots or leading/trailing pipes), and live numeric fields stay
 *   column-aligned across ticks.
 * - Given finite positive `estimatedOutputTokens` on eligible phases, when rendered, then a
 *   compact `ctx ~<n> tok` estimate is right-aligned with `theme.footer.context` styling, while
 *   non-positive/non-finite values, waiting/approval phases, and denied/forbidden calls omit it.
 * - Given narrow widths across en, zh, and NO_COLOR, when rendered, then lower-priority whole
 *   fields omit before dropping context, status/exit remains paramount, and output stays a single
 *   width-bounded line compatible with `normalizeStatsRow`.
 */
import { stripTerminalSequences as strip, visibleWidth } from "@earendil-works/pi-tui";
import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import { describe, expect, it } from "vitest";
import { createScreenTheme } from "../src/screen/theme.js";
import { createToolHighlightPalette } from "../src/screen/tool-highlight.js";
import {
  renderInlineToolStats,
  renderToolStats,
  renderToolStatsWithHint,
} from "../src/screen/tool-stats.js";
import { normalizeStatsRow } from "../src/screen/tool-surface.js";

const color = createScreenTheme(true, { colorDepth: "truecolor", appearance: "dark" });
const colorLight = createScreenTheme(true, { colorDepth: "truecolor", appearance: "light" });
const color256Dark = createScreenTheme(true, { colorDepth: "256", appearance: "dark" });
const color256Light = createScreenTheme(true, { colorDepth: "256", appearance: "light" });
const basic = createScreenTheme(true, { colorDepth: "basic", appearance: "dark" });
const plain = createScreenTheme(false);
const darkPal = createToolHighlightPalette(color);
const lightPal = createToolHighlightPalette(colorLight);
const pal256Dark = createToolHighlightPalette(color256Dark);
const pal256Light = createToolHighlightPalette(color256Light);
type P = Partial<ToolCallMetrics>;
const BASE = {
  key: "m:1",
  toolCallId: "c1",
  entryId: 1,
  name: "exec_command",
  category: "command",
  phase: "completed",
  isLive: false,
  fromReplay: false,
  elapsedMs: null,
  outputState: "never",
  hasOutput: false,
  lastOutputAgeMs: null,
  rateBytesPerSec: null,
  receivedOutputBytes: 0,
  approvalPending: false,
} satisfies ToolCallMetrics;

const r = (o: P, loc: "en" | "zh" = "en", th = plain, w = 90) =>
  renderToolStats({ ...BASE, ...o }, w, th, loc);
const rc = (o: P, loc: "en" | "zh" = "en") => r(o, loc, color);
const live = (ms: number, rate: number | null, age: number | null, x?: P): P => ({
  phase: "running",
  isLive: true,
  outputState: "streaming",
  hasOutput: true,
  elapsedMs: ms,
  rateBytesPerSec: rate,
  lastOutputAgeMs: age,
  ...x,
});
const ex = (exitCode: number, elapsedMs: number, rawOutputBytes?: number, x?: P): P => ({
  phase: "exited",
  elapsedMs,
  command: { exitCode, background: false, ...(rawOutputBytes ? { rawOutputBytes } : {}) },
  ...x,
});

const hasEdgeOrDoublePipe = (line: string): boolean => {
  const trimmed = strip(line).trim();
  return trimmed.startsWith("|") || trimmed.endsWith("|") || /\|\s*\|/.test(trimmed);
};

describe("renderToolStats", () => {
  it("renders live phase, elapsed, rate, age/never/unknown with pipe-separated groups and semantic colors", () => {
    // Given live running, quiet, awaiting-approval, never-output, and replay metrics
    // When rendered in English and Chinese with color and plain themes
    // Then status and elapsed stay grouped left, distinct groups separate with subdued " | " (no dots), and semantic colors apply
    const en = rc(live(1_400, 12_288, 400));
    expect(en).toContain(darkPal.command("running"));
    expect(en).toContain(darkPal.muted(" 1.4s"));
    expect(en).toContain(darkPal.muted(" | "));
    expect(en).toContain("\x1b[38;2;116;199;212m 12 KiB/s\x1b[0m");
    expect(en).not.toContain("\x1b[2m");
    expect(strip(en)).toBe("  running   1.4s |  12 KiB/s | last  0s ago");
    expect(strip(en)).not.toContain("·");

    const q = rc(live(12_300, 0, 6_200, { phase: "quiet", outputState: "quiet" }), "zh");
    expect(q).toContain(darkPal.warn("静默"));
    expect(q).toContain(darkPal.warn("最近输出  6s 前"));
    expect(q).not.toContain("\x1b[2m");
    expect(strip(q)).toBe("  静默  12.3s |     0 B/s | 最近输出  6s 前");

    const stale = rc(
      live(40_000, 0, 35_000, {
        phase: "awaiting_approval",
        approvalPending: true,
        estimatedOutputTokens: 1_200,
      }),
    );
    expect(stale).toContain(darkPal.warnStrong("awaiting approval"));
    expect(strip(stale)).toBe("  awaiting approval");

    const never = r({ phase: "running", isLive: true, elapsedMs: 2_300 });
    expect(never).toBe("  running   2.3s | no output");

    const rep = live(5_000, null, null, { phase: "quiet", outputState: "quiet", fromReplay: true });
    expect(r(rep, "zh")).toBe("  静默   5.0s | 最近输出 —");
  });

  it("keeps live columns and right-aligned context estimate aligned without flicker across width boundaries", () => {
    // Given a live command whose elapsed, rate, age, and estimatedOutputTokens update across ticks
    // When rendered at wide (90 cols) and boundary widths (57, 58, 59 cols) with 1.1 KiB/s rate
    // Then pipe columns, ctx label start, and visible fields stay stable without flickering last-output age
    const a = r(live(400, 0, 0));
    const b = r(live(12_700, 25_600, 14_000));
    expect(visibleWidth(a)).toBe(visibleWidth(b));
    expect(a.indexOf("|")).toBeGreaterThan(0);
    expect(a.indexOf("|")).toBe(b.indexOf("|"));
    expect(a.lastIndexOf("|")).toBe(b.lastIndexOf("|"));

    const liveRate = 1_126; // 1.1 KiB/s
    const samples = [1, 42, 999, 1_000, 1_200, 2_000, 12_300, 100_000];
    for (const width of [57, 58, 59, 90]) {
      const rendered = samples.map((estimatedOutputTokens) =>
        r(live(1_400, liveRate, 0, { estimatedOutputTokens }), "en", plain, width),
      );
      const hasLastFlags = new Set(rendered.map((line) => line.includes("last  0s ago")));
      expect(hasLastFlags.size).toBe(1);
      if (width <= 58) {
        expect(hasLastFlags.has(false)).toBe(true);
      } else {
        expect(hasLastFlags.has(true)).toBe(true);
      }
      const ctxStarts = new Set(rendered.map((line) => line.indexOf("ctx ")));
      expect(ctxStarts.size).toBe(1);
      expect([...ctxStarts][0]).toBeGreaterThan(0);
      const firstPipes = new Set(rendered.map((line) => line.indexOf("|")));
      expect(firstPipes.size).toBe(1);
      for (const line of rendered) {
        expect(visibleWidth(line)).toBe(width);
        expect(line.endsWith(" tok")).toBe(true);
        expect(hasEdgeOrDoublePipe(line)).toBe(false);
        expect(line).not.toContain("\n");
      }
    }

    // Given waiting/approval and denied/forbidden phases even with positive estimatedOutputTokens
    // When rendered
    // Then timers and context estimates are suppressed
    for (const phase of [
      "preparing",
      "awaiting_approval",
      "approved",
      "denied",
      "forbidden",
    ] as const) {
      const approvalPending = phase === "awaiting_approval";
      const out = r({
        phase,
        approvalPending,
        elapsedMs: 9_500,
        rateBytesPerSec: 4_096,
        estimatedOutputTokens: 1_200,
      });
      expect(out).not.toMatch(/\d+s|KiB\/s|ago|ctx|tok/);
    }
    expect(r({ phase: "awaiting_approval", approvalPending: true }, "zh")).toBe("  等待批准");
  });

  it("renders settled outcomes, neutral rg exit 1, file/search/MCP/subagent, and right-aligned ctx estimate", () => {
    // Given settled command, search, background, file edit/write/read, MCP, subagent, and unknown metrics
    // When rendered with and without positive estimatedOutputTokens
    // Then outcome + elapsed group left, semantic groups use " | ", and finite positive estimates right-align in footer context color
    const ok = rc(ex(0, 1_240, 4_300, { rateBytesPerSec: 8_192, estimatedOutputTokens: 1_200 }));
    expect(ok).toContain(darkPal.pass("exit 0"));
    expect(ok).toContain(darkPal.muted("1.2s"));
    expect(ok).toContain(darkPal.muted("4.2 KiB"));
    expect(ok).toContain(darkPal.muted(" | "));
    expect(ok).toContain(color.footer.context("ctx ~1.2k tok"));
    expect(ok).not.toContain("\x1b[2m");
    expect(visibleWidth(ok)).toBe(90);
    expect(strip(ok).startsWith("  exit 0  1.2s | 4.2 KiB")).toBe(true);
    expect(strip(ok).endsWith("  ctx ~1.2k tok")).toBe(true);

    const okNoCtx = rc(ex(0, 1_240, 4_300, { rateBytesPerSec: 8_192 }));
    expect(strip(okNoCtx)).toBe("  exit 0  1.2s | 4.2 KiB");

    const rgRes = { kind: "search", unit: "matches", count: 0 } as const;
    const rg = rc(ex(1, 18, undefined, { category: "search", result: rgRes }));
    expect(rg).toContain(darkPal.muted("exit 1"));
    expect(rg).not.toContain(darkPal.fail("exit 1"));
    expect(rg).not.toContain("\x1b[31m");
    expect(strip(rg)).toBe("  exit 1  18ms | 0 matches");

    const failSearch = rc(ex(1, 25, undefined, { category: "search" }));
    expect(failSearch).toContain(darkPal.fail("exit 1"));
    expect(failSearch).not.toContain("\x1b[31m");

    const failCmd = rc(ex(1, 50, 2_048));
    expect(failCmd).toContain(darkPal.fail("exit 1"));
    expect(failCmd).toContain(darkPal.muted("50ms"));
    expect(failCmd).toContain(darkPal.muted("2 KiB"));
    expect(failCmd).not.toContain("\x1b[31m");
    expect(failCmd).not.toContain("\x1b[2m");

    const bg = { background: true, processId: "proc-7a", rawOutputBytes: 2_048 };
    const bgM = live(60_000, null, 0, {
      phase: "background",
      isLive: false,
      outputState: "settled",
      command: bg,
    });
    expect(r(bgM)).toBe("  background  1m | proc-7a | 2 KiB");
    expect(r(bgM, "zh")).toBe("  后台运行  1m | proc-7a | 2 KiB");

    const diff = { addedLines: 5, removedLines: 2 };
    const edit = rc({ elapsedMs: 14, result: { kind: "file_edit", replacements: 2, diff } });
    expect(edit).toContain(darkPal.diffAdd("+5"));
    expect(edit).toContain(darkPal.diffRemove("-2"));
    expect(strip(edit)).toBe("  14ms | 2 edits  +5 -2");

    const wr = { kind: "file_write", action: "created", lines: 20, bytes: 512 } as const;
    expect(r({ elapsedMs: 9, result: wr })).toBe("  created  9ms | 20 lines | 512 B");

    const rd = { kind: "file_read", lines: 120, totalLines: 400, hasMore: true } as const;
    expect(r({ elapsedMs: 8, result: rd }, "zh")).toBe("  8ms | 120/400 行");

    const mcp = { server: "gh", tool: "s" };
    const m0: P = { category: "mcp", phase: "waiting_remote", isLive: true, elapsedMs: 2_100, mcp };
    expect(r(m0)).toBe("  waiting remote   2.1s | no output | MCP gh/s");

    const subagent = {
      sessionId: "sub-9",
      running: true,
      activeToolCount: 2,
      pendingApprovalCount: 1,
      lastActivityAgeMs: 1_000,
      background: false,
    };
    const subRow = r(live(4_500, null, null, { category: "subagent", subagent }));
    expect(subRow).toBe(
      "  running   4.5s | 1 awaiting approval | 2 active tools | active  1s ago | sub-9",
    );

    expect(r({ category: "other" })).toBe("");

    // Given non-positive or non-finite estimatedOutputTokens
    // When rendered
    // Then no context estimate is emitted
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(r(ex(0, 10, undefined, { estimatedOutputTokens: bad }))).toBe("  exit 0  10ms");
      expect(r({ category: "other", estimatedOutputTokens: bad })).toBe("");
    }

    // Given a settled tool with only a positive estimatedOutputTokens value (no left fields)
    // When rendered and normalized via normalizeStatsRow
    // Then context renders right-aligned cleanly within the inner width
    const onlyCtx = r({ category: "other", estimatedOutputTokens: 0.4 }, "en", plain, 40);
    expect(visibleWidth(onlyCtx)).toBe(40);
    expect(onlyCtx.startsWith("  ")).toBe(true);
    expect(onlyCtx.endsWith("ctx ~1 tok")).toBe(true);
    expect(visibleWidth(normalizeStatsRow(onlyCtx))).toBe(38);
  });

  it("omits lower-priority whole fields on narrow widths before dropping context across en, zh, and NO_COLOR", () => {
    // Given settled command, live zh quiet, and file_edit metrics with positive estimatedOutputTokens
    // When rendered across progressively narrower widths
    // Then lower-priority whole fields omit first while keeping status/exit paramount and context intact until unavoidable
    const cmd = ex(0, 1_240, 4_300, {
      mcp: { server: "gh", tool: "run" },
      estimatedOutputTokens: 1_200,
    });
    expect(r(cmd, "en", plain, 42)).toBe("  exit 0  1.2s | 4.2 KiB     ctx ~1.2k tok");
    expect(r(cmd, "en", plain, 32)).toBe("  exit 0  1.2s     ctx ~1.2k tok");
    expect(r(cmd, "en", plain, 25)).toBe("  exit 0    ctx ~1.2k tok");
    expect(r(cmd, "en", plain, 20)).toBe("  exit 0  1.2s");
    expect(r(cmd, "en", plain, 10)).toBe("  exit 0");

    // Failed + exit 2 drops redundant "failed" before dropping "exit 2" or context on tight widths.
    const failExit = ex(2, 100, 64, { phase: "failed", estimatedOutputTokens: 1_200 });
    expect(r(failExit, "en", plain, 30)).toBe("  exit 2  100ms  ctx ~1.2k tok");
    expect(r(failExit, "en", plain, 24)).toBe("  exit 2   ctx ~1.2k tok");
    expect(r(failExit, "en", plain, 10)).toBe("  exit 2");

    // Zh live quiet drops lower-priority output age and rate before dropping fixed-width context.
    const zhQuiet = live(12_300, 0, 6_200, {
      phase: "quiet",
      outputState: "quiet",
      estimatedOutputTokens: 1_200,
    });
    expect(r(zhQuiet, "zh", plain, 36)).toBe("  静默  12.3s         ctx  ~1.2k tok");
    expect(r(zhQuiet, "zh", plain, 24)).toBe("  静默    ctx  ~1.2k tok");
    expect(r(zhQuiet, "zh", plain, 18)).toBe("  静默  12.3s");

    // File edit drops replacement count before diff and context.
    const edit = {
      elapsedMs: 14,
      result: { kind: "file_edit", replacements: 2, diff: { addedLines: 5, removedLines: 2 } },
      estimatedOutputTokens: 90,
    } as const;
    expect(r(edit, "en", plain, 28)).toBe("  14ms | +5 -2   ctx ~90 tok");
    expect(r(edit, "en", plain, 21)).toBe("  14ms    ctx ~90 tok");
    expect(r(edit, "en", plain, 16)).toBe("  14ms | +5 -2");

    for (const loc of ["en", "zh"] as const) {
      for (const th of [color, plain]) {
        for (let w = 3; w <= 64; w += 1) {
          for (const sample of [cmd, zhQuiet, edit]) {
            const out = r(sample, loc, th, w);
            expect(visibleWidth(out)).toBeLessThanOrEqual(w);
            expect(out).not.toContain("\n");
            expect(strip(out)).not.toContain("·");
            expect(hasEdgeOrDoublePipe(out)).toBe(false);
            if (!th.colorEnabled) expect(out).not.toContain("\x1b");
          }
        }
      }
    }
  });

  it("places inline collapse hint before right-aligned context when all fit and returns null on narrow", () => {
    // Given settled and live metrics with positive estimatedOutputTokens and an expand/collapse hint
    // When rendered via renderToolStatsWithHint at wide (120) vs narrow (44) widths
    // Then wide places the hint inline before right-aligned ctx on one line, and narrow returns null for fallback
    const settled = { ...BASE, ...ex(0, 1_240, 4_300, { estimatedOutputTokens: 1_200 }) };
    const wide = renderToolStatsWithHint(settled, "Ctrl+O to collapse", 120, color, "en");
    expect(wide).not.toBeNull();
    expect(visibleWidth(wide!)).toBe(120);
    expect(strip(wide!).startsWith("  exit 0  1.2s | 4.2 KiB | Ctrl+O to collapse  ")).toBe(true);
    expect(strip(wide!).endsWith("  ctx ~1.2k tok")).toBe(true);
    expect(wide!).toContain(color.footer.context("ctx ~1.2k tok"));
    expect(wide!).not.toContain("\x1b[2m");

    const narrow = renderToolStatsWithHint(settled, "Ctrl+O to collapse", 44, plain, "en");
    expect(narrow).toBeNull();

    // Context-only metrics place hint left and ctx right without a leading pipe.
    const ctxOnly = { ...BASE, category: "other" as const, estimatedOutputTokens: 450 };
    const ctxOnlyHint = renderToolStatsWithHint(ctxOnly, "Ctrl+O to collapse", 60, plain, "en");
    expect(ctxOnlyHint).not.toBeNull();
    expect(ctxOnlyHint!.startsWith("  Ctrl+O to collapse  ")).toBe(true);
    expect(ctxOnlyHint!.endsWith("  ctx ~450 tok")).toBe(true);
    expect(hasEdgeOrDoublePipe(ctxOnlyHint!)).toBe(false);
  });

  it("sanitizes untrusted metadata, honors NO_COLOR, and never exceeds width", () => {
    // Given metrics with hostile ANSI/control sequences in signal and MCP names
    // When rendered across narrow to wide widths in en/zh with color and NO_COLOR
    // Then untrusted sequences are stripped and every rendered row stays strictly within width
    const command = { signal: "\x1b[31mSIGTERM\x1b]8;;x\x07\r\nfoo\u202e", background: false };
    const mcp = { server: "s\x1b[2J", tool: "t\n1" };
    const dirty = r({ phase: "signaled", elapsedMs: 300, command, mcp });
    expect(dirty).not.toMatch(/[\x1b\r\n\u202e]/);
    expect(dirty).toContain("signal SIGTERM foo");
    expect(dirty).toContain("MCP s/t 1");
    expect(dirty).toBe("  signal SIGTERM foo  300ms | MCP s/t 1");

    const sample = live(8_400, 15_360, 2_000, { estimatedOutputTokens: 1_200 });
    for (const loc of ["en", "zh"] as const) {
      expect(r(sample, loc, plain, 2)).toBe("");
      for (const w of [3, 5, 10, 16, 24, 36, 80]) {
        const out = r(sample, loc, color, w);
        const noColor = r(sample, loc, plain, w);
        expect(visibleWidth(out)).toBeLessThanOrEqual(w);
        expect(visibleWidth(noColor)).toBeLessThanOrEqual(w);
        expect(noColor).not.toContain("\x1b");
        expect(hasEdgeOrDoublePipe(out)).toBe(false);
        if (out) expect(out.startsWith("  ")).toBe(true);
      }
    }
  });

  it("uses contrast-safe palette on truecolor/256 dark & light and preserves basic/NO_COLOR alignment", () => {
    // Given settled ok/fail and live metrics with positive estimatedOutputTokens
    // When rendered across truecolor, 256, basic, and NO_COLOR themes in dark and light appearances
    // Then rich palettes avoid raw ANSI 2/31, context uses theme.footer.context with WCAG AA contrast, and alignment matches plain text
    const okRow = ex(0, 1_240, 4_300, { estimatedOutputTokens: 1_200 });
    const failRow = ex(1, 320, 2_048, { estimatedOutputTokens: 320 });
    const liveRow = live(1_400, 12_288, 6_200, { estimatedOutputTokens: 1_200 });

    const lightOk = r(okRow, "en", colorLight);
    const lightFail = r(failRow, "en", colorLight);
    expect(lightOk).toContain(lightPal.pass("exit 0"));
    expect(lightOk).toContain(lightPal.muted("1.2s"));
    expect(lightOk).toContain(colorLight.footer.context("ctx ~1.2k tok"));
    expect(lightFail).toContain(lightPal.fail("exit 1"));
    expect(lightFail).toContain(lightPal.muted("2 KiB"));
    expect(lightFail).not.toMatch(/\x1b\[(?:2|31)m/);

    const d256Fail = r(failRow, "en", color256Dark);
    const l256Fail = r(failRow, "en", color256Light);
    expect(d256Fail).toContain(pal256Dark.fail("exit 1"));
    expect(d256Fail).toContain(pal256Dark.muted("320ms"));
    expect(d256Fail).toContain(color256Dark.footer.context("ctx ~320 tok"));
    expect(d256Fail).not.toMatch(/\x1b\[(?:2|31)m/);
    expect(l256Fail).toContain(pal256Light.fail("exit 1"));
    expect(l256Fail).toContain(pal256Light.muted("320ms"));
    expect(l256Fail).toContain(color256Light.footer.context("ctx ~320 tok"));
    expect(l256Fail).not.toMatch(/\x1b\[(?:2|31)m/);

    const basicOk = r(okRow, "en", basic);
    const basicFail = r(failRow, "en", basic);
    const basicLive = r(liveRow, "en", basic);
    expect(basicOk).toContain("\x1b[32mexit 0\x1b[0m");
    expect(basicOk).toContain("\x1b[2m1.2s\x1b[0m");
    expect(basicOk).toContain(basic.footer.context("ctx ~1.2k tok"));
    expect(basicFail).toContain("\x1b[31mexit 1\x1b[0m");
    expect(basicLive).toContain("\x1b[36mrunning\x1b[0m");
    expect(basicLive).toContain("\x1b[33mlast  6s ago\x1b[0m");

    for (const sample of [okRow, failRow, liveRow]) {
      const expected = r(sample, "en", plain);
      for (const th of [color, colorLight, color256Dark, color256Light, basic, plain]) {
        const rendered = r(sample, "en", th);
        expect(strip(rendered)).toBe(expected);
        expect(visibleWidth(rendered)).toBe(visibleWidth(expected));
      }
    }

    const lum = (r8: number, g8: number, b8: number) =>
      [r8, g8, b8]
        .map((c) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        })
        .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const contrast = (
      fg: readonly [number, number, number],
      bg: readonly [number, number, number],
    ) => {
      const [l1, l2] = [lum(...fg), lum(...bg)].sort((a, b) => b - a);
      return (l1! + 0.05) / (l2! + 0.05);
    };
    const parseRgb = (s: string): readonly [number, number, number] => {
      const m = /\x1b\[(?:1;)?38;2;(\d+);(\d+);(\d+)m/.exec(s);
      expect(m).not.toBeNull();
      return [Number(m![1]), Number(m![2]), Number(m![3])];
    };
    const darkOkBg = [0x22, 0x30, 0x2a] as const;
    const darkFailBg = [0x38, 0x26, 0x2a] as const;
    const darkOkRendered = r(okRow, "en", color);
    const darkFailRendered = r(failRow, "en", color);
    expect(contrast(parseRgb(darkOkRendered), darkOkBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(parseRgb(darkFailRendered), darkFailBg)).toBeGreaterThanOrEqual(4.5);
    const mutedRgb = parseRgb(darkPal.muted("1.2s"));
    expect(contrast(mutedRgb, darkOkBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mutedRgb, darkFailBg)).toBeGreaterThanOrEqual(4.5);
    const ctxRgb = parseRgb(color.footer.context("ctx ~1.2k tok"));
    expect(contrast(ctxRgb, darkOkBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ctxRgb, darkFailBg)).toBeGreaterThanOrEqual(4.5);
  });

  it("formats tight inline metric groups with muted pipes and stable active reserved widths across en/zh ticks", () => {
    const ok = renderInlineToolStats(
      { ...BASE, ...ex(0, 1_240, 4_300, { estimatedOutputTokens: 1_200 }) },
      color,
      "en",
    );
    expect(ok).not.toBeNull();
    expect(strip(ok!.styled)).toBe("exit 0  1.2s | 4.2 KiB | ctx ~1.2k tok");
    expect(ok!.styled).toContain(darkPal.pass("exit 0"));
    expect(ok!.styled).toContain(darkPal.muted(" | "));
    expect(ok!.styled).toContain(color.footer.context("ctx ~1.2k tok"));
    expect(ok!.styled).not.toContain("\x1b[2m");
    expect(ok!.width).toBe(visibleWidth(strip(ok!.styled)));
    expect(ok!.reservedWidth).toBe(ok!.width);
    expect(hasEdgeOrDoublePipe(ok!.styled)).toBe(false);

    const fail = renderInlineToolStats({ ...BASE, ...ex(2, 70, 64) }, plain, "en");
    expect(fail).toEqual({ styled: "exit 2  70ms | 64 B", width: 19, reservedWidth: 19 });

    const ctxOnly = renderInlineToolStats(
      { ...BASE, category: "other", estimatedOutputTokens: 0.4 },
      plain,
      "en",
    );
    expect(ctxOnly).toEqual({ styled: "ctx ~1 tok", width: 10, reservedWidth: 10 });
    expect(renderInlineToolStats({ ...BASE, category: "other" }, plain, "en")).toBeNull();

    const zhOk = renderInlineToolStats(
      { ...BASE, ...ex(0, 140, 512, { estimatedOutputTokens: 1_200 }) },
      plain,
      "zh",
    );
    expect(zhOk!.styled).toBe("退出 0  140ms | 512 B | ctx ~1.2k tok");
    expect(zhOk!.width).toBe(visibleWidth(zhOk!.styled));
    expect(zhOk!.reservedWidth).toBe(zhOk!.width);

    const activeTicks: P[] = [
      { phase: "preparing", isLive: true },
      { phase: "awaiting_approval", approvalPending: true, isLive: true },
      { phase: "running", isLive: true, elapsedMs: 0, outputState: "never", hasOutput: false },
      live(400, 2_048, 0, { estimatedOutputTokens: 512 }),
      live(5_600, 0, 5_000, { phase: "quiet", outputState: "quiet", estimatedOutputTokens: 512 }),
      live(600_000, 122_880, 59_000, { estimatedOutputTokens: 123_400 }),
    ];
    for (const loc of ["en", "zh"] as const) {
      const results = activeTicks.map((tick) =>
        renderInlineToolStats({ ...BASE, ...tick }, plain, loc),
      );
      const reserves = new Set(results.map((res) => res!.reservedWidth));
      expect(reserves.size).toBe(1);
      for (const res of results) {
        expect(res).not.toBeNull();
        expect(res!.styled).not.toContain("\x1b");
        expect(res!.width).toBe(visibleWidth(res!.styled));
        expect(res!.reservedWidth).toBeGreaterThanOrEqual(res!.width);
        expect(hasEdgeOrDoublePipe(res!.styled)).toBe(false);
      }
    }
  });
});
