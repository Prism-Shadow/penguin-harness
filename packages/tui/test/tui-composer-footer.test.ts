/**
 * Focused behavior tests for the TUI composer (`PenguinEditor`, `QueueBar`, `ActivityBar`)
 * and contextual adaptive footer (`FooterBar`), plus bilingual placeholders and NO_COLOR.
 *
 * Scenarios:
 * - Given a focused empty composer with an inline placeholder, when rendered, the top and bottom
 *   dividers stay plain rules styled in the active cyan accent (never carrying the placeholder),
 *   the prompt line starts with `› ` followed by the placeholder with `CURSOR_MARKER` at column 2,
 *   typing clears the placeholder and advances the cursor marker, and losing focus dims both
 *   dividers and drops `CURSOR_MARKER` from the composer.
 * - Given multiline edits, bracketed multiline pastes (with escape sequences stripped), scrolled
 *   long drafts, narrow word-boundary placeholder clipping, CJK text, slash-command autocomplete,
 *   and mouse clicks across standard and tiny widths, the composer keeps `› ` / continuation
 *   alignment, respects every column budget, aligns autocomplete under column 2, and maps mouse
 *   clicks cleanly across the prompt gutter.
 * - Given queued messages and busy activity lines at standard and tight widths (including
 *   non-interruptible runs), `QueueBar` and `ActivityBar` keep secondary hints whole or drop them
 *   cleanly without cutting hints mid-word.
 * - Given normal terminal height (`>= FOOTER_FULL_MIN_ROWS`, including `80x24`) across idle and
 *   busy modes, `FooterBar` renders a dense text-first 2-3 line footer with 2-col left gutter and
 *   dim `·` separators: L1 model effort · path · title · branch, L2 localized high-contrast
 *   permissions + remote/modes + Pi metrics simultaneously, and L3 speed/timing + contextual hints
 *   (or merged onto L2 before speed/timing data); shortening terminal height collapses cleanly to
 *   2 rows then 1 compact adaptive line.
 * - Given long model IDs and long provider names at compact heights, `FooterBar` drops trailing
 *   `(provider)` and compacts context to `ctx 9%` rather than losing `F1 help` at 80 columns,
 *   protects `remote` and permission signals, restores full detail when room permits, and never
 *   emits partial words or unmatched parentheses.
 * - Given fallback footer inputs (agent-only without model, remote connection without workspace,
 *   token/cost/percent-only usage, high-pressure context, null state, Windows paths), transient
 *   flashes, and priority modes (`busy`, `overlay`, `approval`, `exit-confirm`), `FooterBar`
 *   prioritizes overlays/approvals/exit-confirm over flashes and never advertises unavailable
 *   shortcuts.
 * - Given `NO_COLOR=1` and `locale: "zh"` (including bilingual placeholders and 80x24+ heights),
 *   composer and footer emit zero ANSI color codes when color is disabled (even when truncated at
 *   narrow widths) and render CJK-width-safe Chinese copy without cut-off hints.
 */
import {
  CURSOR_MARKER,
  TuiMainScreen,
  stripTerminalSequences,
  visibleWidth,
  type Terminal,
  type TuiMouseEvent,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getTuiCopy } from "../src/copy.js";
import { ActivityBar, PenguinEditor, QueueBar } from "../src/screen/composer.js";
import { resolveComposerSurfaceBg } from "../src/screen/composer-surface.js";
import { getScreenCopy } from "../src/screen/copy.js";
import {
  FOOTER_TWO_ROW_MIN_ROWS,
  FooterBar,
  formatCompactTokens,
  shortenWorkspacePath,
} from "../src/screen/footer.js";
import {
  createScreenTheme,
  createTuiScreen,
  type FooterState,
  type PenguinTuiScreen,
  type ScreenIntent,
  type UsageSummary,
} from "../src/screen/index.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 80, rows = 24) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void): void {
    this.onInput = onInput;
  }
  stop(): void {
    this.onInput = undefined;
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

  clearWrites(): void {
    this.writes = [];
  }
}

function leftClick(x: number, width: number, y = 1): TuiMouseEvent {
  return {
    type: "click",
    button: "left",
    x,
    y,
    screenX: x,
    screenY: y,
    width,
    height: 3,
    shift: false,
    ctrl: false,
    alt: false,
  };
}

function expectWithinWidth(lines: readonly string[], width: number): void {
  for (const line of lines) {
    expect(visibleWidth(line)).toBeLessThanOrEqual(width);
  }
}

function expectContainsAll(text: string, needles: readonly string[]): void {
  for (const needle of needles) {
    expect(text).toContain(needle);
  }
}

function hasBalancedParens(text: string): boolean {
  let depth = 0;
  for (const ch of text) {
    if (ch === "(" || ch === "（") depth += 1;
    else if (ch === ")" || ch === "）") {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
}

const ANSI_SGR_PATTERN = /\x1b\[[0-9;]*m/;
const activeScreens: PenguinTuiScreen[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
});

describe("TUI composer inline prompt, placeholder, multiline paste, and CJK layout", () => {
  it("renders active-styled › prompt, truecolor shaded surface with low-color divider fallback, and inline placeholder preserving CURSOR_MARKER", () => {
    vi.stubEnv("FORCE_COLOR", "");
    vi.stubEnv("NO_COLOR", "");
    vi.stubEnv("TERM", "xterm-256color");
    vi.stubEnv("COLORTERM", "truecolor");
    vi.stubEnv("COLORFGBG", "15;0");

    const term = new FakeTerminal(80, 24);
    const placeholder = getTuiCopy("en").placeholders.idle;
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: true,
        initialState: {
          editorPlaceholder: placeholder,
          footer: {
            agent: "default",
            model: "claude-opus-4",
            workspace: "/Users/dev/wt/tui",
          },
        },
      }),
    );
    screen.start();

    const focusedBg = resolveComposerSurfaceBg(true, true)!;
    const unfocusedBg = resolveComposerSurfaceBg(true, false)!;
    expect(focusedBg).toBe("\x1b[48;2;38;38;42m");
    expect(unfocusedBg).toBe("\x1b[48;2;30;30;33m");

    const lines = screen.getRenderedLines(80);
    expect(lines.length).toBe(24);
    // At 80x24, composer (3 rows) sits directly above the steady 3-row footer (6 bottom rows total).
    const bottom = lines.slice(-6);
    // Truecolor composer replaces cyan dividers with full-width shaded padding rows.
    expect(bottom[0]).toBe(`${focusedBg}${" ".repeat(80)}\x1b[0m`);
    expect(bottom[2]).toBe(`${focusedBg}${" ".repeat(80)}\x1b[0m`);
    expect(stripTerminalSequences(bottom[0]!)).not.toContain("─");

    const promptLine = bottom[1]!;
    expect(promptLine.startsWith(focusedBg)).toBe(true);
    expect(stripTerminalSequences(promptLine).trimEnd()).toBe(`› ${placeholder}`);
    const markerIdx = promptLine.indexOf(CURSOR_MARKER);
    expect(markerIdx).toBeGreaterThan(-1);
    expect(visibleWidth(promptLine.slice(0, markerIdx))).toBe(2);

    term.clearWrites();
    screen.renderNow(true);
    expect(term.writes.join("")).not.toContain(CURSOR_MARKER);

    term.type("hello");
    const typedLine = screen.getRenderedLines(80).at(-5)!;
    expect(typedLine.startsWith(focusedBg)).toBe(true);
    expect(stripTerminalSequences(typedLine).trimEnd()).toBe("› hello");
    const typedMarkerIdx = typedLine.indexOf(CURSOR_MARKER);
    expect(typedMarkerIdx).toBeGreaterThan(-1);
    expect(visibleWidth(typedLine.slice(0, typedMarkerIdx))).toBe(7);

    // Losing focus (e.g. Help overlay open) collapses footer to 1 row, shifts surface shade, and drops CURSOR_MARKER.
    screen.setDraft("");
    screen.openHelp();
    const unfocusedBottom = screen.getRenderedLines(80).slice(-4);
    expect(unfocusedBottom[0]).toBe(`${unfocusedBg}${" ".repeat(80)}\x1b[0m`);
    expect(unfocusedBottom[2]).toBe(`${unfocusedBg}${" ".repeat(80)}\x1b[0m`);
    const unfocusedPrompt = unfocusedBottom[1]!;
    expect(unfocusedPrompt.startsWith(unfocusedBg)).toBe(true);
    expect(stripTerminalSequences(unfocusedPrompt).trimEnd()).toBe(`› ${placeholder}`);
    expect(unfocusedPrompt).not.toContain(CURSOR_MARKER);

    // Low-color terminal falls back cleanly to cyan focused / dim unfocused horizontal dividers.
    vi.stubEnv("TERM", "vt100");
    vi.stubEnv("COLORTERM", "");
    const lowTerm = new FakeTerminal(80, 24);
    const lowScreen = trackScreen(
      createTuiScreen({
        terminal: lowTerm,
        color: true,
        initialState: {
          editorPlaceholder: placeholder,
          footer: {
            agent: "default",
            model: "claude-opus-4",
            workspace: "/Users/dev/wt/tui",
          },
        },
      }),
    );
    lowScreen.start();
    const lowBottom = lowScreen.getRenderedLines(80).slice(-6);
    expect(lowBottom[0]).toBe(`\x1b[36m${"─".repeat(80)}\x1b[0m`);
    expect(lowBottom[2]).toBe(`\x1b[36m${"─".repeat(80)}\x1b[0m`);
    expect(lowBottom[1]).not.toMatch(/\x1b\[48;/);
    expect(lowBottom[1]).toContain(CURSOR_MARKER);

    lowScreen.openHelp();
    const lowUnfocused = lowScreen.getRenderedLines(80).slice(-4);
    expect(lowUnfocused[0]).toBe(`\x1b[2m${"─".repeat(80)}\x1b[0m`);
    expect(lowUnfocused[2]).toBe(`\x1b[2m${"─".repeat(80)}\x1b[0m`);
    expect(lowUnfocused[1]).not.toContain(CURSOR_MARKER);
  });

  it("preserves multiline editing, sanitized multiline paste, scrolling borders, autocomplete alignment, mouse clicks, and CJK widths", async () => {
    const term = new FakeTerminal(44, 18);
    const truecolorEnv = { TERM: "xterm-256color", COLORTERM: "truecolor", COLORFGBG: "15;0" };
    const editor = new PenguinEditor(
      new TuiMainScreen(term, true),
      createScreenTheme(true, { env: truecolorEnv }),
      {},
      { paddingX: 1, autocompleteMaxVisible: 6, env: truecolorEnv },
    );
    editor.focused = true;
    editor.setPlaceholder("/ for commands");

    editor.handleInput("\x1b[200~first \x1b]0;spoof\x07line\nsecond line\n中文第三行\x1b[201~");
    expect(editor.getExpandedText()).toBe("first line\nsecond line\n中文第三行");

    const pastedLines = editor.render(44);
    expect(pastedLines.map((l) => stripTerminalSequences(l).trimEnd())).toEqual([
      "",
      "› first line",
      "  second line",
      "  中文第三行",
      "",
    ]);
    for (const line of pastedLines) {
      expect(line).toContain("\x1b[48;2;38;38;42m");
    }
    expectWithinWidth(pastedLines, 44);

    // Low-color fallback restores native horizontal dividers around the same multiline paste.
    const lowColorEditor = new PenguinEditor(
      new TuiMainScreen(term, true),
      createScreenTheme(true, { env: { TERM: "vt100" } }),
      {},
      { paddingX: 1, autocompleteMaxVisible: 6, env: { TERM: "vt100" } },
    );
    lowColorEditor.focused = true;
    lowColorEditor.setText("first line\nsecond line\n中文第三行");
    const lowPastedLines = lowColorEditor.render(44);
    expect(lowPastedLines.map((l) => stripTerminalSequences(l).trimEnd())).toEqual([
      "─".repeat(44),
      "› first line",
      "  second line",
      "  中文第三行",
      "─".repeat(44),
    ]);
    for (const line of lowPastedLines) {
      expect(line).not.toMatch(/\x1b\[48;/);
    }
    expectWithinWidth(lowPastedLines, 44);

    // Large multiline paste (> 10 lines) keeps expanded text intact within width.
    editor.setText("");
    const bigPaste = Array.from({ length: 12 }, (_, i) => `pasted-row-${i + 1}`).join("\n");
    editor.handleInput(`\x1b[200~${bigPaste}\x1b[201~`);
    expect(editor.getExpandedText()).toBe(bigPaste);
    expectWithinWidth(editor.render(44), 44);

    // Mouse click maps across the 2-col `› ` gutter via native paddingX: 2.
    editor.setText("abcdef");
    editor.render(44);
    editor.handleMouse(leftClick(4, 44));
    expect(editor.getCursor()).toEqual({ line: 0, col: 2 });

    // Scrolled long draft shows ↑ on top border and keeps continuation indentation on row 1.
    const longDraft = Array.from(
      { length: 10 },
      (_, i) => `第${i + 1}行：这是一段用于测试滚动与折行的中文输入`,
    ).join("\n");
    editor.setText(longDraft);
    const scrolled = editor.render(32);
    expect(stripTerminalSequences(scrolled[0]!)).toContain("↑");
    expect(stripTerminalSequences(scrolled[1]!).startsWith("  ")).toBe(true);
    expectWithinWidth(scrolled, 32);

    // Narrow and tiny widths (with word-boundary ASCII and CJK placeholders) never overflow.
    editor.setText("");
    editor.setPlaceholder("Ask anything, / for commands, @ for files");
    const clippedPrompt = stripTerminalSequences(editor.render(22)[1]!).trimEnd();
    expect(clippedPrompt).toBe("› Ask anything…");
    editor.setPlaceholder("输入中文指令提示");
    for (const w of [14, 8, 6, 5, 4, 3, 2, 1]) {
      expectWithinWidth(editor.render(w), w);
    }
    editor.setPlaceholder("");
    const emptyNoPlaceholder = editor.render(20);
    expect(stripTerminalSequences(emptyNoPlaceholder[1]!).startsWith("› ")).toBe(true);
    expect(emptyNoPlaceholder[1]).toContain(CURSOR_MARKER);
    editor.handleMouse(leftClick(0, 2));

    // Slash-command autocomplete aligns dropdown rows under col 2 and completes cleanly.
    const intents: ScreenIntent[] = [];
    const screenTerm = new FakeTerminal(60, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: screenTerm,
        color: false,
        initialState: {
          editorPlaceholder: "/ for commands",
          commands: [
            { name: "model", description: "Switch active model" },
            { name: "compact", description: "Compact context" },
          ],
        },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();
    screenTerm.type("/mo");
    await flushMicrotasks();
    const withAutocomplete = screen.getRenderedLines(60);
    const menuRow = withAutocomplete.find((line) => line.includes("Switch active model"));
    expect(menuRow).toBeDefined();
    expect(menuRow!.startsWith("  ")).toBe(true);
    expectWithinWidth(withAutocomplete, 60);
    screenTerm.send("\t");
    expect(screen.getDraft()).toBe("/model ");
    screenTerm.send("\r");
    expect(intents).toEqual([{ type: "submit", text: "/model" }]);
  });

  it("drops secondary hints whole on QueueBar and ActivityBar when width tightens", () => {
    const theme = createScreenTheme(false);
    const copy = getScreenCopy("en");
    const queue = new QueueBar(theme, copy);
    queue.update([{ id: "q1", mode: "steer", text: "verify edge cases" }], copy);

    expectContainsAll(queue.render(60)[0]!, ["Queued (1)", "Alt+Up to recall"]);
    expect(queue.render(22)[0]).toBe("Queued (1)");

    const activity = new ActivityBar(theme, copy, () => {}, 0);
    activity.update({ status: "running", detail: "goal round 2 12k/50k" }, copy);
    expectContainsAll(activity.render(80)[0]!, [
      "Running...",
      "goal round 2 12k/50k",
      "Esc to interrupt",
    ]);

    activity.update(
      {
        status: "running",
        detail: "very long running task detail that exceeds available middle space",
      },
      copy,
    );
    const trimmed = activity.render(48)[0]!;
    expect(visibleWidth(trimmed)).toBeLessThanOrEqual(48);
    expectContainsAll(trimmed, ["Esc to interrupt", "…"]);

    const trimmedNoHint = activity.render(26)[0]!;
    expect(visibleWidth(trimmedNoHint)).toBeLessThanOrEqual(26);
    expectContainsAll(trimmedNoHint, ["Running...", "…"]);
    expect(trimmedNoHint).not.toContain("Esc");

    activity.update({ status: "connecting", detail: "remote-host", interruptible: false }, copy);
    const nonInterruptible = activity.render(60)[0]!;
    expectContainsAll(nonInterruptible, ["Connecting...", "remote-host"]);
    expect(nonInterruptible).not.toContain("Esc");

    activity.update({ status: "running" }, copy);
    const tight = activity.render(20)[0]!;
    expect(visibleWidth(tight)).toBeLessThanOrEqual(20);
    expect(tight).not.toContain("Esc");
  });
});

describe("TUI contextual multi-row and compact adaptive footer", () => {
  const fullState: FooterState = {
    agent: "default",
    model: "claude-opus-4 (anthropic)",
    thinkingLevel: "high",
    workspace: "/Users/dev/penguin-harness-wt/tui",
    remote: true,
    approvalMode: "read-only",
    statusText: "/plan",
    usage: {
      contextTokens: 12_400,
      contextWindow: 200_000,
      totalTokens: 25_000,
      costUsd: 0.14,
      elapsed: "18s",
    },
  };

  it("renders a dense multi-row status footer at 80x24+ and collapses cleanly at short heights", () => {
    const copy = getScreenCopy("en");
    let rows = 24;
    const footer = new FooterBar(fullState, createScreenTheme(true), copy, () => rows);

    const wide = footer.render(120);
    expect(wide).toHaveLength(3);
    expectWithinWidth(wide, 120);
    const row1Plain = stripTerminalSequences(wide[0]!);
    const row2Plain = stripTerminalSequences(wide[1]!);
    const row3Plain = stripTerminalSequences(wide[2]!);
    expect(row1Plain.startsWith("  ")).toBe(true);
    expectContainsAll(row1Plain, ["claude-opus-4 high (anthropic)", "…/penguin-harness-wt/tui"]);
    expectContainsAll(row2Plain, [
      "Read-only",
      "remote",
      "/plan",
      "Ctrl+L model",
      "/ commands",
      "/permissions",
    ]);
    expect(row2Plain.endsWith("F1 help")).toBe(true);
    expectContainsAll(row3Plain, ["ctx12.4k/200k 6%", "$0.14"]);
    expect(row2Plain).not.toContain("18s");
    expect(row2Plain).not.toContain("Ctrl+O");
    expect(row3Plain).not.toContain("18s");
    for (const forbidden of ["Enter send", "Shift+Enter", "tokens 25k", "│", "┌"]) {
      expect(row1Plain).not.toContain(forbidden);
      expect(row2Plain).not.toContain(forbidden);
      expect(row3Plain).not.toContain(forbidden);
    }

    // Relevant Ctrl+O hint appears on Row 2 when transcript has tool output and tracks expand vs collapse.
    footer.update(fullState, "idle", copy, { hasToolOutput: true, toolsExpanded: false });
    const withCollapsedTools = stripTerminalSequences(footer.render(100)[1]!);
    expectContainsAll(withCollapsedTools, ["/ commands", "Ctrl+O expand"]);
    expect(withCollapsedTools.endsWith("F1 help")).toBe(true);

    footer.update(fullState, "idle", copy, { hasToolOutput: true, toolsExpanded: true });
    expect(stripTerminalSequences(footer.render(100)[1]!)).toContain("Ctrl+O collapse");

    // Busy mode swaps Row 2 shortcuts to Esc interrupt + Alt+Enter queue + Ctrl+O, never advertising Ctrl+L or /.
    footer.update(fullState, "busy", copy, {
      interruptible: true,
      hasToolOutput: true,
      toolsExpanded: false,
    });
    const busyHints = stripTerminalSequences(footer.render(120)[1]!);
    expectContainsAll(busyHints, ["Esc interrupt", "Alt+Enter queue", "Ctrl+O expand"]);
    expect(busyHints.endsWith("F1 help")).toBe(true);
    expect(busyHints).not.toContain("Ctrl+L");
    expect(busyHints).not.toContain("/ commands");
    expect(busyHints).not.toContain("/permissions");

    // Non-interruptible busy turn omits Esc interrupt while keeping Alt+Enter queue and F1 help.
    footer.update(fullState, "busy", copy, { interruptible: false, hasToolOutput: false });
    const nonIntHints = stripTerminalSequences(footer.render(100)[1]!);
    expect(nonIntHints).not.toContain("Esc interrupt");
    expect(nonIntHints).toContain("Alt+Enter queue");
    expect(nonIntHints.endsWith("F1 help")).toBe(true);

    // Narrow widths drop secondary hints whole and keep every line bounded and balanced.
    footer.update(fullState, "idle", copy, { hasToolOutput: true, toolsExpanded: false });
    for (const w of [80, 60, 40, 24, 16, 8, 6]) {
      const rendered = footer.render(w);
      expect(rendered.length).toBeGreaterThanOrEqual(1);
      expect(rendered.length).toBeLessThanOrEqual(3);
      expectWithinWidth(rendered, w);
      for (const line of rendered) {
        const plain = stripTerminalSequences(line);
        if (plain.includes("F1")) expect(plain).toContain("F1 help");
        if (plain.includes("Ctrl+L")) expect(plain).toContain("Ctrl+L model");
        if (plain.includes("Ctrl+O")) expect(plain).toContain("Ctrl+O expand");
        expect(hasBalancedParens(plain)).toBe(true);
      }
    }

    // Short terminal height collapses cleanly to one compact adaptive line (without manual invalidate).
    rows = FOOTER_TWO_ROW_MIN_ROWS - 1;
    const compactState: FooterState = { ...fullState, model: "claude-opus-4" };
    footer.update(compactState, "idle", copy);
    const compactWide = footer.render(120);
    expect(compactWide).toHaveLength(1);
    const compactWidePlain = stripTerminalSequences(compactWide[0]!);
    expectContainsAll(compactWidePlain, [
      "claude-opus-4 high",
      "Read-only",
      "remote",
      "/plan",
      "ctx12.4k/200k 6%",
    ]);
    expect(compactWidePlain.endsWith("F1 help")).toBe(true);

    const standardPlain = stripTerminalSequences(footer.render(80)[0]!);
    expect(visibleWidth(standardPlain)).toBeLessThanOrEqual(80);
    expectContainsAll(standardPlain, [
      "claude-opus-4",
      "Read-only",
      "remote",
      "/plan",
      "ctx12.4k/200k 6%",
    ]);
    expect(standardPlain.endsWith("F1 help")).toBe(true);

    const narrow32 = stripTerminalSequences(footer.render(32)[0]!);
    expectContainsAll(narrow32, ["claude-opus-4", "Read-only"]);
    expect(narrow32).not.toContain("F1");
    expect(stripTerminalSequences(footer.render(8)[0]!)).toBe("  claud…");

    // Growing back to normal 24-row height re-expands cleanly; degenerate row values fall back to 1 line.
    rows = 24;
    expect(footer.render(100)).toHaveLength(3);
    rows = 0;
    expect(footer.render(100)).toHaveLength(1);
  });

  it("drops trailing (provider) and compacts context to ctx 9% to keep F1 help at 80 cols, protecting signals without partial words or stray parens", () => {
    const copy = getScreenCopy("en");
    const compactRows = () => FOOTER_TWO_ROW_MIN_ROWS - 1;
    const footer = new FooterBar(
      {
        agent: "default",
        model: "anthropic/claude-sonnet-4-5-20250929 (openrouter-enterprise-gateway)",
        workspace: "/Users/dev/penguin-harness-wt/tui",
        remote: true,
        approvalMode: "read-only",
        statusText: "/plan",
        usage: { contextTokens: 18_000, contextWindow: 200_000 },
      },
      createScreenTheme(false),
      copy,
      compactRows,
    );

    const at80 = footer.render(80)[0]!;
    expect(visibleWidth(at80)).toBeLessThanOrEqual(80);
    expectContainsAll(at80, [
      "anthropic/claude-sonnet-4-5-20250929",
      "Read-only",
      "remote",
      "/plan",
      "ctx9%",
    ]);
    expect(at80).not.toContain("openrouter");
    // Actionable context takes precedence over F1 help when 80 cols is full; F1 never clips mid-word.
    if (at80.includes("F1")) expect(at80.endsWith("F1 help")).toBe(true);
    expect(hasBalancedParens(at80)).toBe(true);

    const at100 = footer.render(100)[0]!;
    expectContainsAll(at100, [
      "anthropic/claude-sonnet-4-5-20250929",
      "Read-only",
      "remote",
      "ctx18k/200k 9%",
    ]);
    expect(at100.endsWith("F1 help")).toBe(true);

    const at160 = footer.render(160)[0]!;
    expectContainsAll(at160, [
      "anthropic/claude-sonnet-4-5-20250929",
      "Read-only",
      "remote",
      "ctx18k/200k 9%",
    ]);
    expect(at160.endsWith("F1 help")).toBe(true);

    footer.update(
      {
        agent: "default",
        model: "claude-opus-4 (very-long-enterprise-gateway-provider-name)",
        remote: true,
        approvalMode: "read-only",
      },
      "idle",
      copy,
    );
    const at40 = footer.render(40)[0]!;
    expect(visibleWidth(at40)).toBeLessThanOrEqual(40);
    expectContainsAll(at40, ["claude-opus-4", "Read-only", "remote"]);
    expect(at40).not.toContain("(");

    const longModels = [
      "accounts/fireworks/models/deepseek-r1-distill-qwen-32b (fireworks-cloud)",
      "Gemini 4 Neon (XHigh) (google-vertex-enterprise)",
      "(unclosed-leading-paren-model)",
    ];
    for (const model of longModels) {
      footer.update(
        { agent: "default", model, remote: true, approvalMode: "always-ask" },
        "idle",
        copy,
      );
      const line60 = footer.render(60)[0]!;
      expect(visibleWidth(line60)).toBeLessThanOrEqual(60);
      expectContainsAll(line60, ["remote"]);
      expect(line60).toMatch(/Ask (every tool|tools)/);
      expect(hasBalancedParens(line60)).toBe(true);
      for (const w of [48, 36, 24, 18, 12, 1]) {
        const line = footer.render(w)[0]!;
        expect(visibleWidth(line)).toBeLessThanOrEqual(w);
        expect(hasBalancedParens(line)).toBe(true);
      }
    }

    const boundaryCases: ReadonlyArray<readonly [string, number, string]> = [
      ["accounts/fireworks/models/deepseek-r1-distill-qwen", 32, "  accounts/fireworks/models…"],
      ["Gemini 4 (XHigh) Preview", 16, "  Gemini 4…"],
      ["claude (v1) extra", 16, "  claude (v1)…"],
    ];
    for (const [model, width, expected] of boundaryCases) {
      footer.update({ agent: "default", model }, "idle", copy);
      expect(footer.render(width)[0]).toBe(expected);
    }
  });

  it("handles fallback metadata, high-pressure context semantics, transient flash, and priority modes cleanly", () => {
    const copy = getScreenCopy("en");
    let rows = FOOTER_TWO_ROW_MIN_ROWS - 1;
    const footer = new FooterBar(null, createScreenTheme(false), copy, () => rows);

    expect(footer.render(40)[0]!.endsWith("F1 help")).toBe(true);
    expect(footer.render(4)).toEqual([""]);

    footer.update(
      {
        agent: "reviewer",
        remote: true,
        connection: "https://remote.example",
        approvalMode: "always-ask",
        usage: { contextLabel: "   ", totalTokens: 4200 },
      },
      "busy",
      copy,
    );
    const busyWide = footer.render(90)[0]!;
    expectContainsAll(busyWide, [
      "reviewer",
      "Ask tools",
      "remote",
      "tokens 4.2k",
      "Esc interrupt",
    ]);
    // Busy mode never advertises unavailable Ctrl+L model switching.
    expect(busyWide).not.toContain("Ctrl+L");
    expect(busyWide.endsWith("F1 help")).toBe(true);

    const busyNarrow = footer.render(34)[0]!;
    expect(visibleWidth(busyNarrow)).toBeLessThanOrEqual(34);
    expectContainsAll(busyNarrow, ["Ask tools", "Esc interrupt"]);
    expect(busyNarrow).not.toContain("Ctrl+L");
    const busyMedium = footer.render(48)[0]!;
    expect(visibleWidth(busyMedium)).toBeLessThanOrEqual(48);
    expectContainsAll(busyMedium, ["reviewer", "Ask tools", "remote", "Esc interrupt"]);
    expect(busyMedium).not.toContain("Ctrl+L");

    const usageCases: ReadonlyArray<readonly [UsageSummary, string | null]> = [
      [{ tokensLabel: "9.1k" }, "tokens 9.1k"],
      [{ totalTokens: 1_500_000 }, "tokens 1.5M"],
      [{ costLabel: "$0.05" }, "$0.05"],
      [{ costUsd: 0.0042 }, "$0.0042"],
      [{ contextLabel: "8k" }, "ctx8k"],
      [{ contextPercent: 42.4 }, "ctx42%"],
      [{ contextTokens: 5000, contextPercent: 25.4 }, "ctx5k 25%"],
      [{}, null],
    ];
    for (const [usage, expected] of usageCases) {
      footer.update({ agent: "default", model: "gpt-5", usage }, "idle", copy);
      const rendered = footer.render(60)[0]!;
      if (expected === null) expect(rendered).not.toContain("ctx");
      else expect(rendered).toContain(expected);
    }
    footer.invalidate();
    expect(footer.render(60)).toHaveLength(1);

    // High context pressure (>= 85%) uses warning semantics on Row 3 when color is enabled.
    const coloredFooter = new FooterBar(
      { agent: "default", model: "gpt-5", usage: { contextPercent: 90 } },
      createScreenTheme(true),
      copy,
      () => 24,
    );
    expect(coloredFooter.render(80)[2]).toContain("\x1b[33mctx90%\x1b[0m");

    // Transient flash replaces ONLY Row 2 right shortcuts (preserving Row 1, Row 2 left, and Row 3 stats),
    // strips untrusted escapes, and yields to overlay/approval/exit-confirm.
    rows = 24;
    const baseState: FooterState = { agent: "default", model: "gpt-5", approvalMode: "read-only" };
    footer.update(
      baseState,
      "idle",
      copy,
      {},
      { text: "Copied \x1b]0;bad\x07ok", tone: "success" },
    );
    const multiRowFlash = footer.render(80);
    expect(multiRowFlash).toHaveLength(3);
    expect(multiRowFlash[0]).toContain("gpt-5");
    expect(multiRowFlash[1]).toContain("Read-only");
    expect(multiRowFlash[1]!.endsWith("Copied ok")).toBe(true);
    expect(multiRowFlash[2]).toContain("ctx—");
    expect(multiRowFlash[2]).toContain("$—");
    expect(multiRowFlash[2]).not.toContain("tok/s");

    // Setup / no-active-model pre-session state stays 2 rows (omitting Row 3) and drops redundant
    // [tag] flash prefixes when tight so the meaningful notice remains visible.
    footer.update(
      { agent: "default", workspace: "/Users/dev/wt/tui", approvalMode: "read-only" },
      "idle",
      copy,
      {},
      { text: "[model switch] the new conversation will use model-b (prov-b)", tone: "success" },
    );
    const setupFlash = footer.render(72);
    expect(setupFlash).toHaveLength(2);
    expect(setupFlash[0]).toContain("default");
    expect(setupFlash[1]).toContain("Read-only");
    expect(setupFlash[1]).toContain("the new conversation will use model-b (prov-b)");

    // Whitespace-only flash is ignored and normal shortcuts stay rendered on Row 2.
    footer.update(baseState, "idle", copy, {}, { text: "   ", tone: "success" });
    expect(footer.render(80)[1]!.endsWith("F1 help")).toBe(true);

    // Compact height keeps identity & permission on left while placing flash on right.
    rows = FOOTER_TWO_ROW_MIN_ROWS - 1;
    footer.update(baseState, "idle", copy, {}, { text: "Saved default", tone: "success" });
    const compactFlashRow = footer.render(80)[0]!;
    expect(compactFlashRow).toContain("gpt-5");
    expect(compactFlashRow).toContain("Read-only");
    expect(compactFlashRow.endsWith("Saved default")).toBe(true);

    // Overlay, approval, and exit-confirm always suppress flash and stay 1 line even at tall height.
    rows = 28;
    footer.update(baseState, "overlay", copy, {}, { text: "Saved default", tone: "success" });
    const overlayLines = footer.render(80);
    expect(overlayLines).toHaveLength(1);
    expectContainsAll(overlayLines[0]!, ["gpt-5", "Read-only", "F1 help"]);
    expect(overlayLines[0]).not.toContain("Saved default");
    expect(overlayLines[0]).not.toContain("Ctrl+L");

    footer.update(baseState, "approval", copy, {}, { text: "Saved default", tone: "success" });
    const approvalLines = footer.render(80);
    expect(approvalLines).toHaveLength(1);
    expectContainsAll(approvalLines[0]!, ["gpt-5", "Read-only"]);
    expect(approvalLines[0]).not.toContain("Saved default");
    expect(approvalLines[0]).not.toContain("F1");
    expect(approvalLines[0]).not.toContain("Ctrl+L");

    footer.update(baseState, "exit-confirm", copy, {}, { text: "Saved default", tone: "success" });
    expect(footer.render(80)).toEqual(["  Press Ctrl+C again to leave"]);
    expect(visibleWidth(footer.render(12)[0]!)).toBeLessThanOrEqual(12);

    expect(formatCompactTokens(-5)).toBe("0");
    expect(shortenWorkspacePath("C:\\Users\\dev\\work\\app", "/Users/other")).toBe("…\\work\\app");
  });
});

describe("TUI composer and footer NO_COLOR and bilingual support", () => {
  it("emits zero ANSI SGR codes under NO_COLOR while keeping prompts, signals, and hints legible", () => {
    const screen = trackScreen(
      createTuiScreen({
        terminal: new FakeTerminal(80, 24),
        env: { NO_COLOR: "1" },
        initialState: {
          editorPlaceholder: getTuiCopy("en").placeholders.idle,
          queued: [{ id: "q1", mode: "followup", text: "next check with a longer preview" }],
          activity: { status: "running", detail: "inspecting repository state" },
          footer: {
            agent: "default",
            model: "claude-opus-4",
            workspace: "/Users/dev/wt/tui",
            remote: true,
            approvalMode: "read-only",
            usage: { contextTokens: 6400, contextWindow: 128_000 },
          },
        },
      }),
    );
    screen.start();

    for (const width of [80, 24]) {
      const lines = screen.getRenderedLines(width);
      expectWithinWidth(lines, width);
      for (const line of lines) {
        expect(line).not.toMatch(ANSI_SGR_PATTERN);
      }
    }
    const plain = stripTerminalSequences(screen.getRenderedLines(80).join("\n"));
    expectContainsAll(plain, [
      `› ${getTuiCopy("en").placeholders.idle}`,
      "claude-opus-4",
      "…/wt/tui",
      "Read-only",
      "remote",
      "ctx6.4k/128k 5%",
      "F1 help",
    ]);
  });

  it("renders Chinese placeholders and adaptive CJK footer cleanly without cut-off hints", () => {
    const zhTui = getTuiCopy("zh");
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        locale: "zh",
        color: false,
        initialState: {
          editorPlaceholder: zhTui.placeholders.idle,
          footer: {
            agent: "代码助手",
            model: "deepseek-v4-pro",
            thinkingLevel: "high",
            workspace: "/Users/dev/我的项目/penguin-harness",
            remote: true,
            approvalMode: "read-only",
            usage: { contextTokens: 12_400, contextWindow: 200_000 },
          },
        },
      }),
    );
    screen.start();

    const wideLines = screen.getRenderedLines(100);
    expect(wideLines).toHaveLength(24);
    // At 80x24, composer (3 rows) + steady 3-row footer = 6 bottom rows.
    const wideBottom = wideLines.slice(-6);
    expect(wideBottom[0]).toBe("─".repeat(100));
    expect(stripTerminalSequences(wideBottom[1]!).trimEnd()).toBe(`› ${zhTui.placeholders.idle}`);
    const wideFooter1 = stripTerminalSequences(wideBottom[3]!);
    const wideFooter2 = stripTerminalSequences(wideBottom[4]!);
    const wideFooter3 = stripTerminalSequences(wideBottom[5]!);
    expectContainsAll(wideFooter1, ["deepseek-v4-pro high", "…/我的项目/penguin-harness"]);
    expectContainsAll(wideFooter2, ["只读放行", "远程"]);
    expect(wideFooter2.endsWith("F1 帮助")).toBe(true);
    expectContainsAll(wideFooter3, ["ctx12.4k/200k 6%"]);

    // Wide idle Chinese footer upgrades cleanly to include `Ctrl+L 模型` and `/ 命令` on Row 2.
    const extraWideRow2 = stripTerminalSequences(screen.getRenderedLines(120).at(-2)!);
    expectContainsAll(extraWideRow2, ["Ctrl+L 模型", "/ 命令", "F1 帮助"]);

    screen.update({
      activity: { status: "running" },
      editorPlaceholder: zhTui.placeholders.busy,
    });
    const busyPrompt = screen
      .getRenderedLines(80)
      .find((line) => stripTerminalSequences(line).startsWith("› "));
    expect(stripTerminalSequences(busyPrompt!).trimEnd()).toBe(`› ${zhTui.placeholders.busy}`);
    expect(stripTerminalSequences(screen.getRenderedLines(120).at(-2)!)).not.toContain("Ctrl+L");
    expect(stripTerminalSequences(screen.getRenderedLines(120).at(-2)!)).toContain("Esc 中断");

    for (const w of [60, 48, 36, 24]) {
      const rendered = screen.getRenderedLines(w);
      expectWithinWidth(rendered, w);
      for (const footerLine of rendered.slice(-3)) {
        const plain = stripTerminalSequences(footerLine);
        if (plain.includes("F1")) expect(plain).toContain("F1 帮助");
        if (plain.includes("Ctrl+L")) expect(plain).toContain("Ctrl+L 模型");
        expect(hasBalancedParens(plain)).toBe(true);
      }
    }
    const narrow48Footer = stripTerminalSequences(screen.getRenderedLines(48).slice(-3).join("\n"));
    expectContainsAll(narrow48Footer, ["只读放行", "远程", "ctx6%"]);

    screen.update({ activity: { status: "idle" } });
    term.send("\x03");
    expect(stripTerminalSequences(screen.getRenderedLines(80).at(-1)!)).toBe(
      "  再按一次 Ctrl+C 离开",
    );

    // Tall terminal renders localized Chinese controls + contextual shortcuts on Row 2 and metrics on Row 3 with zero ANSI.
    const tallTerm = new FakeTerminal(112, 30);
    const tallZh = trackScreen(
      createTuiScreen({
        terminal: tallTerm,
        locale: "zh",
        env: { NO_COLOR: "1" },
        initialState: {
          items: [{ id: "t1", kind: "tool", name: "read_file", status: "done", output: "line" }],
          footer: {
            agent: "代码助手",
            model: "deepseek-v4-pro (deepseek)",
            thinkingLevel: "high",
            workspace: "/Users/dev/我的项目/penguin-harness",
            remote: true,
            approvalMode: "read-only",
            usage: { contextTokens: 12_400, contextWindow: 200_000 },
          },
        },
      }),
    );
    tallZh.start();
    const tallIdleLines = tallZh.getRenderedLines(112);
    for (const line of tallIdleLines) {
      expect(line).not.toMatch(ANSI_SGR_PATTERN);
      expect(visibleWidth(line)).toBeLessThanOrEqual(112);
    }
    const [zhRow1, zhRow2, zhRow3] = tallIdleLines.slice(-3);
    expectContainsAll(zhRow1!, ["deepseek-v4-pro high (deepseek)", "…/我的项目/penguin-harness"]);
    expectContainsAll(zhRow2!, ["只读放行", "远程", "/ 命令", "Ctrl+O 展开"]);
    expect(zhRow2!.endsWith("F1 帮助")).toBe(true);
    expectContainsAll(zhRow3!, ["ctx12.4k/200k 6%"]);

    tallZh.setActivity({ status: "running", interruptible: true });
    const zhBusyBottom = tallZh.getRenderedLines(112).slice(-3).join("\n");
    expectContainsAll(zhBusyBottom, ["Esc 中断", "Alt+Enter 续发", "Ctrl+O 展开", "F1 帮助"]);
    expect(zhBusyBottom).not.toContain("Ctrl+L");
  });
});
