/**
 * Regression coverage for PenguinEditor unbracketed paste bursts during Ctrl+R history search,
 * 25ms deferred-Enter focus/stop/draft guards under real TUI routing, and linear-time secret scanning.
 */
import { performance } from "node:perf_hooks";
import {
  Editor,
  StdinBuffer,
  TuiMainScreen,
  type Component,
  type Terminal,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PenguinEditor } from "../src/tui/screen/composer.js";
import {
  HistorySearchController,
  isSensitiveHistoryEntry,
} from "../src/tui/screen/history-search.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";

class RoutedTerminal implements Terminal {
  columns = 80;
  rows = 24;
  kittyProtocolActive = false;
  private readonly stdinBuffer = new StdinBuffer();
  private onInput?: (data: string) => void;

  constructor() {
    this.stdinBuffer.on("data", (seq: string) => {
      this.onInput?.(seq);
    });
    this.stdinBuffer.on("paste", (content: string) => {
      this.onInput?.(`\x1b[200~${content}\x1b[201~`);
    });
  }

  start(onInput: (data: string) => void): void {
    this.onInput = onInput;
  }

  stop(): void {
    this.onInput = undefined;
  }

  async drainInput(): Promise<void> {}
  write(): void {}
  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  /** Feed raw bytes through pi-tui's StdinBuffer exactly as ProcessTerminal does. */
  feedRaw(data: string): void {
    this.stdinBuffer.process(data);
  }
}

class DummyOverlay implements Component {
  focused = false;
  render(): string[] {
    return ["overlay"];
  }
  invalidate(): void {}
}

const activeResources: Array<{ editor: PenguinEditor; tui: TuiMainScreen }> = [];

function setupRoutedEditor(clockRef: { now: number }) {
  const terminal = new RoutedTerminal();
  const tui = new TuiMainScreen(terminal, true);
  const submitted: string[] = [];
  const editor = new PenguinEditor(
    tui,
    createScreenTheme(false),
    {},
    {
      unbracketedPasteBurst: true,
      now: () => clockRef.now,
    },
  );
  editor.onSubmit = (text) => {
    submitted.push(text);
    editor.addToHistory(text);
  };
  tui.addChild(editor);
  tui.setFocus(editor);
  tui.start();
  activeResources.push({ editor, tui });
  return { terminal, tui, editor, submitted };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  while (activeResources.length > 0) {
    const { editor, tui } = activeResources.pop()!;
    editor.dispose();
    tui.stop();
  }
});

describe("PenguinEditor Ctrl+R unbracketed paste bursts", () => {
  it("does not accept or submit on sequential ProcessTerminal Ctrl+R then rapid 'look\\r\\r' and keeps draft intact", () => {
    vi.useFakeTimers();
    const clock = { now: 1000 };
    const { terminal, editor, submitted } = setupRoutedEditor(clock);

    editor.addToHistory("look for logs");
    editor.setText("keep my draft");

    // ProcessTerminal/StdinBuffer delivers Ctrl+R then rapid single-char burst "look\r\r".
    terminal.feedRaw("\x12");
    clock.now += 1;
    terminal.feedRaw("look\r\r");
    vi.advanceTimersByTime(100);

    expect(submitted).toEqual([]);
    expect(editor.isHistorySearchActive()).toBe(true);
    expect(editor.getText()).toBe("keep my draft");

    // Cancelling search restores the untouched draft.
    clock.now += 100;
    terminal.feedRaw("\x1b");
    vi.advanceTimersByTime(100);
    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("keep my draft");
    expect(submitted).toEqual([]);

    // Short 2-char burst ("lo\r\r") and LF-only burst ("look\n\n") also stay in search without submitting.
    clock.now += 100;
    terminal.feedRaw("\x12");
    clock.now += 1;
    terminal.feedRaw("lo\r\r");
    vi.advanceTimersByTime(100);
    expect(submitted).toEqual([]);
    expect(editor.isHistorySearchActive()).toBe(true);
    expect(editor.getText()).toBe("keep my draft");
    terminal.feedRaw("\x1b");
    vi.advanceTimersByTime(100);

    clock.now += 100;
    terminal.feedRaw("\x12");
    clock.now += 1;
    terminal.feedRaw("look\n\n");
    vi.advanceTimersByTime(100);
    expect(submitted).toEqual([]);
    expect(editor.isHistorySearchActive()).toBe(true);
    expect(editor.getText()).toBe("keep my draft");
    terminal.feedRaw("\x1b");
    vi.advanceTimersByTime(100);

    // Deliberate human typing + Enter in Ctrl+R still edits the match without submitting, then second Enter submits.
    clock.now += 100;
    terminal.feedRaw("\x12");
    for (const ch of "look") {
      clock.now += 80;
      terminal.feedRaw(ch);
    }
    clock.now += 80;
    terminal.feedRaw("\r");
    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("look for logs");
    expect(submitted).toEqual([]);

    clock.now += 80;
    terminal.feedRaw("\r");
    expect(submitted).toEqual(["look for logs"]);
  });
});

describe("PenguinEditor 25ms deferred Enter lifecycle guards", () => {
  it("never submits deferred Enter if editor blurs, opens overlay, stops, or draft changes, while preserving normal Enter and IME", () => {
    vi.useFakeTimers();
    const clock = { now: 1000 };
    const { terminal, tui, editor, submitted } = setupRoutedEditor(clock);
    editor.addToHistory("previous prompt");

    const triggerDeferredEnter = (draft = "ls") => {
      editor.setText("");
      clock.now += 200;
      for (let i = 0; i < draft.length; i += 1) {
        if (i > 0) clock.now += 80;
        terminal.feedRaw(draft[i]!);
      }
      clock.now += 5;
      terminal.feedRaw("\r");
      expect(editor.isPasteBurstActive()).toBe(true);
    };

    // 1. Focus loss / overlay (even if overlay closes before 25ms) cancels pending deferred Enter.
    triggerDeferredEnter("ls");
    const overlayHandle = tui.showOverlay(new DummyOverlay());
    expect(editor.focused).toBe(false);
    overlayHandle.hide();
    expect(editor.focused).toBe(true);
    vi.advanceTimersByTime(50);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("ls");

    // 2. Direct blur cancels pending deferred Enter.
    triggerDeferredEnter("ls");
    tui.setFocus(null);
    vi.advanceTimersByTime(50);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("ls");
    tui.setFocus(editor);

    // 3. Draft mutation (both via PenguinEditor.setText and direct Editor state change) blocks deferred Enter.
    triggerDeferredEnter("ls");
    editor.setText("edited");
    vi.advanceTimersByTime(50);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("edited");

    triggerDeferredEnter("ls");
    Editor.prototype.setText.call(editor, "mutated");
    vi.advanceTimersByTime(50);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("mutated");

    // 4. Stopping TUI without blurring editor still blocks deferred Enter.
    triggerDeferredEnter("ls");
    tui.stop();
    vi.advanceTimersByTime(50);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("ls");

    // Restart TUI and verify normal rollover Enter, deliberate Enter, and IME commit + Enter all still submit.
    tui.start();
    tui.setFocus(editor);

    triggerDeferredEnter("ls");
    vi.advanceTimersByTime(30);
    expect(submitted).toEqual(["ls"]);

    clock.now += 200;
    for (const ch of "hi") {
      terminal.feedRaw(ch);
      clock.now += 80;
    }
    terminal.feedRaw("\r");
    expect(submitted).toEqual(["ls", "hi"]);

    clock.now += 200;
    editor.handleInput("你好世界");
    clock.now += 60;
    terminal.feedRaw("\r");
    expect(submitted).toEqual(["ls", "hi", "你好世界"]);
  });
});

describe("History secret detection performance and deduplicated filtering", () => {
  it("scans long ASCII strings in linear time and skips redundant regex scanning when reopening filtered history", () => {
    const start = performance.now();
    expect(isSensitiveHistoryEntry("A".repeat(100_000))).toBe(false);
    expect(isSensitiveHistoryEntry("A-".repeat(50_000))).toBe(false);
    expect(isSensitiveHistoryEntry("\n".repeat(50_000))).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);

    // Real secret assignments and /login args remain detected; placeholders stay allowed.
    expect(isSensitiveHistoryEntry("export OPENAI_API_KEY=my_real_secret_value_99")).toBe(true);
    expect(isSensitiveHistoryEntry('PASSWORD="correcthorsebatterystaple"')).toBe(true);
    expect(isSensitiveHistoryEntry("/login sk-live-secret1234567890")).toBe(true);
    expect(isSensitiveHistoryEntry("OPENAI_API_KEY=${OPENAI_API_KEY} PASSWORD=****")).toBe(false);

    // Direct HistorySearchController.open still filters secrets by default.
    const directSearch = new HistorySearchController();
    directSearch.open(["safe prompt", "PASSWORD=supersecretvalue"]);
    expect(directSearch.getMatches().map((m) => m.entry)).toEqual(["safe prompt"]);

    // PenguinEditor.open via Ctrl+R skips redundant secret regex scans on already-filtered history.
    const clock = { now: 1000 };
    const { editor } = setupRoutedEditor(clock);
    editor.addToHistory("safe one");
    editor.addToHistory("safe two");
    editor.addToHistory("PASSWORD=supersecretvalue");

    const matchAllSpy = vi.spyOn(String.prototype, "matchAll");
    editor.handleInput("\x12");
    expect(editor.isHistorySearchActive()).toBe(true);
    expect(matchAllSpy).not.toHaveBeenCalled();
  });
});

describe("PenguinEditor Ctrl+R rapid TSV/Tab and CR/LF folding", () => {
  it("keeps draft intact and never accepts or submits on fast unbracketed TSV pastes like 'look\\t\\r', 'lo\\t\\r', 'l\\t\\r', and 'lo\\r\\t\\r'", () => {
    vi.useFakeTimers();
    const clock = { now: 1000 };
    const { terminal, editor, submitted } = setupRoutedEditor(clock);

    editor.addToHistory("look for logs");
    editor.setText("draft");

    for (const payload of ["look\t\r", "lo\t\r", "l\t\r", "lo\r\t\r"]) {
      clock.now += 100;
      terminal.feedRaw("\x12");
      clock.now += 1;
      terminal.feedRaw(payload);
      vi.advanceTimersByTime(100);

      expect(submitted).toEqual([]);
      expect(editor.isHistorySearchActive()).toBe(true);
      expect(editor.getText()).toBe("draft");

      clock.now += 100;
      terminal.feedRaw("\x1b");
      vi.advanceTimersByTime(100);
      expect(editor.isHistorySearchActive()).toBe(false);
      expect(editor.getText()).toBe("draft");
      expect(submitted).toEqual([]);
    }
  });

  it("folds rapid-paste CR/LF and Tab separators into spaces so multi-line/TSV search matches instead of joining words", () => {
    vi.useFakeTimers();
    const clock = { now: 1000 };
    const { terminal, editor, submitted } = setupRoutedEditor(clock);

    editor.addToHistory("unrelated command");
    editor.addToHistory("look for logs");
    editor.setText("draft");

    // 1. Rapid CR-separated paste "look\rfor\rlogs" becomes "look for logs" (not "lookforlogs").
    terminal.feedRaw("\x12");
    clock.now += 1;
    terminal.feedRaw("look\rfor\rlogs");
    vi.advanceTimersByTime(100);

    expect(submitted).toEqual([]);
    expect(editor.isHistorySearchActive()).toBe(true);
    expect(editor.getText()).toBe("draft");
    const crRendered = editor.render(80).join("\n");
    expect(crRendered).toContain("look for logs");
    expect(crRendered).not.toContain("lookforlogs");
    expect(crRendered).not.toContain("No matching history.");

    // Standalone idle Tab after the burst accepts the matched entry without submitting.
    clock.now += 100;
    terminal.feedRaw("\t");
    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("look for logs");
    expect(submitted).toEqual([]);

    // 2. Rapid Tab-separated and short-burst CRLF/LF pastes also fold to single spaces.
    editor.setText("draft");
    clock.now += 100;
    terminal.feedRaw("\x12");
    clock.now += 1;
    terminal.feedRaw("look\tfor\tlogs");
    vi.advanceTimersByTime(100);

    expect(editor.isHistorySearchActive()).toBe(true);
    expect(editor.render(80).join("\n")).toContain("look for logs");
    expect(submitted).toEqual([]);

    clock.now += 100;
    terminal.feedRaw("\x1b");
    vi.advanceTimersByTime(100);
    expect(editor.getText()).toBe("draft");

    clock.now += 100;
    terminal.feedRaw("\x12");
    clock.now += 1;
    terminal.feedRaw("lo\r\nfor\nlogs");
    vi.advanceTimersByTime(100);

    expect(editor.isHistorySearchActive()).toBe(true);
    const crlfRendered = editor.render(80).join("\n");
    expect(crlfRendered).toContain("lo for logs");
    expect(crlfRendered).not.toContain("loforlogs");
    expect(submitted).toEqual([]);

    clock.now += 100;
    terminal.feedRaw("\x1b");
    vi.advanceTimersByTime(100);
    expect(editor.getText()).toBe("draft");
  });

  it("preserves standalone idle Tab acceptance, ordinary Enter, cancellation, and tabbed chunk folding", () => {
    vi.useFakeTimers();
    const clock = { now: 1000 };
    const { terminal, editor, submitted } = setupRoutedEditor(clock);

    editor.addToHistory("older entry");
    editor.addToHistory("look for logs");
    editor.setText("draft");

    // Standalone idle Tab immediately after Ctrl+R accepts the latest entry without submitting.
    terminal.feedRaw("\x12");
    clock.now += 100;
    terminal.feedRaw("\t");
    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("look for logs");
    expect(submitted).toEqual([]);

    // Deliberate typing + idle Tab accepts into editor without submitting; subsequent Enter submits.
    editor.setText("draft");
    clock.now += 100;
    terminal.feedRaw("\x12");
    for (const ch of "older") {
      clock.now += 80;
      terminal.feedRaw(ch);
    }
    clock.now += 80;
    terminal.feedRaw("\t");
    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("older entry");
    expect(submitted).toEqual([]);

    clock.now += 80;
    terminal.feedRaw("\r");
    expect(submitted).toEqual(["older entry"]);

    // Direct unbracketed tabbed chunk in HistorySearchController folds tab to space.
    const search = new HistorySearchController();
    search.open(["look for logs"]);
    expect(search.handleInput("look\tfor")).toEqual({ kind: "handled" });
    expect(search.getQuery()).toBe("look for");
    expect(search.getSelectedEntry()).toBe("look for logs");
  });
});
