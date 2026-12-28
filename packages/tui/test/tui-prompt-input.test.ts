/**
 * Penguin TUI secret-safe inline prompt input, Pi model/thinking cycling shortcuts,
 * disabled-choice picker navigation, and Pi-style overlay visual polish.
 *
 * Scenarios:
 * - Given a `secret: true` inline prompt, when text is prefilled, typed, edited, horizontally
 *   scrolled, or pasted (including split bracketed pastes), zero raw secret characters ever reach
 *   rendered lines or terminal writes, and Enter resolves the exact secret value.
 * - Given an active draft with cursor in the middle and an open secret prompt, global shortcuts
 *   (`Ctrl+O`, `Ctrl+T`, `Ctrl+L`, `Ctrl+G`, `Ctrl+P`, `Shift+Ctrl+P`, `Shift+Tab`, `F1`, `Ctrl+D`,
 *   `Alt+Up`, `Alt+Enter`, `Shift+Ctrl+D`) never trigger intents, toggles, overlays, or stray text,
 *   and after close the secret never appears in transcript, editor draft, or prompt history while
 *   the prior draft and cursor position survive intact.
 * - Given an active secret prompt, a background `requestApproval()` defers until the user
 *   explicitly submits or cancels (typing `yFAKETAIL` never decides, displays the approval or
 *   secret, or leaks into the draft, and the approval renders and resolves normally afterward);
 *   `Esc`/`Ctrl+C`, a superseding prompt, an overlay, `stop()`, `suspend()`, and `dispose()` each
 *   clear the prompt and resolve `null` without emitting user intents; calling `promptInput()`
 *   while approval is active, suspended, or disposed resolves `null` immediately.
 * - Given open native `TuiAltScreen` transcript search (`Ctrl+Shift+F`), when a background
 *   `requestApproval()` arrives, `Enter` navigates search without allowing or closing it, and
 *   escaping search reveals and focuses the approval for normal interaction.
 * - Given a non-secret prompt, `initialValue`, `allowEmpty`, grapheme-safe CJK/emoji editing
 *   (`Left`/`Right`/`Home`/`End`/`Backspace`/`Delete`/`Ctrl+U`/`Ctrl+K`/`Ctrl+W`/Kitty printable),
 *   narrow CJK horizontal scrolling, `setLocale("zh")`, and `NO_COLOR` behave cleanly within width.
 * - Given terminal escape, OSC, CSI, SS3, C1, control-byte, newline, and bidi injection payloads
 *   in prompt metadata, `initialValue`, bracketed pastes, or raw input, none reach rendered output
 *   or the submitted value.
 * - Given normal editor mode with an unsent draft, `Ctrl+P` emits `cycle-model` (`direction: 1`),
 *   `Shift+Ctrl+P` emits `cycle-model` (`direction: -1`), and `Shift+Tab` emits `cycle-thinking`
 *   across legacy, Kitty, and modifyOtherKeys encodings while preserving draft and cursor.
 * - Given an active approval, inline prompt, `/` completion dropdown, picker overlay, or help
 *   overlay, `Ctrl+P`, `Shift+Ctrl+P`, and `Shift+Tab` never emit cycle intents and keep the draft.
 * - Given a picker where disabled choices precede or surround actionable entries, opening and
 *   filtering focus the first actionable entry and `Up`/`Down`/`PageUp`/`PageDown` navigate
 *   actionable entries cleanly; when every entry is disabled, navigation inspects items without
 *   looping and `Enter` refuses to select.
 * - Given `color: true`, Picker, Help, and PromptInput render consistent thin cyan dividers, bold
 *   titles, grouped/aligned descriptions, sanitized search paste, Help `PageUp`/`PageDown`/`Home`/
 *   `End` navigation, and compact complete hints without middle dots, and degrade cleanly under
 *   `NO_COLOR` and narrow CJK viewports.
 */
import {
  CURSOR_MARKER,
  stripTerminalSequences,
  visibleWidth,
  type Terminal,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { createTuiScreen, type PenguinTuiScreen, type ScreenIntent } from "../src/screen/index.js";
import { fullscreenRows } from "./tui-frame.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 90, rows = 26) {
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
  }

  allWrittenPlain(): string {
    return stripTerminalSequences(this.writes.join(""));
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
  }
}

const activeScreens: PenguinTuiScreen[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

function captureOverlayFrame(
  term: FakeTerminal,
  screen: PenguinTuiScreen,
  color = false,
): string[] {
  term.clearWrites();
  screen.renderNow(true);
  const rows = fullscreenRows(term.writes.join(""));
  return color ? rows : rows.map((line) => stripTerminalSequences(line));
}

afterEach(async () => {
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
});

describe("TUI secret-safe inline prompt input", () => {
  it("masks secret input on initialValue, typing, editing, scrolling, and split bracketed paste without ever rendering raw characters", async () => {
    const term = new FakeTerminal(42, 20);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: true }));
    screen.start();
    term.clearWrites();

    const initialSecret = "sk-init-XYZ";
    const pastedPart1 = "PART1_SECRET_";
    const pastedPart2 = "PART2_99999_LONG_TAIL";
    const typedMiddle = "MID";

    const promptPromise = screen.promptInput({
      title: "Configure OpenAI API key",
      subtitle: "Stored locally in Project config",
      placeholder: "sk-...",
      initialValue: initialSecret,
      secret: true,
    });

    const assertNoSecretLeaked = (): void => {
      screen.renderNow(true);
      const rendered = stripTerminalSequences(screen.getRenderedLines(42).join("\n"));
      const written = term.allWrittenPlain();
      for (const surface of [rendered, written]) {
        for (const leak of [
          "sk-init",
          "XYZ",
          "PART1",
          "SECRET",
          "PART2",
          "99999",
          "LONG_TAIL",
          "MID",
        ]) {
          expect(surface).not.toContain(leak);
        }
      }
      expect(rendered).toContain("•");
      for (const line of screen.getRenderedLines(42)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(42);
      }
    };

    assertNoSecretLeaked();

    // Split bracketed paste (even split mid-terminator `\x1b[20` + `1~`) never renders raw bytes.
    term.send(`\x1b[200~${pastedPart1}`);
    assertNoSecretLeaked();
    term.send(`${pastedPart2}\x1b[20`);
    assertNoSecretLeaked();
    term.send(`1~`);
    assertNoSecretLeaked();

    // Pasting CJK characters into a secret prompt keeps every raw CJK character masked too.
    term.send("\x1b[200~密钥\x1b[201~");
    screen.renderNow(true);
    expect(stripTerminalSequences(screen.getRenderedLines(42).join("\n"))).not.toContain("密钥");
    expect(term.allWrittenPlain()).not.toContain("密钥");
    term.send("\x7f"); // Backspace removes '钥'
    term.send("\x7f"); // Backspace removes '密'
    assertNoSecretLeaked();

    // Cursor navigation and mid-string edits inside a masked secret keep raw characters hidden.
    term.send("\x1b[D"); // Left
    term.send("\x1b[D"); // Left
    assertNoSecretLeaked();
    term.type(typedMiddle);
    assertNoSecretLeaked();
    term.send("\x7f"); // Backspace removes 'D'
    assertNoSecretLeaked();
    term.send("\x1b[H"); // Home
    assertNoSecretLeaked();
    term.send("\x1b[F"); // End
    assertNoSecretLeaked();

    term.send("\r");
    const result = await promptPromise;
    const expected = `${initialSecret}${pastedPart1}${pastedPart2.slice(0, -2)}MI${pastedPart2.slice(-2)}`;
    expect(result).toBe(expected);

    // Even after submission, no raw secret appeared in any terminal write or rendered transcript.
    const postRendered = stripTerminalSequences(screen.getRenderedLines(42).join("\n"));
    expect(postRendered).not.toContain(initialSecret);
    expect(postRendered).not.toContain("PART1");
    expect(term.allWrittenPlain()).not.toContain("PART1");
    expect(term.allWrittenPlain()).not.toContain(initialSecret);
  });

  it("isolates prompt input from editor, shortcuts, history, debug, and transcript while preserving prior draft and cursor", async () => {
    const term = new FakeTerminal(90, 26);
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          items: [{ id: "u1", kind: "user", text: "Existing transcript message" }],
          models: [{ provider: "openai", modelId: "gpt-5" }],
        },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    // Put an entry in history first, then compose a draft with cursor in the middle.
    term.type("earlier submitted prompt");
    term.send("\r");
    intents.length = 0;

    term.type("hello world");
    for (let i = 0; i < 6; i += 1) term.send("\x1b[D"); // cursor right after "hello"

    const secretPromise = screen.promptInput({
      title: "Enter API key",
      secret: true,
    });

    term.type("sk-top-secret");

    // Global shortcuts, debug key, and arrows must not trigger intents, toggles, overlays, or stray chars.
    term.send("\x0f"); // Ctrl+O
    term.send("\x14"); // Ctrl+T
    term.send("\x0c"); // Ctrl+L
    term.send("\x07"); // Ctrl+G
    term.send("\x10"); // Ctrl+P
    term.send("\x1b[112;6u"); // Shift+Ctrl+P
    term.send("\x1b[Z"); // Shift+Tab
    term.send("\x1bOP"); // F1 (SS3)
    term.send("\x1b[100;6u"); // Shift+Ctrl+D (pi-tui debug key)
    term.send("\x1b[A"); // Up arrow
    term.send("\x1b[B"); // Down arrow
    term.send("\x1b[1;3A"); // Alt+Up
    term.send("\x1b\r"); // Alt+Enter
    term.send("\x04"); // Ctrl+D (at end of value: must not leave session)

    expect(intents).toEqual([]);
    expect(screen.getToolsExpanded()).toBe(false);
    expect(screen.getThinkingVisible()).toBe(true);
    expect(screen.hasOverlay()).toBe(false);

    term.send("\r");
    expect(await secretPromise).toBe("sk-top-secret");
    expect(intents).toEqual([]);

    // Transcript never contains the secret.
    const renderedAfter = stripTerminalSequences(screen.getRenderedLines(90).join("\n"));
    expect(renderedAfter).toContain("Existing transcript message");
    expect(renderedAfter).not.toContain("sk-top-secret");

    // Prior draft and cursor position were preserved untouched, and typing resumes in place.
    term.type("!");
    expect(screen.getDraft()).toBe("hello! world");

    // Prompt history recall (`Alt+Up`) returns the earlier prompt, never the secret.
    term.send("\x1b[1;3A");
    expect(screen.getDraft()).toBe("earlier submitted prompt");
    expect(screen.getDraft()).not.toContain("sk-top-secret");
  });

  it("defers background approval during secret input and clears prompt buffers on cancel, supersede, overlay, stop, suspend, and dispose", async () => {
    const term = new FakeTerminal(90, 26);
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        approvalGuardMs: 0,
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();
    screen.setDraft("keep draft");

    // 1. Esc cancels cleanly
    const escPrompt = screen.promptInput({ title: "API key", secret: true });
    term.type("sk-cancelled-esc");
    term.send("\x1b");
    expect(await escPrompt).toBeNull();
    expect(screen.getDraft()).toBe("keep draft");

    // 2. Ctrl+C cancels cleanly without clearing draft or arming exit confirm
    const ctrlCPrompt = screen.promptInput({ title: "API key", secret: true });
    term.type("sk-cancelled-ctrlc");
    term.send("\x03");
    expect(await ctrlCPrompt).toBeNull();
    expect(screen.getDraft()).toBe("keep draft");
    expect(intents).toEqual([]);

    // 3. Arriving background approval defers while entering a secret until user submits/cancels
    term.clearWrites();
    const deferredPrompt = screen.promptInput({ title: "API key", secret: true });
    term.type("sk-deferred-");
    let approvalSettled = false;
    const approvalPromise = screen.requestApproval({
      id: "ap-1",
      toolName: "exec_command",
      summary: "$ echo ok",
    });
    void approvalPromise.then(() => {
      approvalSettled = true;
    });
    for (const ch of "yFAKETAIL") {
      term.send(ch);
    }
    await flushMicrotasks();
    expect(approvalSettled).toBe(false);
    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("keep draft");
    const writtenDuringPrompt = term.allWrittenPlain();
    expect(writtenDuringPrompt).not.toContain("yFAKETAIL");
    expect(writtenDuringPrompt).not.toContain("FAKETAIL");
    expect(writtenDuringPrompt).not.toContain("sk-deferred-");
    expect(writtenDuringPrompt).not.toContain("Run this command?");
    expect(writtenDuringPrompt).not.toContain("$ echo ok");
    const promptFrame = captureOverlayFrame(term, screen).join("\n");
    expect(promptFrame).toContain("API key");
    expect(promptFrame).not.toContain("Run this command?");
    expect(promptFrame).not.toContain("$ echo ok");
    expect(promptFrame).not.toContain("yFAKETAIL");
    expect(promptFrame).not.toContain("FAKETAIL");
    expect(promptFrame).not.toContain("sk-deferred-");

    term.send("\r");
    expect(await deferredPrompt).toBe("sk-deferred-yFAKETAIL");
    expect(approvalSettled).toBe(false);
    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("keep draft");
    expect(screen.hasActiveApproval()).toBe(true);
    const approvalFrame = captureOverlayFrame(term, screen).join("\n");
    expect(approvalFrame).toContain("Run this command?");
    expect(approvalFrame).toContain("$ echo ok");
    expect(approvalFrame).not.toContain("FAKETAIL");
    expect(approvalFrame).not.toContain("sk-deferred-");
    // Calling promptInput while approval is active refuses immediately without disturbing approval
    expect(await screen.promptInput({ title: "Blocked" })).toBeNull();
    term.send("y");
    expect(await approvalPromise).toEqual({ id: "ap-1", decision: "allow", optionId: "allow" });
    expect(screen.hasActiveApproval()).toBe(false);
    expect(screen.getDraft()).toBe("keep draft");
    intents.length = 0;

    // 4. Superseding prompt cancels the first cleanly
    const first = screen.promptInput({ title: "First", secret: true });
    term.type("sk-first");
    const second = screen.promptInput({ title: "Second", secret: true });
    expect(await first).toBeNull();
    term.type("sk-second");
    term.send("\r");
    expect(await second).toBe("sk-second");

    // 5. Programmatic openPicker / openHelp clears an active prompt
    const clearedByPicker = screen.promptInput({ title: "Prompt before picker", secret: true });
    term.type("sk-picker");
    const pickerPromise = screen.openPicker({
      title: "Pick",
      items: [{ id: "1", label: "One", value: "1" }],
    });
    expect(await clearedByPicker).toBeNull();
    term.send("\x1b");
    expect(await pickerPromise).toBeNull();

    const clearedByHelp = screen.promptInput({ title: "Prompt before help", secret: true });
    screen.openHelp();
    expect(await clearedByHelp).toBeNull();
    screen.closeOverlay();

    // 6. suspend() clears active prompt and blocks new prompts until resume()
    const suspendedPrompt = screen.promptInput({ title: "Before suspend", secret: true });
    term.type("sk-suspend");
    screen.suspend();
    expect(await suspendedPrompt).toBeNull();
    expect(await screen.promptInput({ title: "While suspended" })).toBeNull();
    screen.resume();

    // 7. stop() clears active prompt and restores normal layout before restart
    const stoppedPrompt = screen.promptInput({ title: "Before stop", secret: true });
    term.type("sk-stop");
    screen.stop();
    expect(await stoppedPrompt).toBeNull();
    screen.start();

    // 8. dispose() clears active prompt without emitting intents, and subsequent calls resolve null
    const disposedPrompt = screen.promptInput({ title: "Before dispose", secret: true });
    term.type("sk-dispose");
    await screen.dispose();
    expect(await disposedPrompt).toBeNull();
    expect(await screen.promptInput({ title: "After dispose" })).toBeNull();
    expect(intents).toEqual([]);
  });

  it("supports non-secret editing, CJK graphemes, allowEmpty, Kitty keys, narrow horizontal scroll, zh locale, and NO_COLOR", async () => {
    const term = new FakeTerminal(32, 18);
    const screen = trackScreen(createTuiScreen({ terminal: term, locale: "en", color: false }));
    screen.start();
    term.clearWrites();

    // Default allowEmpty: false ignores empty and whitespace-only Enter
    const p1 = screen.promptInput({
      title: "Base URL",
      placeholder: "https://api.example.com",
    });
    const placeholderLines = screen.getRenderedLines(32);
    const placeholderPlain = stripTerminalSequences(placeholderLines.join("\n"));
    expect(placeholderPlain).toContain("https://api.example.com");
    expect(placeholderLines.join("\n")).toContain(CURSOR_MARKER);
    expect(placeholderPlain).toContain("Enter submit  Esc cancel");

    // NO_COLOR emits zero ANSI SGR color sequences and terminal writes strip cursor markers
    expect(placeholderLines.join("\n")).not.toMatch(/\x1b\[[0-9;]*m/);
    term.clearWrites();
    screen.renderNow(true);
    const rawWritten = term.writes.join("");
    expect(rawWritten).not.toContain(CURSOR_MARKER);
    expect(rawWritten).not.toMatch(/\x1b\[(?:[1-9][0-9;]*|0;[0-9;]+)m/);
    for (const line of placeholderLines) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(32);
    }

    term.send("\r"); // empty ignored
    term.type("   ");
    term.send("\r"); // whitespace-only ignored
    term.send("\x15"); // Ctrl+U clears to start

    // Switch locale dynamically to Chinese while prompt is open
    screen.setLocale("zh");
    expect(stripTerminalSequences(screen.getRenderedLines(32).join("\n"))).toContain(
      "Enter 确认  Esc 取消",
    );

    // Edit CJK + ASCII + emoji + Kitty printable key, exercising Left/Right/Backspace/Delete/Ctrl+K/Ctrl+W
    term.type("测试中文🚀");
    term.send("\x1b[97u"); // Kitty CSI-u 'a'
    term.send("\x1b[D"); // Left over 'a'
    term.send("\x7f"); // Backspace deletes '🚀' as a single grapheme
    term.send("\x1b[3~"); // Delete removes 'a'
    term.send("\x1b[D"); // Left over '文'
    term.type("密钥");
    term.send("\x1b[F"); // End
    term.type(" extra tail");
    term.send("\x17"); // Ctrl+W deletes "tail"
    term.send("\x1b[D"); // Left into trailing space
    term.send("\x0b"); // Ctrl+K deletes to end
    term.send("\x1b[A"); // Up ignored

    // Narrow CJK horizontal scrolling (including cursor mid-string and ultra-narrow widths) stays within columns
    term.send("\x1b[D");
    term.send("\x1b[D");
    for (const width of [24, 12, 8, 5, 3, 2, 1]) {
      for (const line of screen.getRenderedLines(width)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
    term.send("\x1b[F"); // End

    term.send("\r");
    expect(await p1).toBe("测试中密钥文 extra");

    // allowEmpty: true accepts empty Enter immediately
    const p2 = screen.promptInput({ title: "Optional note", allowEmpty: true });
    term.send("\r");
    expect(await p2).toBe("");

    // initialValue can be edited in place and combined with prefixed/trailing bracketed paste
    const p3 = screen.promptInput({ title: "Endpoint", initialValue: "https://host/v1" });
    term.send("\x7f");
    term.send("2\x1b[200~/chat\x1b[201~!");
    term.send("\r");
    expect(await p3).toBe("https://host/v2/chat!");
  });

  it("sanitizes terminal escape, OSC, CSI, SS3, C1, control-byte, newline, and bidi injections across prompt metadata and input", async () => {
    const term = new FakeTerminal(80, 24);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: false }));
    screen.start();

    const promptPromise = screen.promptInput({
      title: "Key \x1b]0;PWNED\x07Prompt\x1bc",
      subtitle: "Sub \x1b]52;c;cHdu\x07\x9b31mtext\u202e",
      placeholder: "\x1b[2Jplaceholder\r\nline2",
      initialValue: "pre\x1b]0;init\x07\x1b[31m-\r\n",
    });

    const rendered = screen.getRenderedLines(80).join("\n");
    for (const dangerous of [
      "\x1b]0;",
      "\x1b]52;",
      "\x1b[2J",
      "\x1b[31m",
      "\x1bc",
      "\x9b",
      "\u202e",
    ]) {
      expect(rendered).not.toContain(dangerous);
    }
    expect(rendered).toContain("Key Prompt");
    expect(rendered).toContain("Sub text");

    // Paste with embedded OSC, CSI, SS3, C1, CR/LF, tab, NUL/BEL/BS, and bidi override
    term.send(
      "\x1b[200~sk-\x1b]0;spoof\x07\x1b[31m\x1bOP\x9b32m\x9d0;c1\x07abc\r\n\t\x08\x07\u202edef\x1b[201~",
    );
    // Raw unbracketed control/bidi injection
    term.send("\x1b[2J");
    term.send("\x9b31m");
    term.send("ghi\u202e\r\n");

    term.send("\r");
    expect(await promptPromise).toBe("pre-sk-abcdefghi");
  });

  it("keeps native TuiAltScreen search active on background approval until escaped, then allows interacting with the approval", async () => {
    const term = new FakeTerminal(90, 26);
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        approvalGuardMs: 0,
        terminal: term,
        color: false,
        initialState: {
          items: [
            { id: "u1", kind: "user", text: "needle alpha" },
            { id: "a1", kind: "assistant", text: "needle beta" },
          ],
        },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();
    screen.renderNow(true);

    // Open native TuiAltScreen transcript search via Ctrl+Shift+F CSI u and enter a query.
    term.send("\x1b[102;6u");
    term.type("needle");
    const searchFrame = captureOverlayFrame(term, screen).join("\n");
    expect(searchFrame).toContain("needle");
    expect(searchFrame).toContain("1/2");

    // Background approval must not allow on Enter or close active search.
    let approvalSettled = false;
    const approvalPromise = screen.requestApproval({
      id: "ap-search",
      toolName: "exec_command",
      summary: "$ echo from-search",
    });
    void approvalPromise.then(() => {
      approvalSettled = true;
    });

    term.send("\r");
    await flushMicrotasks();
    expect(approvalSettled).toBe(false);
    expect(intents).toEqual([]);
    const afterEnterFrame = captureOverlayFrame(term, screen).join("\n");
    expect(afterEnterFrame).toContain("needle");
    expect(afterEnterFrame).toContain("2/2");

    // Escaping search closes search without denying and hands focus to the approval.
    term.send("\x1b");
    await flushMicrotasks();
    expect(approvalSettled).toBe(false);
    expect(intents).toEqual([]);
    expect(screen.hasActiveApproval()).toBe(true);
    const approvalFrame = captureOverlayFrame(term, screen).join("\n");
    expect(approvalFrame).not.toContain("2/2");
    expect(approvalFrame).not.toContain("1/2");
    expect(approvalFrame).toContain("Run this command?");
    expect(approvalFrame).toContain("$ echo from-search");

    term.send("y");
    expect(await approvalPromise).toEqual({
      id: "ap-search",
      decision: "allow",
      optionId: "allow",
    });
    expect(screen.hasActiveApproval()).toBe(false);
    expect(intents).toEqual([
      { type: "approval", id: "ap-search", decision: "allow", optionId: "allow" },
    ]);
  });
});

describe("TUI Pi model/thinking cycling shortcuts", () => {
  it("emits cycle-model and cycle-thinking on Ctrl+P, Shift+Ctrl+P, and Shift+Tab while preserving draft and cursor", () => {
    const term = new FakeTerminal(90, 24);
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    // Compose draft and move cursor to middle
    term.type("keep draft");
    for (let i = 0; i < 6; i += 1) term.send("\x1b[D"); // right after "keep"

    term.send("\x10"); // legacy Ctrl+P -> next model
    term.send("\x1b[112;5u"); // Kitty Ctrl+P -> next model
    term.send("\x1b[112;6u"); // Kitty Shift+Ctrl+P -> previous model
    term.send("\x1b[27;6;80~"); // xterm modifyOtherKeys Shift+Ctrl+P -> previous model
    term.send("\x1b[Z"); // legacy Shift+Tab -> cycle thinking
    term.send("\x1b[9;2u"); // Kitty Shift+Tab -> cycle thinking

    expect(intents).toEqual([
      { type: "cycle-model", direction: 1 },
      { type: "cycle-model", direction: 1 },
      { type: "cycle-model", direction: -1 },
      { type: "cycle-model", direction: -1 },
      { type: "cycle-thinking" },
      { type: "cycle-thinking" },
    ]);

    // Draft and exact cursor position survived untouched
    term.type("!");
    expect(screen.getDraft()).toBe("keep! draft");
  });

  it("suppresses Ctrl+P, Shift+Ctrl+P, and Shift+Tab during approval, prompt, completion, picker, and help overlays", async () => {
    const term = new FakeTerminal(90, 24);
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        approvalGuardMs: 0,
        terminal: term,
        color: false,
        initialState: {
          commands: [
            { name: "model", description: "Switch model" },
            { name: "memory", description: "Memory" },
          ],
        },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();
    screen.setDraft("preserved draft");

    const sendAllCycleKeys = (): void => {
      term.send("\x10"); // Ctrl+P
      term.send("\x1b[112;6u"); // Shift+Ctrl+P
      term.send("\x1b[Z"); // Shift+Tab
    };

    // 1. Approval active
    const approval = screen.requestApproval({ id: "ap-1", toolName: "exec_command" });
    sendAllCycleKeys();
    expect(intents).toEqual([]);
    term.send("n");
    await approval;
    intents.length = 0;

    // 2. Inline prompt active
    const prompt = screen.promptInput({ title: "Key", secret: true });
    sendAllCycleKeys();
    expect(intents).toEqual([]);
    term.send("\x1b");
    await prompt;

    // 3. Picker overlay active
    const picker = screen.openPicker({
      title: "Pick",
      items: [{ id: "a", label: "Alpha", value: "a" }],
    });
    sendAllCycleKeys();
    expect(intents).toEqual([]);
    term.send("\x1b");
    await picker;

    // 4. Help overlay active
    screen.openHelp();
    sendAllCycleKeys();
    expect(intents).toEqual([]);
    term.send("\x1b");

    expect(screen.getDraft()).toBe("preserved draft");

    // 5. `/` autocomplete dropdown active
    screen.setDraft("");
    term.type("/");
    await flushMicrotasks();
    sendAllCycleKeys();
    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("/");
  });
});

describe("TUI picker disabled-entry navigation and Pi overlay polish", () => {
  it("focuses and navigates actionable entries when all model choices are disabled, and inspects all-disabled lists without hanging", async () => {
    const term = new FakeTerminal(88, 24);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: false }));
    screen.start();

    // Picker with all model choices disabled (including current) + actionable setup entries
    const mixedPromise = screen.openPicker({
      title: "Switch model",
      subtitle: "Configure credentials to enable unavailable models",
      initialSelectedId: "openai/gpt-5",
      items: [
        {
          id: "openai/gpt-5",
          label: "gpt-5",
          value: "openai/gpt-5",
          description: "openai",
          badge: "unavailable",
          current: true,
          disabled: true,
        },
        {
          id: "anthropic/claude-sonnet-4",
          label: "claude-sonnet-4",
          value: "anthropic/claude-sonnet-4",
          description: "anthropic",
          disabled: true,
        },
        {
          id: "setup-login",
          label: "Connect a provider or API key",
          value: "login",
          description: "/login",
        },
        {
          id: "setup-other",
          label: "Manage credentials",
          value: "manage",
          description: "/settings",
        },
      ],
    });

    // Opening skips disabled items and focuses the first actionable entry directly
    const initialFrame = captureOverlayFrame(term, screen).join("\n");
    expect(initialFrame).toContain("› Connect a provider or API key");

    // Down moves to next actionable entry; Down again wraps to first actionable entry (skipping disabled)
    term.send("\x1b[B");
    expect(captureOverlayFrame(term, screen).join("\n")).toContain("› Manage credentials");
    term.send("\x1b[B");
    expect(captureOverlayFrame(term, screen).join("\n")).toContain(
      "› Connect a provider or API key",
    );
    // Up wraps back to last actionable entry
    term.send("\x1b[A");
    expect(captureOverlayFrame(term, screen).join("\n")).toContain("› Manage credentials");
    // PageUp snaps to first actionable entry
    term.send("\x1b[5~");
    expect(captureOverlayFrame(term, screen).join("\n")).toContain(
      "› Connect a provider or API key",
    );
    // PageDown snaps to last actionable entry
    term.send("\x1b[6~");
    expect(captureOverlayFrame(term, screen).join("\n")).toContain("› Manage credentials");

    // Filtering a mixed subset focuses the first actionable match automatically
    term.type("a");
    const filteredMixed = captureOverlayFrame(term, screen).join("\n");
    expect(filteredMixed).toContain("› Connect a provider or API key");
    term.send("\x15"); // Ctrl+U clears filter
    term.send("\x1b[B"); // Move to Manage credentials

    term.send("\r");
    expect((await mixedPromise)?.value).toBe("manage");

    // All-disabled picker: Up/Down/PageDown still allow inspecting disabled entries without hanging,
    // Enter refuses selection, and Esc cancels cleanly.
    const allDisabledPromise = screen.openPicker({
      title: "Unavailable models",
      searchable: false,
      items: [
        {
          id: "m1",
          label: "model-one",
          value: "m1",
          detail: "Missing OPENAI_API_KEY",
          disabled: true,
        },
        {
          id: "m2",
          label: "model-two",
          value: "m2",
          detail: "Missing ANTHROPIC_API_KEY",
          disabled: true,
        },
      ],
    });

    expect(captureOverlayFrame(term, screen).join("\n")).toContain("Missing OPENAI_API_KEY");
    term.send("\x1b[B");
    expect(captureOverlayFrame(term, screen).join("\n")).toContain("Missing ANTHROPIC_API_KEY");
    term.send("\r");
    expect(screen.hasOverlay()).toBe(true);
    term.send("\x1b");
    expect(await allDisabledPromise).toBeNull();
  });

  it("renders thin cyan dividers, bold titles, aligned descriptions, sanitized search paste, Help paging, and clean NO_COLOR/CJK layout", async () => {
    const term = new FakeTerminal(84, 24);
    const screen = trackScreen(createTuiScreen({ terminal: term, color: true }));
    screen.start();

    // 1. PromptInput renders thin cyan dividers and bold title
    const promptPromise = screen.promptInput({
      title: "OpenAI API key",
      subtitle: "Stored locally",
      secret: true,
    });
    const promptLines = screen.getRenderedLines(84);
    const promptRaw = promptLines.join("\n");
    expect(promptRaw).toContain("\x1b[36m─");
    expect(promptRaw).toContain("\x1b[1mOpenAI API key\x1b[0m");
    expect(stripTerminalSequences(promptRaw)).not.toContain("·");
    term.send("\x1b");
    await promptPromise;

    const cyanFullRule = `\x1b[36m${"─".repeat(84)}\x1b[0m`;

    // 2. Picker renders full-width cyan horizontal rules (no side walls), bold title, cyan search
    //    prompt, aligned descriptions, complete hints, and sanitizes pasted escape sequences.
    const pickerPromise = screen.openPicker({
      title: "Select provider",
      subtitle: "Choose a provider to configure",
      items: [
        { id: "p1", label: "openai", value: "openai", description: "GPT models", current: true },
        {
          id: "p2",
          label: "anthropic-long-name",
          value: "anthropic",
          description: "Claude models",
          badge: "ready",
        },
      ],
    });
    const pickerColorLines = captureOverlayFrame(term, screen, true);
    const pickerColorFrame = pickerColorLines.join("\n");
    const pickerPlainFrame = stripTerminalSequences(pickerColorFrame);
    const pickerPlainRows = pickerPlainFrame.split("\n");
    const pickerTitleRow = pickerPlainRows.find((l) => l.includes("Select provider"))!;
    expect(pickerColorLines.filter((line) => line.includes(cyanFullRule))).toHaveLength(2);
    expect(pickerPlainFrame).not.toMatch(/[┌┐└┘├┤│]/);
    expect(pickerColorFrame).toContain("\x1b[1mSelect provider\x1b[0m");
    expect(pickerColorFrame).toContain("\x1b[36m/ \x1b[0m");
    expect(pickerTitleRow).toContain("1/2");
    expect(pickerPlainFrame).not.toContain("2/2");
    expect(pickerPlainFrame.match(/\b1\/2\b/g)).toHaveLength(1);
    expect(pickerPlainFrame).toContain("Type to filter");
    expect(pickerPlainFrame).not.toContain("·");

    // Aligned descriptions start at the same column on both rows
    const row1 = pickerPlainRows.find((l) => l.includes("GPT models"))!;
    const row2 = pickerPlainRows.find((l) => l.includes("Claude models"))!;
    expect(row1.indexOf("GPT models")).toBe(row2.indexOf("Claude models"));

    // Moving selection updates the title position indicator without duplicating the count
    term.send("\x1b[B");
    const secondSelectedRows = captureOverlayFrame(term, screen);
    const secondSelectedPlain = secondSelectedRows.join("\n");
    const secondTitleRow = secondSelectedRows.find((l) => l.includes("Select provider"))!;
    expect(secondTitleRow).toContain("2/2");
    expect(secondSelectedPlain).not.toContain("1/2");
    expect(secondSelectedPlain.match(/\b2\/2\b/g)).toHaveLength(1);
    term.send("\x1b[A");
    expect(captureOverlayFrame(term, screen).find((l) => l.includes("Select provider"))).toContain(
      "1/2",
    );

    // Pasting escape sequence into picker search strips escapes and filters cleanly
    term.send("\x1b[200~\x1b]0;PWN\x07anth\r\n\x1b[201~");
    const filteredRows = captureOverlayFrame(term, screen);
    const filteredPlain = filteredRows.join("\n");
    const filteredTitleRow = filteredRows.find((l) => l.includes("Select provider"))!;
    expect(filteredPlain).not.toContain("\x1b]0;");
    expect(filteredTitleRow).toContain("1/1");
    expect(filteredPlain).not.toContain("1/2");
    expect(filteredPlain).not.toContain("2/2");
    expect(filteredPlain.match(/\b1\/1\b/g)).toHaveLength(1);
    expect(filteredPlain).toContain("anthropic-long-name");
    term.send("\r");
    expect((await pickerPromise)?.value).toBe("anthropic");

    // 3. Help panel renders full-width cyan horizontal rules (no side walls), bold title, grouped
    //    indented shortcuts, scroll hints + PageDown/PageUp/Home/End navigation, within columns.
    screen.openHelp();
    const helpColorFrame = captureOverlayFrame(term, screen, true);
    const helpColor = helpColorFrame.join("\n");
    const helpPlain = stripTerminalSequences(helpColor);
    expect(helpColorFrame.filter((line) => line.includes(cyanFullRule))).toHaveLength(2);
    expect(helpPlain).not.toMatch(/[┌┐└┘├┤│]/);
    expect(helpColor).toContain("\x1b[1mKeyboard shortcuts\x1b[0m");
    expect(helpPlain).toContain("Up/Down scroll");
    expect(helpPlain).toContain("Esc or F1 to close");
    expect(helpPlain).not.toContain("·");
    for (const line of helpPlain.split("\n")) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(84);
    }

    // Given the scrollable Help overlay, when pressing End/Up/Home/PageDown/PageUp,
    // then End jumps to the final legend item, Up reveals Ctrl+D, and Home/Page keys navigate cleanly.
    term.send("\x1b[F"); // End
    const helpEndPlain = captureOverlayFrame(term, screen).join("\n");
    expect(helpEndPlain).toMatch(
      /Ctrl\+O\s+Expand or collapse tool output and grouped call details/,
    );
    expect(helpEndPlain).not.toContain("Ctrl+D");
    term.send("\x1b[A"); // Up one line from End reveals Session control's Ctrl+D row
    const helpUpPlain = captureOverlayFrame(term, screen).join("\n");
    expect(helpUpPlain).toContain("Ctrl+D");
    expect(helpUpPlain).not.toContain("Expand or collapse tool output and grouped call details");
    term.send("\x1b[H"); // Home
    expect(captureOverlayFrame(term, screen).join("\n")).toContain("Compose and send");
    term.send("\x1b[6~"); // PageDown
    expect(captureOverlayFrame(term, screen).join("\n")).not.toContain("Compose and send");
    term.send("\x1b[5~"); // PageUp
    expect(captureOverlayFrame(term, screen).join("\n")).toContain("Compose and send");
    term.send("\x1b");
    expect(screen.hasOverlay()).toBe(false);
  });
});
