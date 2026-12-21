/**
 * Integration tests for Pi-style tool call block layout in the TUI transcript.
 *
 * Scenarios:
 * - Given pending, live, settled, and failed shell commands, when rendered, then `$ <shell>` leads
 *   without explanation, short headers place the single metrics group tight and right-aligned on
 *   the first line with muted `" | "` and no duplicate footer or internal blank rows, and omission
 *   hint precedes up to 5 output lines.
 * - Given long collapsed commands and consecutive tool blocks, when rendered, then commands cap at
 *   3 rows, retain the fallback stats row with zero data loss, and keep visual blank-line
 *   separation between blocks.
 * - Given short and narrow CJK tools with `estimatedOutputTokens`, when rendered, then short
 *   headers inline cleanly within width while narrow/wrapped calls fall back to the stats row with
 *   lower-priority bytes omitting before context within strict column bounds.
 * - Given `NO_COLOR` mode, when rendered, then zero ANSI escapes are emitted while preserving
 *   compact first-line right-aligned metrics and outer block separation.
 * - Given expanded (`Ctrl+O`) tools with `estimatedOutputTokens`, when rendered at 120 cols vs
 *   narrow widths, then `Ctrl+O to collapse` shares the single bottom row before right-aligned
 *   context when all fit and falls back cleanly on narrow widths; grouped reads reveal individual
 *   estimates on `Ctrl+O`.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import {
  partialToolCallOutput,
  toolCall,
  toolCallOutput,
  type AmspRecord,
  type ToolOutputCommandMeta,
  type ToolStatus,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Transcript, type ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import { getTuiCopy } from "../src/copy.js";
import { projectTranscriptItems } from "../src/projection.js";
import { getScreenCopy } from "../src/screen/copy.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { ScreenLocale, TranscriptItem } from "../src/screen/types.js";

const T0 = Date.parse("2026-01-01T00:00:00.000Z");
const at = <T extends AmspRecord>(rec: T, offsetMs: number): T => ({
  ...rec,
  timestamp: new Date(T0 + offsetMs).toISOString(),
});

const callRec = (
  toolCallId: string,
  name: string,
  args: Record<string, unknown>,
  offsetMs: number,
) => at(toolCall({ toolCallId, name, arguments: JSON.stringify(args) }), offsetMs);

const partialOut = (
  toolCallId: string,
  eventType: "start" | "delta" | "stop",
  output: string,
  offsetMs: number,
) => at(partialToolCallOutput({ toolCallId, eventType, output }), offsetMs);

const doneOut = (
  toolCallId: string,
  output: string,
  status: ToolStatus,
  offsetMs: number,
  command?: ToolOutputCommandMeta,
) =>
  at(
    toolCallOutput({ toolCallId, output, status, ...(command !== undefined ? { command } : {}) }),
    offsetMs,
  );

function createStubTerminal(columns = 88, rows = 30): Terminal & { send: (data: string) => void } {
  let onInput: ((data: string) => void) | undefined;
  const noop = (): void => {};
  const keys =
    "write moveBy hideCursor showCursor clearLine clearFromCursor clearScreen setTitle setProgress setProgramStatus";
  const base = Object.fromEntries(keys.split(" ").map((k) => [k, noop])) as unknown as Terminal;
  return {
    ...base,
    columns,
    rows,
    kittyProtocolActive: false,
    start: (cb) => void (onInput = cb),
    stop: () => void (onInput = undefined),
    drainInput: async () => {},
    send: (data) => onInput?.(data),
  };
}

function makeView(
  opts: {
    color?: boolean;
    locale?: ScreenLocale;
    toolsExpanded?: boolean;
  } = {},
): TranscriptView {
  const color = opts.color ?? false;
  return new TranscriptView(null, {
    theme: createScreenTheme(color, {
      colorDepth: color ? "truecolor" : "none",
      appearance: "dark",
    }),
    copy: getScreenCopy(opts.locale ?? "en"),
    toolsExpanded: opts.toolsExpanded ?? false,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 5,
    maxExpandedToolLines: 200,
    maxStoredToolLines: 1000,
  });
}

function plainRows(lines: readonly string[]): string[] {
  return lines.map((line) => stripTerminalSequences(line));
}

function expectShadedPadRow(rawLine: string | undefined, bgPrefix: string, width: number): void {
  expect(bgPrefix).toMatch(/^\x1b\[48;/);
  expect(rawLine).toBeDefined();
  expect(rawLine!.startsWith(bgPrefix)).toBe(true);
  expect(stripTerminalSequences(rawLine!)).toBe(" ".repeat(width));
  expect(visibleWidth(rawLine!)).toBe(width);
}

function expectShadedBlockPads(
  rawLines: readonly string[],
  startIdx: number,
  endContentIdx: number,
  width: number,
): void {
  const bg = rawLines[startIdx]!.match(/^\x1b\[48;(?:2;\d+;\d+;\d+|5;\d+)m/)?.[0] ?? "";
  expectShadedPadRow(rawLines[startIdx - 1], bg, width);
  expectShadedPadRow(rawLines[endContentIdx + 1], bg, width);
  expect(rawLines[endContentIdx + 2]).toBe("");
}

function settledCommandMetrics(
  id: string,
  elapsedMs: number,
  rawOutputBytes: number,
  estimatedOutputTokens?: number,
): ToolCallMetrics {
  return {
    key: `m:${id}`,
    toolCallId: id,
    entryId: 1,
    name: "exec_command",
    category: "command",
    phase: "completed",
    isLive: false,
    fromReplay: false,
    elapsedMs,
    outputState: "settled",
    hasOutput: true,
    lastOutputAgeMs: null,
    rateBytesPerSec: null,
    receivedOutputBytes: rawOutputBytes,
    ...(estimatedOutputTokens !== undefined ? { estimatedOutputTokens } : {}),
    approvalPending: false,
    command: { exitCode: 0, signal: null, background: false, rawOutputBytes },
  };
}

const activeScreens: PenguinTuiScreen[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  while (activeScreens.length > 0) await activeScreens.pop()!.dispose();
});

describe("Pi-style tool layout integration", () => {
  it("renders $ command first across pending, running, done, and failed states with output before separated metrics", () => {
    vi.stubEnv("FORCE_COLOR", "3");
    vi.stubEnv("COLORFGBG", "15;0");
    let nowMono = 1_000;
    const tr = new Transcript({ now: () => nowMono });
    const t = getMessages("en");
    const copy = getTuiCopy("en");

    // Settled command with >5 output lines and structured exit/bytes.
    const tenLines = Array.from({ length: 10 }, (_, i) => `out-${String(i + 1).padStart(2, "0")}`);
    tr.handle(
      callRec(
        "c-done",
        "exec_command",
        { cmd: "printf done-check", explanation: "Verify settled layout order" },
        0,
      ),
    );
    tr.handle(partialOut("c-done", "start", "", 10));
    tr.handle(
      doneOut("c-done", `${tenLines.join("\n")}\n`, "completed", 120, {
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 2048,
      }),
    );

    // Live running command streaming output + rate.
    nowMono = 2_000;
    tr.handle(
      callRec(
        "c-live",
        "exec_command",
        { cmd: "tail -f build.log", explanation: "Stream build output" },
        200,
      ),
    );
    tr.handle(partialOut("c-live", "start", "", 200));
    const liveBody = Array.from({ length: 7 }, (_, i) => `live-${i + 1} ${"x".repeat(300)}`).join(
      "\n",
    );
    tr.handle(partialOut("c-live", "delta", `${liveBody}\n`, 200));

    // Failed command with non-zero exit code.
    tr.handle(
      callRec(
        "c-fail",
        "exec_command",
        { cmd: "node broken.mjs", explanation: "Run broken script" },
        300,
      ),
    );
    tr.handle(partialOut("c-fail", "start", "", 310));
    tr.handle(
      doneOut(
        "c-fail",
        "booting...\nTypeError: invalid payload\n    at broken.mjs:4:2\n",
        "completed",
        380,
        {
          exit_code: 2,
          signal: null,
          background: false,
          raw_output_bytes: 64,
        },
      ),
    );

    const projected = projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr);
    const pendingItem: TranscriptItem = {
      id: "c-pending",
      kind: "tool",
      name: "exec_command",
      summary: "Await approval ($ deploy --dry-run)",
      status: "pending",
    };

    const view = makeView({ color: true });
    view.setItems([pendingItem, ...projected]);
    const rawLines = view.render(88);
    const rows = plainRows(rawLines);
    for (const line of rawLines) expect(visibleWidth(line)).toBeLessThanOrEqual(88);

    // Subtle tinted background ANSI appears on rendered tool rows in color mode.
    expect(rawLines.some((line) => /\x1b\[48;/.test(line))).toBe(true);

    // Every shell tool state leads with `$ <cmd>` (never ✓/▸/✗/○ prefix) and omits description on the command row.
    const pendingIdx = rows.findIndex((r) => r.includes("$ deploy --dry-run"));
    const doneIdx = rows.findIndex((r) => r.includes("$ printf done-check"));
    const liveIdx = rows.findIndex((r) => r.includes("$ tail -f build.log"));
    const failIdx = rows.findIndex((r) => r.includes("$ node broken.mjs"));
    expect(pendingIdx).toBe(1);
    expect(doneIdx).toBeGreaterThan(pendingIdx);
    expect(liveIdx).toBeGreaterThan(doneIdx);
    expect(failIdx).toBeGreaterThan(liveIdx);

    for (const idx of [pendingIdx, doneIdx, liveIdx, failIdx]) {
      expect(rows[idx]).not.toMatch(/[✓▸✗○]/);
    }
    expect(rows[pendingIdx]).not.toContain("Await approval");
    expect(rows[doneIdx]).not.toContain("Verify settled layout order");
    expect(rows[liveIdx]).not.toContain("Stream build output");
    expect(rows[failIdx]).not.toContain("Run broken script");

    // Pending shaded block: top/bottom tone pads outside content, 2-col inset, unshaded trailing gap.
    expect(rows[pendingIdx]).toMatch(/^  \$ deploy --dry-run\s+$/);
    expect(rows[pendingIdx + 1]!.trim()).toBe("pending");
    expectShadedBlockPads(rawLines, pendingIdx, pendingIdx + 1, 88);
    expect(doneIdx - 1).toBe(pendingIdx + 4);

    // Settled block: `$ command` + tight right-aligned metrics on first line (2-col inset, no duplicate footer, no internal blank rows), then omission hint -> last up to 5 contiguous lines.
    const doneBlock = rows.slice(doneIdx, liveIdx);
    const doneFirstOutIdx = doneBlock.findIndex((r) => r.includes("out-06"));
    const doneLastOutIdx = doneBlock.findIndex((r) => r.includes("out-10"));
    const doneOmitIdx = doneBlock.findIndex((r) => /\b5\b.*(?:line|omitted|earlier|more)/i.test(r));
    expect(doneBlock[0]).toMatch(
      /^  \$ printf done-check\s{2,}exit 0  110ms \| 2 KiB \| ctx ~\d+ tok  $/,
    );
    expect(visibleWidth(doneBlock[0]!)).toBe(88);
    expect(doneBlock.filter((r) => r.includes("exit 0"))).toHaveLength(1);
    expect(doneBlock.join("\n")).not.toContain("out-01");
    expect(doneBlock.join("\n")).not.toContain("out-05");
    expect(doneOmitIdx).toBe(1);
    expect(doneFirstOutIdx).toBeGreaterThan(doneOmitIdx);
    expect(doneLastOutIdx).toBeGreaterThan(doneFirstOutIdx);
    expect(doneBlock.slice(0, doneLastOutIdx + 1).every((r) => r.trim().length > 0)).toBe(true);
    expect(doneBlock[0]).not.toContain("·");
    expectShadedBlockPads(rawLines, doneIdx, doneIdx + doneLastOutIdx, 88);
    expect(liveIdx - 1).toBe(doneIdx + doneLastOutIdx + 3);

    // Live block: `$ command` + tight right-aligned live rate/ctx metrics on first line, output directly below.
    const liveBlock = rows.slice(liveIdx, failIdx);
    const liveLastOutIdx = liveBlock.findIndex((r) => r.includes("live-7"));
    expect(liveBlock[0]).toMatch(
      /^  \$ tail -f build\.log\s{2,}running\s+\d+\.\ds \| .*(?:B\/s|KiB\/s) \| last\s+\ds ago \| ctx\s+~\d+ tok  $/,
    );
    expect(visibleWidth(liveBlock[0]!)).toBe(88);
    expect(liveBlock.filter((r) => r.includes("running"))).toHaveLength(1);
    expect(liveLastOutIdx).toBeGreaterThan(0);
    expect(rows.slice(liveIdx, failIdx - 3).every((r) => r.trim().length > 0)).toBe(true);
    expect(liveBlock[0]).not.toContain("·");
    expectShadedBlockPads(rawLines, liveIdx, failIdx - 4, 88);

    // Failed block: `$ command` + real exit 2 metrics on first line, diagnostic output directly below.
    const failBlock = rows.slice(failIdx);
    const failDiagIdx = failBlock.findIndex((r) => r.includes("TypeError: invalid payload"));
    expect(failBlock[0]).toMatch(
      /^  \$ node broken\.mjs\s{2,}exit 2  70ms \| 64 B \| ctx ~\d+ tok  $/,
    );
    expect(visibleWidth(failBlock[0]!)).toBe(88);
    expect(failBlock.filter((r) => r.includes("exit 2"))).toHaveLength(1);
    expect(failDiagIdx).toBeGreaterThan(0);
    expect(failBlock.slice(0, failDiagIdx + 1).every((r) => r.trim().length > 0)).toBe(true);
    expect(failBlock[0]).not.toContain("·");
    expectShadedBlockPads(rawLines, failIdx, failIdx + failDiagIdx, 88);
    expect(rawLines).toHaveLength(failIdx + failDiagIdx + 3);
  });

  it("wraps long collapsed commands up to 3 rows, retains fallback stats row, and separates consecutive tool blocks", () => {
    const longCmd =
      "pnpm --filter @prismshadow/penguin-tui exec vitest run --reporter=verbose --sequence.shuffle " +
      "packages/tui/test/tui-tool-layout.test.ts packages/tui/test/tui-tool-metrics.test.ts " +
      "--testNamePattern=long-command-wrapping-boundary-verification-extra-tokens";
    const view = makeView({ color: false });
    view.setItems([
      {
        id: "t-long",
        kind: "tool",
        name: "exec_command",
        summary: `Long test command ($ ${longCmd})`,
        status: "done",
        output: "done-first\n",
        metrics: settledCommandMetrics("t-long", 120, 2048, 400),
      },
      {
        id: "t-next",
        kind: "tool",
        name: "exec_command",
        summary: "$ echo second-block",
        status: "done",
        output: "done-second\n",
      },
    ]);

    const rows = plainRows(view.render(52));
    for (const row of rows) expect(visibleWidth(row)).toBeLessThanOrEqual(52);

    const firstCmdIdx = rows.findIndex((r) => r.includes("$ pnpm --filter"));
    const firstOutIdx = rows.findIndex((r) => r.includes("done-first"));
    const firstMetricsIdx = rows.findIndex(
      (r) => r.includes("exit 0  120ms | 2 KiB") && r.includes("ctx ~400 tok"),
    );
    const secondCmdIdx = rows.findIndex((r) => r.includes("$ echo second-block"));
    expect(firstCmdIdx).toBeGreaterThanOrEqual(0);
    expect(firstOutIdx).toBeGreaterThan(firstCmdIdx);
    // Wrapped multiline command falls back to bottom stats row with zero data loss.
    expect(rows[firstCmdIdx]).not.toContain("exit 0");
    expect(firstMetricsIdx).toBeGreaterThan(firstOutIdx);
    expect(firstMetricsIdx).toBeLessThan(secondCmdIdx);
    expect(rows.slice(firstCmdIdx, firstMetricsIdx + 1).every((r) => r.trim().length > 0)).toBe(
      true,
    );
    // Wrapped command spans >1 row but is capped at 3 rows before output.
    const cmdRowCount = rows
      .slice(firstCmdIdx, firstOutIdx)
      .filter((r) => r.trim().length > 0).length;
    expect(cmdRowCount).toBeGreaterThan(1);
    expect(cmdRowCount).toBeLessThanOrEqual(3);

    // Consecutive blocks have an explicit empty separator row between them.
    expect(secondCmdIdx).toBeGreaterThan(firstMetricsIdx);
    expect(rows.slice(firstMetricsIdx + 1, secondCmdIdx).some((r) => r.trim() === "")).toBe(true);
  });

  it("keeps short and narrow CJK commands, output, and metrics within column bounds while preserving context", () => {
    // Given a narrow 36-col Chinese tool call with exit 0, elapsed, bytes, and positive estimatedOutputTokens
    // When rendered
    // Then lower-priority bytes omit before context, status stays left, context aligns right, and no line exceeds 36 cols
    const view = makeView({ color: false, locale: "zh" });
    view.setItems([
      {
        id: "t-cjk",
        kind: "tool",
        name: "exec_command",
        summary: '检查中文日志输出 ($ echo "中文命令参数用于验证窄屏折行效果与宽度限制")',
        status: "done",
        output: Array.from(
          { length: 7 },
          (_, i) => `第${i + 1}行：中文日志内容测试窄屏折行宽度`,
        ).join("\n"),
        metrics: settledCommandMetrics("t-cjk", 140, 512, 1_200),
      },
    ]);

    const width = 36;
    const rawLines = view.render(width);
    const rows = plainRows(rawLines);
    for (const line of rawLines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);

    const cmdIdx = rows.findIndex((r) => r.includes("$ echo"));
    const tailIdx = rows.findIndex((r) => r.includes("第7行"));
    const metricsIdx = rows.findIndex((r) => r.includes("退出 0") && r.includes("ctx ~1.2k tok"));
    expect(cmdIdx).toBeGreaterThanOrEqual(0);
    expect(rows[cmdIdx]).not.toContain("检查中文日志输出");
    expect(tailIdx).toBeGreaterThan(cmdIdx);
    expect(metricsIdx).toBeGreaterThan(tailIdx);
    expect(rows[metricsIdx]!.trim()).toMatch(/^退出 0\s+140ms\s+ctx ~1\.2k tok$/);
    expect(rows[metricsIdx]).not.toContain("512 B");
    expect(rows[metricsIdx]).not.toContain("|");

    // Short CJK command inlines metrics when width allows gap >= 2 and falls back cleanly one step narrower.
    view.setItems([
      {
        id: "t-cjk-short",
        kind: "tool",
        name: "exec_command",
        summary: '$ echo "中文检查"',
        status: "done",
        output: "完成\n",
        metrics: settledCommandMetrics("t-cjk-short", 140, 512, 1_200),
      },
    ]);
    const wideCjk = plainRows(view.render(64));
    for (const line of wideCjk) expect(visibleWidth(line)).toBeLessThanOrEqual(64);
    expect(wideCjk[0]).toMatch(
      /^  \$ echo "中文检查"\s{2,}退出 0  140ms \| 512 B \| ctx ~1\.2k tok$/,
    );
    expect(visibleWidth(wideCjk[0]!)).toBe(64 - 2);
    expect(wideCjk[1]).toBe("  完成");
    expect(wideCjk.slice(2)).toEqual([""]);
    expect(wideCjk.filter((r) => r.includes("退出 0"))).toHaveLength(1);

    const narrowCjk = plainRows(view.render(56));
    for (const line of narrowCjk) expect(visibleWidth(line)).toBeLessThanOrEqual(56);
    expect(narrowCjk[0]).toBe('  $ echo "中文检查"');
    expect(narrowCjk[1]).toBe("  完成");
    expect(narrowCjk[2]).toMatch(/^  退出 0  140ms \| 512 B\s{2,}ctx ~1\.2k tok$/);
    expect(visibleWidth(narrowCjk[2]!)).toBe(56 - 2);
    expect(narrowCjk.slice(3)).toEqual([""]);

    // Horizontal padding switches from 1 column (4..47) to 2 columns (>= 48).
    expect(plainRows(view.render(47))[0]).toBe(' $ echo "中文检查"');
    expect(plainRows(view.render(48))[0]).toBe('  $ echo "中文检查"');
  });

  it("emits zero ANSI escapes in NO_COLOR mode while preserving ordering and separation", () => {
    vi.stubEnv("NO_COLOR", "1");
    const term = createStubTerminal(80, 28);
    const screen = createTuiScreen({
      terminal: term,
      color: false,
      initialState: {
        items: [
          {
            id: "nc-1",
            kind: "tool",
            name: "exec_command",
            summary: "Check status ($ git status --short)",
            status: "done",
            output: "M a.ts\nM b.ts\n",
            metrics: settledCommandMetrics("nc-1", 42, 14, 1_200),
          },
          {
            id: "nc-2",
            kind: "tool",
            name: "exec_command",
            summary: "$ git rev-parse --short HEAD",
            status: "done",
            output: "abc1234\n",
          },
        ],
      },
    });
    activeScreens.push(screen);
    screen.start();

    const lines = screen.getRenderedLines(80);
    const raw = lines.join("\n");
    expect(raw).not.toMatch(/\x1b\[/);
    for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);

    const cmd1Idx = lines.findIndex((l) => l.includes("$ git status --short"));
    const out1Idx = lines.findIndex((l) => l.includes("M b.ts"));
    const cmd2Idx = lines.findIndex((l) => l.includes("$ git rev-parse --short HEAD"));
    expect(cmd1Idx).toBe(0);
    expect(lines[cmd1Idx]).not.toContain("Check status");
    expect(lines[cmd1Idx]).not.toContain("·");
    expect(lines[cmd1Idx]).toMatch(
      /^  \$ git status --short\s{2,}exit 0  42ms \| 14 B \| ctx ~1\.2k tok$/,
    );
    expect(visibleWidth(lines[cmd1Idx]!)).toBe(80 - 2);
    expect(lines.filter((l) => l.includes("exit 0"))).toHaveLength(1);
    expect(out1Idx).toBeGreaterThan(cmd1Idx);
    expect(lines.slice(cmd1Idx, out1Idx + 1).every((l) => l.trim().length > 0)).toBe(true);
    expect(cmd2Idx).toBeGreaterThan(out1Idx);
    expect(lines.slice(out1Idx + 1, cmd2Idx)).toEqual([""]);
    expect(lines[cmd2Idx]).toBe("  $ git rev-parse --short HEAD");
  });

  it("shows contiguous tail instead of test shortcut, focuses diffs, and reveals explanation separately on Ctrl+O", () => {
    const term = createStubTerminal(90, 36);
    const testOutput = [
      "step-01 setup",
      "step-02 compile",
      "step-03 run",
      "Test Files  1 passed (1)",
      "Tests  12 passed (12)",
      "Start at  06:00:00",
      "Duration  180ms",
      "tail-marker-last-line",
    ].join("\n");

    const screen = createTuiScreen({
      terminal: term,
      color: false,
      initialState: {
        items: [
          {
            id: "t-vitest",
            kind: "tool",
            name: "exec_command",
            summary: "Run full unit suite ($ pnpm --filter @pkg/tui test --run)",
            status: "done",
            output: testOutput,
            metrics: settledCommandMetrics("t-vitest", 180, 156),
          },
          {
            id: "t-edit",
            kind: "tool",
            name: "edit_file",
            summary: "src/app.ts",
            status: "done",
            isDiff: true,
            output:
              "diff --git a/src/app.ts b/src/app.ts\n@@ -1,2 +1,2 @@\n-const before = 1;\n+const after = 2;",
          },
        ],
      },
    });
    activeScreens.push(screen);
    screen.start();

    // Collapsed view: `$ command` + inline right-aligned metrics on line 1 (no explanation, no duplicate footer),
    // omission hint above contiguous tail (including tail-marker-last-line), and diff focus preserved.
    const collapsed = plainRows(screen.getRenderedLines(90));
    const collapsedText = collapsed.join("\n");
    const cmdIdx = collapsed.findIndex((r) => r.includes("$ pnpm --filter @pkg/tui test --run"));
    const tailIdx = collapsed.findIndex((r) => r.includes("tail-marker-last-line"));
    const metIdx = collapsed.findIndex((r) => r.includes("exit 0") && r.includes("156 B"));
    expect(cmdIdx).toBeGreaterThanOrEqual(0);
    expect(collapsed[cmdIdx]).not.toContain("Run full unit suite");
    expect(collapsedText).not.toContain("step-01 setup");
    expect(collapsedText).toContain("Tests  12 passed (12)");
    expect(tailIdx).toBeGreaterThan(cmdIdx);
    expect(metIdx).toBe(cmdIdx);
    expect(collapsed.filter((r) => r.includes("exit 0"))).toHaveLength(1);
    expect(collapsedText).toContain("-const before = 1;");
    expect(collapsedText).toContain("+const after = 2;");

    // Ctrl+O expands full output and renders explanation separately from the `$ command` row.
    term.send("\x0f");
    const expanded = plainRows(screen.getRenderedLines(90));
    const expandedText = expanded.join("\n");
    for (const line of expanded) expect(visibleWidth(line)).toBeLessThanOrEqual(90);

    const expCmdIdx = expanded.findIndex((r) => r.includes("$ pnpm --filter @pkg/tui test --run"));
    const expExplainIdx = expanded.findIndex((r) => r.includes("Run full unit suite"));
    const expFirstOutIdx = expanded.findIndex((r) => r.includes("step-01 setup"));
    const expLastOutIdx = expanded.findIndex((r) => r.includes("tail-marker-last-line"));
    const expMetIdx = expanded.findIndex((r) => r.includes("exit 0") && r.includes("156 B"));
    expect(expCmdIdx).toBeGreaterThanOrEqual(0);
    expect(expExplainIdx).toBeGreaterThanOrEqual(0);
    expect(expExplainIdx).not.toBe(expCmdIdx);
    expect(expandedText).toContain("step-01 setup");
    expect(expLastOutIdx).toBeGreaterThan(expFirstOutIdx);
    expect(expMetIdx).toBeGreaterThan(expLastOutIdx);

    // Second Ctrl+O collapses back.
    term.send("\x0f");
    const recollapsed = plainRows(screen.getRenderedLines(90)).join("\n");
    expect(recollapsed).not.toContain("step-01 setup");
    expect(recollapsed).toContain("tail-marker-last-line");
  });

  it("keeps Ctrl+O collapse hint on the same bottom line before right-aligned ctx at 120 cols and falls back on narrow", () => {
    // Given an expanded tool with metrics + estimatedOutputTokens and grouped read tools
    // When rendered at 120 cols (wide) and 50 cols (narrow), and toggled with Ctrl+O
    // Then wide keeps stats | Ctrl+O to collapse ... ctx ~1.2k tok on ONE line, narrow falls back to two lines,
    // and grouped reads omit per-tool ctx until Ctrl+O expands individual read blocks
    const view = makeView({ color: true, toolsExpanded: true });
    view.setItems([
      {
        id: "exp-1",
        kind: "tool",
        name: "exec_command",
        summary: "Run suite ($ vitest run)",
        status: "done",
        output: Array.from({ length: 8 }, (_, i) => `line-${i + 1}`).join("\n"),
        metrics: settledCommandMetrics("exp-1", 1_240, 4_300, 1_200),
      },
    ]);

    const wideRaw = view.render(120);
    const wideRows = plainRows(wideRaw);
    for (const line of wideRaw) expect(visibleWidth(line)).toBeLessThanOrEqual(120);
    const wideCmdIdx = wideRows.findIndex((r) => r.includes("$ vitest run"));
    const wideFirstOutIdx = wideRows.findIndex((r) => r.includes("line-1"));
    const wideLastOutIdx = wideRows.findIndex((r) => r.includes("line-8"));
    const wideFooterIdx = wideRows.findIndex((r) => r.includes("Ctrl+O to collapse"));
    expect(wideCmdIdx).toBe(1);
    expect(wideRows[wideCmdIdx]).toMatch(/^  \$ vitest run\s+$/);
    expect(wideFirstOutIdx).toBe(wideCmdIdx + 3);
    expect(wideFooterIdx).toBe(wideLastOutIdx + 2);
    const wideFooterRows = wideRows.filter(
      (r) =>
        r.includes("exit 0") || r.includes("Ctrl+O to collapse") || r.includes("ctx ~1.2k tok"),
    );
    expect(wideFooterRows).toHaveLength(1);
    const singleFooter = wideFooterRows[0]!;
    expect(singleFooter).toMatch(
      /^  exit 0  1\.2s \| 4\.2 KiB \| Ctrl\+O to collapse\s{2,}ctx ~1\.2k tok  $/,
    );
    expect(visibleWidth(singleFooter)).toBe(120);
    expect(singleFooter).not.toContain("·");
    expectShadedBlockPads(wideRaw, wideCmdIdx, wideFooterIdx, 120);
    expect(wideRaw).toHaveLength(wideFooterIdx + 3);

    // Narrow 50-col expanded render cannot fit all left fields + hint + ctx on one row, so it falls back cleanly.
    const narrowRaw = view.render(50);
    const narrowRows = plainRows(narrowRaw);
    for (const line of narrowRaw) expect(visibleWidth(line)).toBeLessThanOrEqual(50);
    const narrowCmdIdx = narrowRows.findIndex((r) => r.includes("$ vitest run"));
    const narrowLastOutIdx = narrowRows.findIndex((r) => r.includes("line-8"));
    const hintIdx = narrowRows.findIndex((r) => r.includes("Ctrl+O to collapse"));
    const statsIdx = narrowRows.findIndex(
      (r) => r.includes("exit 0") && r.includes("ctx ~1.2k tok"),
    );
    expect(narrowCmdIdx).toBe(1);
    expect(hintIdx).toBe(narrowLastOutIdx + 2);
    expect(statsIdx).toBe(hintIdx + 1);
    expect(narrowRows[statsIdx]).toMatch(/^  exit 0  1\.2s \| 4\.2 KiB\s{2,}ctx ~1\.2k tok  $/);
    expect(visibleWidth(narrowRows[statsIdx]!)).toBe(50);
    expectShadedBlockPads(narrowRaw, narrowCmdIdx, statsIdx, 50);
    expect(narrowRaw).toHaveLength(statsIdx + 3);

    // Grouped read summaries stay compact collapsed and reveal individual ctx estimates on Ctrl+O.
    const tr = new Transcript({ now: () => 1_000 });
    const t = getMessages("en");
    const copy = getTuiCopy("en");
    tr.handle(callRec("rd-1", "read_file", { file_path: "src/a.ts" }, 0));
    tr.handle(partialOut("rd-1", "start", "", 0));
    tr.handle(doneOut("rd-1", `1\t${"a".repeat(400)}\n`, "completed", 10));
    tr.handle(callRec("rd-2", "read_file", { file_path: "src/b.ts" }, 20));
    tr.handle(partialOut("rd-2", "start", "", 20));
    tr.handle(doneOut("rd-2", `1\t${"b".repeat(800)}\n`, "completed", 35));

    const groupedView = makeView({ color: false, toolsExpanded: false });
    groupedView.setItems(projectTranscriptItems(tr.entries, [], t, copy, tr.subagents, tr));
    const collapsedGroup = plainRows(groupedView.render(100)).join("\n");
    expect(collapsedGroup).toContain("Read src/a.ts, src/b.ts");
    expect(collapsedGroup).not.toContain("ctx ~");

    groupedView.updateRenderOptions({ toolsExpanded: true });
    const expandedReads = plainRows(groupedView.render(100));
    const readFooterRows = expandedReads.filter((r) => /ctx ~\d+ tok/.test(r));
    expect(readFooterRows).toHaveLength(2);
    expect(readFooterRows[1]).toContain("Ctrl+O to collapse");
  });
});
