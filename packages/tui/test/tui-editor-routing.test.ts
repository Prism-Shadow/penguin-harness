/**
 * Integration tests for PenguinEditor Ctrl+R history search, paste protection,
 * pending paste-timer cancellation, and locale forwarding in `createTuiScreen`.
 */
import { ProcessTerminal, stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTuiScreen,
  type ModelChoice,
  type PenguinTuiScreen,
  type ScreenIntent,
} from "../src/screen/index.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  started = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 100, rows = 30) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize: () => void): void {
    this.started = true;
    this.onInput = onInput;
    this.onResize = onResize;
  }

  stop(): void {
    this.started = false;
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
    for (const ch of text) {
      this.send(ch);
    }
  }

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
  }
}

/**
 * Fake terminal that inherits `ProcessTerminal` so `PenguinEditor` enables its
 * timing-based unbracketed paste-burst guard while keeping stdin/stdout untouched.
 */
class FakeProcessTerminal extends ProcessTerminal {
  private cols: number;
  private rowCount: number;
  private inputCb?: (data: string) => void;
  private resizeCb?: () => void;
  started = false;
  writes: string[] = [];

  constructor(columns = 100, rows = 30) {
    super();
    this.cols = columns;
    this.rowCount = rows;
  }

  override get columns(): number {
    return this.cols;
  }

  override get rows(): number {
    return this.rowCount;
  }

  override get kittyProtocolActive(): boolean {
    return false;
  }

  override start(onInput: (data: string) => void, onResize: () => void): void {
    this.started = true;
    this.inputCb = onInput;
    this.resizeCb = onResize;
  }

  override stop(): void {
    this.started = false;
    this.inputCb = undefined;
    this.resizeCb = undefined;
  }

  override async drainInput(): Promise<void> {}

  override write(data: string): void {
    this.writes.push(data);
  }

  override moveBy(): void {}
  override hideCursor(): void {}
  override showCursor(): void {}
  override clearLine(): void {}
  override clearFromCursor(): void {}
  override clearScreen(): void {}
  override setTitle(): void {}
  override setProgress(): void {}
  override setProgramStatus(): void {}
  override restoreOnExit(): void {}

  send(data: string): void {
    this.inputCb?.(data);
  }

  resize(columns: number, rows: number): void {
    this.cols = columns;
    this.rowCount = rows;
    this.resizeCb?.();
  }
}

const SAMPLE_MODELS: readonly ModelChoice[] = [
  { provider: "openai", modelId: "gpt-5", label: "GPT-5", current: true },
  { provider: "anthropic", modelId: "claude-4", label: "Claude 4" },
];

const activeScreens: PenguinTuiScreen[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

function renderPlain(screen: PenguinTuiScreen, width = 80): string {
  return screen.getRenderedLines(width).map(stripTerminalSequences).join("\n");
}

afterEach(async () => {
  while (activeScreens.length > 0) {
    const screen = activeScreens.pop();
    if (screen) {
      await screen.dispose();
    }
  }
  vi.useRealTimers();
});

describe("TUI editor routing (Ctrl+R history search, paste protection, timers, locale)", () => {
  it("routes Ctrl+R search keys above global shortcuts, preserves draft+cursor on Esc/Ctrl+C with active task, and avoids Ctrl+P model cycling", () => {
    const terminal = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal,
        color: false,
        onIntent: (intent) => intents.push(intent),
        initialState: {
          models: SAMPLE_MODELS,
          activity: { status: "running", interruptible: true },
        },
      }),
    );
    screen.start();
    screen.addHistory("deploy alpha");
    screen.addHistory("deploy beta");
    screen.addHistory("deploy gamma");

    // Prepare draft with cursor positioned between "hello " and "world".
    terminal.type("hello world");
    for (let i = 0; i < 5; i += 1) {
      terminal.send("\x1b[D");
    }

    // Open Ctrl+R history search.
    terminal.send("\x12");
    expect(renderPlain(screen)).toContain("History:");

    // Query and cycle forward/backward using Ctrl+R and Ctrl+P (must not cycle model).
    terminal.type("deploy");
    terminal.send("\x12"); // next -> deploy beta
    terminal.send("\x10"); // Ctrl+P -> back to deploy gamma (no cycle-model)

    // Global shortcuts must not fire while history search is active.
    terminal.send("\x0f"); // Ctrl+O
    terminal.send("\x14"); // Ctrl+T
    terminal.send("\x0c"); // Ctrl+L
    terminal.send("\x1b[112;6u"); // Shift+Ctrl+P
    terminal.send("\x1b[Z"); // Shift+Tab
    terminal.send("\x07"); // Ctrl+G
    terminal.send("\x18"); // Ctrl+X
    terminal.send("\x1bOP"); // F1 help

    expect(intents).toEqual([]);
    expect(screen.hasOverlay()).toBe(false);
    expect(screen.getToolsExpanded()).toBe(false);
    expect(screen.getThinkingVisible()).toBe(true);

    // Esc cancels search without interrupting the running task and preserves draft + cursor.
    terminal.send("\x1b");
    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("hello world");
    expect(renderPlain(screen)).not.toContain("History:");

    terminal.send("X");
    expect(screen.getDraft()).toBe("hello Xworld");

    // Re-open Ctrl+R and cancel with Ctrl+C while task is still active.
    terminal.send("\x12");
    expect(renderPlain(screen)).toContain("History:");
    terminal.send("\x03");
    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("hello Xworld");
    expect(renderPlain(screen)).not.toContain("History:");

    terminal.send("Y");
    expect(screen.getDraft()).toBe("hello XYworld");

    // Re-open Ctrl+R, navigate with Ctrl+R + Ctrl+P, and accept with Enter (edits draft, no submit).
    terminal.send("\x12");
    terminal.type("deploy");
    terminal.send("\x12"); // deploy beta
    terminal.send("\x10"); // Ctrl+P back to deploy gamma
    terminal.send("\r");
    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("deploy gamma");

    // Normal global shortcuts work again once search is closed.
    terminal.send("\x0f"); // Ctrl+O
    terminal.send("\x10"); // Ctrl+P
    terminal.send("\x1b"); // Esc -> interrupt running task
    expect(intents).toEqual([
      { type: "toggle-tools", expanded: true },
      { type: "cycle-model", direction: 1 },
      { type: "interrupt" },
    ]);

    // Empty-draft idle Ctrl+R search: Ctrl+X does not copy-last, Ctrl+C cancels search without arming exit.
    screen.setActivity({ status: "idle" });
    screen.setDraft("");
    terminal.send("\x12");
    terminal.send("\x18"); // Ctrl+X -> must not emit copy-last
    terminal.send("\x03"); // Ctrl+C -> cancels search only
    expect(renderPlain(screen)).not.toContain("History:");
    expect(intents).toHaveLength(3);
    // Subsequent Ctrl+C arms exit-confirm (not immediate leave), proving first Ctrl+C did not arm it.
    terminal.send("\x03");
    expect(intents).toHaveLength(3);
  });

  it("does not interfere with focused overlays, approval panel, or inline prompt", async () => {
    const terminal = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        approvalGuardMs: 0,
        terminal,
        color: false,
        onIntent: (intent) => intents.push(intent),
        initialState: {
          models: SAMPLE_MODELS,
        },
      }),
    );
    screen.start();
    screen.addHistory("prior command");
    terminal.type("draft");

    // Active editor search is cancelled cleanly when an overlay opens, preserving draft.
    terminal.send("\x12");
    expect(renderPlain(screen)).toContain("History:");

    const pickerPromise = screen.openPicker({
      title: "Pick one",
      items: [
        { id: "a", label: "Alpha", value: "a" },
        { id: "b", label: "Beta", value: "b" },
      ],
    });
    expect(screen.hasOverlay()).toBe(true);
    terminal.send("\x12"); // Ctrl+R goes to picker, not editor history search
    terminal.send("\x1b"); // Esc cancels picker
    expect(await pickerPromise).toBeNull();
    expect(screen.hasOverlay()).toBe(false);
    expect(screen.getDraft()).toBe("draft");
    expect(renderPlain(screen)).not.toContain("History:");

    // Help overlay keeps focus and Ctrl+R does not hijack it.
    screen.openHelp();
    expect(screen.hasOverlay()).toBe(true);
    terminal.send("\x12");
    terminal.send("\x1b");
    expect(screen.hasOverlay()).toBe(false);

    // Approval panel keeps Ctrl+O tool toggle and blocks editor Ctrl+R search.
    const approvalPromise = screen.requestApproval({
      id: "apr-1",
      toolName: "shell",
      summary: "echo ok",
    });
    terminal.send("\x0f");
    expect(screen.getToolsExpanded()).toBe(true);
    terminal.send("\x12");
    terminal.send("y");
    const decision = await approvalPromise;
    expect(decision.decision).toBe("allow");
    expect(screen.getDraft()).toBe("draft");

    // Inline prompt stays isolated.
    const promptPromise = screen.promptInput({
      title: "Token",
      secret: true,
    });
    terminal.send("\x12");
    terminal.type("sec");
    terminal.send("\r");
    expect(await promptPromise).toBe("sec");
    expect(screen.getDraft()).toBe("draft");

    // Normal Ctrl+O still works back in editor.
    terminal.send("\x0f");
    expect(screen.getToolsExpanded()).toBe(false);
    expect(intents.filter((i) => i.type === "toggle-tools")).toHaveLength(2);
  });

  it("protects multi-chunk bracketed pastes and unbracketed multiline chunks from global shortcuts", () => {
    const terminal = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal,
        color: false,
        onIntent: (intent) => intents.push(intent),
        initialState: {
          models: SAMPLE_MODELS,
          activity: { status: "running", interruptible: true },
        },
      }),
    );
    screen.start();

    // Multi-chunk bracketed paste containing every global shortcut control byte/sequence.
    terminal.send("\x1b[200~hello");
    terminal.send("\x0f"); // Ctrl+O
    terminal.send("\x14"); // Ctrl+T
    terminal.send("\x0c"); // Ctrl+L
    terminal.send("\x10"); // Ctrl+P
    terminal.send("\x1b[Z"); // Shift+Tab
    terminal.send("\x07"); // Ctrl+G
    terminal.send("\x18"); // Ctrl+X
    terminal.send("\x1bOP"); // F1
    terminal.send("\x1b"); // Esc
    terminal.send("\x03"); // Ctrl+C
    terminal.send("world\x1b[201~");

    expect(intents).toEqual([]);
    expect(screen.hasOverlay()).toBe(false);
    // Control bytes & CSI sequences are stripped; SS3 prefix (\x1bO) from F1 leaves literal "P" in pasted text.
    expect(screen.getDraft()).toBe("helloPworld");

    // Split bracketed-paste end marker (\x1b[201 + ~) closes paste cleanly.
    terminal.send("\x1b[200~!\x1b[201");
    terminal.send("~");
    expect(screen.getDraft()).toBe("helloPworld!");

    // Normal Ctrl+O works immediately after bracketed paste ends.
    terminal.send("\x0f");
    expect(intents).toEqual([{ type: "toggle-tools", expanded: true }]);

    // Unbracketed multiline chunk pastes into draft without submitting.
    screen.setDraft("");
    terminal.send("line one\nline two");
    expect(screen.getDraft()).toBe("line one\nline two");
    expect(intents).toEqual([{ type: "toggle-tools", expanded: true }]);
  });

  it("protects rapid unbracketed paste bursts against global shortcuts and restores normal Ctrl+O once idle", () => {
    vi.useFakeTimers();
    const terminal = new FakeProcessTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal,
        color: false,
        onIntent: (intent) => intents.push(intent),
        initialState: {
          models: SAMPLE_MODELS,
          activity: { status: "running", interruptible: true },
        },
      }),
    );
    screen.start();

    // Rapid single-char ASCII burst arms paste-burst mode (streak >= 3 within 15ms).
    terminal.send("a");
    vi.advanceTimersByTime(2);
    terminal.send("b");
    vi.advanceTimersByTime(2);
    terminal.send("c");
    vi.advanceTimersByTime(2);

    // Embedded shortcut inside the active burst must not trigger toggle-tools.
    terminal.send("\x0f");
    expect(intents).toEqual([]);
    expect(screen.getToolsExpanded()).toBe(false);

    // After idle window (>40ms), normal Ctrl+O toggles tools.
    vi.advanceTimersByTime(60);
    terminal.send("\x0f");
    expect(intents).toEqual([{ type: "toggle-tools", expanded: true }]);
  });

  it("cancels pending paste-burst Enter timer on overlay, approval, prompt, draft replacement, stop, suspend, dispose, and exit", async () => {
    vi.useFakeTimers();

    const triggerPendingEnter = (terminal: FakeProcessTerminal): void => {
      terminal.send("a");
      vi.advanceTimersByTime(2);
      terminal.send("\r");
    };

    // Baseline check: without cancellation, the deferred Enter submits after 25ms.
    {
      const terminal = new FakeProcessTerminal();
      const intents: ScreenIntent[] = [];
      const screen = trackScreen(
        createTuiScreen({ terminal, color: false, onIntent: (i) => intents.push(i) }),
      );
      screen.start();
      triggerPendingEnter(terminal);
      expect(intents).toEqual([]);
      vi.advanceTimersByTime(50);
      expect(intents).toEqual([{ type: "submit", text: "a" }]);
    }

    // 1. Overlay (picker) cancels pending timer.
    {
      const terminal = new FakeProcessTerminal();
      const intents: ScreenIntent[] = [];
      const screen = trackScreen(
        createTuiScreen({ terminal, color: false, onIntent: (i) => intents.push(i) }),
      );
      screen.start();
      triggerPendingEnter(terminal);
      const picker = screen.openPicker({
        title: "Choice",
        items: [{ id: "1", label: "One", value: "1" }],
      });
      vi.advanceTimersByTime(100);
      expect(intents).toEqual([]);
      expect(screen.getDraft()).toBe("a");
      screen.closeOverlay();
      expect(await picker).toBeNull();
    }

    // 2. Help overlay cancels pending timer.
    {
      const terminal = new FakeProcessTerminal();
      const intents: ScreenIntent[] = [];
      const screen = trackScreen(
        createTuiScreen({ terminal, color: false, onIntent: (i) => intents.push(i) }),
      );
      screen.start();
      triggerPendingEnter(terminal);
      screen.openHelp();
      vi.advanceTimersByTime(100);
      expect(intents).toEqual([]);
      expect(screen.getDraft()).toBe("a");
    }

    // 3. Approval panel cancels pending timer.
    {
      const terminal = new FakeProcessTerminal();
      const intents: ScreenIntent[] = [];
      const screen = trackScreen(
        createTuiScreen({ terminal, color: false, onIntent: (i) => intents.push(i) }),
      );
      screen.start();
      triggerPendingEnter(terminal);
      screen.setApproval({ id: "apr-2", toolName: "shell", summary: "rm -rf" });
      vi.advanceTimersByTime(100);
      expect(intents).toEqual([]);
      expect(screen.getDraft()).toBe("a");
    }

    // 4. Inline prompt cancels pending timer.
    {
      const terminal = new FakeProcessTerminal();
      const intents: ScreenIntent[] = [];
      const screen = trackScreen(
        createTuiScreen({ terminal, color: false, onIntent: (i) => intents.push(i) }),
      );
      screen.start();
      triggerPendingEnter(terminal);
      const prompt = screen.promptInput({ title: "Input" });
      vi.advanceTimersByTime(100);
      expect(intents).toEqual([]);
      expect(screen.getDraft()).toBe("a");
      terminal.send("\x1b");
      expect(await prompt).toBeNull();
    }

    // 5. Draft replacement (setDraft & insertDraftText) cancels pending timer so wrong message is never submitted.
    {
      const terminal = new FakeProcessTerminal();
      const intents: ScreenIntent[] = [];
      const screen = trackScreen(
        createTuiScreen({ terminal, color: false, onIntent: (i) => intents.push(i) }),
      );
      screen.start();
      triggerPendingEnter(terminal);
      screen.setDraft("wrong message if submitted");
      vi.advanceTimersByTime(100);
      expect(intents).toEqual([]);
      expect(screen.getDraft()).toBe("wrong message if submitted");

      triggerPendingEnter(terminal);
      screen.insertDraftText(" extra");
      vi.advanceTimersByTime(100);
      expect(intents).toEqual([]);
      expect(screen.getDraft()).toBe("wrong message if submitteda extra");
    }

    // 6. stop() (even with immediate restart) and suspend()/resume() cancel pending timer.
    {
      const terminal = new FakeProcessTerminal();
      const intents: ScreenIntent[] = [];
      const screen = trackScreen(
        createTuiScreen({ terminal, color: false, onIntent: (i) => intents.push(i) }),
      );
      screen.start();
      triggerPendingEnter(terminal);
      screen.stop();
      screen.start();
      vi.advanceTimersByTime(100);
      expect(intents).toEqual([]);
      expect(screen.getDraft()).toBe("a");

      screen.setDraft("");
      triggerPendingEnter(terminal);
      screen.suspend();
      screen.resume();
      vi.advanceTimersByTime(100);
      expect(intents).toEqual([]);
      expect(screen.getDraft()).toBe("a");
    }

    // 7. dispose() cancels pending timer.
    {
      const terminal = new FakeProcessTerminal();
      const intents: ScreenIntent[] = [];
      const screen = trackScreen(
        createTuiScreen({ terminal, color: false, onIntent: (i) => intents.push(i) }),
      );
      screen.start();
      triggerPendingEnter(terminal);
      await screen.dispose();
      vi.advanceTimersByTime(100);
      expect(intents).toEqual([]);
    }

    // 8. Process lifecycle exit/signal teardown cancels pending timer.
    {
      const terminal = new FakeProcessTerminal();
      const intents: ScreenIntent[] = [];
      const keepAliveListener = (): void => {};
      process.on("SIGTERM", keepAliveListener);
      try {
        const screen = trackScreen(
          createTuiScreen({
            terminal,
            color: false,
            processHooks: true,
            onIntent: (i) => intents.push(i),
          }),
        );
        screen.start();
        triggerPendingEnter(terminal);
        process.emit("SIGTERM", "SIGTERM");
        vi.advanceTimersByTime(100);
        expect(intents).toEqual([]);
        expect(screen.isRunning()).toBe(false);
      } finally {
        process.off("SIGTERM", keepAliveListener);
      }
    }
  });

  it("delivers locale to PenguinEditor on creation and runtime setLocale changes", () => {
    const terminal = new FakeTerminal();
    const screen = trackScreen(
      createTuiScreen({
        terminal,
        color: false,
        locale: "zh",
      }),
    );
    screen.start();

    terminal.send("\x12");
    expect(renderPlain(screen)).toContain("搜索历史：");
    expect(renderPlain(screen)).toContain("暂无输入历史。");

    screen.setLocale("en");
    expect(renderPlain(screen)).toContain("History:");
    expect(renderPlain(screen)).toContain("No prompt history yet.");

    screen.setLocale("zh");
    expect(renderPlain(screen)).toContain("搜索历史：");
  });
});
