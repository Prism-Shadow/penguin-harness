/**
 * Penguin TUI fullscreen bottom-docked layout behavior.
 *
 * Scenarios:
 * - Given an empty or short transcript on an 80x24 terminal, when rendered across idle, busy
 *   (activity + queue), and inline approval states, transcript lines stay at the top while
 *   flexible empty rows dock the bottom chrome to row `terminal.rows - 1` without injecting
 *   fake blank entries into the transcript.
 * - Given a transcript whose natural height plus bottom chrome meets or exceeds `terminal.rows`,
 *   when rendered, zero spacer rows are inserted so logical document output stays contiguous and
 *   settled transcript rows preserve string identity.
 * - Given a `FullscreenLayout` with top and bottom children, when `render()` or
 *   `renderNow(true)` executes, each child renders at most once per frame, unchanged renders
 *   reuse the cached frame array, and child updates, `removeChild`, `clear`, and `invalidate`
 *   reconcile cleanly.
 * - Given a bottom-docked composer with hardware cursor enabled and slash completion, when typing
 *   ASCII and CJK text or opening and closing autocomplete, `CURSOR_MARKER` stays on the docked
 *   prompt row, never leaks to terminal output, hardware cursor positioning matches CJK cell
 *   width, and dismissing autocomplete leaves zero stale rows.
 * - Given short content on an 80x24 terminal, when the model picker or help panel opens and
 *   closes, the rendered frame remains `terminal.rows` lines tall with no blank rows below the
 *   footer, replacing the editor at the bottom with full-width horizontal rules (no side walls)
 *   above the compact bottom footer while restoring the docked prompt, adaptive footer, editor
 *   focus, and hardware cursor on Esc.
 * - Given vertical and horizontal terminal resizes as well as degenerate dimensions (`rows` <= 0,
 *   `NaN`, `Infinity`, fractional values, non-positive/NaN width, empty children, or empty bottom
 *   chrome), the layout re-docks or falls back safely without throwing or trailing padding.
 * - Given localized Chinese (`zh`) CJK banner, chat, queue, activity, approval, and footer at
 *   standard (80x24) and narrow (44x16) sizes, short content docks to the bottom, wrapped long
 *   CJK content overflows cleanly without extra spacer rows, and every row fits terminal width.
 * - Given an active model and an in-progress draft at representative viewport sizes (80x24,
 *   120x28, 184x32), when transitioning from idle through connecting, TTFT, streaming, 1/2/0
 *   running agents (above the composer), footer flash and expiry, queued busy, back to idle,
 *   and opening/closing a bottom overlay, the editor prompt and hardware cursor row stay steady,
 *   ActivityBar timer and right-hint anchors do not shift across label/detail/elapsed changes,
 *   every rendered frame stays within terminal columns, and closing the overlay restores the
 *   draft, cursor position, and focus.
 * - Given narrow terminal widths (38, 30, 24, 16, 2), non-interruptible activity, or multi-hour
 *   elapsed durations, ActivityBar drops secondary right tokens gracefully without wrapping or
 *   shifting surviving right anchors when label length changes.
 * - Given a `FullscreenLayout`, when started and stopped, it enters and restores alternate screen
 *   (1049) and renders `terminal.rows` screen lines.
 * - Given overflowing history in `FullscreenLayout`, when scrolled via mouse wheel, PageUp/PageDown,
 *   and Ctrl+Home/Ctrl+End, only history scrolls while bottom editor and footer stay pinned.
 * - Given `FullscreenLayout` at bottom or scrolled away, appending auto-follows at bottom, preserves
 *   visible lines while away, and resumes following after Ctrl+End or `resetHistoryView()`.
 * - Given a running `FullscreenLayout`, when resized taller, shorter, narrower, or tall enough to
 *   fit all history, display dimensions, bottom docking, and scroll state adapt cleanly.
 * - Given a real `createTuiScreen` with overflowing history and an active draft, when scrolled up
 *   with PageUp and returned with Ctrl+End, the jump-to-latest marker renders on the composer top
 *   row above the draft (never over transcript lines) while scrolled and clears at Ctrl+End,
 *   keeping the draft and hardware cursor intact.
 */
import {
  Container,
  CURSOR_MARKER,
  stripTerminalSequences,
  visibleWidth,
  wrapTextWithAnsi,
  type Component,
  type Terminal,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import { FullscreenLayout } from "../src/screen/layout.js";
import { fullscreenRows } from "./tui-frame.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];
  showCursorCount = 0;
  hideCursorCount = 0;
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 80, rows = 24) {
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

  hideCursor(): void {
    this.hideCursorCount += 1;
  }

  showCursor(): void {
    this.showCursorCount += 1;
  }

  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }

  type(text: string): void {
    for (const ch of text) {
      this.send(ch);
    }
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }

  clearWrites(): void {
    this.writes = [];
    this.showCursorCount = 0;
    this.hideCursorCount = 0;
  }

  rawOutput(): string {
    return this.writes.join("");
  }

  renderedFrameLines(): string[] {
    return fullscreenRows(this.rawOutput()).map((line) => stripTerminalSequences(line));
  }

  renderedHardwareCursor(): { row: number; col: number } | null {
    const raw = this.rawOutput();
    const startMarker = "\x1b[?2026h";
    const endMarker = "\x1b[?2026l";
    const startIdx = raw.lastIndexOf(startMarker);
    const endIdx = startIdx === -1 ? -1 : raw.indexOf(endMarker, startIdx + startMarker.length);
    if (startIdx === -1 || endIdx === -1) return null;
    const framePayload = raw.slice(startIdx + startMarker.length, endIdx);
    const match = /\x1b\[(\d+);(\d+)H\x1b\[\?25h$/.exec(framePayload);
    if (!match) return null;
    return { row: Number(match[1]) - 1, col: Number(match[2]) - 1 };
  }
}

class StubComponent implements Component {
  renderCalls = 0;
  lastWidth = -1;
  private lines: readonly string[];
  private freshArrayEachRender: boolean;

  constructor(lines: readonly string[], freshArrayEachRender = false) {
    this.lines = lines;
    this.freshArrayEachRender = freshArrayEachRender;
  }

  setLines(lines: readonly string[]): void {
    this.lines = lines;
  }

  invalidate(): void {}

  render(width: number): readonly string[] {
    this.renderCalls += 1;
    this.lastWidth = width;
    return this.freshArrayEachRender ? [...this.lines] : this.lines;
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
}

const activeScreens: PenguinTuiScreen[] = [];
const activeLayouts: FullscreenLayout[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

function trackLayout(layout: FullscreenLayout): FullscreenLayout {
  activeLayouts.push(layout);
  return layout;
}

afterEach(async () => {
  vi.useRealTimers();
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
  while (activeLayouts.length > 0) {
    activeLayouts.pop()!.stop({ preserveScreen: true });
  }
});

describe("TUI fullscreen bottom-docked layout", () => {
  it("docks idle, busy, queued, and approval bottom chrome to terminal.rows while keeping short transcript at the top", () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          editorPlaceholder: "/ for commands",
          footer: {
            agent: "default",
            model: "claude-opus-4",
            workspace: "/repo/app",
          },
        },
      }),
    );
    screen.start();

    const fullRule = "─".repeat(80);

    // Empty transcript: blank spacers above 3-row editor + stable 3-row footer (no fake transcript items).
    const emptyLines = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(emptyLines).toHaveLength(24);
    const emptyTopRuleIdx = emptyLines.indexOf(fullRule);
    const emptyBottomRuleIdx = emptyLines.lastIndexOf(fullRule);
    expect(emptyTopRuleIdx).toBeGreaterThan(0);
    expect(emptyLines.slice(0, emptyTopRuleIdx).every((line) => line === "")).toBe(true);
    expect(emptyBottomRuleIdx).toBe(emptyTopRuleIdx + 2);
    expect(emptyLines[emptyTopRuleIdx + 1]!.trimEnd()).toBe("› / for commands");
    const emptyFooter = emptyLines.slice(emptyBottomRuleIdx + 1);
    expect(emptyFooter).toHaveLength(3);
    expect(emptyFooter[0]).toContain("claude-opus-4");
    expect(emptyFooter[0]).toContain("/repo/app");
    expect(emptyFooter.at(-2)).toContain("F1 help");
    expect(emptyFooter.at(-1)).toContain("ctx—");

    // Short transcript (banner + 1 turn): stays at top while activity/queue/editor/footer dock at bottom.
    screen.update({
      banner: { version: "0.2.22", agent: "default" },
      items: [
        { id: "u1", kind: "user", text: "Hello Penguin" },
        { id: "a1", kind: "assistant", text: "Ready to help." },
      ],
      activity: { status: "running", detail: "inspecting workspace" },
      queued: [{ id: "q1", mode: "followup", text: "run tests next" }],
    });

    const busyLines = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(busyLines).toHaveLength(24);
    expect(busyLines[0]).toContain("Penguin 0.2.22");
    expect(busyLines[2]).toContain("› Hello Penguin");
    expect(busyLines[4]).toContain("Ready to help.");
    // Flexible spacer sits strictly after transcript and before activity/queue/editor/footer.
    const activityIdx = busyLines.findIndex((line) => line.includes("Running..."));
    const queueIdx = busyLines.findIndex((line) => line.includes("Queued (1)"));
    const busyTopRuleIdx = busyLines.indexOf(fullRule);
    const editorPromptIdx = busyLines.findIndex((line) => line.trimEnd() === "› / for commands");
    const busyBottomRuleIdx = busyLines.lastIndexOf(fullRule);
    expect(activityIdx).toBeGreaterThan(5);
    expect(busyLines.slice(6, activityIdx).every((line) => line === "")).toBe(true);
    expect(queueIdx).toBe(activityIdx + 1);
    expect(busyTopRuleIdx).toBeGreaterThan(queueIdx);
    expect(editorPromptIdx).toBe(busyTopRuleIdx + 1);
    expect(editorPromptIdx).toBe(emptyTopRuleIdx + 1);
    expect(busyBottomRuleIdx).toBe(editorPromptIdx + 1);
    const busyFooter = busyLines.slice(busyBottomRuleIdx + 1);
    expect(busyFooter).toHaveLength(3);
    expect(busyFooter[0]).toContain("claude-opus-4");
    expect(busyFooter.at(-2)).toContain("F1 help");
    expect(busyFooter.at(-1)).toContain("ctx—");

    // Inline approval replaces bottom chrome and stays docked to the bottom row while preserving draft.
    screen.setDraft("keep my draft");
    screen.setApproval({
      id: "ap1",
      toolName: "exec_command",
      payload: "git status",
    });
    const approvalLines = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(approvalLines).toHaveLength(24);
    expect(approvalLines[0]).toContain("Penguin 0.2.22");
    const approvalRuleIdx = approvalLines.findIndex((line) => line === fullRule);
    expect(approvalRuleIdx).toBeGreaterThan(5);
    expect(approvalLines.slice(6, approvalRuleIdx).every((line) => line === "")).toBe(true);
    expect(approvalLines.at(-1)).toContain("Enter");

    // Closing approval restores editor + adaptive footer docked at bottom with draft intact.
    screen.clearApproval();
    const restored = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(restored).toHaveLength(24);
    const restoredPromptIdx = restored.findIndex((line) => line.trimEnd() === "› keep my draft");
    const restoredBottomRuleIdx = restored.lastIndexOf(fullRule);
    expect(restoredPromptIdx).toBe(editorPromptIdx);
    expect(restoredBottomRuleIdx).toBe(restoredPromptIdx + 1);
    const restoredFooter = restored.slice(restoredBottomRuleIdx + 1);
    expect(restoredFooter[0]).toContain("claude-opus-4");
    expect(restoredFooter.at(-2)).toContain("F1 help");
    expect(restoredFooter.at(-1)).toContain("ctx—");
  });

  it("inserts zero spacer rows when transcript plus bottom chrome meets or exceeds terminal.rows", () => {
    const term = new FakeTerminal(80, 12);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          items: Array.from({ length: 12 }, (_, idx) => ({
            id: `u${idx}`,
            kind: "user" as const,
            text: `message-${idx + 1}`,
          })),
          footer: { agent: "default", model: "claude-opus-4" },
        },
      }),
    );
    screen.start();

    const longLines = screen.getRenderedLines(80);
    const plain = longLines.map((line) => stripTerminalSequences(line));
    // 12 user messages * 2 lines (text + gap) = 24 transcript lines + 3 editor + 1 footer = 28 lines.
    expect(longLines.length).toBeGreaterThan(term.rows);
    const lastMessageIdx = plain.findIndex((line) => line.includes("message-12"));
    const editorBorderIdx = plain.findIndex((line) => line === "─".repeat(80));
    // Exactly one trailing gap line from the last message itself, zero extra layout padding.
    expect(editorBorderIdx - lastMessageIdx).toBe(2);
    expect(plain.at(-1)).toContain("claude-opus-4");

    // Streaming a new item preserves exact string identity on settled transcript rows.
    screen.upsertItem({
      id: "a-stream",
      kind: "assistant",
      text: "streaming chunk",
      streaming: true,
    });
    const nextLines = screen.getRenderedLines(80);
    expect(nextLines[0]).toBe(longLines[0]);
    expect(nextLines[lastMessageIdx]).toBe(longLines[lastMessageIdx]);

    // Exact-fit height (top + bottom === terminal.rows) also inserts zero spacer rows.
    const exactTerm = new FakeTerminal(60, 6);
    const exactTui = new FullscreenLayout(exactTerm, false);
    exactTui.addChild(new StubComponent(["t1", "t2", "t3"]));
    exactTui.addChild(new StubComponent(["b1", "b2", "b3"]));
    expect(exactTui.render(60)).toEqual(["t1", "t2", "t3", "b1", "b2", "b3"]);
  });

  it("renders each child once per frame, reuses unchanged layout cache, and handles child mutations", () => {
    const term = new FakeTerminal(60, 8);
    const tui = trackLayout(new FullscreenLayout(term, false));
    const top = new StubComponent(["top-1"], false);
    const bottom = new StubComponent(["bot-1", "bot-2"], true);
    tui.addChild(top);
    tui.addChild(bottom);

    // First render calls each child exactly once and inserts 5 flexible empty rows.
    const first = tui.render(60);
    expect(top.renderCalls).toBe(1);
    expect(bottom.renderCalls).toBe(1);
    expect(first).toEqual(["top-1", "", "", "", "", "", "bot-1", "bot-2"]);

    // Second render with identical content (including fresh equal array from bottom) reuses cached array.
    const second = tui.render(60);
    expect(top.renderCalls).toBe(2);
    expect(bottom.renderCalls).toBe(2);
    expect(second).toBe(first);

    // renderNow(true) renders each child exactly once (no duplicate pass).
    tui.start();
    top.renderCalls = 0;
    bottom.renderCalls = 0;
    tui.renderNow(true);
    expect(top.renderCalls).toBe(1);
    expect(bottom.renderCalls).toBe(1);
    tui.stop();

    // Same-length line change invalidates cache cleanly.
    bottom.setLines(["bot-1", "bot-2-edited"]);
    const edited = tui.render(60);
    expect(edited).not.toBe(first);
    expect(edited[7]).toBe("bot-2-edited");

    // Different-length line change shrinks spacer accurately.
    bottom.setLines(["bot-1", "bot-2", "bot-3"]);
    expect(tui.render(60)).toEqual(["top-1", "", "", "", "", "bot-1", "bot-2", "bot-3"]);

    // Replacing a child with the same child count busts cache by child identity.
    const replacementBottom = new StubComponent(["alt-1"]);
    tui.removeChild(bottom);
    // Single child remaining: zero trailing blank spacers appended.
    expect(tui.render(60)).toEqual(["top-1"]);
    tui.addChild(replacementBottom);
    expect(tui.render(60)).toEqual(["top-1", "", "", "", "", "", "", "alt-1"]);

    // Replacing bottom child at same index (same children.length) re-renders cleanly.
    const altBottom2 = new StubComponent(["alt-2"]);
    tui.children[1] = altBottom2;
    expect(tui.render(60)).toEqual(["top-1", "", "", "", "", "", "", "alt-2"]);

    // invalidate() drops the layout cache even when output matches.
    const beforeInvalidate = tui.render(60);
    tui.invalidate();
    const afterInvalidate = tui.render(60);
    expect(afterInvalidate).not.toBe(beforeInvalidate);
    expect(afterInvalidate).toEqual(beforeInvalidate);

    // clear() resets children and returns empty lines.
    tui.clear();
    expect(tui.render(60)).toEqual([]);
  });

  it("preserves hardware cursor positioning for ASCII/CJK drafts and handles autocomplete without stale rows", async () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        showHardwareCursor: true,
        initialState: {
          banner: { version: "0.2.22", agent: "default" },
          commands: [
            { name: "model", description: "Switch active model" },
            { name: "memory", description: "Inspect memory" },
          ],
          footer: { agent: "default", model: "claude-opus-4" },
        },
      }),
    );
    screen.start();

    const fullRule = "─".repeat(80);

    // Type CJK text into the docked editor (› = 2 cols, 你好世界 = 8 cols -> hardware cursor col 10 -> 1-indexed 11G).
    term.type("你好世界");
    const cjkLines = screen.getRenderedLines(80);
    const cjkPlain = cjkLines.map((line) => stripTerminalSequences(line));
    expect(cjkLines).toHaveLength(24);
    const promptRow = cjkPlain.findIndex((line) => line.includes("你好世界"));
    expect(promptRow).toBeGreaterThan(0);
    const promptLine = cjkLines[promptRow]!;
    const markerIdx = promptLine.indexOf(CURSOR_MARKER);
    expect(markerIdx).toBeGreaterThan(-1);
    expect(visibleWidth(promptLine.slice(0, markerIdx))).toBe(10);
    const footerRows = cjkLines.length - 1 - cjkPlain.lastIndexOf(fullRule);
    expect(footerRows).toBe(3);

    term.clearWrites();
    screen.renderNow(true);
    const rawWrite = term.rawOutput();
    // CURSOR_MARKER is stripped before writing to terminal and cursor lands on promptRow, col 10.
    expect(rawWrite).not.toContain(CURSOR_MARKER);
    expect(term.renderedHardwareCursor()).toEqual({ row: promptRow, col: 10 });

    // Opening slash autocomplete pushes the editor upward while keeping the footer docked at the bottom.
    screen.setDraft("");
    term.type("/m");
    await flushMicrotasks();
    const withMenu = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(withMenu).toHaveLength(24);
    expect(withMenu[0]).toContain("Penguin 0.2.22");
    expect(withMenu.some((line) => line.includes("Switch active model"))).toBe(true);
    const menuFooter = withMenu.slice(-footerRows);
    expect(menuFooter[0]).toContain("claude-opus-4");
    expect(menuFooter.at(-2)).toContain("F1 help");
    expect(menuFooter.at(-1)).toContain("ctx—");
    const menuPromptRow = withMenu.findIndex((line) => line.trimEnd() === "› /m");
    expect(menuPromptRow).toBeLessThan(promptRow);
    expect(screen.getRenderedLines(80)[menuPromptRow]).toContain(CURSOR_MARKER);

    // Dismissing autocomplete via Esc restores the docked bottom chrome with zero leftover menu rows.
    term.send("\x1b");
    const afterDismiss = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(afterDismiss).toHaveLength(24);
    expect(afterDismiss.some((line) => line.includes("Switch active model"))).toBe(false);
    expect(afterDismiss[promptRow]!.trimEnd()).toBe("› /m");
    expect(afterDismiss[promptRow + 1]).toBe(fullRule);
    const dismissedFooter = afterDismiss.slice(promptRow + 2);
    expect(dismissedFooter).toHaveLength(footerRows);
    expect(dismissedFooter[0]).toContain("claude-opus-4");
    expect(dismissedFooter.at(-2)).toContain("F1 help");
    expect(dismissedFooter.at(-1)).toContain("ctx—");
  });

  it("replaces the editor at the bottom with picker or help panels above the compact footer and restores prompt and cursor on Esc", async () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        showHardwareCursor: true,
        initialState: {
          banner: { version: "0.2.22", agent: "default" },
          items: [{ id: "u1", kind: "user", text: "Short question" }],
          editorPlaceholder: "/ for commands",
          footer: { agent: "default", model: "claude-opus-4" },
        },
      }),
    );
    screen.start();
    screen.renderNow(true);

    const fullRule = "─".repeat(80);
    const initialLines = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    const promptRow = initialLines.findIndex((line) => line.trimEnd() === "› / for commands");
    expect(promptRow).toBeGreaterThan(0);

    // Open a bottom-anchored model picker panel: replaces the editor with full-width horizontal
    // rules (no centered box or side walls) above the compact 1-row footer.
    const pickerPromise = screen.openModelPicker({
      items: [
        { provider: "anthropic", modelId: "claude-opus-4", current: true },
        { provider: "openai", modelId: "gpt-5.4" },
      ],
    });
    term.clearWrites();
    screen.renderNow(true);
    const pickerFrame = term.renderedFrameLines();
    expect(pickerFrame).toHaveLength(24);
    expect(pickerFrame[0]).toContain("Penguin 0.2.22");
    expect(pickerFrame.some((line) => line.includes("Switch model"))).toBe(true);
    expect(pickerFrame.some((line) => line.trimEnd() === "› / for commands")).toBe(false);
    expect(pickerFrame.at(-2)).toBe(fullRule);
    expect(pickerFrame.filter((line) => line === fullRule)).toHaveLength(2);
    expect(pickerFrame.join("\n")).not.toMatch(/[┌┐└┘├┤│]/);
    expect(pickerFrame.at(-1)).toContain("claude-opus-4");
    for (const line of pickerFrame) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }

    // Cancel picker with Esc: docked prompt, adaptive footer, focus, and CURSOR_MARKER return.
    term.send("\x1b");
    expect(await pickerPromise).toBeNull();
    const afterPicker = screen.getRenderedLines(80);
    expect(stripTerminalSequences(afterPicker[promptRow]!).trimEnd()).toBe("› / for commands");
    expect(afterPicker[promptRow]).toContain(CURSOR_MARKER);
    expect(stripTerminalSequences(afterPicker.at(-2)!)).toContain("F1 help");
    expect(stripTerminalSequences(afterPicker.at(-1)!)).toContain("ctx—");

    // Open Help panel: frame stays 24 rows, replaces the editor at the bottom with full-width
    // horizontal rules (no side walls), and collapses footer to 1 compact row at the bottom.
    screen.openHelp();
    term.clearWrites();
    screen.renderNow(true);
    const helpFrame = term.renderedFrameLines();
    expect(helpFrame).toHaveLength(24);
    expect(helpFrame[0]).toContain("Penguin 0.2.22");
    expect(helpFrame.some((line) => line.includes("Keyboard shortcuts"))).toBe(true);
    expect(helpFrame.some((line) => line.trimEnd() === "› / for commands")).toBe(false);
    expect(helpFrame.at(-2)).toBe(fullRule);
    expect(helpFrame.filter((line) => line === fullRule)).toHaveLength(2);
    expect(helpFrame.join("\n")).not.toMatch(/[┌┐└┘├┤│]/);
    expect(helpFrame.at(-1)).toContain("claude-opus-4");
    for (const line of helpFrame) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }

    // Close Help panel with Esc: docked prompt, editor focus, and hardware cursor return cleanly.
    term.send("\x1b");
    expect(screen.hasOverlay()).toBe(false);
    const afterHelp = screen.getRenderedLines(80);
    expect(stripTerminalSequences(afterHelp[promptRow]!).trimEnd()).toBe("› / for commands");
    expect(afterHelp[promptRow]).toContain(CURSOR_MARKER);
    term.clearWrites();
    screen.renderNow(true);
    expect(term.renderedHardwareCursor()).toEqual({ row: promptRow, col: 2 });
  });

  it("adapts dynamically to terminal resize and safely handles invalid dimensions or empty bottom chrome", () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          banner: { version: "0.2.22", agent: "default" },
          items: [
            { id: "u1", kind: "user", text: "Line one" },
            { id: "a1", kind: "assistant", text: "Line two" },
          ],
          footer: { agent: "default", model: "claude-opus-4" },
        },
      }),
    );
    screen.start();
    expect(screen.getRenderedLines(80)).toHaveLength(24);

    // Resizing taller expands flexible spacer and keeps adaptive identity + hints footer docked.
    term.resize(80, 34);
    const taller = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(taller).toHaveLength(34);
    expect(taller[0]).toContain("Penguin 0.2.22");
    const tallerFooter = taller.slice(taller.lastIndexOf("─".repeat(80)) + 1);
    expect(tallerFooter.length).toBeGreaterThanOrEqual(2);
    expect(tallerFooter[0]).toContain("claude-opus-4");
    expect(tallerFooter.at(-2)).toContain("Ctrl+L model");
    expect(tallerFooter.at(-2)).toContain("F1 help");
    expect(tallerFooter.at(-1)).toContain("ctx—");

    // Resizing shorter below natural height removes all flexible spacers and collapses footer to 1 row.
    term.resize(80, 7);
    const shorter = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(shorter.length).toBeGreaterThan(7);
    const editorStart = shorter.findIndex((line) => line === "─".repeat(80));
    const answerIdx = shorter.findIndex((line) => line.includes("Line two"));
    expect(editorStart - answerIdx).toBe(2);
    expect(shorter.slice(shorter.lastIndexOf("─".repeat(80)) + 1)).toHaveLength(1);
    expect(shorter.at(-1)).toContain("claude-opus-4");

    // Resizing narrower re-wraps cleanly within the new column budget.
    term.resize(36, 20);
    const narrower = screen.getRenderedLines(36);
    expect(narrower).toHaveLength(20);
    for (const line of narrower) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(36);
    }

    // Degenerate dimensions and empty bottom chrome never crash or emit bogus padding.
    const edgeTerm = new FakeTerminal(60, 0);
    const edgeTui = new FullscreenLayout(edgeTerm, false);
    const top = new StubComponent(["t1"]);
    const emptyBottom = new StubComponent([]);
    const visibleBottom = new StubComponent(["b1"]);
    edgeTui.addChild(top);
    edgeTui.addChild(emptyBottom);

    // Empty bottom chrome produces zero trailing spacer rows even on tall terminals.
    edgeTerm.rows = 20;
    expect(edgeTui.render(60)).toEqual(["t1"]);

    edgeTui.addChild(visibleBottom);
    // Zero, negative, NaN, and Infinity rows fall back to unpadded natural stacking.
    for (const badRows of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      edgeTerm.rows = badRows;
      expect(edgeTui.render(60)).toEqual(["t1", "b1"]);
    }
    // Fractional rows floor cleanly.
    edgeTerm.rows = 5.9;
    expect(edgeTui.render(60)).toEqual(["t1", "", "", "", "b1"]);

    // Non-positive and NaN widths normalize to 1 safely.
    expect(edgeTui.render(0)).toHaveLength(5);
    expect(top.lastWidth).toBe(1);
    expect(edgeTui.render(Number.NaN)).toHaveLength(5);
    expect(top.lastWidth).toBe(1);
  });

  it("docks Chinese CJK content cleanly at standard and narrow widths and overflows cleanly when wrapped", () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        locale: "zh",
        color: true,
        initialState: {
          banner: { version: "0.2.22", agent: "代码助手", remote: true },
          items: [
            { id: "u1", kind: "user", text: "请检查终端底部停靠布局与全角字符宽度。" },
            { id: "a1", kind: "assistant", text: "短内容会停靠到底部，长内容保持原生滚动历史。" },
          ],
          queued: [{ id: "q1", mode: "steer", text: "同时验证中文排队与审批提示。" }],
          activity: { status: "running", detail: "正在检查排版" },
          editorPlaceholder: "输入消息或 / 查看命令",
          footer: {
            agent: "代码助手",
            model: "deepseek-v4-pro",
            workspace: "/Users/dev/我的项目/penguin-harness",
            remote: true,
            usage: { contextTokens: 8_200, contextWindow: 128_000 },
          },
        },
      }),
    );
    screen.start();

    const standardLines = screen.getRenderedLines(80);
    expect(standardLines).toHaveLength(24);
    for (const line of standardLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }
    const standardPlain = standardLines.map((line) => stripTerminalSequences(line));
    expect(standardPlain[0]).toContain("代码助手");
    const promptIdx = standardPlain.findIndex(
      (line) => line.trimEnd() === "› 输入消息或 / 查看命令",
    );
    expect(promptIdx).toBeGreaterThan(5);
    const standardFooter = standardPlain.slice(promptIdx + 2);
    expect(standardFooter).toHaveLength(3);
    expect(standardFooter[0]).toContain("deepseek-v4-pro");
    expect(standardFooter.at(-2)).toContain("远程");
    expect(standardFooter.at(-2)).toContain("F1 帮助");
    expect(standardFooter.at(-1)).toContain("ctx8.2k/128k 6%");

    // Narrow 44x16 terminal with longer CJK conversation overflows without extra spacer rows and stays within width bounds.
    term.resize(44, 16);
    screen.setTranscript(
      Array.from({ length: 6 }, (_, idx) => ({
        id: `zh-${idx}`,
        kind: idx % 2 === 0 ? ("user" as const) : ("assistant" as const),
        text: `第 ${idx + 1} 轮中文对话：验证窄屏折行后自动进入主屏滚动历史且不插入多余空白行。`,
      })),
    );

    const narrowLong = screen.getRenderedLines(44);
    expect(narrowLong.length).toBeGreaterThan(16);
    for (const line of narrowLong) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(44);
    }
    const narrowPlain = narrowLong.map((line) => stripTerminalSequences(line));
    const runningIdx = narrowPlain.findIndex((line) => line.includes("运行中……"));
    expect(runningIdx).toBeGreaterThan(0);
    // Only the last assistant message's single trailing gap separates transcript from activity bar.
    expect(narrowPlain[runningIdx - 1]).toBe("");
    expect(narrowPlain[runningIdx - 2]).not.toBe("");
    expect(narrowPlain.at(-1)).toContain("ctx6%");
  });

  it.each([
    [80, 24],
    [120, 28],
    [184, 32],
  ] as const)(
    "keeps editor cursor row and ActivityBar anchors steady across idle, TTFT, streaming, 1/2/0 agents, flash, busy, idle, and overlay restoration at %ix%i",
    async (columns, rows) => {
      vi.useFakeTimers();
      const t0 = new Date("2026-01-01T00:00:00.000Z").getTime();
      vi.setSystemTime(t0);

      const term = new FakeTerminal(columns, rows);
      const baseFooter = {
        agent: "default",
        model: "claude-opus-4",
        workspace: "/repo/app",
      };
      const screen = trackScreen(
        createTuiScreen({
          terminal: term,
          color: false,
          showHardwareCursor: true,
          spinnerIntervalMs: 100,
          initialState: {
            banner: { version: "0.2.22", agent: "default" },
            items: [{ id: "u1", kind: "user", text: "Check layout stability" }],
            footer: baseFooter,
          },
        }),
      );
      screen.start();
      term.type("keep steady draft");

      const captureFrameWithCursor = () => {
        term.clearWrites();
        screen.renderNow(true);
        const lines = term.renderedFrameLines();
        const raw = term.rawOutput();
        expect(raw).not.toContain(CURSOR_MARKER);
        const cursor = term.renderedHardwareCursor();
        expect(cursor).not.toBeNull();
        return { lines, cursorRow: cursor!.row, cursorCol: cursor!.col };
      };

      const baseline = captureFrameWithCursor();
      expect(baseline.lines).toHaveLength(rows);
      for (const line of baseline.lines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(columns);
      }
      expect(baseline.lines[baseline.cursorRow]!.trimEnd()).toBe("› keep steady draft");
      expect(baseline.cursorCol).toBe(visibleWidth("› keep steady draft"));
      const baseFooterLines = baseline.lines.slice(baseline.cursorRow + 2);
      expect(baseFooterLines).toHaveLength(3);
      expect(baseFooterLines[0]).toContain("claude-opus-4");
      expect(baseFooterLines.at(-2)).toContain("F1 help");
      expect(baseFooterLines.at(-1)).toContain("ctx—");

      const assertSteady = (expectedDraft = "keep steady draft") => {
        const frame = captureFrameWithCursor();
        expect(frame.lines).toHaveLength(rows);
        for (const line of frame.lines) {
          expect(visibleWidth(line)).toBeLessThanOrEqual(columns);
        }
        expect(frame.cursorRow).toBe(baseline.cursorRow);
        expect(frame.cursorCol).toBe(visibleWidth(`› ${expectedDraft}`));
        expect(frame.lines[frame.cursorRow]!.trimEnd()).toBe(`› ${expectedDraft}`);
        expect(frame.lines.slice(frame.cursorRow + 2)).toHaveLength(3);
        return frame.lines;
      };

      const measureActivityAnchors = (
        lines: readonly string[],
        labelToken: string,
        elapsedToken: string,
      ) => {
        const idx = lines.findIndex((line) => line.includes(labelToken));
        expect(idx).toBeGreaterThanOrEqual(0);
        expect(idx).toBeLessThan(baseline.cursorRow - 1);
        const line = lines[idx]!;
        const hintIdx = line.indexOf("Esc to interrupt");
        const elapsedIdx = line.lastIndexOf(elapsedToken);
        expect(hintIdx).toBeGreaterThan(0);
        expect(elapsedIdx).toBeGreaterThan(0);
        return {
          hintCol: visibleWidth(line.slice(0, hintIdx)),
          elapsedEndCol: visibleWidth(line.slice(0, elapsedIdx + elapsedToken.length)),
        };
      };

      // 1. Idle -> connecting (busy, pre-TTFT)
      screen.setActivity({ status: "connecting", startedAtMs: t0 });
      const connectingLines = assertSteady();
      const baseAnchors = measureActivityAnchors(connectingLines, "Connecting...", "0s");

      // 2. TTFT arrives (spinner ticks + elapsed grows to 2 digits + label/detail change)
      vi.setSystemTime(t0 + 12_000);
      vi.advanceTimersByTime(100);
      screen.update({
        activity: { status: "running", detail: "reading workspace", startedAtMs: t0 },
        footer: { ...baseFooter, usage: { ttftMs: 420 } },
      });
      const ttftLines = assertSteady();
      expect(measureActivityAnchors(ttftLines, "Running...", "12s")).toEqual(baseAnchors);
      expect(ttftLines.slice(baseline.cursorRow + 2).join("\n")).toContain("420ms");

      // 3. Streaming with live usage + long detail truncation + 1m5s elapsed
      vi.setSystemTime(t0 + 65_000);
      vi.advanceTimersByTime(100);
      const streamingFooter = {
        ...baseFooter,
        usage: {
          contextTokens: 12_000,
          contextWindow: 200_000,
          costUsd: 0.08,
          tps: 48.2,
          ttftMs: 420,
          speedTrend: [32, 41, 48],
        },
      };
      screen.upsertItem({
        id: "a1",
        kind: "assistant",
        text: "Streaming response chunk.",
        streaming: true,
      });
      screen.update({
        activity: { status: "running", detail: "inspecting ".repeat(24), startedAtMs: t0 },
        footer: streamingFooter,
      });
      const streamLines = assertSteady();
      expect(measureActivityAnchors(streamLines, "Running...", "1m5s")).toEqual(baseAnchors);

      // 4. 1 running agent appears above composer (never inside footer) + compacting label + 12m34s
      vi.setSystemTime(t0 + 754_000);
      vi.advanceTimersByTime(100);
      const agentOne = {
        id: "ag1",
        label: "Explore codebase",
        detail: "reading screen",
        toolCount: 2,
        tokens: 1_200,
      };
      screen.update({
        activity: { status: "compacting", startedAtMs: t0 },
        footer: { ...streamingFooter, agents: [agentOne] },
      });
      const oneAgentLines = assertSteady();
      expect(measureActivityAnchors(oneAgentLines, "Compacting context...", "12m34s")).toEqual(
        baseAnchors,
      );
      const aboveOneAgent = oneAgentLines.slice(0, baseline.cursorRow - 1).join("\n");
      const footerOneAgent = oneAgentLines.slice(baseline.cursorRow + 2).join("\n");
      expect(aboveOneAgent).toContain("1 running agent");
      expect(aboveOneAgent).toContain("Explore codebase");
      expect(footerOneAgent).not.toContain("Explore codebase");
      expect(footerOneAgent).not.toContain("running agent");

      // 5. 2 running agents grow above composer without moving edit cursor
      screen.setFooter({
        ...streamingFooter,
        agents: [agentOne, { id: "ag2", label: "Run verification", waiting: true }],
      });
      const twoAgentLines = assertSteady();
      const aboveTwoAgents = twoAgentLines.slice(0, baseline.cursorRow - 1).join("\n");
      const footerTwoAgents = twoAgentLines.slice(baseline.cursorRow + 2).join("\n");
      expect(aboveTwoAgents).toContain("2 running agents");
      expect(aboveTwoAgents).toContain("Explore codebase");
      expect(aboveTwoAgents).toContain("Run verification");
      expect(footerTwoAgents).not.toContain("Run verification");

      // 6. 0 agents removes group cleanly above composer without moving edit cursor
      screen.setFooter({ ...streamingFooter, agents: [] });
      const zeroAgentLines = assertSteady();
      expect(zeroAgentLines.join("\n")).not.toContain("Explore codebase");

      // 7. Footer flash and automatic expiry keep footer height and cursor row steady
      screen.flashFooter!("Saved configuration", { tone: "success", durationMs: 300 });
      const flashLines = assertSteady();
      expect(flashLines.at(-2)).toContain("Saved configuration");
      expect(flashLines.at(-1)).toContain("ctx12k/200k 6%");
      vi.advanceTimersByTime(350);
      const afterFlashLines = assertSteady();
      expect(afterFlashLines.slice(baseline.cursorRow + 2).join("\n")).not.toContain(
        "Saved configuration",
      );
      expect(afterFlashLines.at(-2)).toContain("F1 help");
      expect(afterFlashLines.at(-1)).toContain("ctx12k/200k 6%");

      // 8. Busy with queued message -> back to idle
      screen.setQueued([{ id: "q1", mode: "followup", text: "verify next" }]);
      const queuedLines = assertSteady();
      expect(queuedLines.slice(0, baseline.cursorRow - 1).join("\n")).toContain("Queued (1)");

      screen.update({
        activity: { status: "idle" },
        queued: [],
        items: [
          { id: "u1", kind: "user", text: "Check layout stability" },
          { id: "a1", kind: "assistant", text: "Streaming response chunk.", streaming: false },
        ],
      });
      const backIdleLines = assertSteady();
      expect(backIdleLines.join("\n")).not.toContain("Queued (1)");
      expect(backIdleLines.join("\n")).not.toContain("Esc to interrupt");

      // 9. Opening and closing a bottom overlay restores editor draft, cursor row, and focus
      const pickerPromise = screen.openModelPicker({
        items: [
          { provider: "anthropic", modelId: "claude-opus-4", current: true },
          { provider: "openai", modelId: "gpt-5.4" },
        ],
      });
      term.clearWrites();
      screen.renderNow(true);
      const overlayFrame = term.renderedFrameLines();
      expect(overlayFrame).toHaveLength(rows);
      for (const line of overlayFrame) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(columns);
      }
      expect(overlayFrame.some((line) => line.includes("Switch model"))).toBe(true);
      expect(overlayFrame.at(-1)).toContain("claude-opus-4");

      term.send("\x1b");
      expect(await pickerPromise).toBeNull();
      assertSteady();

      term.type("!");
      expect(screen.getDraft()).toBe("keep steady draft!");
      assertSteady("keep steady draft!");
    },
  );

  it("keeps ActivityBar right anchors steady and wrap-free across narrow widths, non-interruptible runs, and long elapsed durations", () => {
    vi.useFakeTimers();
    const t0 = new Date("2026-01-01T00:00:00.000Z").getTime();
    vi.setSystemTime(t0 + 12_000);

    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        spinnerIntervalMs: 0,
        initialState: {
          activity: { status: "running", detail: "step", startedAtMs: t0 },
        },
      }),
    );
    screen.start();

    const activityLineAt = (width: number) => {
      const lines = screen.getRenderedLines(width).map((l) => stripTerminalSequences(l));
      for (const line of lines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
      const line = lines.find((l) => l.includes("⠋"))!;
      expect(line).toBeDefined();
      return line;
    };

    // At 38 cols, both elapsed and Esc hint fit; changing to a longer label truncates left without shifting right anchors.
    const narrowRun = activityLineAt(38);
    expect(narrowRun).toContain("12s");
    expect(narrowRun).toContain("Esc to interrupt");
    const runHintCol = visibleWidth(narrowRun.slice(0, narrowRun.indexOf("Esc to interrupt")));
    screen.setActivity({ status: "compacting", startedAtMs: t0 });
    const narrowCompact = activityLineAt(38);
    expect(visibleWidth(narrowCompact.slice(0, narrowCompact.indexOf("Esc to interrupt")))).toBe(
      runHintCol,
    );

    // At 30 cols, elapsed drops while Esc hint stays right-anchored; at 24 cols, hint drops while elapsed stays.
    const cols30 = activityLineAt(30);
    expect(cols30).toContain("Esc to interrupt");
    expect(cols30).not.toContain("12s");

    const cols24 = activityLineAt(24);
    expect(cols24).toContain("12s");
    expect(cols24).not.toContain("Esc to interrupt");

    // Non-interruptible activity right-anchors elapsed cleanly.
    screen.setActivity({ status: "running", interruptible: false, startedAtMs: t0 });
    const nonInt = activityLineAt(40);
    expect(nonInt).toContain("12s");
    expect(nonInt).not.toContain("Esc to interrupt");

    // Very narrow widths drop right tokens and truncate cleanly without wrapping.
    expect(activityLineAt(16)).not.toContain("12s");
    expect(
      visibleWidth(screen.getRenderedLines(2).map(stripTerminalSequences).find(Boolean)!),
    ).toBeLessThanOrEqual(2);

    // Multi-hour elapsed (> 6-char slot) expands safely without wrapping or moving Esc hint.
    vi.setSystemTime(t0 + (10 * 3600 + 12 * 60 + 34) * 1000);
    screen.setActivity({ status: "running", detail: "long task ".repeat(12), startedAtMs: t0 });
    const longElapsed = activityLineAt(80);
    expect(longElapsed).toContain("10h12m34s");
    expect(longElapsed).toContain("Esc to interrupt");
    expect(visibleWidth(longElapsed.slice(0, longElapsed.indexOf("Esc to interrupt")))).toBe(
      80 - visibleWidth("Esc to interrupt"),
    );
  });

  const dockChrome = ["───", "› draft", "───", "claude-opus-4  F1 help"];
  const makeHistory = (count: number) =>
    Array.from({ length: count }, (_, idx) => `hist-${String(idx + 1).padStart(2, "0")}`);

  function createFullscreenFixture(historyCount: number, start = true) {
    const term = new FakeTerminal(60, 12);
    let currentHistory = makeHistory(historyCount);
    const history = new StubComponent(currentHistory);
    const tui = trackLayout(new FullscreenLayout(term, false));
    tui.addChild(history);
    tui.addChild(new StubComponent(dockChrome.slice(0, 3)));
    tui.addChild(new StubComponent(dockChrome.slice(3)));
    if (start) {
      tui.start();
      tui.renderNow(true);
    }
    const expectView = (top: number, mode?: "following" | "scrolled") => {
      const lines = tui.getScreenLines().map((line) => stripTerminalSequences(line));
      const viewportRows = term.rows - dockChrome.length;
      expect(tui.viewportTop).toBe(top);
      expect(lines).toHaveLength(term.rows);
      expect(history.lastWidth).toBe(term.columns);
      for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(term.columns);
      expect(
        lines.slice(0, viewportRows).map((line) => /^hist-\d+/.exec(line)?.[0] ?? line),
      ).toEqual(Array.from({ length: viewportRows }, (_, i) => currentHistory[top + i] ?? ""));
      expect(lines.slice(viewportRows)).toEqual(dockChrome);
      if (mode !== undefined) {
        expect(tui.isFollowingOutput).toBe(mode === "following");
      }
    };
    const send = (input: string) => {
      term.send(input);
      tui.renderNow();
    };
    const setHistory = (count: number) => {
      currentHistory = makeHistory(count);
      history.setLines(currentHistory);
      tui.renderNow();
    };
    const resize = (cols: number, rows: number) => {
      term.resize(cols, rows);
      tui.renderNow();
      expect(term.renderedFrameLines()).toHaveLength(rows);
    };
    return { term, tui, expectView, send, setHistory, resize };
  }

  it("enters alternate screen (1049) on start and restores main screen on stop", () => {
    const { term, tui, expectView } = createFullscreenFixture(4, false);
    tui.start();
    expect(term.rawOutput()).toContain("\x1b[?1049h");
    tui.renderNow(true);
    expectView(0, "following");

    term.clearWrites();
    tui.stop();
    const restore = term.rawOutput();
    expect(restore).toContain("\x1b[?1049l");
    expect(restore).toContain("\x1b[?25h");
    expect(restore).toContain("\x1b[?1000l");
  });

  it("scrolls only history on mouse wheel, PageUp, PageDown, Ctrl+Home, and Ctrl+End while bottom editor and footer stay pinned", () => {
    const { tui, expectView, send } = createFullscreenFixture(30);
    expectView(22, "following");

    for (const [up, down] of [
      ["\x1b[<64;11;3M", "\x1b[<65;11;3M"],
      ["\x1b[5~", "\x1b[6~"],
    ] as const) {
      const before = tui.viewportTop;
      send(up);
      const afterUp = tui.viewportTop;
      expect(afterUp).toBeLessThan(before);
      expectView(afterUp, "scrolled");
      send(down);
      expect(tui.viewportTop).toBeGreaterThan(afterUp);
      expectView(tui.viewportTop);
    }

    send("\x1b[1;5H");
    expectView(0, "scrolled");
    send("\x1b[1;5F");
    expectView(22, "following");
  });

  it("preserves visible history when appending while scrolled up and resumes following on Ctrl+End or resetHistoryView", () => {
    const { tui, expectView, send, setHistory } = createFullscreenFixture(24);
    expectView(16, "following");
    setHistory(26);
    expectView(18, "following");

    send("\x1b[5~");
    const readingTop = tui.viewportTop;
    expect(readingTop).toBeLessThan(18);
    expectView(readingTop, "scrolled");
    setHistory(30);
    expectView(readingTop, "scrolled");

    send("\x1b[1;5F");
    setHistory(32);
    expectView(24, "following");

    send("\x1b[1;5H");
    expectView(0, "scrolled");
    tui.resetHistoryView();
    tui.renderNow();
    expectView(24, "following");
    setHistory(34);
    expectView(26, "following");
  });

  it("adapts fullscreen display dimensions, bottom chrome docking, and scroll state across terminal resizes", () => {
    const { expectView, send, resize } = createFullscreenFixture(30);

    resize(60, 16);
    expectView(18, "following");
    resize(60, 9);
    expectView(25, "following");

    send("\x1b[1;5H");
    resize(30, 11);
    expectView(0, "scrolled");

    resize(60, 40);
    expectView(0, "following");
  });

  it("shows the jump-to-latest marker on the composer top row above the draft on PageUp and clears it on Ctrl+End", () => {
    const term = new FakeTerminal(80, 14);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        showHardwareCursor: true,
        initialState: {
          items: Array.from({ length: 16 }, (_, idx) => ({
            id: `u${idx}`,
            kind: "user" as const,
            text: `history-entry-${String(idx + 1).padStart(2, "0")}`,
          })),
          footer: { agent: "default", model: "claude-opus-4" },
        },
      }),
    );
    screen.start();
    term.type("draft text");

    const captureFrame = () => {
      term.clearWrites();
      screen.renderNow(true);
      const lines = fullscreenRows(term.rawOutput()).map((line) => stripTerminalSequences(line));
      expect(lines).toHaveLength(14);
      for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);
      return { lines, cursor: term.renderedHardwareCursor() };
    };

    const fullRule = "─".repeat(80);
    const expectedCursorCol = visibleWidth("› draft text");

    const atBottom = captureFrame();
    const promptRow = atBottom.lines.findIndex((line) => line.trimEnd() === "› draft text");
    expect(promptRow).toBeGreaterThan(0);
    const composerTopRow = promptRow - 1;
    expect(atBottom.lines[composerTopRow]).toBe(fullRule);
    expect(atBottom.lines.join("\n")).not.toContain("↓ Latest · Ctrl+End");
    expect(atBottom.lines.slice(0, composerTopRow).join("\n")).toContain("history-entry-16");
    expect(atBottom.cursor).toEqual({ row: promptRow, col: expectedCursorCol });
    expect(screen.getDraft()).toBe("draft text");

    // PageUp scrolls history up and places the marker on the composer top row, never over transcript lines.
    term.clearWrites();
    term.send("\x1b[5~");
    screen.renderNow();
    expect(stripTerminalSequences(term.rawOutput())).toContain("↓ Latest · Ctrl+End");

    const scrolled = captureFrame();
    const scrolledTranscript = scrolled.lines.slice(0, composerTopRow).join("\n");
    expect(scrolledTranscript).not.toContain("history-entry-16");
    expect(scrolledTranscript).not.toContain("Latest");
    expect(scrolled.lines[composerTopRow]).toContain("↓ Latest · Ctrl+End");
    expect(scrolled.lines[promptRow]!.trimEnd()).toBe("› draft text");
    expect(scrolled.cursor).toEqual({ row: promptRow, col: expectedCursorCol });
    expect(screen.getDraft()).toBe("draft text");

    // Ctrl+End returns to the latest transcript lines and clears the marker while preserving draft and cursor.
    term.send("\x1b[1;5F");
    screen.renderNow();
    const backAtBottom = captureFrame();
    expect(backAtBottom.lines[composerTopRow]).toBe(fullRule);
    expect(backAtBottom.lines.join("\n")).not.toContain("↓ Latest · Ctrl+End");
    expect(backAtBottom.lines.slice(0, composerTopRow).join("\n")).toContain("history-entry-16");
    expect(backAtBottom.lines[promptRow]!.trimEnd()).toBe("› draft text");
    expect(backAtBottom.cursor).toEqual({ row: promptRow, col: expectedCursorCol });
    expect(screen.getDraft()).toBe("draft text");
  });

  it("preserves MSG28 anchor across wide-narrow-wide resizes and parked append", () => {
    // The clock stands still, so each wheel event moves one line: pi-tui speeds up the wheel by the time
    // between two events, except in a local Mac's terminal.
    vi.useFakeTimers({ toFake: ["performance"] });
    const term = new FakeTerminal(120, 24);
    const items = Array.from({ length: 45 }, (_, i) => ({
      id: `m-${i + 1}`,
      kind: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      text: `MSG${String(i + 1).padStart(2, "0")} ${"reflow-check ".repeat(7).trim()}`,
    }));
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: { items, footer: { agent: "default", model: "claude-opus-4" } },
      }),
    );
    screen.start();
    const draw = (size?: readonly [number, number]) => {
      term.clearWrites();
      if (size) term.resize(size[0], size[1]);
      screen.renderNow(!size);
      return term.renderedFrameLines();
    };
    for (let i = 0; i < 80 && !draw()[1]?.includes("MSG28"); i += 1) term.send("\x1b[<64;10;3M");
    for (const size of [undefined, [48, 24], [48, 18], [120, 24]] as const) {
      const frame = draw(size);
      expect(term.rawOutput().split("\x1b[?2026h").length - 1).toBe(1);
      expect(frame[0]).toContain("› MSG27");
      expect(frame[1]).toContain("MSG28");
      expect(frame.join("\n")).toContain("Latest");
      for (const l of frame) expect(visibleWidth(l)).toBeLessThanOrEqual(size?.[0] ?? 120);
    }
    draw([48, 24]);
    term.send("\x1b[1;5F");
    screen.renderNow();
    term.send("\x1b[5~");
    expect(draw().join("\n")).toContain("Latest");
    expect(draw([120, 24]).join("\n")).toContain("Latest");
    screen.upsertItem({ id: "m-46", kind: "assistant", text: "MSG46 appended while reading" });
    expect(draw().join("\n")).not.toContain("MSG46");
  });

  it("preserves proportional offset, follow/fit, and avoids per-frame remeasurement", () => {
    const term = new FakeTerminal(60, 12);
    const container = new Container();
    const blocks = Array.from({ length: 12 }, (_, i) => {
      const tag = `B${String(i + 1).padStart(2, "0")}`;
      const text = Array.from({ length: 12 }, (__, p) => `${tag}-P${p + 1}`).join(" ");
      const b = {
        renderCalls: 0,
        invalidate() {},
        render(w: number) {
          b.renderCalls += 1;
          return wrapTextWithAnsi(text, Math.max(1, w));
        },
      };
      container.addChild(b);
      return b;
    });
    const tui = trackLayout(new FullscreenLayout(term, false));
    tui.addChild(container);
    tui.addChild({ render: () => dockChrome, invalidate() {} });
    tui.start();
    tui.renderNow(true);
    const span = (w: number) => blocks.slice(0, 5).reduce((s, b) => s + b.render(w).length, 0);
    term.resize(30, 12);
    tui.renderNow();
    expect(tui.isFollowingOutput).toBe(true);
    expect(tui.getScreenLines().slice(0, 8).join("\n")).toContain("B12-P12");
    const [start30, len30] = [span(30), blocks[5]!.render(30).length];
    const mid30 = Math.floor(len30 / 2);
    tui.scrollToTop();
    tui.scrollBy(start30 + mid30);
    tui.renderNow();
    expect([tui.isFollowingOutput, tui.viewportTop]).toEqual([false, start30 + mid30]);
    for (const b of blocks) b.renderCalls = 0;
    tui.renderNow(true);
    expect(blocks.every((b) => b.renderCalls === 1)).toBe(true);
    const [start60, len60] = [span(60), blocks[5]!.render(60).length];
    term.resize(60, 12);
    tui.renderNow();
    const exp60 = start60 + Math.floor((mid30 * len60) / len30);
    expect([tui.isFollowingOutput, tui.viewportTop]).toEqual([false, exp60]);
    expect(stripTerminalSequences(tui.getScreenLines()[0] ?? "")).toContain("B06");
    term.resize(60, 60);
    tui.renderNow();
    expect([tui.viewportTop, tui.isFollowingOutput]).toEqual([0, true]);
  });

  it("keeps history and cursor unclipped on short terminals and collapses on tiny windows", () => {
    const term = new FakeTerminal(48, 8);
    const items = Array.from({ length: 10 }, (_, i) => ({
      id: `h-${i + 1}`,
      kind: "user" as const,
      text: `HISTORY-${i + 1}`,
    }));
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        showHardwareCursor: true,
        initialState: { items, footer: { agent: "default", model: "claude-opus-4" } },
      }),
    );
    screen.start();
    screen.setDraft("draft-1\ndraft-2\ndraft-3\ndraft-4\ndraft-5\ndraft-6\ndraft-7");
    for (const rows of [8, 6, 3, 2, 1, 8]) {
      term.resize(48, rows);
      term.clearWrites();
      screen.renderNow(true);
      const lines = term.renderedFrameLines();
      const cur = term.renderedHardwareCursor();
      expect(lines).toHaveLength(rows);
      expect(cur && cur.row >= (rows >= 4 ? 1 : 0) && cur.row < rows).toBe(true);
      expect(lines[cur!.row]).toContain("draft-7");
      if (rows >= 4) expect(lines[0]).toContain("HISTORY-");
    }
  });
});
