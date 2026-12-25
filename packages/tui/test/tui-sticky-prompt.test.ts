/**
 * Penguin TUI sticky prompt header behavior (Section 3).
 *
 * Scenarios:
 * - Given a multi-line user prompt followed by a long reply, no sticky row shows while any prompt
 *   line remains visible; as soon as the prompt scrolls completely past the top of the viewport,
 *   a single-line sticky preview appears at row 0 and unpins cleanly when scrolled back up.
 * - Given multiple turns with tools, pre-turn notices, mid-run steering messages (EN/ZH), and
 *   whitespace-only prompts, scrolling across turns always pins the nearest preceding prompt
 *   owning the first visible content row and hides while a real prompt is visible.
 * - Given a prompt containing CSI/OSC escapes, C0/C1 control codes, bidi overrides, tabs,
 *   newlines, and CJK text, the sticky preview sanitizes controls and line breaks before
 *   truncating to one row at standard and extreme narrow widths, with zero ANSI under NO_COLOR
 *   and surface shading under truecolor.
 * - Given an overflowing turn, when the history viewport shrinks below 4 rows (via terminal
 *   resize or opening Ctrl+R history search), the sticky prompt hides so the body keeps every
 *   remaining row; when 4+ rows are available, the sticky row returns above at least 3 body rows.
 * - Given a visible sticky prompt, Ctrl+Shift+F transcript search finds each prompt exactly once
 *   (zero duplicate hits from the sticky preview), jumps back to the original prompt in scroll
 *   history while hiding the sticky duplicate, and updates the sticky prompt in-frame when jumping
 *   across turns.
 * - Given a visible sticky prompt at row 0, clicking, multi-clicking, or dragging starting on row 0
 *   never selects or copies it, dragging a transcript selection upward onto row 0 copies only body
 *   lines, wheel events over row 0 scroll the transcript, and getRenderedLines() stays duplicate-free.
 * - Given parked scrolling, boundary scrolling near the end of a turn-switching history, width and
 *   height resizes, trailing-gap reflow, Ctrl+O tool-group <-> member transitions, and history
 *   replay mutating earlier or anchored blocks, the turn + row anchor prevents jitter and
 *   oscillation across every transition.
 * - Given a 10,000-item multi-turn history, scrolling across turns, resizing, and incremental tail
 *   streaming keep settled lines cached and render responsively without per-scroll full rebuilds.
 */
import {
  stripTerminalSequences,
  visibleWidth,
  type Component,
  type Terminal,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import { FullscreenLayout } from "../src/screen/layout.js";
import {
  MIN_STICKY_BODY_ROWS,
  MIN_STICKY_HISTORY_ROWS,
  formatStickyPromptLine,
  resolveStickyViewportState,
} from "../src/screen/sticky-prompt.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { TranscriptItem } from "../src/screen/types.js";
import { fullscreenRows } from "./tui-frame.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 80, rows = 20) {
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

  type(text: string): void {
    for (const ch of text) this.send(ch);
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }

  clearWrites(): void {
    this.writes = [];
  }

  rawOutput(): string {
    return this.writes.join("");
  }

  frameLines(): string[] {
    return fullscreenRows(this.rawOutput()).map((line) => stripTerminalSequences(line));
  }

  rawFrameLines(): string[] {
    return fullscreenRows(this.rawOutput());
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

function makeTranscript(
  items: readonly TranscriptItem[],
  options: { color?: boolean; locale?: "en" | "zh"; env?: NodeJS.ProcessEnv } = {},
): TranscriptView {
  const view = new TranscriptView(null, {
    theme: createScreenTheme(options.color ?? false, options.env ? { env: options.env } : {}),
    copy: getScreenCopy(options.locale ?? "en"),
    toolsExpanded: false,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 4,
    maxExpandedToolLines: 400,
    maxStoredToolLines: 2000,
  });
  view.setItems(items);
  return view;
}

function makeLayoutFixture(
  items: readonly TranscriptItem[],
  columns = 60,
  rows = 12,
  dockLines: readonly string[] = ["───", "› draft", "───", "footer"],
  opts: { color?: boolean; locale?: "en" | "zh"; env?: NodeJS.ProcessEnv } = {},
) {
  const term = new FakeTerminal(columns, rows);
  const transcript = makeTranscript(items, opts);
  const dock: Component & { renderCalls: number; setLines: (next: readonly string[]) => void } = {
    renderCalls: 0,
    setLines(next) {
      currentDock = next;
    },
    invalidate() {},
    render() {
      dock.renderCalls += 1;
      return currentDock;
    },
  };
  let currentDock = dockLines;

  const tui = trackLayout(new FullscreenLayout(term, false));
  tui.addChild(transcript);
  tui.addChild(dock);
  tui.start();
  tui.renderNow(true);

  const screenPlain = (): string[] =>
    tui.getScreenLines().map((line) => stripTerminalSequences(line));
  const scrollToRow = (row: number): string[] => {
    tui.scrollToTop();
    if (row > 0) tui.scrollBy(row);
    tui.renderNow();
    return screenPlain();
  };

  return { term, transcript, dock, tui, screenPlain, scrollToRow };
}

function makeParagraph(prefix: string, lineCount: number): string {
  return Array.from({ length: lineCount }, (_, idx) => `${prefix}-L${idx + 1}`).join("\n\n");
}

function extractOsc52Text(raw: string): string | null {
  const match = /\x1b\]52;c;([A-Za-z0-9+/=]+)\x07/.exec(raw);
  return match ? Buffer.from(match[1]!, "base64").toString("utf8") : null;
}

describe("TUI sticky prompt header", () => {
  it("shows sticky prompt only after a multi-line prompt completely scrolls past the top and unpins cleanly on scroll-up", () => {
    const items: TranscriptItem[] = [
      {
        id: "u1",
        kind: "user",
        text: "Prompt line one\nPrompt line two\nPrompt line three",
      },
      {
        id: "a1",
        kind: "assistant",
        text: makeParagraph("ANS1", 12),
      },
    ];
    // 12 rows total - 4 dock rows = 8 history rows (7 body + 1 sticky when active).
    const { tui, scrollToRow } = makeLayoutFixture(items, 60, 12);

    // At scrollTop = 0, 1, 2: prompt lines 1..3 are still partially visible -> sticky stays hidden.
    for (const top of [0, 1, 2]) {
      const lines = scrollToRow(top);
      expect(tui.viewportTop).toBe(top);
      expect(lines[0]).toContain(
        top === 0 ? "Prompt line one" : top === 1 ? "Prompt line two" : "Prompt line three",
      );
      expect(lines[0]).not.toContain("Prompt line one Prompt line two");
    }

    // At scrollTop = 3 (the blank separator after the 3-line prompt), all prompt rows are off-screen.
    const pinnedAtGap = scrollToRow(3);
    expect(pinnedAtGap[0]!.trim()).toBe("› Prompt line one Prompt line two Prompt line three");
    expect(pinnedAtGap[1]).toBe("");
    expect(pinnedAtGap[2]).toContain("ANS1-L1");

    // Further down inside ANS1, sticky stays pinned at row 0 above the visible answer rows.
    const pinnedDeep = scrollToRow(6);
    expect(pinnedDeep[0]!.trim()).toBe("› Prompt line one Prompt line two Prompt line three");
    expect(pinnedDeep[1]).toContain("ANS1");

    // Scrolling back up row-by-row to scrollTop = 2 unpins the sticky row cleanly without duplicating it.
    tui.scrollBy(-4);
    tui.renderNow();
    const unpinned = tui.getScreenLines().map(stripTerminalSequences);
    expect(tui.viewportTop).toBe(2);
    expect(unpinned[0]).toContain("Prompt line three");
    expect(unpinned.slice(0, 8).filter((l) => l.includes("Prompt line three"))).toHaveLength(1);
  });

  it("switches sticky prompts across turns, handles steering in EN/ZH, and omits pre-turn or whitespace-only prompts", () => {
    const items: TranscriptItem[] = [
      { id: "n0", kind: "notice", text: "Pre-turn notice line 1\nPre-turn notice line 2" },
      { id: "u1", kind: "user", text: "First turn question" },
      {
        id: "t1",
        kind: "tool",
        name: "exec_command",
        summary: "$ echo check",
        status: "done",
        output: "ok",
      },
      { id: "a1", kind: "assistant", text: makeParagraph("T1", 8) },
      { id: "u2", kind: "user", text: "Second turn question" },
      { id: "a2", kind: "assistant", text: makeParagraph("T2", 8) },
      { id: "s2", kind: "user", text: "Keep compatibility intact", steering: true },
      { id: "a2b", kind: "assistant", text: makeParagraph("T2B", 8) },
      { id: "u3", kind: "user", text: "   \n\t  " },
      { id: "a3", kind: "assistant", text: makeParagraph("T3", 8) },
    ];
    const { transcript, tui, scrollToRow } = makeLayoutFixture(items, 70, 12);
    const index = transcript.getStickyPromptLayout(70);

    // Pre-turn notice at top -> no sticky prompt.
    expect(scrollToRow(1)[0]).toContain("Pre-turn notice line 2");

    // Inside Turn 1 answer -> sticky shows Turn 1 prompt.
    const a1Block = index.blocks.find((b) => b.itemId === "a1")!;
    const inTurn1 = scrollToRow(a1Block.startRow + 2);
    expect(inTurn1[0]!.trim()).toBe("› First turn question");
    expect(inTurn1[1]).toContain("T1-");

    // At the trailing blank gap right before Turn 2 prompt -> sticky hides (no stale Turn 1 above Turn 2).
    const u2Block = index.blocks.find((b) => b.itemId === "u2")!;
    const beforeU2 = scrollToRow(u2Block.startRow - 1);
    expect(beforeU2[0]).toBe("");
    expect(beforeU2[1]).toContain("› Second turn question");

    // While Turn 2 prompt itself is at row 0 -> sticky hides.
    const atU2 = scrollToRow(u2Block.startRow);
    expect(atU2[0]).toContain("› Second turn question");
    expect(atU2[1]).toBe("");

    // Inside Turn 2 answer -> sticky switches to Turn 2 prompt.
    const a2Block = index.blocks.find((b) => b.itemId === "a2")!;
    const inTurn2 = scrollToRow(a2Block.startRow + 2);
    expect(inTurn2[0]!.trim()).toBe("› Second turn question");
    expect(inTurn2[1]).toContain("T2-");

    // Inside steering continuation -> sticky switches to steering prompt with EN prefix, then ZH prefix.
    const a2bBlock = index.blocks.find((b) => b.itemId === "a2b")!;
    const inSteerEn = scrollToRow(a2bBlock.startRow + 2);
    expect(inSteerEn[0]!.trim()).toBe("» Steer: Keep compatibility intact");

    transcript.updateRenderOptions({ copy: getScreenCopy("zh") });
    tui.renderNow();
    const inSteerZh = tui.getScreenLines().map(stripTerminalSequences);
    expect(inSteerZh[0]!.trim()).toBe("» 插话: Keep compatibility intact");

    // Inside whitespace-only Turn 3 answer -> hides sticky rather than misattributing to Turn 2.
    const a3Block = index.blocks.find((b) => b.itemId === "a3")!;
    const inBlankTurn = scrollToRow(a3Block.startRow + 2);
    expect(inBlankTurn[0]).toContain("T3-");
    expect(inBlankTurn[0]).not.toContain("Keep compatibility");
  });

  it("sanitizes escapes, controls, bidi overrides, and newlines before clipping to every width and color mode", () => {
    const rawPrompt =
      "\x1b[31m\x1b]8;;https://evil.test\x07\u202eFix\t\tauth\r\n\n缓存问题\x07\x9b32m\nnext line";
    const match = {
      turnId: "u1",
      promptIndex: 0,
      previewText: rawPrompt,
      steering: false,
    };

    const plainTheme = createScreenTheme(false);
    const truecolorTheme = createScreenTheme(true, {
      env: { COLORTERM: "truecolor", COLORFGBG: "15;0" },
    });
    const enCopy = getScreenCopy("en");
    const zhCopy = getScreenCopy("zh");

    for (const width of [80, 24, 14, 10, 6, 4, 2, 1]) {
      const noColorRow = formatStickyPromptLine(match, width, plainTheme, enCopy);
      expect(noColorRow).not.toContain("\x1b");
      expect(noColorRow).not.toMatch(/[\r\n\t\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/);
      expect(visibleWidth(noColorRow)).toBeLessThanOrEqual(width);

      const shadedRow = formatStickyPromptLine(match, width, truecolorTheme, enCopy);
      expect(shadedRow).toContain("\x1b[48;2;48;52;60m");
      expect(shadedRow).not.toContain("evil.test");
      expect(visibleWidth(shadedRow)).toBe(width);

      // Steering prompt falls back cleanly from full label to compact marker on narrow columns.
      const steerRow = formatStickyPromptLine(
        { ...match, steering: true },
        width,
        plainTheme,
        zhCopy,
      );
      expect(steerRow).not.toContain("\x1b");
      expect(visibleWidth(steerRow)).toBeLessThanOrEqual(width);
    }

    const wide = formatStickyPromptLine(match, 80, plainTheme, enCopy);
    expect(wide).toBe(" › Fix auth 缓存问题 next line");
    const clipped = formatStickyPromptLine(match, 16, plainTheme, enCopy);
    expect(clipped).toMatch(/^ › Fix auth .*…$/);
    expect(visibleWidth(clipped)).toBeLessThanOrEqual(16);
  });

  it("hides sticky prompt whenever history viewport is below 4 rows and preserves at least 3 body rows across resize and Ctrl+R", () => {
    const term = new FakeTerminal(70, 12);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          items: [
            { id: "u1", kind: "user", text: "Explain viewport height budget" },
            { id: "a1", kind: "assistant", text: makeParagraph("BUDGET", 20) },
          ],
          footer: { agent: "default", model: "claude-opus-4" },
        },
      }),
    );
    screen.addHistory("previous command alpha");
    screen.start();
    screen.renderNow(true);

    const capture = (cols?: number, rows?: number): string[] => {
      term.clearWrites();
      if (cols !== undefined && rows !== undefined) term.resize(cols, rows);
      screen.renderNow(true);
      return term.frameLines();
    };

    const editorTopRow = (lines: readonly string[]): number =>
      lines.findIndex((line) => line.startsWith("───"));

    // At 70x12 (editor=3 + footer=1 -> history=8 >= 4): sticky shows on row 0 above >= 3 body rows.
    const normal = capture();
    const normalHistoryRows = editorTopRow(normal);
    expect(normalHistoryRows).toBeGreaterThanOrEqual(MIN_STICKY_HISTORY_ROWS);
    expect(normal[0]!.trim()).toBe("› Explain viewport height budget");
    expect(normalHistoryRows - 1).toBeGreaterThanOrEqual(MIN_STICKY_BODY_ROWS);

    // Resize so history viewport is exactly 4 rows (3 body + 1 sticky) -> sticky stays visible.
    const exactlyFour = capture(70, 8);
    expect(editorTopRow(exactlyFour)).toBe(MIN_STICKY_HISTORY_ROWS);
    expect(exactlyFour[0]!.trim()).toBe("› Explain viewport height budget");
    expect(exactlyFour.slice(1, 4).some((l) => l.includes("BUDGET-"))).toBe(true);

    // Resize 1 row shorter so history viewport is 3 rows (< 4) -> sticky hides so body keeps all 3 rows.
    const threeRows = capture(70, 7);
    expect(editorTopRow(threeRows)).toBe(3);
    expect(threeRows[0]).not.toContain("Explain viewport height budget");
    expect(threeRows.slice(0, 3).some((l) => l.includes("BUDGET-"))).toBe(true);

    // Resize back to 70x12 and open Ctrl+R history search (expands editor, shrinking history below 4 rows).
    const restored = capture(70, 12);
    expect(restored[0]!.trim()).toBe("› Explain viewport height budget");

    term.send("\x12"); // Ctrl+R opens history search (3 editor rows + match row + hint = 5 rows -> history=6 at 12 rows; shrink to 9 rows -> history=3).
    const searchShort = capture(70, 9);
    expect(searchShort.join("\n")).toContain("History:");
    expect(searchShort[0]).not.toContain("Explain viewport height budget");

    // Closing Ctrl+R with Esc restores history height >= 4 and brings the sticky prompt back.
    term.send("\x1b");
    const afterEsc = capture();
    expect(editorTopRow(afterEsc)).toBeGreaterThanOrEqual(MIN_STICKY_HISTORY_ROWS);
    expect(afterEsc[0]!.trim()).toBe("› Explain viewport height budget");
  });

  it("never creates duplicate Ctrl+Shift+F search matches on the sticky prompt and updates sticky prompt on cross-turn jumps", () => {
    const term = new FakeTerminal(80, 16);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          items: [
            { id: "u1", kind: "user", text: "UNIQUE_PROMPT_ALPHA inspect cache" },
            { id: "a1", kind: "assistant", text: makeParagraph("ALPHA_BODY", 14) },
            { id: "u2", kind: "user", text: "UNIQUE_PROMPT_BETA inspect logs" },
            { id: "a2", kind: "assistant", text: makeParagraph("BETA_BODY", 14) },
          ],
          footer: { agent: "default", model: "claude-opus-4" },
        },
      }),
    );
    screen.start();

    const draw = (): string[] => {
      term.clearWrites();
      screen.renderNow(true);
      return term.frameLines();
    };

    // Following end of Turn 2: sticky row shows UNIQUE_PROMPT_BETA.
    const initial = draw();
    expect(initial[0]!.trim()).toBe("› UNIQUE_PROMPT_BETA inspect logs");

    // Open Ctrl+Shift+F transcript search and search for the currently pinned prompt text.
    term.send("\x1b[102;6u");
    term.type("UNIQUE_PROMPT_BETA");
    const searchBeta = draw();
    // Exactly 1/1 match (original prompt in history only, zero duplicate hit on sticky preview).
    expect(searchBeta.join("\n")).toContain("1/1");
    expect(searchBeta.join("\n")).not.toContain("1/2");
    expect(searchBeta.some((l, idx) => idx > 0 && l.includes("UNIQUE_PROMPT_BETA"))).toBe(true);
    // Sticky prompt must not duplicate UNIQUE_PROMPT_BETA while the real prompt is visible.
    expect(searchBeta[0]).not.toContain("UNIQUE_PROMPT_BETA");

    // Close search, reopen, and jump across turns to a line inside Turn 1 body -> sticky updates in-frame to Turn 1.
    term.send("\x1b");
    term.send("\x1b[1;5F"); // Ctrl+End back to bottom (Turn 2 sticky active)
    expect(draw()[0]!.trim()).toBe("› UNIQUE_PROMPT_BETA inspect logs");

    term.send("\x1b[102;6u");
    term.type("ALPHA_BODY-L8");
    term.clearWrites();
    screen.renderNow();
    const jumped = term.frameLines();
    expect(jumped[0]!.trim()).toBe("› UNIQUE_PROMPT_ALPHA inspect cache");
    expect(jumped.join("\n")).toContain("ALPHA_BODY-L8");
    expect(jumped.join("\n")).toContain("1/1");

    // Searching for UNIQUE_PROMPT_ALPHA jumps to row 0 (real prompt) and hides sticky header with 1/1 hits.
    term.send("\x1b");
    term.send("\x1b[102;6u");
    term.type("UNIQUE_PROMPT_ALPHA");
    const searchAlpha = draw();
    expect(searchAlpha.join("\n")).toContain("1/1");
    expect(searchAlpha.join("\n")).not.toContain("1/2");
    expect(searchAlpha[0]).toContain("UNIQUE_PROMPT_ALPHA");
    // Excluding the top-right search input overlay row (`│ ... │`), only row 0 contains the prompt.
    const nonOverlayMatches = searchAlpha.filter(
      (line) => line.includes("UNIQUE_PROMPT_ALPHA") && !line.includes("│"),
    );
    expect(nonOverlayMatches).toHaveLength(1);
    // Closing search leaves the real prompt once at row 0 with zero sticky duplicate.
    term.send("\x1b");
    const afterClose = draw();
    expect(afterClose.filter((line) => line.includes("UNIQUE_PROMPT_ALPHA"))).toHaveLength(1);

    // Next/previous match navigation across turns (`Enter`) keeps sticky prompt synced with each target turn.
    term.send("\x1b[102;6u");
    term.type("BODY-L8");
    const match1 = draw();
    expect(match1.join("\n")).toContain("1/2");
    expect(match1[0]!.trim()).toBe("› UNIQUE_PROMPT_ALPHA inspect cache");
    term.send("\r");
    const match2 = draw();
    expect(match2.join("\n")).toContain("2/2");
    expect(match2[0]!.trim()).toBe("› UNIQUE_PROMPT_BETA inspect logs");
  });

  it("excludes sticky prompt from mouse selection, clipboard copy, and getRenderedLines while forwarding wheel over row 0", async () => {
    const items: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "NEVER_COPY_STICKY_HEADER" },
      { id: "a1", kind: "assistant", text: makeParagraph("BODY_COPY_LINE", 16) },
    ];
    const { term, tui, screenPlain } = makeLayoutFixture(items, 70, 12);

    // Sticky header is visible at row 0 when following end of long reply.
    expect(screenPlain()[0]!.trim()).toBe("› NEVER_COPY_STICKY_HEADER");

    // Logical render() snapshot contains the original prompt exactly once (no sticky duplicate).
    const logicalPlain = tui.render(70).map(stripTerminalSequences);
    expect(logicalPlain.filter((l) => l.includes("NEVER_COPY_STICKY_HEADER"))).toHaveLength(1);

    // Clicking, triple-clicking, and dragging starting on row 0 (y=0 -> 1-based SGR row 1) never selects sticky text.
    term.send("\x1b[<0;3;1M");
    term.send("\x1b[<32;24;1M");
    term.send("\x1b[<0;24;1m");
    tui.renderNow();
    expect(tui.hasActiveSelection()).toBe(false);
    term.clearWrites();
    expect(await tui.copyActiveSelectionToClipboard()).toBe(false);
    expect(extractOsc52Text(term.rawOutput())).toBeNull();

    // Triple-click on row 0 also never selects sticky text.
    for (let i = 0; i < 3; i += 1) {
      term.send("\x1b[<0;6;1M");
      term.send("\x1b[<0;6;1m");
    }
    tui.renderNow();
    expect(tui.hasActiveSelection()).toBe(false);

    // Dragging a selection from transcript body row 2 (1-based row 3, col 20) UP onto row 0 (1-based row 1) copies ONLY body lines.
    term.send("\x1b[<0;20;3M");
    term.send("\x1b[<32;1;1M");
    term.send("\x1b[<0;1;1m");
    tui.renderNow();
    expect(tui.hasActiveSelection()).toBe(true);
    term.clearWrites();
    expect(await tui.copyActiveSelectionToClipboard()).toBe(true);
    const copied = extractOsc52Text(term.rawOutput());
    expect(copied).not.toBeNull();
    expect(copied).toContain("BODY_COPY_LINE");
    expect(copied).not.toContain("NEVER_COPY_STICKY_HEADER");

    // Mouse wheel up while pointer hovers over row 0 (1-based row 1) still scrolls the transcript smoothly.
    const topBeforeWheel = tui.viewportTop;
    term.send("\x1b[<64;10;1M");
    tui.renderNow();
    expect(tui.viewportTop).toBeLessThan(topBeforeWheel);
    expect(tui.isFollowingOutput).toBe(false);
  });

  it("locks viewport by turn + row without oscillation across boundary scrolling, resize, Ctrl+O tool toggles, and history replay", () => {
    // The clock stands still, so each wheel event moves one line: pi-tui speeds up the wheel by the time
    // between two events, except in a local Mac's terminal.
    vi.useFakeTimers({ toFake: ["performance"] });
    // 1. Boundary oscillation test (Case B): totalRows = 12, historyHeight = 10 where row 2 is last line of A1 and row 3 is U2.
    const boundaryItems: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "Boundary Turn 1" },
      { id: "a1", kind: "assistant", text: "A1-ONLY" },
      { id: "u2", kind: "user", text: "Boundary Turn 2" },
      { id: "a2", kind: "assistant", text: "A2-1\nA2-2\nA2-3\nA2-4\nA2-5\nA2-6" },
    ];
    const boundaryTranscript = makeTranscript(boundaryItems);
    const boundaryIndex = boundaryTranscript.getStickyPromptLayout(60);
    const a1End = boundaryIndex.blocks.find((b) => b.itemId === "a1")!.contentEndRow;
    const u2Start = boundaryIndex.blocks.find((b) => b.itemId === "u2")!.startRow;
    expect(u2Start).toBeGreaterThanOrEqual(a1End);
    const criticalH = boundaryIndex.totalRows - (a1End - 1);

    // Following end right at the boundary produces a deterministic fixed point (no ping-pong across repeated frames).
    const firstState = resolveStickyViewportState(boundaryIndex, criticalH, 0, true);
    const secondState = resolveStickyViewportState(
      boundaryIndex,
      criticalH,
      firstState.scrollTop,
      true,
    );
    expect(secondState).toEqual(firstState);
    // And never shows Turn 1's sticky header above Turn 2's prompt without Turn 1 content visible.
    if (firstState.match !== null) {
      expect(firstState.scrollTop).toBeLessThan(a1End);
    }

    // Step line-by-line up and down across the boundary in a live FullscreenLayout with zero oscillation.
    const { tui: bTui } = makeLayoutFixture(boundaryItems, 60, criticalH + 4);
    const startLines = bTui.getScreenLines();
    bTui.renderNow();
    expect(bTui.getScreenLines()).toEqual(startLines);

    for (let step = 0; step < 5; step += 1) {
      bTui.scrollBy(-1);
      bTui.renderNow();
      const settled = bTui.getScreenLines();
      bTui.renderNow();
      expect(bTui.getScreenLines()).toEqual(settled);
    }
    for (let step = 0; step < 5; step += 1) {
      bTui.scrollBy(1);
      bTui.renderNow();
      const settled = bTui.getScreenLines();
      bTui.renderNow();
      expect(bTui.getScreenLines()).toEqual(settled);
    }

    // 2. Ctrl+O tool expand/collapse + resize + history replay anchor lock on a multi-turn screen.
    const term = new FakeTerminal(80, 18);
    const toolOut = Array.from({ length: 30 }, (_, i) => `tool-line-${i + 1}`).join("\n");
    const replayBase: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "Turn 1 inspect files" },
      {
        id: "t1",
        kind: "tool",
        name: "read_file",
        summary: "src/a.ts",
        status: "done",
        output: toolOut,
      },
      {
        id: "t2",
        kind: "tool",
        name: "read_file",
        summary: "src/b.ts",
        status: "done",
        output: toolOut,
      },
      { id: "a1", kind: "assistant", text: makeParagraph("TURN1", 6) },
      { id: "u2", kind: "user", text: "Turn 2 implement sticky prompt" },
      {
        id: "a2",
        kind: "assistant",
        text: Array.from(
          { length: 12 },
          (_, i) => `TURN2-ANCHOR-${String(i + 1).padStart(2, "0")} ${"wrap ".repeat(10).trim()}`,
        ).join("\n\n"),
      },
      { id: "u3", kind: "user", text: "Turn 3 verify output" },
      { id: "a3", kind: "assistant", text: makeParagraph("TURN3", 10) },
    ];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          items: replayBase,
          footer: { agent: "default", model: "claude-opus-4" },
        },
      }),
    );
    screen.start();
    const draw = (size?: readonly [number, number]): string[] => {
      term.clearWrites();
      if (size) term.resize(size[0], size[1]);
      screen.renderNow(!size);
      return term.frameLines();
    };

    // Scroll up until TURN2-ANCHOR-04 is at the first body row (row 1) under Turn 2's sticky prompt (row 0).
    for (let i = 0; i < 120 && !draw()[1]?.includes("TURN2-ANCHOR-04"); i += 1) {
      term.send("\x1b[<64;10;3M");
    }
    const parked = draw();
    expect(parked[0]!.trim()).toBe("› Turn 2 implement sticky prompt");
    expect(parked[1]).toContain("TURN2-ANCHOR-04");

    // Ctrl+O expands Turn 1's 2 read_file tools by dozens of lines above Turn 2: Turn 2 stays locked on row 1!
    term.send("\x0f");
    const afterExpand = draw();
    expect(afterExpand[0]!.trim()).toBe("› Turn 2 implement sticky prompt");
    expect(afterExpand[1]).toContain("TURN2-ANCHOR-04");

    // Resize narrower -> shorter -> back wide: single frame per resize, Turn 2 stays locked!
    for (const size of [
      [48, 18],
      [48, 12],
      [80, 18],
    ] as const) {
      const resized = draw(size);
      expect(term.rawOutput().split("\x1b[?2026h").length - 1).toBe(1);
      expect(resized[0]!.trim()).toBe("› Turn 2 implement sticky prompt");
      expect(resized[1]).toContain("TURN2-ANCHOR-04");
      for (const line of resized) expect(visibleWidth(line)).toBeLessThanOrEqual(size[0]);
    }

    // Ctrl+O collapses Turn 1's tools back into a tool-group: Turn 2 stays locked!
    term.send("\x0f");
    const afterCollapse = draw();
    expect(afterCollapse[0]!.trim()).toBe("› Turn 2 implement sticky prompt");
    expect(afterCollapse[1]).toContain("TURN2-ANCHOR-04");

    // History replay mutates earlier Turn 1 AND replaces a2 with a new item id inside Turn 2 (testing turn + row fallback!).
    const replayed: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "Turn 1 inspect files" },
      { id: "a1-extra", kind: "assistant", text: makeParagraph("REPLAY_PREFIX", 10) },
      { id: "a1", kind: "assistant", text: makeParagraph("TURN1", 6) },
      { id: "u2", kind: "user", text: "Turn 2 implement sticky prompt" },
      {
        id: "a2-replaced",
        kind: "assistant",
        text: Array.from(
          { length: 12 },
          (_, i) => `TURN2-REPLAY-${String(i + 1).padStart(2, "0")} ${"wrap ".repeat(10).trim()}`,
        ).join("\n\n"),
      },
      { id: "u3", kind: "user", text: "Turn 3 verify output" },
      { id: "a3", kind: "assistant", text: makeParagraph("TURN3", 10) },
    ];
    screen.setTranscript(replayed);
    const afterReplay = draw();
    expect(afterReplay[0]!.trim()).toBe("› Turn 2 implement sticky prompt");
    expect(afterReplay[1]).toContain("TURN2-REPLAY-");

    // Inline approval open/close preserves parked Turn 2 anchor and sticky prompt cleanly.
    screen.setApproval({ id: "ap-sticky", toolName: "exec_command", payload: "echo hi" });
    draw();
    screen.clearApproval();
    const afterApproval = draw();
    expect(afterApproval[0]!.trim()).toBe("› Turn 2 implement sticky prompt");
    expect(afterApproval[1]).toContain("TURN2-REPLAY-");

    // Clearing the transcript resets sticky header and anchor with zero stale header from prior session.
    screen.clearTranscript();
    const afterClear = draw();
    expect(afterClear[0]).not.toContain("Turn 2 implement sticky prompt");

    // 3. Trailing-gap anchor and tool-group <-> tool member anchor across width reflow and Ctrl+O.
    const gapAndGroupItems: TranscriptItem[] = [
      {
        id: "u-wrap",
        kind: "user",
        text: "Reflow this prompt across narrow widths without unpinning sticky header",
      },
      {
        id: "tg1",
        kind: "tool",
        name: "read_file",
        summary: "src/one.ts",
        status: "done",
        output: "a1\na2\na3\na4\na5\na6",
      },
      {
        id: "tg2",
        kind: "tool",
        name: "read_file",
        summary: "src/two.ts",
        status: "done",
        output: "b1\nb2\nb3\nb4\nb5\nb6",
      },
      { id: "a-wrap", kind: "assistant", text: makeParagraph("GAP_BODY", 12) },
    ];
    const {
      term: gTerm,
      transcript: gTranscript,
      tui: gTui,
      scrollToRow: gScroll,
    } = makeLayoutFixture(gapAndGroupItems, 80, 12);

    // Park on the exact trailing gap after u-wrap (row 1 at width 80 -> sticky u-wrap just turned on).
    const atGapWide = gScroll(1);
    expect(atGapWide[0]).toContain("› Reflow this prompt");
    expect(atGapWide[1]).toBe("");

    // Resize narrow so u-wrap wraps into multiple lines: trailing-gap anchor stays past u-wrap so sticky stays ON.
    gTerm.resize(30, 12);
    gTui.renderNow();
    const atGapNarrow = gTui.getScreenLines().map(stripTerminalSequences);
    expect(atGapNarrow[0]).toContain("› Reflow this prompt");
    expect(atGapNarrow[1]).toBe("");

    // Park directly on the collapsed tool-group (tg1 + tg2), toggle Ctrl+O expand -> collapse -> stays under u-wrap.
    gTerm.resize(80, 12);
    gTui.renderNow();
    const gIndex = gTranscript.getStickyPromptLayout(80);
    const groupBlock = gIndex.blocks.find((b) => b.kind === "tool-group")!;
    expect(groupBlock).toBeDefined();
    gScroll(groupBlock.startRow);
    expect(gTui.getScreenLines().map(stripTerminalSequences)[0]).toContain("› Reflow this prompt");

    gTranscript.updateRenderOptions({ toolsExpanded: true });
    gTui.renderNow();
    const expandedView = gTui.getScreenLines().map(stripTerminalSequences);
    expect(expandedView[0]).toContain("› Reflow this prompt");
    expect(expandedView[1]).toContain("src/one.ts");

    // Scroll onto tg2 while expanded, then collapse back into tool-group -> memberId lookup locks onto the group!
    const expIndex = gTranscript.getStickyPromptLayout(80);
    const tg2Block = expIndex.blocks.find((b) => b.itemId === "tg2")!;
    gScroll(tg2Block.startRow);
    gTranscript.updateRenderOptions({ toolsExpanded: false });
    gTui.renderNow();
    const collapsedBack = gTui.getScreenLines().map(stripTerminalSequences);
    expect(collapsedBack[0]).toContain("› Reflow this prompt");
    expect(collapsedBack[1]).toContain("Read");
  });

  it("renders, scrolls across turns, and streams tail updates responsively on a 10,000-item history", async () => {
    vi.useFakeTimers();
    const turnCount = 5_000; // 5,000 user + 5,000 assistant = 10,000 items.
    const items: TranscriptItem[] = [];
    for (let i = 1; i <= turnCount; i += 1) {
      items.push({ id: `u-${i}`, kind: "user", text: `Prompt turn ${i}` });
      items.push({
        id: `a-${i}`,
        kind: "assistant",
        text: `Reply ${i} line A\nReply ${i} line B\nReply ${i} line C\nReply ${i} line D`,
      });
    }

    // 14 rows - 4 dock rows = 10 history rows: Reply 4999 sits at top while Prompt turn 5000 is visible below.
    const { term, transcript, dock, tui, screenPlain } = makeLayoutFixture(items, 80, 14);
    // One line for each wheel event. By default pi-tui leaves the speed to a local Mac's terminal and
    // speeds up itself everywhere else, so the same events would end on another row on Linux.
    tui.setWheelScrollLines(1);
    const initialLines = screenPlain();
    expect(initialLines[0]!.trim()).toBe("› Prompt turn 4999");
    expect(initialLines.slice(1, 10).join("\n")).toContain("Prompt turn 5000");

    // Grow Turn 5000 past the viewport height so Prompt turn 5000 scrolls off top and becomes pinned.
    transcript.upsertItem({
      id: `a-${turnCount}`,
      kind: "assistant",
      text: Array.from({ length: 12 }, (_, idx) => `Reply ${turnCount} line ${idx + 1}`).join("\n"),
    });
    tui.renderNow();
    expect(screenPlain()[0]!.trim()).toBe(`› Prompt turn ${turnCount}`);

    // Park 1 notch up so followingEnd stays false across subsequent wheel scrolls.
    term.send("\x1b[<64;10;3M");
    tui.renderNow();
    expect(tui.isFollowingOutput).toBe(false);

    const beforeScrollRef = transcript.render(80);
    // Pure view-only wheel scrolling across turn boundaries reuses renderCache (zero dock or transcript re-renders!).
    dock.renderCalls = 0;
    const scrollStart = performance.now();
    for (let step = 0; step < 30; step += 1) {
      term.send("\x1b[<64;10;3M");
      await vi.advanceTimersByTimeAsync(20);
    }
    const scrollElapsedMs = performance.now() - scrollStart;
    expect(scrollElapsedMs).toBeLessThan(1500);
    expect(dock.renderCalls).toBe(0);

    const scrolledLines = screenPlain();
    expect(scrolledLines[0]!.trim()).toBe("› Prompt turn 4996");
    // Settled transcript lines keep exact string identity.
    expect(transcript.render(80)).toBe(beforeScrollRef);

    // Jump back to end and stream 25 tail updates on the 10,000th item: settled prefix stays identity-equal and fast.
    tui.scrollToBottom();
    tui.renderNow();
    const settledFirstLine = transcript.render(80)[0];
    const streamStart = performance.now();
    for (let delta = 1; delta <= 25; delta += 1) {
      transcript.upsertItem({
        id: `a-${turnCount}`,
        kind: "assistant",
        text: Array.from(
          { length: 12 },
          (_, idx) => `Reply ${turnCount} line ${idx + 1} delta ${delta}`,
        ).join("\n"),
        streaming: delta < 25,
      });
      tui.renderNow();
    }
    const streamElapsedMs = performance.now() - streamStart;
    expect(streamElapsedMs).toBeLessThan(1500);
    expect(transcript.render(80)[0]).toBe(settledFirstLine);
    expect(screenPlain()[0]!.trim()).toBe(`› Prompt turn ${turnCount}`);
    expect(screenPlain().slice(1, 10).join("\n")).toContain(`Reply ${turnCount} line 12 delta 25`);
  });
});
