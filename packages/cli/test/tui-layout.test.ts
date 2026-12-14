/**
 * Penguin TUI main-screen bottom-docked layout behavior.
 *
 * Scenarios:
 * - Given an empty or short transcript on an 80x24 terminal, when rendered across idle, busy
 *   (activity + queue), and inline approval states, transcript lines stay at the top while
 *   flexible empty rows dock the bottom chrome to row `terminal.rows - 1` without injecting
 *   fake blank entries into the transcript.
 * - Given a transcript whose natural height plus bottom chrome meets or exceeds `terminal.rows`,
 *   when rendered, zero spacer rows are inserted so main-screen scrollback stays contiguous and
 *   settled transcript rows preserve string identity.
 * - Given a `BottomDockedTuiMainScreen` with top and bottom children, when `render()` or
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
 *   CJK content transitions smoothly into unpadded scrollback, and every row fits terminal width.
 */
import {
  CURSOR_MARKER,
  stripTerminalSequences,
  visibleWidth,
  type Component,
  type Terminal,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { createTuiScreen, type PenguinTuiScreen } from "../src/tui/screen/index.js";
import { BottomDockedTuiMainScreen } from "../src/tui/screen/layout.js";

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
    const raw = this.rawOutput();
    const startMarker = "\x1b[?2026h";
    const endMarker = "\x1b[?2026l";
    const startIdx = raw.lastIndexOf(startMarker);
    const endIdx = startIdx === -1 ? -1 : raw.indexOf(endMarker, startIdx + startMarker.length);
    const framePayload =
      startIdx !== -1 && endIdx !== -1 ? raw.slice(startIdx + startMarker.length, endIdx) : raw;
    return stripTerminalSequences(framePayload).split("\r\n");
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

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

afterEach(async () => {
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
});

describe("TUI main-screen bottom-docked layout", () => {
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

    // Empty transcript: blank spacers above 3-row editor + adaptive 2-row footer (no fake transcript items).
    const emptyLines = screen.getRenderedLines(80).map((line) => stripTerminalSequences(line));
    expect(emptyLines).toHaveLength(24);
    const emptyTopRuleIdx = emptyLines.indexOf(fullRule);
    const emptyBottomRuleIdx = emptyLines.lastIndexOf(fullRule);
    expect(emptyTopRuleIdx).toBeGreaterThan(0);
    expect(emptyLines.slice(0, emptyTopRuleIdx).every((line) => line === "")).toBe(true);
    expect(emptyBottomRuleIdx).toBe(emptyTopRuleIdx + 2);
    expect(emptyLines[emptyTopRuleIdx + 1]!.trimEnd()).toBe("› / for commands");
    const emptyFooter = emptyLines.slice(emptyBottomRuleIdx + 1);
    expect(emptyFooter).toHaveLength(2);
    expect(emptyFooter[0]).toContain("claude-opus-4");
    expect(emptyFooter[0]).toContain("/repo/app");
    expect(emptyFooter.at(-1)).toContain("F1 help");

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
    expect(busyBottomRuleIdx).toBe(editorPromptIdx + 1);
    const busyFooter = busyLines.slice(busyBottomRuleIdx + 1);
    expect(busyFooter).toHaveLength(2);
    expect(busyFooter[0]).toContain("claude-opus-4");
    expect(busyFooter.at(-1)).toContain("F1 help");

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
    expect(restoredFooter.at(-1)).toContain("F1 help");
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

    // Streaming a new item preserves exact string identity on settled scrollback rows.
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
    const exactTui = new BottomDockedTuiMainScreen(exactTerm, false);
    exactTui.addChild(new StubComponent(["t1", "t2", "t3"]));
    exactTui.addChild(new StubComponent(["b1", "b2", "b3"]));
    expect(exactTui.render(60)).toEqual(["t1", "t2", "t3", "b1", "b2", "b3"]);
  });

  it("renders each child once per frame, reuses unchanged layout cache, and handles child mutations", () => {
    const term = new FakeTerminal(60, 8);
    const tui = new BottomDockedTuiMainScreen(term, false);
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
    expect(footerRows).toBeGreaterThanOrEqual(2);
    const rowsBelowPrompt = cjkLines.length - 1 - promptRow;

    term.clearWrites();
    screen.renderNow(true);
    const rawWrite = term.rawOutput();
    // CURSOR_MARKER is stripped before writing to terminal and cursor moves up to promptRow, col 11.
    expect(rawWrite).not.toContain(CURSOR_MARKER);
    expect(rawWrite).toContain(`\x1b[${rowsBelowPrompt}A\x1b[11G`);
    expect(term.showCursorCount).toBeGreaterThanOrEqual(1);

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
    expect(menuFooter.at(-1)).toContain("F1 help");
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
    expect(dismissedFooter.at(-1)).toContain("F1 help");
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
    const rowsBelowPrompt = initialLines.length - 1 - promptRow;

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
    expect(stripTerminalSequences(afterPicker.at(-1)!)).toContain("F1 help");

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
    expect(term.rawOutput()).toContain(`\x1b[${rowsBelowPrompt}A\x1b[3G`);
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
    expect(tallerFooter.at(-1)).toContain("Ctrl+L model");
    expect(tallerFooter.at(-1)).toContain("F1 help");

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
    const edgeTui = new BottomDockedTuiMainScreen(edgeTerm, false);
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

  it("docks Chinese CJK content cleanly at standard and narrow widths and transitions to scrollback when wrapped", () => {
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
    expect(standardFooter.length).toBeGreaterThanOrEqual(2);
    expect(standardFooter[0]).toContain("deepseek-v4-pro");
    expect(standardFooter.join("\n")).toContain("上下文");
    expect(standardFooter.join("\n")).toContain("远程");
    expect(standardFooter.at(-1)?.trim().length).toBeGreaterThan(0);

    // Narrow 44x16 terminal with longer CJK conversation overflows into unpadded scrollback with strict width bounds.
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
    expect(narrowPlain.at(-1)).toContain("上下文");
  });
});
