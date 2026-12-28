/**
 * Pi keyboard UX integration in the TUI screen: autocomplete row cap, picker Ctrl+S save-default,
 * and Ctrl+X copy-last gating.
 *
 * Scenarios:
 * - Given more than 5 slash commands, when `/` opens autocomplete in the editor, at most 5 items
 *   are rendered at once (matching Pi's `autocompleteMaxVisible: 5`).
 * - Given a picker with `saveHint`, when a selectable entry is highlighted, the footer shows a
 *   clear `Ctrl+S` tip (without duplicating a caller-supplied `Ctrl+S` prefix, across wide and
 *   narrow widths); pressing Ctrl+S (legacy or Kitty CSI-u) resolves a shallow copy with
 *   `saveDefault: true` without mutating the original item, whereas Enter resolves without it.
 * - Given a picker without `saveHint` (or with whitespace-only `saveHint`), the footer never shows
 *   `Ctrl+S` and pressing Ctrl+S leaves the picker open without selecting.
 * - Given a picker with `saveHint` when the highlighted entry is disabled (all disabled or
 *   filtered to a disabled item) or when zero items match, the footer hides the `Ctrl+S` tip and
 *   pressing Ctrl+S does not confirm; clearing the filter restores both.
 * - Given `openModelPicker` with `saveHint`, Ctrl+S on an available model returns a shallow copy
 *   of `ModelChoice` with `saveDefault: true`, Enter returns the choice without `saveDefault`, and
 *   an unavailable model hides the `Ctrl+S` tip and refuses Ctrl+S.
 * - Given an empty draft with no active overlay, prompt input, approval, or autocomplete, pressing
 *   Ctrl+X (legacy or Kitty CSI-u) emits `{ type: "copy-last" }` and disarms idle exit confirm,
 *   while key-release events do not emit.
 * - Given a non-empty draft, an open overlay (picker or help), an active `promptInput`, an active
 *   approval, or an open autocomplete menu, pressing Ctrl+X never emits `copy-last` and leaves the
 *   draft, autocomplete, and other shortcuts intact.
 */
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import {
  createTuiScreen,
  type ModelChoice,
  type PenguinTuiScreen,
  type PickerItem,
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

  lastOutputPlain(): string {
    return stripTerminalSequences(this.writes.join(""));
  }

  clearWrites(): void {
    this.writes = [];
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
}

function captureOverlayPlain(term: FakeTerminal, screen: PenguinTuiScreen): string {
  term.clearWrites();
  screen.renderNow(true);
  return term.lastOutputPlain();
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

describe("Pi keyboard UX shortcuts and picker save-default", () => {
  it("caps editor slash autocomplete to 5 visible suggestions", async () => {
    const term = new FakeTerminal(100, 30);
    const commands = Array.from({ length: 8 }, (_, index) => ({
      name: `cmd${index + 1}`,
      description: `Command ${index + 1}`,
    }));
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: { commands },
      }),
    );
    screen.start();

    term.type("/");
    await flushMicrotasks();

    const rendered = screen.getRenderedLines(100).join("\n");
    const visibleMatches = commands.filter((cmd) => rendered.includes(`/${cmd.name}`));
    expect(visibleMatches.map((cmd) => cmd.name)).toEqual(["cmd1", "cmd2", "cmd3", "cmd4", "cmd5"]);
    expect(rendered).not.toContain("/cmd6");
  });

  it("shows Ctrl+S tip and returns a shallow copy with saveDefault on Ctrl+S when saveHint is set", async () => {
    const term = new FakeTerminal(100, 30);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: false }));
    screen.start();

    const firstItem: PickerItem<string> = { id: "a", label: "Alpha", value: "alpha" };
    const secondItem: PickerItem<string> = { id: "b", label: "Beta", value: "beta" };

    // 1. Legacy Ctrl+S (\x13) on second item returns shallow copy with saveDefault: true.
    const ctrlSPromise = screen.openPicker({
      title: "Pick model",
      saveHint: "save default",
      items: [firstItem, secondItem],
    });
    const wideFrame = captureOverlayPlain(term, screen);
    expect(wideFrame).toContain("Ctrl+S save default");

    // Narrow terminal still displays the Ctrl+S tip clearly.
    term.resize(50, 24);
    const narrowFrame = captureOverlayPlain(term, screen);
    expect(narrowFrame).toContain("Ctrl+S save default");

    // Medium terminal (80 cols) also preserves the Ctrl+S tip.
    term.resize(80, 24);
    const mediumFrame = captureOverlayPlain(term, screen);
    expect(mediumFrame).toContain("Ctrl+S save default");

    term.send("\x1b[B"); // Down -> Beta
    term.send("\x13"); // Legacy Ctrl+S
    const saved = await ctrlSPromise;
    expect(saved).toEqual({ ...secondItem, saveDefault: true });
    expect(saved).not.toBe(secondItem);
    expect(secondItem.saveDefault).toBeUndefined();

    // 2. Kitty CSI-u Ctrl+S (\x1b[115;5u) and caller-prefixed Ctrl+S hint (no duplication).
    const kittyPromise = screen.openPicker({
      title: "选择模型",
      saveHint: "Ctrl+S 设为默认",
      items: [firstItem],
    });
    screen.setLocale("zh");
    const zhFrame = captureOverlayPlain(term, screen);
    expect(zhFrame).toContain("Ctrl+S 设为默认");
    expect(zhFrame).not.toContain("Ctrl+S Ctrl+S");

    term.send("\x1b[115;5u"); // Kitty Ctrl+S
    const kittySaved = await kittyPromise;
    expect(kittySaved).toEqual({ ...firstItem, saveDefault: true });
    expect(kittySaved).not.toBe(firstItem);

    // 3. Plain Enter still returns the item without saveDefault.
    const enterPromise = screen.openPicker({
      title: "Pick model",
      saveHint: "save default",
      items: [firstItem],
    });
    term.send("\r");
    const plain = await enterPromise;
    expect(plain).toEqual(firstItem);
    expect(plain?.saveDefault).toBeUndefined();
  });

  it("omits Ctrl+S tip and ignores Ctrl+S when saveHint is absent or blank", async () => {
    const term = new FakeTerminal(100, 30);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: false }));
    screen.start();

    const noHintPromise = screen.openPicker({
      title: "Select session",
      items: [{ id: "s1", label: "Session one", value: "s1" }],
    });
    expect(captureOverlayPlain(term, screen)).not.toContain("Ctrl+S");

    term.send("\x13");
    term.send("\x1b[115;5u");
    expect(screen.hasOverlay()).toBe(true);

    term.send("\x1b");
    expect(await noHintPromise).toBeNull();

    const blankHintPromise = screen.openPicker({
      title: "Select session",
      saveHint: "   \x1b[31m  ",
      items: [{ id: "s1", label: "Session one", value: "s1" }],
    });
    expect(captureOverlayPlain(term, screen)).not.toContain("Ctrl+S");
    term.send("\x13");
    expect(screen.hasOverlay()).toBe(true);
    term.send("\x1b");
    expect(await blankHintPromise).toBeNull();
  });

  it("hides Ctrl+S tip and refuses Ctrl+S when highlighted entry is disabled or list has no match", async () => {
    const term = new FakeTerminal(100, 30);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: false }));
    screen.start();

    // 1. All items disabled -> never shows Ctrl+S tip and Ctrl+S does nothing.
    const allDisabledPromise = screen.openPicker({
      title: "Disabled list",
      saveHint: "save default",
      items: [{ id: "d1", label: "Offline model", value: "d1", disabled: true }],
    });
    expect(captureOverlayPlain(term, screen)).not.toContain("Ctrl+S");
    term.send("\x13");
    expect(screen.hasOverlay()).toBe(true);
    term.send("\x1b");
    expect(await allDisabledPromise).toBeNull();

    // 2. Mixed list: filtering to disabled item or empty result hides Ctrl+S tip and blocks Ctrl+S.
    const readyItem: PickerItem<string> = { id: "r1", label: "Ready model", value: "r1" };
    const blockedItem: PickerItem<string> = {
      id: "b1",
      label: "Blocked model",
      value: "b1",
      disabled: true,
    };
    const mixedPromise = screen.openPicker({
      title: "Mixed list",
      saveHint: "save default",
      items: [readyItem, blockedItem],
    });
    expect(captureOverlayPlain(term, screen)).toContain("Ctrl+S save default");

    term.type("Blocked");
    expect(captureOverlayPlain(term, screen)).not.toContain("Ctrl+S");
    term.send("\x13");
    expect(screen.hasOverlay()).toBe(true);

    // Filter with zero matches -> still hides Ctrl+S tip and blocks Ctrl+S.
    term.send("\x15"); // Ctrl+U clears search input
    term.type("zzzz-no-match");
    expect(captureOverlayPlain(term, screen)).not.toContain("Ctrl+S");
    term.send("\x13");
    expect(screen.hasOverlay()).toBe(true);

    // Clearing filter restores actionable item, Ctrl+S tip, and Ctrl+S confirmation.
    term.send("\x15");
    expect(captureOverlayPlain(term, screen)).toContain("Ctrl+S save default");
    term.send("\x13");
    const picked = await mixedPromise;
    expect(picked).toEqual({ ...readyItem, saveDefault: true });
    expect(readyItem.saveDefault).toBeUndefined();
  });

  it("passes saveHint and saveDefault through openModelPicker without mutating ModelChoice", async () => {
    const term = new FakeTerminal(100, 30);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: false }));
    screen.start();

    const readyChoice: ModelChoice = {
      provider: "anthropic",
      modelId: "claude-sonnet-4",
      available: true,
    };
    const unavailableChoice: ModelChoice = {
      provider: "openai",
      modelId: "gpt-5-missing-key",
      available: false,
      reason: "API key missing",
    };

    // Ctrl+S on unavailable model is ignored and tip is hidden; Ctrl+S on available sets saveDefault.
    const savePromise = screen.openModelPicker({
      items: [readyChoice, unavailableChoice],
      saveHint: "save default",
    });
    expect(captureOverlayPlain(term, screen)).toContain("Ctrl+S save default");

    term.type("missing-key");
    expect(captureOverlayPlain(term, screen)).not.toContain("Ctrl+S");
    term.send("\x13");
    expect(screen.hasOverlay()).toBe(true);

    term.send("\x15");
    expect(captureOverlayPlain(term, screen)).toContain("Ctrl+S save default");
    term.send("\x13");

    const saved = await savePromise;
    expect(saved).toEqual({ ...readyChoice, saveDefault: true });
    expect(saved).not.toBe(readyChoice);
    expect(readyChoice.saveDefault).toBeUndefined();

    // Plain Enter returns the ModelChoice without saveDefault.
    const enterPromise = screen.openModelPicker({
      items: [readyChoice],
      saveHint: "save default",
    });
    term.send("\r");
    const plain = await enterPromise;
    expect(plain).toEqual(readyChoice);
    expect(plain?.saveDefault).toBeUndefined();
  });

  it("emits copy-last on Ctrl+X only when draft is empty and no modal, input, approval, or autocomplete is active", async () => {
    const term = new FakeTerminal(100, 30);
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        approvalGuardMs: 0,
        terminal: term,
        color: false,
        remote: true,
        workspacePathProvider: () => [{ path: "src/index.ts" }, { path: "src/app.ts" }],
        initialState: {
          commands: [{ name: "compact", description: "Compact context" }],
        },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    // 1. Empty draft, no overlays/inputs/approvals/autocomplete -> Ctrl+X (legacy + Kitty) emits copy-last.
    term.send("\x03"); // Arm idle exit confirm first to verify Ctrl+X disarms it cleanly.
    expect(screen.getRenderedLines().join("\n")).toContain("Press Ctrl+C again to leave");

    term.send("\x18"); // Legacy Ctrl+X
    expect(intents).toEqual([{ type: "copy-last" }]);
    expect(screen.getRenderedLines().join("\n")).not.toContain("Press Ctrl+C again to leave");

    term.send("\x1b[120;5u"); // Kitty CSI-u Ctrl+X
    expect(intents).toEqual([{ type: "copy-last" }, { type: "copy-last" }]);

    // Kitty key release must not emit.
    term.send("\x1b[120;5:3u");
    expect(intents).toHaveLength(2);

    intents.length = 0;

    // 2. Non-empty draft -> Ctrl+X does not emit copy-last and preserves draft.
    term.type("draft text");
    term.send("\x18");
    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("draft text");
    screen.setDraft("");

    // 3. Whitespace-only draft is still non-empty -> Ctrl+X does not emit copy-last.
    screen.setDraft(" ");
    term.send("\x18");
    expect(intents).toEqual([]);
    screen.setDraft("");

    // 4. Active picker overlay -> Ctrl+X does not emit copy-last.
    const pickerPromise = screen.openPicker({
      title: "Pick",
      items: [{ id: "1", label: "One", value: "1" }],
    });
    term.send("\x18");
    expect(intents).toEqual([]);
    term.send("\x1b");
    expect(await pickerPromise).toBeNull();

    // 5. Active Help overlay -> Ctrl+X does not emit copy-last.
    screen.openHelp();
    term.send("\x18");
    expect(intents).toEqual([]);
    term.send("\x1b");
    expect(screen.hasOverlay()).toBe(false);

    // 6. Active promptInput -> Ctrl+X does not emit copy-last.
    const promptPromise = screen.promptInput({ title: "API key", secret: true });
    term.send("\x18");
    expect(intents).toEqual([]);
    term.send("\x1b");
    expect(await promptPromise).toBeNull();

    // 7. Active approval -> Ctrl+X does not emit copy-last.
    const approvalPromise = screen.requestApproval({ id: "ap-1", toolName: "exec_command" });
    term.send("\x18");
    expect(intents).toEqual([]);
    term.send("n");
    await approvalPromise;
    intents.length = 0;

    // 8. Autocomplete open -> Ctrl+X does not emit copy-last and keeps autocomplete open.
    term.type("/");
    await flushMicrotasks();
    expect(screen.getRenderedLines(100).join("\n")).toContain("/compact");
    term.send("\x18");
    expect(intents).toEqual([]);
    expect(screen.getRenderedLines(100).join("\n")).toContain("/compact");

    // Closing autocomplete and clearing draft restores Ctrl+X copy-last and other shortcuts still work.
    term.send("\x1b");
    screen.setDraft("");
    term.send("\x18");
    expect(intents).toEqual([{ type: "copy-last" }]);

    // Other shortcuts (e.g. Ctrl+O) remain intact.
    term.send("\x0f");
    expect(screen.getToolsExpanded()).toBe(true);
    expect(intents).toEqual([{ type: "copy-last" }, { type: "toggle-tools", expanded: true }]);
  });
});
