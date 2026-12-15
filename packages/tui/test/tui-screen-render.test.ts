/**
 * Penguin TUI screen rendering, caching, Markdown/CJK, diff highlighting,
 * bounded collapsible tool output, thinking toggle, footer, bilingual copy,
 * and untrusted control character sanitization.
 *
 * Scenarios:
 * - Given a streaming assistant message following settled messages, when the streaming message
 *   updates, settled transcript items reuse their exact rendered line strings while the streaming
 *   item updates incrementally.
 * - Given a long tool output (> 2 lines), when rendered collapsed by default, middle lines are
 *   elided to keep the transcript compact; pressing Ctrl+O reveals the original output up to the
 *   configured expanded bound and emits `toggle-tools`; pressing Ctrl+O again collapses back.
 * - Given a huge tool output exceeding `maxStoredToolLines`, memory stays bounded while keeping
 *   the head, tail, and accurate omitted count.
 * - Given an assistant message with thinking text, when rendered with default options, thinking is
 *   shown expanded with a short heading and restrained Ctrl+T hint; pressing Ctrl+T hides it and
 *   emits `toggle-thinking` (`visible: false`), pressing Ctrl+T again restores it, and explicit
 *   `thinkingVisible: false` stays hidden.
 * - Given diff content in a file tool, a fenced `diff` Markdown block, or an approval payload,
 *   added (`+`), removed (`-`), and hunk (`@@`) lines receive theme-aware semantic diff colors
 *   (dark/light truecolor and 16-color fallback) on tools/Markdown and native ANSI colors on approvals.
 * - Given CJK Markdown, CJK tool output, CJK queued items, and CJK footer metadata at narrow and
 *   standard widths, every rendered line fits strictly within the viewport column budget.
 * - Given Agent, model, thinking level, workspace, remote flag, and usage metrics, the adaptive
 *   3-row footer displays identity, permission/actions, and colored fixed-slot stats (coexisting
 *   cost + `ctx` while omitting redundant total tokens) without overflowing columns.
 * - Given `locale: "zh"` (or switching via `setLocale("zh")`), banner, thinking, tool statuses,
 *   queued header, approval, footer hints, and help render in localized Chinese copy.
 * - Given untrusted OSC/CSI/C1/DCS/APC escape sequences, carriage-return overwrite payloads,
 *   raw C0 control bytes, and bidi overrides in transcript items, footer, approval payload,
 *   picker items, or bracketed paste input, none of those control sequences reach rendered output.
 * - Given declarative `update()`, `removeItem()`, `clearTranscript()`, inline empty placeholder
 *   (hidden while non-empty and restored when cleared), queued overflow (> 4), activity spinner
 *   animation, and `NO_COLOR`/`FORCE_COLOR`/`TERM=dumb` env overrides, the screen reflects each
 *   transition cleanly without leaking timers or ANSI codes.
 * - Given a fake 80x24 terminal (and resizing shorter while open), when Help opens, it renders a
 *   footer-anchored horizontal-rule overlay budgeting body lines against the dynamic terminal
 *   height so its rules, close hint, and scroll indicator stay visible, and pressing Down reaches
 *   the final shortcuts without overshooting.
 * - Given a model picker with more items than fit on an 80x24 or shorter terminal (including item
 *   details), when opened, scrolled with PageDown/PageUp/Down, or resized shorter, the picker keeps
 *   its footer-anchored horizontal rules, hints, arrow scroll indicator (omitting redundant header
 *   counts), and selected item inside the viewport without clipping.
 * - Given a non-scrolling picker (English and CJK/zh) or a scrolling picker filtered down until all
 *   matches fit, the header renders a single accurate position/filtered counter (`1/2`, `2/2`,
 *   `1/1`) with no duplicate counter, omits the counter on zero matches, and never overflows columns.
 * - Given a full `createTuiScreen` with a user prompt and a streaming assistant Markdown reply
 *   containing headings, syntax-highlighted code, and a table resized between wide and narrow
 *   terminals, rendered output preserves regular-weight user text, borderless/fallback tables,
 *   and zero stale or duplicate rows on resize.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTuiScreen,
  detectColorSupport,
  sanitizeMultiline,
  sanitizeSingleLine,
  type PenguinTuiScreen,
  type ScreenIntent,
  type TranscriptItem,
} from "../src/screen/index.js";
import { fullscreenRows } from "./tui-frame.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 90, rows = 28) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize?: () => void): void {
    this.onInput = onInput;
    this.onResize = onResize;
  }
  stop(): void {
    this.onInput = undefined;
    this.onResize = undefined;
  }
  async drainInput(): Promise<void> {}
  write(data: string): void {
    this.writes.push(data);
  }
  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }

  clearWrites(): void {
    this.writes = [];
  }
}

function extractRawFooterLines(rendered: readonly string[]): string[] {
  const plain = rendered.map((line) => stripTerminalSequences(line));
  for (let i = plain.length - 1; i >= 0; i -= 1) {
    if (plain[i]!.startsWith("›")) {
      return rendered.slice(i + 2);
    }
  }
  throw new Error("Expected composer prompt line before footer");
}

function extractFooterLines(rendered: readonly string[]): string[] {
  return extractRawFooterLines(rendered).map((line) => stripTerminalSequences(line));
}

function captureOverlayFrame(term: FakeTerminal, screen: PenguinTuiScreen): string[] {
  term.clearWrites();
  screen.renderNow(true);
  return fullscreenRows(term.writes.join("")).map((line) => stripTerminalSequences(line));
}

function extractBottomOverlayPanel(frame: readonly string[], width: number): readonly string[] {
  const fullRule = "─".repeat(width);
  const ruleIndices = frame
    .map((line, index) => (line === fullRule ? index : -1))
    .filter((index) => index >= 0);
  expect(ruleIndices).toHaveLength(2);
  const [topRuleIdx, bottomRuleIdx] = ruleIndices as [number, number];
  expect(bottomRuleIdx).toBe(frame.length - 2);
  const panel = frame.slice(topRuleIdx, bottomRuleIdx + 1);
  expect(panel[0]).toBe(fullRule);
  expect(panel[panel.length - 1]).toBe(fullRule);
  expect(panel.join("\n")).not.toMatch(/[┌┐└┘│├┤]/);
  return panel;
}

const activeScreens: PenguinTuiScreen[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
});

describe("TUI screen rendering, caching, toggles, CJK, diffs, bilingual copy, and sanitization", () => {
  it("reuses settled message lines across incremental streaming updates", () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          items: [
            { id: "u1", kind: "user", text: "Explain incremental rendering." },
            { id: "a1", kind: "assistant", text: "First chunk", streaming: true },
          ],
        },
      }),
    );
    screen.start();
    screen.renderNow(true);

    const frame1 = screen.getRenderedLines(80);
    expect(frame1.join("\n")).toContain("Explain incremental rendering.");
    expect(frame1.join("\n")).toContain("First chunk");

    // Stream an update to a1 while keeping u1 identical
    screen.upsertItem({
      id: "a1",
      kind: "assistant",
      text: "First chunk and **second chunk**.",
      streaming: false,
    });
    const frame2 = screen.getRenderedLines(80);

    // Settled user line keeps exact string identity; assistant line updated
    expect(frame2[0]).toBe(frame1[0]);
    expect(frame2.join("\n")).toContain("First chunk and second chunk.");
  });

  it("collapses long tool output by default, toggles bounded expansion on Ctrl+O, and bounds storage", () => {
    const term = new FakeTerminal(90, 28);
    const intents: ScreenIntent[] = [];
    const manyLines = Array.from({ length: 40 }, (_, i) => `output-line-${i + 1}`);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        toolCollapseHead: 3,
        toolCollapseTail: 3,
        maxExpandedToolLines: 12,
        maxStoredToolLines: 20,
        initialState: {
          items: [
            {
              id: "t1",
              kind: "tool",
              name: "exec_command",
              summary: "$ pnpm test",
              status: "done",
              lines: manyLines,
            },
          ],
        },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    // Collapsed by default: Pi-style `$ ` command header (no exec_command) and elided earlier lines
    const collapsedLines = screen.getRenderedLines(90);
    const collapsed = stripTerminalSequences(collapsedLines.join("\n"));
    expect(collapsed).toContain("$ pnpm test");
    expect(collapsed).not.toContain("exec_command");
    expect(collapsed).not.toMatch(/\boutput-line-3\b/);
    expect(collapsed).not.toContain("output-line-15");
    expect(collapsedLines.filter((line) => line.length > 0).length).toBeLessThanOrEqual(12);

    // Ctrl+O expands original tool output (still bounded by maxExpandedToolLines / maxStoredToolLines)
    term.send("\x0f");
    expect(screen.getToolsExpanded()).toBe(true);
    expect(intents).toEqual([{ type: "toggle-tools", expanded: true }]);
    const expanded = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(expanded).toContain("output-line-1");
    expect(expanded).toContain("output-line-3");
    expect(expanded).toContain("output-line-40");
    expect(expanded).not.toContain("output-line-15");
    expect(expanded).toContain("more lines omitted");

    // Ctrl+O again collapses back identically
    term.send("\x0f");
    expect(screen.getToolsExpanded()).toBe(false);
    expect(intents).toEqual([
      { type: "toggle-tools", expanded: true },
      { type: "toggle-tools", expanded: false },
    ]);
    const recollapsed = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(recollapsed).toBe(collapsed);
    expect(recollapsed).not.toMatch(/\boutput-line-3\b/);
  });

  it("shows thinking expanded by default, toggles cleanly on Ctrl+T, and honors explicit thinkingVisible: false", () => {
    const term = new FakeTerminal(90, 28);
    const intents: ScreenIntent[] = [];
    const items: TranscriptItem[] = [
      {
        id: "a1",
        kind: "assistant",
        thinking: "Step 1: inspect layout\nStep 2: verify width",
        text: "Here is the answer.",
      },
    ];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: { items },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    expect(screen.getThinkingVisible()).toBe(true);
    const shownByDefault = screen.getRenderedLines(90).join("\n");
    expect(shownByDefault).toContain("Thinking  Ctrl+T to hide");
    expect(shownByDefault).toContain("  Step 1: inspect layout");
    expect(shownByDefault).toContain("  Step 2: verify width");
    expect(shownByDefault).toContain("Here is the answer.");

    term.send("\x14"); // Ctrl+T hides thinking
    expect(screen.getThinkingVisible()).toBe(false);
    expect(intents).toEqual([{ type: "toggle-thinking", visible: false }]);
    const hidden = screen.getRenderedLines(90).join("\n");
    expect(hidden).not.toContain("Thinking");
    expect(hidden).not.toContain("Ctrl+T");
    expect(hidden).not.toContain("Step 1: inspect layout");
    expect(hidden).toContain("Here is the answer.");

    term.send("\x14"); // Ctrl+T restores thinking
    expect(screen.getThinkingVisible()).toBe(true);
    expect(intents).toEqual([
      { type: "toggle-thinking", visible: false },
      { type: "toggle-thinking", visible: true },
    ]);
    const shownAgain = screen.getRenderedLines(90).join("\n");
    expect(shownAgain).toContain("Thinking  Ctrl+T to hide");
    expect(shownAgain).toContain("Step 1: inspect layout");
    expect(shownAgain).toContain("Step 2: verify width");

    // Explicit opt-out via initialState is honored on startup.
    const optedOut = trackScreen(
      createTuiScreen({
        terminal: new FakeTerminal(90, 28),
        color: false,
        initialState: { items, thinkingVisible: false },
      }),
    );
    optedOut.start();
    expect(optedOut.getThinkingVisible()).toBe(false);
    const optedOutRendered = optedOut.getRenderedLines(90).join("\n");
    expect(optedOutRendered).not.toContain("Thinking");
    expect(optedOutRendered).not.toContain("Step 1: inspect layout");
    expect(optedOutRendered).toContain("Here is the answer.");
  });

  it("applies semantic theme-aware diff colors to file tools and fenced diff Markdown blocks, and native ANSI diff colors to approvals", () => {
    // Isolate non-timing semantic styling assertions from cold-start JIT / CPU pressure.
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    const diffInitialState = {
      items: [
        {
          id: "t1",
          kind: "tool" as const,
          name: "edit_file",
          summary: "src/app.ts",
          status: "done" as const,
          output: "@@ -1,2 +1,2 @@\n-const oldVal = 1;\n+const newVal = 2;\n",
        },
        {
          id: "a1",
          kind: "assistant" as const,
          text: "```diff\n-removed line\n+added line\n```",
        },
      ],
      approval: {
        id: "ap1",
        toolName: "edit_file",
        payload: "@@ -4 +4 @@\n-before\n+after",
      },
    };

    vi.stubEnv("FORCE_COLOR", "3");
    vi.stubEnv("COLORFGBG", "15;0");
    const term = new FakeTerminal(90, 28);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: true,
        initialState: diffInitialState,
      }),
    );
    screen.start();

    const raw = screen.getRenderedLines(90).join("\n");
    // File tools and fenced diff blocks use dark truecolor semantic highlighting; approvals keep native ANSI diff colors.
    expect(raw).toMatch(
      /\x1b\[1mEdit\x1b\[0m(?:\x1b\[48;[0-9;]+m)? \x1b\[38;2;118;224;196msrc\/app\.ts\x1b\[39m/,
    );
    expect(raw).toContain("\x1b[38;2;243;139;168m-const oldVal = 1;\x1b[39m");
    expect(raw).toContain("\x1b[38;2;166;227;161m+const newVal = 2;\x1b[39m");
    expect(raw).toContain("\x1b[38;2;243;139;168m-removed line\x1b[39m");
    expect(raw).toContain("\x1b[38;2;166;227;161m+added line\x1b[39m");
    expect(raw).toContain("\x1b[36m@@ -4 +4 @@\x1b[0m");
    expect(raw).toContain("\x1b[31m-before\x1b[0m");
    expect(raw).toContain("\x1b[32m+after\x1b[0m");

    // Ctrl+O reveals the original unified diff including semantic hunk headers
    term.send("\x0f");
    const expandedRaw = screen.getRenderedLines(90).join("\n");
    expect(expandedRaw).toContain("\x1b[38;2;137;220;235m@@ -1,2 +1,2 @@\x1b[39m");
    expect(expandedRaw).toContain("\x1b[38;2;243;139;168m-const oldVal = 1;\x1b[39m");
    expect(expandedRaw).toContain("\x1b[38;2;166;227;161m+const newVal = 2;\x1b[39m");

    // Light truecolor switches file tool and fenced diff to light-calibrated colors while keeping native approval diffs.
    vi.stubEnv("COLORFGBG", "0;15");
    const lightScreen = trackScreen(
      createTuiScreen({
        terminal: new FakeTerminal(90, 28),
        color: true,
        initialState: diffInitialState,
      }),
    );
    lightScreen.start();
    const lightRaw = lightScreen.getRenderedLines(90).join("\n");
    expect(lightRaw).toMatch(
      /\x1b\[1mEdit\x1b\[0m(?:\x1b\[48;[0-9;]+m)? \x1b\[38;2;12;128;106msrc\/app\.ts\x1b\[39m/,
    );
    expect(lightRaw).toContain("\x1b[38;2;207;34;46m-const oldVal = 1;\x1b[39m");
    expect(lightRaw).toContain("\x1b[38;2;26;127;55m+const newVal = 2;\x1b[39m");
    expect(lightRaw).toContain("\x1b[38;2;207;34;46m-removed line\x1b[39m");
    expect(lightRaw).toContain("\x1b[38;2;26;127;55m+added line\x1b[39m");
    expect(lightRaw).toContain("\x1b[31m-before\x1b[0m");
    expect(lightRaw).toContain("\x1b[32m+after\x1b[0m");

    // Basic 16-color uses standard ANSI colors for file tools, fenced diffs, and approvals.
    vi.stubEnv("FORCE_COLOR", "1");
    const basicScreen = trackScreen(
      createTuiScreen({
        terminal: new FakeTerminal(90, 28),
        color: true,
        initialState: diffInitialState,
      }),
    );
    basicScreen.start();
    const basicRaw = basicScreen.getRenderedLines(90).join("\n");
    expect(basicRaw).toContain("\x1b[1mEdit\x1b[0m \x1b[36msrc/app.ts\x1b[39m");
    expect(basicRaw).toContain("\x1b[31m-const oldVal = 1;\x1b[39m");
    expect(basicRaw).toContain("\x1b[32m+const newVal = 2;\x1b[39m");
    expect(basicRaw).toContain("\x1b[31m-removed line\x1b[39m");
    expect(basicRaw).toContain("\x1b[32m+added line\x1b[39m");
    expect(basicRaw).toContain("\x1b[31m-before\x1b[0m");
    expect(basicRaw).toContain("\x1b[32m+after\x1b[0m");
  });

  it("keeps every rendered line within terminal columns for CJK Markdown, tools, queues, and footer", () => {
    vi.stubEnv("FORCE_COLOR", "3");
    vi.stubEnv("COLORFGBG", "15;0");
    const narrowWidth = 48;
    const term = new FakeTerminal(narrowWidth, 24);
    const items: TranscriptItem[] = [
      {
        id: "u1",
        kind: "user",
        text: "请帮我检查中文排版宽度与长句换行，确保每个全角字符都不会超出终端列宽。",
      },
      {
        id: "a1",
        kind: "assistant",
        thinking: "分析中文字符宽度与终端折行边界条件。",
        text: "## 中文标题\n\n这里包含**加粗中文**、行内代码 `visibleWidth` 与长段落测试，验证终端主屏不会产生错位或溢出。",
      },
      {
        id: "t1",
        kind: "tool",
        name: "read_file",
        summary: "packages/cli/src/tui/screen/很长的中文目录名/示例文件.ts",
        status: "done",
        output: "第一行中文输出内容，用于检验缩进与宽度截断。\n第二行输出。",
      },
    ];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        locale: "zh",
        color: true,
        initialState: {
          banner: {
            version: "0.2.22",
            agent: "代码助手",
            model: "deepseek-v4-pro (deepseek)",
            workspace: "/Users/dev/我的项目/penguin-harness",
            remote: true,
          },
          items,
          queued: [{ id: "q1", mode: "followup", text: "完成后请顺便检查测试覆盖率与类型定义。" }],
          activity: { status: "running", detail: "正在执行工具调用" },
          footer: {
            agent: "代码助手",
            model: "deepseek-v4-pro",
            thinkingLevel: "high",
            workspace: "/Users/dev/我的项目/penguin-harness",
            remote: true,
            usage: {
              contextTokens: 12_400,
              contextWindow: 200_000,
              totalTokens: 18_500,
              costUsd: 0.14,
            },
          },
          thinkingVisible: true,
        },
      }),
    );
    screen.start();

    const rendered = screen.getRenderedLines(narrowWidth);
    expect(rendered.length).toBeGreaterThan(10);
    for (const line of rendered) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(narrowWidth);
    }

    const plain = stripTerminalSequences(rendered.join("\n"));
    const narrowFooterLines = extractFooterLines(rendered);
    const narrowFooter = narrowFooterLines.join("\n");
    expect(plain).toContain("代码助手");
    expect(plain).toContain("待发送（1）");
    expect(plain).toContain("运行中……");
    // Redesigned 3-row footer: identity, permission/actions, and colored fixed-slot stats.
    expect(narrowFooterLines).toHaveLength(3);
    expect(narrowFooterLines[0]).toContain("deepseek-v4-pro");
    expect(narrowFooterLines[1]).toContain("远程");
    if (narrowFooterLines[1]!.includes("F1")) {
      expect(narrowFooterLines[1]).toContain("F1 帮助");
    }
    expect(narrowFooterLines[2]).toContain("ctx6%");
    expect(narrowFooterLines[2]).toContain("$0.14");
    expect(narrowFooter).not.toContain("tokens 18.5k");

    const wideRendered = screen.getRenderedLines(100);
    for (const line of wideRendered) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(100);
    }
    const wideRawFooterLines = extractRawFooterLines(wideRendered);
    const wideFooterLines = wideRawFooterLines.map((line) => stripTerminalSequences(line));
    const wideFooter = wideFooterLines.join("\n");
    expect(wideFooterLines).toHaveLength(3);
    expect(wideFooterLines[0]).toContain("deepseek-v4-pro");
    expect(wideFooterLines[0]).toContain("penguin-harness");
    expect(wideFooterLines[1]).toContain("远程");
    expect(wideFooterLines[1]).toContain("F1 帮助");
    expect(wideFooterLines[2]).toContain("ctx12.4k/200k 6%");
    expect(wideFooterLines[2]).toContain("$0.14");
    expect(wideFooter).not.toContain("tokens 18.5k");
    // Semantic footer colors on identity (gold model, green path) and stats (lavender ctx, gold cost).
    expect(wideRawFooterLines[0]).toContain("\x1b[1;38;2;242;201;107mdeepseek-v4-pro high\x1b[0m");
    expect(wideRawFooterLines[0]).toContain("\x1b[38;2;134;210;142m");
    expect(wideRawFooterLines[1]).toContain("\x1b[36m远程\x1b[0m");
    expect(wideRawFooterLines[2]).toContain("\x1b[38;2;196;167;231mctx12.4k/200k 6%\x1b[0m");
    expect(wideRawFooterLines[2]).toContain("\x1b[38;2;242;201;107m$0.14\x1b[0m");
  });

  it("switches bilingual copy dynamically between English and Chinese", () => {
    const term = new FakeTerminal(100, 28);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        locale: "en",
        color: false,
        initialState: {
          banner: { agent: "default", model: "claude-opus-4", workspace: "/repo/app" },
          items: [
            {
              id: "a1",
              kind: "assistant",
              thinking: "Plan next step",
              text: "Done.",
            },
            {
              id: "t1",
              kind: "tool",
              name: "exec_command",
              status: "approved",
            },
          ],
          queued: [{ id: "q1", mode: "steer", text: "check edge case" }],
          footer: {
            agent: "default",
            model: "claude-opus-4",
            workspace: "/repo/app",
            usage: { contextTokens: 4000, totalTokens: 6000 },
          },
        },
      }),
    );
    screen.start();

    const enLines = screen.getRenderedLines(100);
    const enText = enLines.join("\n");
    const enFooterLines = extractFooterLines(enLines);
    expect(enText).toContain("Thinking");
    expect(enText).toContain("Ctrl+T to hide");
    expect(enText).toContain("Plan next step");
    expect(enText).toContain("Run command");
    expect(enText).toContain("approved");
    expect(enText).toContain("Queued (1)");
    expect(enFooterLines).toHaveLength(3);
    expect(enFooterLines[0]).toContain("claude-opus-4");
    expect(enFooterLines[0]).toContain("/repo/app");
    expect(enFooterLines[1]).toContain("Ctrl+L model");
    expect(enFooterLines[1]).toContain("/ commands");
    expect(enFooterLines[1]).toContain("F1 help");
    expect(enFooterLines[2]).toContain("ctx4k");

    screen.setThinkingVisible(false);
    const enHidden = screen.getRenderedLines(100).join("\n");
    expect(enHidden).not.toContain("Thinking");
    expect(enHidden).not.toContain("Plan next step");

    screen.setThinkingVisible(true);
    screen.setLocale("zh");
    const zhLines = screen.getRenderedLines(100);
    const zhText = zhLines.join("\n");
    const zhFooterLines = extractFooterLines(zhLines);
    expect(zhText).toContain("思考过程");
    expect(zhText).toContain("Ctrl+T 收起");
    expect(zhText).toContain("运行命令");
    expect(zhText).toContain("已批准");
    expect(zhText).toContain("待发送（1）");
    expect(zhFooterLines).toHaveLength(3);
    expect(zhFooterLines[1]).toContain("Ctrl+L 模型");
    expect(zhFooterLines[1]).toContain("/ 命令");
    expect(zhFooterLines[1]).toContain("F1 帮助");
    expect(zhFooterLines[2]).toContain("ctx4k");
  });

  it("strips untrusted escape sequences, C0/C1 controls, CR overwrites, and bidi overrides across all surfaces", () => {
    const maliciousOscTitle = "\x1b]0;PWNED-TITLE\x07visible-title";
    const maliciousOsc52 = "\x1b]52;c;cHduZWQ=\x07after-osc52";
    const maliciousCsiClear = "\x1b[2J\x1b[H\x9b31mclean-body";
    const maliciousRis = "\x1bcreset-attempt";
    const maliciousBidi = "safe\u202eevil";
    const maliciousCr = "first\rsecond\x08\x07";

    expect(sanitizeSingleLine(maliciousOscTitle)).toBe("visible-title");
    expect(sanitizeSingleLine(maliciousOsc52)).toBe("after-osc52");
    expect(sanitizeMultiline(maliciousCsiClear)).toBe("clean-body");
    expect(sanitizeSingleLine(maliciousRis)).toBe("reset-attempt");
    expect(sanitizeSingleLine(maliciousBidi)).toBe("safeevil");
    expect(sanitizeMultiline(maliciousCr)).toBe("first\nsecond");

    const term = new FakeTerminal(100, 30);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          banner: { agent: maliciousOscTitle, workspace: `/tmp/${maliciousOsc52}` },
          items: [
            { id: "u1", kind: "user", text: maliciousCsiClear },
            { id: "a1", kind: "assistant", text: `Result: ${maliciousOsc52} ${maliciousBidi}` },
            {
              id: "t1",
              kind: "tool",
              name: "exec_command",
              summary: maliciousRis,
              status: "done",
              output: `${maliciousCr}\n${maliciousOscTitle}`,
            },
          ],
          approval: {
            id: "ap1",
            toolName: "exec_command",
            summary: maliciousOscTitle,
            payload: `${maliciousCsiClear}\n${maliciousOsc52}`,
          },
          footer: { agent: maliciousOscTitle, model: maliciousRis },
        },
      }),
    );
    screen.start();

    const rawRendered = screen.getRenderedLines(100).join("\n");
    expect(rawRendered).not.toContain("\x1b]0;");
    expect(rawRendered).not.toContain("\x1b]52;");
    expect(rawRendered).not.toContain("\x1b[2J");
    expect(rawRendered).not.toContain("\x1bc");
    expect(rawRendered).not.toContain("\x9b");
    expect(rawRendered).not.toContain("\u202e");
    expect(rawRendered).not.toContain("\x08");
    expect(rawRendered).not.toContain("\r");
    expect(rawRendered).toContain("visible-title");
    expect(rawRendered).toContain("after-osc52");
    expect(rawRendered).toContain("clean-body");

    // Bracketed paste with untrusted escape sequences into the editor is also sanitized
    screen.clearApproval();
    term.send(`\x1b[200~hello \x1b]0;spoof\x07\x1b[31mworld\u202e\x1b[201~`);
    expect(screen.getDraft()).toBe("hello world");
  });

  it("reconciles update/remove/clear, bounds queued display, animates activity, and honors color env rules", () => {
    vi.useFakeTimers();
    expect(detectColorSupport(true, { NO_COLOR: "1" })).toBe(false);
    expect(detectColorSupport(false, { FORCE_COLOR: "1", NO_COLOR: "1" })).toBe(true);
    expect(detectColorSupport(true, { FORCE_COLOR: "0" })).toBe(false);
    expect(detectColorSupport(true, { TERM: "dumb" })).toBe(false);

    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        spinnerIntervalMs: 80,
        initialState: {
          items: [
            { id: "n1", kind: "notice", text: "Compacted context.", tone: "info" },
            { id: "u1", kind: "user", text: "Steer this run", steering: true },
          ],
          queued: [
            { id: "q1", mode: "steer", text: "first" },
            { id: "q2", mode: "followup", text: "second" },
            { id: "q3", mode: "followup", text: "third" },
            { id: "q4", mode: "followup", text: "fourth" },
            { id: "q5", mode: "followup", text: "fifth" },
          ],
          activity: { status: "compacting" },
          editorPlaceholder: "Ask Penguin",
        },
      }),
    );
    screen.start();
    screen.renderNow(true);

    const beforeLines = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    const before = beforeLines.join("\n");
    expect(before).toContain("Compacted context.");
    expect(before).toContain("Steer: Steer this run");
    expect(before).toContain("Queued (5)");
    expect(before).toContain("+1");
    expect(before).toContain("Compacting context...");
    // Placeholder renders inline on the › prompt line only when empty, never on dividers
    expect(beforeLines.some((line) => line.trimEnd() === "› Ask Penguin")).toBe(true);
    expect(
      beforeLines
        .filter((line) => line.startsWith("─"))
        .every((line) => !line.includes("Ask Penguin")),
    ).toBe(true);

    // Non-empty draft hides placeholder; clearing back to empty restores inline placeholder
    screen.setDraft("draft reply");
    const nonemptyLines = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(nonemptyLines.join("\n")).not.toContain("Ask Penguin");
    expect(nonemptyLines.some((line) => line.trimEnd() === "› draft reply")).toBe(true);

    screen.setDraft("");
    const reemptiedLines = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(reemptiedLines.some((line) => line.trimEnd() === "› Ask Penguin")).toBe(true);
    expect(
      reemptiedLines
        .filter((line) => line.startsWith("─"))
        .every((line) => !line.includes("Ask Penguin")),
    ).toBe(true);

    // Activity spinner advances across frames and stops cleanly on idle
    const firstFrame = screen.getRenderedLines(80).find((l) => l.includes("Compacting context..."));
    vi.advanceTimersByTime(100);
    const nextFrame = screen.getRenderedLines(80).find((l) => l.includes("Compacting context..."));
    expect(nextFrame).not.toBe(firstFrame);

    screen.removeItem("n1");
    expect(screen.getRenderedLines(80).join("\n")).not.toContain("Compacted context.");
    screen.clearTranscript();
    expect(screen.getRenderedLines(80).join("\n")).not.toContain("Steer this run");

    const baseFooter = {
      agent: "default",
      remote: true,
      connection: "https://remote.example",
      approvalMode: "read-only",
      statusText: "ready",
      usage: { contextLabel: "8k", tokensLabel: "10k", costLabel: "$0.02", elapsed: "1.2s" },
    };

    // Setup / no-active-model state stays compact (2 rows: identity + permission/actions) before metrics arrive.
    screen.update({
      activity: { status: "idle" },
      queued: [],
      footer: { ...baseFooter, usage: undefined },
    });
    const setupEmptyLines = screen.getRenderedLines(110);
    for (const line of setupEmptyLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(110);
    }
    const setupEmptyFooterLines = extractFooterLines(setupEmptyLines);
    expect(setupEmptyFooterLines).toHaveLength(2);
    expect(setupEmptyFooterLines[0]).toContain("https://remote.example");
    expect(setupEmptyFooterLines[1]).toContain("Read-only");
    expect(setupEmptyFooterLines[1]).toContain("remote");
    expect(setupEmptyFooterLines[1]).toContain("ready");
    expect(setupEmptyFooterLines[1]).toContain("F1 help");

    // Once metrics arrive, full height renders the 3rd dedicated fixed-slot stats row even without an active model.
    screen.update({ footer: baseFooter });
    const setupLines = screen.getRenderedLines(110);
    for (const line of setupLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(110);
    }
    const setupFooterLines = extractFooterLines(setupLines);
    const setupFooter = setupFooterLines.join("\n");
    expect(setupFooterLines).toHaveLength(3);
    expect(setupFooterLines[0]).toContain("https://remote.example");
    expect(setupFooterLines[1]).toContain("Read-only");
    expect(setupFooterLines[1]).toContain("remote");
    expect(setupFooterLines[1]).toContain("ready");
    expect(setupFooterLines[1]).toContain("F1 help");
    expect(setupFooterLines[2]).toContain("ctx8k");
    expect(setupFooterLines[2]).toContain("$0.02");
    expect(setupFooter).not.toContain("1.2s");
    expect(setupFooter).not.toContain("tokens 10k");

    // Active model at >= 21 rows renders the redesigned 3-row footer (identity, permission/actions, fixed-slot stats).
    screen.update({
      footer: { ...baseFooter, model: "gpt-5.4 (openai)" },
    });
    const wideLines = screen.getRenderedLines(110);
    for (const line of wideLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(110);
    }
    const wideFooterLines = extractFooterLines(wideLines);
    const wideFooter = wideFooterLines.join("\n");
    expect(wideFooterLines).toHaveLength(3);
    expect(wideFooterLines[0]).toContain("gpt-5.4");
    expect(wideFooterLines[0]).toContain("https://remote.example");
    expect(wideFooterLines[1]).toContain("Read-only");
    expect(wideFooterLines[1]).toContain("remote");
    expect(wideFooterLines[1]).toContain("ready");
    expect(wideFooterLines[1]).toContain("F1 help");
    expect(wideFooterLines[1]).not.toContain("ctx8k");
    expect(wideFooterLines[1]).not.toContain("$0.02");
    expect(wideFooterLines[2]).toContain("ctx8k");
    expect(wideFooterLines[2]).toContain("$0.02");
    expect(wideFooter).not.toContain("1.2s");
    expect(wideFooter).not.toContain("tokens 10k");

    const narrowLines = screen.getRenderedLines(46);
    for (const line of narrowLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(46);
    }
    const narrowFooterLines = extractFooterLines(narrowLines);
    const narrowFooter = narrowFooterLines.join("\n");
    expect(narrowFooterLines).toHaveLength(3);
    expect(narrowFooterLines[0]).toContain("gpt-5.4");
    expect(narrowFooterLines[0]).toContain("https://remote.example");
    expect(narrowFooterLines[1]).toContain("Read-only");
    expect(narrowFooterLines[1]).toContain("remote");
    if (narrowFooterLines[1]!.includes("F1")) {
      expect(narrowFooterLines[1]).toContain("F1 help");
    }
    expect(narrowFooterLines[2]).toContain("ctx8k");
    expect(narrowFooterLines[2]).toContain("$0.02");
    expect(narrowFooter).not.toContain("1.2s");
    expect(narrowFooter).not.toContain("tokens 10k");
    for (const line of screen.getRenderedLines(80)) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }

    // Short terminal (16-20 rows) merges identity + permission/actions into row 1 and keeps row 2 for stats.
    term.resize(110, 20);
    const shortFooterLines = extractFooterLines(screen.getRenderedLines(110));
    expect(shortFooterLines).toHaveLength(2);
    expect(shortFooterLines[0]).toContain("gpt-5.4");
    expect(shortFooterLines[0]).toContain("https://remote.example");
    expect(shortFooterLines[0]).toContain("Read-only");
    expect(shortFooterLines[0]).toContain("remote");
    expect(shortFooterLines[0]).toContain("F1 help");
    expect(shortFooterLines[1]).toContain("ctx8k");
    expect(shortFooterLines[1]).toContain("$0.02");

    // Very short terminal (< 16 rows) collapses footer to a single compact row while keeping key signals.
    term.resize(80, 14);
    const compactFooterLines = extractFooterLines(screen.getRenderedLines(80));
    expect(compactFooterLines).toHaveLength(1);
    expect(compactFooterLines[0]).toContain("Read-only");
    expect(compactFooterLines[0]).toContain("remote");
    expect(compactFooterLines[0]).toContain("ctx8k");
    expect(compactFooterLines[0]).toContain("$0.02");
    expect(compactFooterLines[0]).toContain("F1 help");
  });

  it("budgets Help overlay height on an 80x24 and shorter terminal so horizontal rules, footer, hints, and final shortcuts stay accessible via Down", () => {
    const parseHelpRange = (
      text: string,
    ): { readonly start: number; readonly end: number; readonly total: number } | null => {
      const match = /\b(\d+)-(\d+)\/(\d+)\b/.exec(text);
      if (!match) return null;
      return {
        start: Number(match[1]),
        end: Number(match[2]),
        total: Number(match[3]),
      };
    };

    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: false }));
    screen.start();

    screen.openHelp();
    const initialFrame = captureOverlayFrame(term, screen);
    const initialOverlay = extractBottomOverlayPanel(initialFrame, 80);
    const initialPlain = initialOverlay.join("\n");
    const initialRange = parseHelpRange(initialPlain);

    expect(initialFrame).toHaveLength(24);
    expect(initialOverlay.length).toBeLessThanOrEqual(19);
    expect(initialFrame.slice(-2).join("\n")).toContain("F1 help");
    expect(initialPlain).toContain("Keyboard shortcuts");
    expect(initialPlain).toContain("Esc or F1 to close");
    expect(initialRange).not.toBeNull();
    expect(initialRange!.start).toBe(1);
    const pageSize24 = initialRange!.end - initialRange!.start + 1;
    expect(pageSize24).toBeGreaterThan(0);
    expect(initialRange!.end).toBeLessThan(initialRange!.total);
    expect(initialPlain).not.toContain("Leave session when input is empty");
    expect(initialPlain).not.toContain("Metrics and units");
    for (const line of initialFrame) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }

    // Pressing Down walks through original shortcuts, reaches the bottom metrics section, and clamps without overshooting.
    const scrolledOverlays: string[] = [initialPlain];
    let bottomFrame = initialFrame;
    let bottomOverlay = initialOverlay;
    let bottomPlain = initialPlain;
    for (let i = 0; i < initialRange!.total + 5; i += 1) {
      term.send("\x1b[B");
      bottomFrame = captureOverlayFrame(term, screen);
      bottomOverlay = extractBottomOverlayPanel(bottomFrame, 80);
      bottomPlain = bottomOverlay.join("\n");
      scrolledOverlays.push(bottomPlain);
    }
    const scrollPathPlain = scrolledOverlays.join("\n");
    const bottomRange = parseHelpRange(bottomPlain);

    expect(bottomOverlay.length).toBeLessThanOrEqual(19);
    expect(bottomFrame.slice(-2).join("\n")).toContain("F1 help");
    expect(scrollPathPlain).toContain("PgUp / PgDn");
    expect(scrollPathPlain).toContain("Ctrl+Home / End");
    expect(scrollPathPlain).toContain("Session control");
    expect(scrollPathPlain).toContain("Esc");
    expect(scrollPathPlain).toContain("Ctrl+C");
    expect(scrollPathPlain).toContain("Ctrl+D");
    expect(scrollPathPlain).toContain("Leave session when input is empty");
    expect(bottomPlain).toContain("Metrics and units");
    expect(bottomPlain).toContain("tok/s");
    expect(bottomPlain).toContain("TTFT");
    expect(bottomPlain).toContain("KiB/s");
    expect(bottomPlain).toContain("no output");
    expect(bottomPlain).toContain("Esc or F1 to close");
    expect(bottomRange).toEqual({
      start: initialRange!.total - pageSize24 + 1,
      end: initialRange!.total,
      total: initialRange!.total,
    });

    // Pressing Up once immediately steps back from the clamped bottom.
    term.send("\x1b[A");
    const afterUpRange = parseHelpRange(captureOverlayFrame(term, screen).join("\n"));
    expect(afterUpRange).toEqual({
      start: bottomRange!.start - 1,
      end: bottomRange!.end - 1,
      total: initialRange!.total,
    });

    // Resizing shorter dynamically re-budgets lines while keeping rules, footer, hints, and Down access intact.
    term.resize(80, 12);
    const shortFrame = captureOverlayFrame(term, screen);
    const shortOverlay = extractBottomOverlayPanel(shortFrame, 80);
    const shortPlain = shortOverlay.join("\n");
    const shortRange = parseHelpRange(shortPlain);
    expect(shortFrame).toHaveLength(12);
    expect(shortOverlay.length).toBeLessThanOrEqual(9);
    expect(shortFrame.slice(-2).join("\n")).toContain("F1 help");
    expect(shortPlain).toContain("Esc or F1 to close");
    expect(shortRange).not.toBeNull();
    const shortPageSize = shortRange!.end - shortRange!.start + 1;
    expect(shortPageSize).toBeGreaterThan(0);
    expect(shortPageSize).toBeLessThan(pageSize24);
    for (const line of shortFrame) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }

    for (let i = 0; i < shortRange!.total + 5; i += 1) {
      term.send("\x1b[B");
    }
    const shortBottomFrame = captureOverlayFrame(term, screen);
    const shortBottomOverlay = extractBottomOverlayPanel(shortBottomFrame, 80);
    const shortBottomPlain = shortBottomOverlay.join("\n");
    const shortBottomRange = parseHelpRange(shortBottomPlain);
    expect(shortBottomOverlay.length).toBeLessThanOrEqual(9);
    expect(shortBottomFrame.slice(-2).join("\n")).toContain("F1 help");
    expect(shortBottomPlain).toContain("KiB/s");
    expect(shortBottomPlain).toContain("no output");
    expect(shortBottomPlain).toContain("Expand or collapse tool output");
    expect(shortBottomRange).toEqual({
      start: shortRange!.total - shortPageSize + 1,
      end: shortRange!.total,
      total: shortRange!.total,
    });
    expect(shortBottomPlain).toContain("Esc or F1 to close");

    // Resizing taller clamps the scroll offset back cleanly so all shortcuts, commands, and metrics fit without scrolling.
    term.resize(80, 52);
    const tallFrame = captureOverlayFrame(term, screen);
    const tallOverlay = extractBottomOverlayPanel(tallFrame, 80);
    const tallPlain = tallOverlay.join("\n");
    expect(tallFrame.slice(-2).join("\n")).toContain("F1 help");
    expect(tallPlain).toContain("Compose and send");
    expect(tallPlain).toContain("Ctrl+P");
    expect(tallPlain).toContain("Shift+Tab");
    expect(tallPlain).toContain("/login");
    expect(tallPlain).toContain("/logout");
    expect(tallPlain).toContain("/settings");
    expect(tallPlain).toContain("/resume");
    expect(tallPlain).toContain("PgUp / PgDn");
    expect(tallPlain).toContain("Ctrl+Home / End");
    expect(tallPlain).toContain("Ctrl+D");
    expect(tallPlain).toContain("Metrics and units");
    expect(tallPlain).toContain("tok/s");
    expect(tallPlain).toContain("TTFT");
    expect(tallPlain).toContain("KiB/s");
    expect(tallPlain).toContain("no output");
    expect(tallPlain).toContain("Esc or F1 to close");
    expect(parseHelpRange(tallPlain)).toBeNull();

    // Switching to Chinese renders localized help with all hotkeys, commands, and metrics within columns.
    screen.closeOverlay();
    screen.setLocale("zh");
    screen.openHelp();
    const zhFrame = captureOverlayFrame(term, screen);
    const zhOverlay = extractBottomOverlayPanel(zhFrame, 80);
    const zhHelp = zhOverlay.join("\n");
    expect(zhFrame.slice(-2).join("\n")).toContain("F1 帮助");
    expect(zhHelp).toContain("快捷键");
    expect(zhHelp).toContain("Ctrl+P");
    expect(zhHelp).toContain("Shift+Tab");
    expect(zhHelp).toContain("/login");
    expect(zhHelp).toContain("/settings");
    expect(zhHelp).toContain("/resume");
    expect(zhHelp).toContain("PgUp / PgDn");
    expect(zhHelp).toContain("Ctrl+Home / End");
    expect(zhHelp).toContain("指标与单位");
    expect(zhHelp).toContain("未收到输出");
    for (const line of zhFrame) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }
  });

  it("budgets Picker overlay list rows on an 80x24 and shorter terminal without clipping rules, footer, hints, or duplicating counters", async () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: false }));
    screen.start();

    const models = Array.from({ length: 15 }, (_, index) => ({
      provider: "anthropic",
      modelId: `model-${index + 1}`,
      description: `Detail for model ${index + 1}`,
    }));
    const pickedPromise = screen.openModelPicker({ items: models });

    const initialFrame = captureOverlayFrame(term, screen);
    const initialOverlay = extractBottomOverlayPanel(initialFrame, 80);
    const initialPlain = initialOverlay.join("\n");
    expect(initialFrame).toHaveLength(24);
    expect(initialOverlay.length).toBeLessThanOrEqual(19);
    expect(initialFrame[23]).toContain("F1 help");
    expect(initialPlain).toContain("Switch model");
    // Scrolling picker keeps a single position counter in the scroll indicator and omits redundant header count.
    expect(initialOverlay[1]).not.toMatch(/\d+\/\d+/);
    expect(initialPlain).not.toContain("15/15");
    expect(initialPlain).toContain("model-1");
    expect(initialPlain).toContain("Detail for model 1");
    expect(initialPlain).toContain("1/15 ↓");
    expect(initialPlain.match(/\d+\/\d+/g)).toEqual(["1/15"]);
    expect(initialPlain).toContain("Up/Down move");
    for (const line of initialFrame) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }

    // PageDown advances by the budgeted visible page size (9 rows on 80x24) rather than hardcoded 10.
    term.send("\x1b[6~");
    const page2Frame = captureOverlayFrame(term, screen);
    const page2Overlay = extractBottomOverlayPanel(page2Frame, 80);
    const page2Plain = page2Overlay.join("\n");
    expect(page2Overlay[1]).not.toMatch(/\d+\/\d+/);
    expect(page2Plain).toContain("model-10");
    expect(page2Plain).toContain("↑ 10/15 ↓");
    expect(page2Plain.match(/\d+\/\d+/g)).toEqual(["10/15"]);
    expect(page2Plain).toContain("Up/Down move");

    // Another PageDown reaches the final model cleanly with rules, footer, and hints intact.
    term.send("\x1b[6~");
    const lastFrame = captureOverlayFrame(term, screen);
    const lastOverlay = extractBottomOverlayPanel(lastFrame, 80);
    const lastPlain = lastOverlay.join("\n");
    expect(lastOverlay.length).toBeLessThanOrEqual(19);
    expect(lastFrame[23]).toContain("F1 help");
    expect(lastOverlay[1]).not.toMatch(/\d+\/\d+/);
    expect(lastPlain).toContain("model-15");
    expect(lastPlain).toContain("Detail for model 15");
    expect(lastPlain).toContain("↑ 15/15");
    expect(lastPlain).not.toContain("15/15 ↓");
    expect(lastPlain.match(/\d+\/\d+/g)).toEqual(["15/15"]);
    expect(lastPlain).toContain("Up/Down move");

    // PageUp steps back by the visible page size.
    term.send("\x1b[5~");
    const pageBackPlain = extractBottomOverlayPanel(captureOverlayFrame(term, screen), 80).join(
      "\n",
    );
    expect(pageBackPlain).toContain("↑ 6/15 ↓");
    expect(pageBackPlain.match(/\d+\/\d+/g)).toEqual(["6/15"]);

    // Short terminals progressively trim visible rows, scroll line, and detail before ever clipping rules/hints.
    for (const [rows, maxOverlayRows] of [
      [16, 12],
      [14, 11],
      [13, 10],
    ] as const) {
      term.resize(80, rows);
      const resizedFrame = captureOverlayFrame(term, screen);
      const resizedOverlay = extractBottomOverlayPanel(resizedFrame, 80);
      const resizedPlain = resizedOverlay.join("\n");
      expect(resizedFrame).toHaveLength(rows);
      expect(resizedOverlay.length).toBeLessThanOrEqual(maxOverlayRows);
      expect(resizedFrame[rows - 1]).toContain("F1 help");
      expect(resizedPlain).toContain("model-6");
      expect(resizedPlain).toContain("Up/Down move");
      for (const line of resizedFrame) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(80);
      }
    }

    // Down + Enter still selects the next model accurately on a tight viewport.
    term.send("\x1b[B");
    term.send("\r");
    expect((await pickedPromise)?.modelId).toBe("model-7");
  });

  it("shows a single accurate position/filtered header counter for non-scrolling pickers, updates across navigation/filtering, and stays unclipped in CJK", async () => {
    const term = new FakeTerminal(64, 20);
    const screen = trackScreen(createTuiScreen({ terminal: term, locale: "zh", color: false }));
    screen.start();

    const pickPromise = screen.openPicker({
      title: "选择模型配置",
      subtitle: "为当前工作区选择可用模型，支持中英文筛选",
      items: [
        { id: "m1", label: "深度求索 DeepSeek", value: "m1", description: "主力推理模型" },
        { id: "m2", label: "通义千问 Qwen", value: "m2", description: "中文代码助手" },
        { id: "m3", label: "智谱清言 GLM", value: "m3", description: "长上下文处理" },
      ],
    });

    // Non-scrolling menu: first item selected -> header shows 1/3 (single counter, no scroll row).
    const firstFrame = captureOverlayFrame(term, screen);
    const firstOverlay = extractBottomOverlayPanel(firstFrame, 64);
    const firstPlain = firstOverlay.join("\n");
    expect(firstFrame[19]).toContain("F1 帮助");
    expect(firstOverlay[1]).toContain("选择模型配置");
    expect(firstOverlay[1]).toContain("1/3");
    expect(firstPlain.match(/\d+\/\d+/g)).toEqual(["1/3"]);
    expect(firstPlain).not.toContain("↑");
    expect(firstPlain).not.toContain("↓");
    for (const line of firstFrame) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(64);
    }

    // Pressing Down advances the single header counter from 1/3 to 2/3.
    term.send("\x1b[B");
    const secondOverlay = extractBottomOverlayPanel(captureOverlayFrame(term, screen), 64);
    expect(secondOverlay[1]).toContain("2/3");
    expect(secondOverlay.join("\n").match(/\d+\/\d+/g)).toEqual(["2/3"]);

    // Filtering narrows the list and updates the header counter to position/filtered count (1/1).
    for (const ch of "Qwen") {
      term.send(ch);
    }
    const filteredFrame = captureOverlayFrame(term, screen);
    const filteredOverlay = extractBottomOverlayPanel(filteredFrame, 64);
    expect(filteredOverlay[1]).toContain("1/1");
    expect(filteredOverlay.join("\n").match(/\d+\/\d+/g)).toEqual(["1/1"]);
    expect(filteredOverlay.join("\n")).toContain("通义千问 Qwen");
    for (const line of filteredFrame) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(64);
    }

    // Filtering to zero matches renders localized no-match copy with no stale counter.
    term.send("Z");
    const emptyOverlay = extractBottomOverlayPanel(captureOverlayFrame(term, screen), 64);
    expect(emptyOverlay[1]).not.toMatch(/\d+\/\d+/);
    expect(emptyOverlay.join("\n")).toContain("没有匹配项。");
    expect(emptyOverlay.join("\n")).not.toMatch(/\d+\/\d+/);

    // Backspace restores the matching item and Enter resolves it.
    term.send("\x7f");
    term.send("\r");
    expect((await pickPromise)?.value).toBe("m2");

    // Non-searchable 2-item confirmation menu starts at 1/2 and advances to 2/2.
    const confirmPromise = screen.openPicker({
      title: "确认保存设置",
      searchable: false,
      items: [
        { id: "yes", label: "确认保存", value: true },
        { id: "no", label: "取消", value: false },
      ],
    });
    const confirm1 = extractBottomOverlayPanel(captureOverlayFrame(term, screen), 64);
    expect(confirm1[1]).toContain("1/2");
    expect(confirm1.join("\n").match(/\d+\/\d+/g)).toEqual(["1/2"]);

    term.send("\x1b[B");
    const confirm2 = extractBottomOverlayPanel(captureOverlayFrame(term, screen), 64);
    expect(confirm2[1]).toContain("2/2");
    expect(confirm2.join("\n").match(/\d+\/\d+/g)).toEqual(["2/2"]);
    term.send("\r");
    expect((await confirmPromise)?.value).toBe(false);

    // Filtering a scrolling list until all matches fit moves the single counter from scroll row to header.
    const scrollToFitPromise = screen.openPicker({
      title: "切换模型",
      items: Array.from({ length: 12 }, (_, idx) => ({
        id: `m-${idx + 1}`,
        label: `model-${idx + 1}`,
        value: idx + 1,
      })),
    });
    const scrollInitial = extractBottomOverlayPanel(captureOverlayFrame(term, screen), 64);
    expect(scrollInitial[1]).not.toMatch(/\d+\/\d+/);
    expect(scrollInitial.join("\n")).toContain("1/12 ↓");
    expect(scrollInitial.join("\n").match(/\d+\/\d+/g)).toEqual(["1/12"]);

    for (const ch of "model-1") {
      term.send(ch);
    }
    const shrunk = extractBottomOverlayPanel(captureOverlayFrame(term, screen), 64);
    expect(shrunk[1]).toContain("1/4");
    expect(shrunk.join("\n").match(/\d+\/\d+/g)).toEqual(["1/4"]);
    expect(shrunk.join("\n")).not.toContain("↓");
    term.send("\x1b[B");
    const shrunkSecond = extractBottomOverlayPanel(captureOverlayFrame(term, screen), 64);
    expect(shrunkSecond[1]).toContain("2/4");
    expect(shrunkSecond.join("\n").match(/\d+\/\d+/g)).toEqual(["2/4"]);
    term.send("\x1b");
    expect(await scrollToFitPromise).toBeNull();
  });

  it("renders regular-weight user prompts, semantic Markdown, and streaming tables without stale or duplicate rows across screen resizes", () => {
    vi.stubEnv("FORCE_COLOR", "3");
    vi.stubEnv("COLORFGBG", "15;0");
    const term = new FakeTerminal(88, 28);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: true,
        initialState: {
          items: [
            { id: "u1", kind: "user", text: "Summarize services.", timestamp: "15:20" },
            {
              id: "a1",
              kind: "assistant",
              streaming: true,
              text: [
                "## Services",
                "",
                "Use `start()` in TS:",
                "",
                "```ts",
                "export const port = 4123;",
                "```",
                "",
                "| Service | Region | Latency | Endpoint |",
                "| --- | --- | --- | --- |",
                "| `api` | us-east | 10ms | [API](https://penguin.ooo/api) |",
              ].join("\n"),
            },
          ],
        },
      }),
    );
    screen.start();
    screen.renderNow(true);

    const wideRaw = screen.getRenderedLines(88).join("\n");
    const widePlain = stripTerminalSequences(wideRaw);
    expect(wideRaw).not.toContain("\x1b[1mSummarize services.");
    expect(wideRaw).toContain("\x1b[1;38;2;245;194;142mServices\x1b[22;39m");
    expect(wideRaw).toContain("\x1b[38;2;134;228;146mstart()\x1b[39m");
    expect(wideRaw).toContain("\x1b[38;2;203;166;247mexport\x1b[39m");
    expect(widePlain).not.toMatch(/[┌┐└┘│├┤┬┴┼]/);
    expect(widePlain).toContain("15:20");

    // Stream another row while resizing to a narrow terminal and back to wide.
    screen.upsertItem({
      id: "a1",
      kind: "assistant",
      streaming: false,
      text: [
        "## Services",
        "",
        "Use `start()` in TS:",
        "",
        "```ts",
        "export const port = 4123;",
        "```",
        "",
        "| Service | Region | Latency | Endpoint |",
        "| --- | --- | --- | --- |",
        "| `api` | us-east | 10ms | [API](https://penguin.ooo/api) |",
        "| `gateway` | eu-west | 18ms | [Gateway](https://penguin.ooo/gw) |",
      ].join("\n"),
    });

    term.resize(28, 28);
    const narrowLines = screen.getRenderedLines(28);
    const narrowPlain = stripTerminalSequences(narrowLines.join("\n"));
    expect(narrowPlain).toContain("Service: api");
    expect(narrowPlain).toContain("Service: gateway");
    expect(narrowPlain.match(/Service: gateway/g)).toHaveLength(1);
    for (const line of narrowLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(28);
    }

    term.resize(88, 28);
    const backWideLines = screen.getRenderedLines(88);
    const backWidePlain = stripTerminalSequences(backWideLines.join("\n"));
    expect(backWidePlain).not.toContain("Service: gateway");
    expect(backWidePlain.match(/gateway/g)).toHaveLength(1);
    for (const line of backWideLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(88);
    }
  });
});
