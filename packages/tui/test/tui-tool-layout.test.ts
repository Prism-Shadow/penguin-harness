/**
 * Integration tests for Pi-style tool call block layout in the TUI transcript.
 *
 * Scenarios:
 * - Command-first rendering (`$ <shell>` across pending, running, done, and failed states) with no
 *   explanation on the command row, omission hint above output, last up to 5 contiguous output
 *   lines, and separated telemetry/metrics last (exit/bytes for settled, elapsed/rate for live).
 * - Long collapsed command wrapping (capped at 3 rows), subtle tinted backgrounds in color mode,
 *   and visual blank-line separation between consecutive tool blocks.
 * - Narrow CJK rendering within strict column bounds, zero-ANSI `NO_COLOR` mode, diagnostic focus
 *   for errors/diffs without synthetic test-summary shortcuts, and `Ctrl+O` expansion showing the
 *   explanation separately alongside full output.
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

function settledCommandMetrics(
  id: string,
  elapsedMs: number,
  rawOutputBytes: number,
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
    expect(pendingIdx).toBeGreaterThanOrEqual(0);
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

    // Settled block order: `$ command` -> omission hint -> last up to 5 contiguous lines -> separated metrics (exit/bytes).
    const doneBlock = rows.slice(doneIdx, liveIdx);
    const doneFirstOutIdx = doneBlock.findIndex((r) => r.includes("out-06"));
    const doneLastOutIdx = doneBlock.findIndex((r) => r.includes("out-10"));
    const doneOmitIdx = doneBlock.findIndex((r) => /\b5\b.*(?:line|omitted|earlier|more)/i.test(r));
    const doneMetricsIdx = doneBlock.findIndex((r) => r.includes("exit 0") && r.includes("2 KiB"));
    expect(doneBlock.join("\n")).not.toContain("out-01");
    expect(doneBlock.join("\n")).not.toContain("out-05");
    expect(doneOmitIdx).toBeGreaterThan(0);
    expect(doneFirstOutIdx).toBeGreaterThan(doneOmitIdx);
    expect(doneLastOutIdx).toBeGreaterThan(doneFirstOutIdx);
    expect(doneMetricsIdx).toBeGreaterThan(doneLastOutIdx);

    // Live block order: `$ command` -> output -> separated live rate metrics last.
    const liveBlock = rows.slice(liveIdx, failIdx);
    const liveLastOutIdx = liveBlock.findIndex((r) => r.includes("live-7"));
    const liveMetricsIdx = liveBlock.findIndex(
      (r) => r.includes("running") && /(?:B\/s|KiB\/s)/.test(r),
    );
    expect(liveLastOutIdx).toBeGreaterThan(0);
    expect(liveMetricsIdx).toBeGreaterThan(liveLastOutIdx);

    // Failed block order: `$ command` -> diagnostic output -> exit 2 metrics last.
    const failBlock = rows.slice(failIdx);
    const failDiagIdx = failBlock.findIndex((r) => r.includes("TypeError: invalid payload"));
    const failMetricsIdx = failBlock.findIndex((r) => r.includes("exit 2"));
    expect(failDiagIdx).toBeGreaterThan(0);
    expect(failMetricsIdx).toBeGreaterThan(failDiagIdx);
  });

  it("wraps long collapsed commands up to 3 rows and separates consecutive tool blocks", () => {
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
    const secondCmdIdx = rows.findIndex((r) => r.includes("$ echo second-block"));
    expect(firstCmdIdx).toBeGreaterThanOrEqual(0);
    expect(firstOutIdx).toBeGreaterThan(firstCmdIdx);
    // Wrapped command spans >1 row but is capped at 3 rows before output.
    const cmdRowCount = rows
      .slice(firstCmdIdx, firstOutIdx)
      .filter((r) => r.trim().length > 0).length;
    expect(cmdRowCount).toBeGreaterThan(1);
    expect(cmdRowCount).toBeLessThanOrEqual(3);

    // Consecutive blocks have an explicit empty separator row between them.
    expect(secondCmdIdx).toBeGreaterThan(firstOutIdx);
    expect(rows.slice(firstOutIdx + 1, secondCmdIdx).some((r) => r.trim() === "")).toBe(true);
  });

  it("keeps narrow CJK commands, output, and metrics within column bounds", () => {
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
        metrics: settledCommandMetrics("t-cjk", 140, 512),
      },
    ]);

    const width = 36;
    const rawLines = view.render(width);
    const rows = plainRows(rawLines);
    for (const line of rawLines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);

    const cmdIdx = rows.findIndex((r) => r.includes("$ echo"));
    const tailIdx = rows.findIndex((r) => r.includes("第7行"));
    const metricsIdx = rows.findIndex(
      (r) => r.includes("512 B") || r.includes("exit 0") || r.includes("退出 0"),
    );
    expect(cmdIdx).toBeGreaterThanOrEqual(0);
    expect(rows[cmdIdx]).not.toContain("检查中文日志输出");
    expect(tailIdx).toBeGreaterThan(cmdIdx);
    expect(metricsIdx).toBeGreaterThan(tailIdx);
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
            metrics: settledCommandMetrics("nc-1", 42, 14),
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
    const met1Idx = lines.findIndex((l) => l.includes("exit 0") && l.includes("14 B"));
    const cmd2Idx = lines.findIndex((l) => l.includes("$ git rev-parse --short HEAD"));
    expect(cmd1Idx).toBeGreaterThanOrEqual(0);
    expect(lines[cmd1Idx]).not.toContain("Check status");
    expect(out1Idx).toBeGreaterThan(cmd1Idx);
    expect(met1Idx).toBeGreaterThan(out1Idx);
    expect(cmd2Idx).toBeGreaterThan(met1Idx);
    expect(lines.slice(met1Idx + 1, cmd2Idx).some((l) => l.trim() === "")).toBe(true);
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

    // Collapsed view: `$ command` first (no explanation), omission hint above contiguous tail
    // (including tail-marker-last-line, not replaced by a synthetic test summary shortcut),
    // diff focus preserved, and metrics last.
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
    expect(metIdx).toBeGreaterThan(tailIdx);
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
});
