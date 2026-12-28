/**
 * Penguin TUI screen input, focus, completion, overlays, approval, and lifecycle behavior.
 *
 * Scenarios:
 * - Given text in the editor, when Enter is pressed, a `submit` intent is emitted and the draft clears;
 *   when Enter is pressed on whitespace-only input, nothing is emitted.
 * - Given text in the editor, when Shift+Enter (Kitty / xterm / Ctrl+J) or `\`+Enter is pressed,
 *   a newline is inserted into the draft without submitting.
 * - Given text in the editor, when Alt+Enter (legacy ESC+CR or Kitty) is pressed, a `followup`
 *   intent is emitted instead of inserting a newline.
 * - Given queued messages, when Alt+Up is pressed, a `recall` intent (`source: "queue"`) is emitted
 *   without clobbering the draft; given an empty queue, Alt+Up recalls previous submitted prompts.
 * - Given a busy session, when Esc is pressed, an `interrupt` intent is emitted without clearing
 *   the current draft; when autocomplete is open, Esc closes autocomplete instead of interrupting.
 * - Given text in the editor, when Ctrl+C is pressed, the draft is cleared without exiting;
 *   given an empty editor while busy, Ctrl+C interrupts; given an empty editor while idle,
 *   the first Ctrl+C arms exit confirmation (auto-expiring after the window) and the second leaves.
 * - Given an empty editor, when Ctrl+D is pressed, a `leave` intent (`reason: "ctrl-d"`) is emitted;
 *   given text before the cursor, Ctrl+D deletes forward instead of leaving.
 * - Given a draft with cursor in the middle, when an approval request arrives and the user navigates
 *   or uses `y`/`n`/Esc/Ctrl+C to decide, the approval resolves and focus returns to the editor with
 *   both draft text and cursor position preserved; Ctrl+O still toggles tools during approval.
 * - Given configured slash commands, when `/` is typed and completed with Tab or Enter, matching
 *   commands and argument completions are inserted cleanly.
 * - Given a local workspace, when `@` completion runs, files inside the workspace are suggested
 *   while `.git` and `node_modules` are ignored; given a remote workspace (`remote: true`), local
 *   disk is never read and only an explicit `workspacePathProvider` supplies `@` suggestions.
 * - Given configured models, when Ctrl+L is pressed, the model picker opens, filters live, refuses
 *   to select unavailable models, emits `select-model` on confirmation, and restores editor focus
 *   with the draft preserved.
 * - Given a generic picker or Help overlay (F1), keyboard navigation, filtering, selection, and
 *   Esc/Ctrl+C dismissal work cleanly and restore focus (including back to an active approval).
 * - Given custom approval options, keyboard shortcuts (`1`/`2`, `j`/`k`, `n`) and superseding an
 *   active approval settle deterministically; long approval payloads page to their tail cleanly.
 * - Given quoted `@"..."` paths or directories, `@` completion keeps directory paths open without
 *   a trailing space and handles spaces in filenames.
 * - Given Ctrl+G, `open-external-editor` carries the full expanded draft; `runSuspended` stops
 *   the terminal before running the callback and restores/redraws it even if the callback throws.
 * - Given a running screen with active approval and overlay, `dispose()` drains input, resolves
 *   pending prompts cleanly without emitting user intents, stops the terminal, and is idempotent.
 * - Given prompt history containing normal and sensitive entries, pressing Ctrl+R searches
 *   incrementally, navigates matches, excludes secrets, and puts the selected match into the draft
 *   on Enter without accidentally submitting.
 * - Given unbracketed multiline paste chunks, the screen inserts sanitized multiline text without
 *   submitting while preserving IME commits and normal Enter, and respects `PENGUIN_TUI_PASTE_GUARD=0`.
 * - Given a capable terminal (`TERM=xterm-256color`, `COLORTERM=truecolor`), the screen renders a
 *   full-width shaded composer replacing cyan borders (falling back natively on `NO_COLOR`) and
 *   highlights matched slash command characters while wrapping selected descriptions at narrow width.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { stripTerminalSequences, type Terminal } from "@earendil-works/pi-tui";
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
  startCount = 0;
  stopCount = 0;
  drainCount = 0;
  cursorVisible = true;
  writes: string[] = [];
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 100, rows = 30) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize: () => void): void {
    this.started = true;
    this.startCount += 1;
    this.onInput = onInput;
    this.onResize = onResize;
  }

  stop(): void {
    this.started = false;
    this.stopCount += 1;
    this.onInput = undefined;
    this.onResize = undefined;
  }

  async drainInput(): Promise<void> {
    this.drainCount += 1;
  }

  write(data: string): void {
    this.writes.push(data);
  }

  moveBy(): void {}
  hideCursor(): void {
    this.cursorVisible = false;
  }
  showCursor(): void {
    this.cursorVisible = true;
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

const tempDirs: string[] = [];
const activeScreens: PenguinTuiScreen[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("TUI screen input, focus, completion, overlays, and lifecycle", () => {
  it("submits non-empty drafts on Enter and ignores empty/whitespace submits", () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    term.type("   ");
    term.send("\r");
    expect(intents).toEqual([]);

    term.type("hello penguin");
    term.send("\r");
    expect(intents).toEqual([{ type: "submit", text: "hello penguin" }]);
    expect(screen.getDraft()).toBe("");
  });

  it("inserts newlines on Shift+Enter, Ctrl+J, and trailing backslash without submitting", () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    term.type("line1");
    term.send("\x1b[13;2u"); // Kitty Shift+Enter
    term.type("line2");
    term.send("\x1b[13;2~"); // xterm Shift+Enter
    term.type("line3");
    term.send("\n"); // Ctrl+J
    term.type("line4\\");
    term.send("\r"); // backslash continuation
    term.type("line5");

    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("line1\nline2\nline3\nline4\nline5");

    term.send("\r");
    expect(intents).toEqual([{ type: "submit", text: "line1\nline2\nline3\nline4\nline5" }]);
  });

  it("emits followup on Alt+Enter (legacy and Kitty) instead of inserting a newline", () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    term.type("follow up one");
    term.send("\x1b\r"); // Legacy Alt+Enter
    expect(intents).toEqual([{ type: "followup", text: "follow up one" }]);
    expect(screen.getDraft()).toBe("");

    term.type("follow up two");
    term.send("\x1b[13;3u"); // Kitty Alt+Enter
    expect(intents).toEqual([
      { type: "followup", text: "follow up one" },
      { type: "followup", text: "follow up two" },
    ]);
    expect(screen.getDraft()).toBe("");
  });

  it("recalls queued messages via intent when queued, or prompt history when queue is empty", () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    // Build history via submissions
    term.type("first prompt");
    term.send("\r");
    term.type("second prompt");
    term.send("\r");
    intents.length = 0;

    // Empty queue -> recalls previous prompts via Alt+Up (xterm and legacy ESC+Up)
    term.send("\x1b[1;3A");
    expect(screen.getDraft()).toBe("second prompt");
    expect(intents[0]).toEqual({ type: "recall", source: "history", currentDraft: "" });

    term.send("\x1b\x1b[A");
    expect(screen.getDraft()).toBe("first prompt");

    // With queued messages -> delegates to host without overwriting draft
    screen.setDraft("in progress");
    screen.setQueued([{ id: "q1", text: "queued task", mode: "followup" }]);
    intents.length = 0;

    term.send("\x1b[1;3A");
    expect(intents).toEqual([{ type: "recall", source: "queue", currentDraft: "in progress" }]);
    expect(screen.getDraft()).toBe("in progress");
  });

  it("interrupts a busy session on Esc while keeping the draft, unless autocomplete is open", async () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          activity: { status: "running" },
          commands: [{ name: "compact", description: "Compact context" }],
        },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    // Typing `/` opens autocomplete; Esc closes autocomplete without interrupting the run.
    term.type("/");
    await flushMicrotasks();
    term.send("\x1b");
    expect(intents).toEqual([]);

    // Next Esc interrupts the running turn while preserving draft text.
    screen.setDraft("keep my steer draft");
    term.send("\x1b");
    expect(intents).toEqual([{ type: "interrupt" }]);
    expect(screen.getDraft()).toBe("keep my steer draft");
  });

  it("handles Ctrl+C across draft-clear, busy-interrupt, and timed double-press idle leave", () => {
    vi.useFakeTimers();
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        exitConfirmMs: 1500,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    // 1. Draft present -> Ctrl+C clears draft only
    term.type("unsent");
    term.send("\x03");
    expect(screen.getDraft()).toBe("");
    expect(intents).toEqual([]);

    // 2. Busy and empty -> Ctrl+C interrupts
    screen.setActivity({ status: "running" });
    term.send("\x03");
    expect(intents).toEqual([{ type: "interrupt" }]);
    intents.length = 0;

    // 3. Idle and empty -> first Ctrl+C arms confirm; timeout expires it
    screen.setActivity({ status: "idle" });
    term.send("\x03");
    expect(intents).toEqual([]);
    expect(screen.getRenderedLines().join("\n")).toContain("Press Ctrl+C again to leave");

    vi.advanceTimersByTime(1600);
    expect(screen.getRenderedLines().join("\n")).not.toContain("Press Ctrl+C again to leave");

    // 4. Two Ctrl+C presses within window -> emits leave
    term.send("\x03");
    term.send("\x03");
    expect(intents).toEqual([{ type: "leave", reason: "ctrl-c" }]);
  });

  it("leaves on Ctrl+D only when editor is empty, keeping forward-delete when non-empty", () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    term.type("ab");
    term.send("\x1b[D"); // Left arrow before 'b'
    term.send("\x04"); // Ctrl+D deletes 'b', does not leave
    expect(screen.getDraft()).toBe("a");
    expect(intents).toEqual([]);

    screen.setDraft("");
    term.send("\x04"); // Empty editor -> leave
    expect(intents).toEqual([{ type: "leave", reason: "ctrl-d" }]);
  });

  it("preserves editor draft and cursor across approval selection and allows Ctrl+O mid-approval", async () => {
    const term = new FakeTerminal();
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

    // User types "hello world" and moves cursor right after "hello"
    term.type("hello world");
    for (let i = 0; i < 6; i += 1) term.send("\x1b[D");

    const pending = screen.requestApproval({
      id: "call-1",
      toolName: "exec_command",
      summary: "$ rm -rf build",
    });
    expect(screen.hasActiveApproval()).toBe(true);

    // Ctrl+O still toggles tool expansion while approval is focused
    term.send("\x0f");
    expect(screen.getToolsExpanded()).toBe(true);
    // Ctrl+D is suppressed during approval
    term.send("\x04");
    expect(intents.some((i) => i.type === "leave")).toBe(false);

    // Navigate down to Deny and confirm with Enter
    term.send("\x1b[B");
    term.send("\r");

    const result = await pending;
    expect(result).toEqual({ id: "call-1", decision: "deny", optionId: "deny" });
    expect(screen.hasActiveApproval()).toBe(false);

    // Focus returned to editor at the exact saved cursor position!
    term.type("!");
    expect(screen.getDraft()).toBe("hello! world");

    // Second approval: Ctrl+C denies cleanly without touching draft
    const pending2 = screen.requestApproval({ id: "call-2", toolName: "write_file" });
    term.send("\x03");
    expect(await pending2).toEqual({ id: "call-2", decision: "deny", optionId: "deny" });
    expect(screen.getDraft()).toBe("hello! world");

    // Third approval: quick shortcut 'y' allows cleanly
    const pending3 = screen.requestApproval({ id: "call-3", toolName: "edit_file" });
    term.send("y");
    expect(await pending3).toEqual({ id: "call-3", decision: "allow", optionId: "allow" });
    expect(screen.getDraft()).toBe("hello! world");
  });

  it("completes slash commands and command arguments on `/`", async () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: {
          commands: [
            {
              name: "thinking",
              description: "Set thinking level",
              getArgumentCompletions: (prefix) =>
                ["low", "medium", "high"]
                  .filter((l) => l.startsWith(prefix))
                  .map((value) => ({ value })),
            },
            { name: "compact", description: "Compact context" },
          ],
        },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    term.type("/th");
    await flushMicrotasks();
    term.send("\t"); // Tab completes `/thinking ` without submitting
    expect(screen.getDraft()).toBe("/thinking ");
    expect(intents).toEqual([]);

    // Tab completes argument prefix `hi` -> `high`
    term.type("hi");
    term.send("\t");
    await flushMicrotasks();
    expect(screen.getDraft()).toBe("/thinking high");

    // Enter submits the completed command
    term.send("\r");
    expect(intents).toEqual([{ type: "submit", text: "/thinking high" }]);
  });

  it("completes local `@` workspace paths while skipping ignored dirs, and never reads local disk for remote", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "penguin-tui-at-"));
    tempDirs.push(dir);
    await mkdir(path.join(dir, "src"), { recursive: true });
    await mkdir(path.join(dir, ".git"), { recursive: true });
    await mkdir(path.join(dir, "node_modules", "pkg"), { recursive: true });
    await writeFile(path.join(dir, "src", "app.ts"), "export {};\n");
    await writeFile(path.join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");
    await writeFile(path.join(dir, "node_modules", "pkg", "index.js"), "");

    // 1. Local workspace: `@app` Tab completes `@src/app.ts `, ignoring .git and node_modules
    const localTerm = new FakeTerminal();
    const localScreen = trackScreen(
      createTuiScreen({
        terminal: localTerm,
        color: false,
        workspacePath: dir,
        remote: false,
      }),
    );
    localScreen.start();
    localTerm.type("check @app");
    localTerm.send("\t");
    await vi.waitFor(() => {
      expect(localScreen.getDraft()).toBe("check @src/app.ts ");
    });

    // Ignored paths (.git/HEAD) are never suggested
    localScreen.setDraft("check @HEAD");
    localTerm.send("\t");
    await new Promise((resolve) => setImmediate(resolve));
    expect(localScreen.getDraft()).toBe("check @HEAD");

    // 2. Remote workspace pointing at the same local path: NEVER scans local disk!
    const remoteTerm = new FakeTerminal();
    const remoteScreen = trackScreen(
      createTuiScreen({
        terminal: remoteTerm,
        color: false,
        workspacePath: dir,
        remote: true,
      }),
    );
    remoteScreen.start();
    remoteTerm.type("check @app");
    remoteTerm.send("\t");
    await new Promise((resolve) => setImmediate(resolve));
    expect(remoteScreen.getDraft()).toBe("check @app");

    // 3. Remote workspace with explicit provider uses ONLY that provider
    const provider = vi.fn(() => [{ path: "remote/service.ts" }]);
    const remoteProvidedTerm = new FakeTerminal();
    const remoteProvidedScreen = trackScreen(
      createTuiScreen({
        terminal: remoteProvidedTerm,
        color: false,
        workspacePath: dir,
        remote: true,
        workspacePathProvider: provider,
      }),
    );
    remoteProvidedScreen.start();
    remoteProvidedTerm.type("edit @serv");
    remoteProvidedTerm.send("\t");
    await vi.waitFor(() => {
      expect(remoteProvidedScreen.getDraft()).toBe("edit @remote/service.ts ");
    });
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it("opens the Ctrl+L model picker, filters live, skips unavailable models, and preserves draft", async () => {
    const term = new FakeTerminal(100, 30);
    const intents: ScreenIntent[] = [];
    const models: ModelChoice[] = [
      { provider: "anthropic", modelId: "claude-sonnet-4", current: true },
      {
        provider: "openai",
        modelId: "gpt-5-unavailable",
        available: false,
        reason: "API key missing",
      },
      { provider: "deepseek", modelId: "deepseek-v4-pro", description: "Reasoning model" },
    ];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        initialState: { models },
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();
    screen.setDraft("unsent draft");

    // Open model picker via Ctrl+L
    term.send("\x0c");
    expect(screen.hasOverlay()).toBe(true);
    expect(intents).toEqual([{ type: "open-model-picker" }]);

    // Filter to unavailable model -> Enter must not select it
    term.type("unavailable");
    term.send("\r");
    expect(screen.hasOverlay()).toBe(true);

    // Clear filter with Ctrl+U and filter to deepseek -> Enter selects it
    term.send("\x15");
    term.type("deepseek");
    screen.renderNow(true);
    expect(term.lastOutputPlain()).toContain("deepseek-v4-pro");

    term.send("\r");
    await flushMicrotasks();
    expect(screen.hasOverlay()).toBe(false);
    expect(intents).toEqual([
      { type: "open-model-picker" },
      { type: "select-model", provider: "deepseek", modelId: "deepseek-v4-pro" },
    ]);
    // Editor draft survived the overlay untouched
    expect(screen.getDraft()).toBe("unsent draft");
  });

  it("supports generic pickers and F1 Help overlay while restoring focus cleanly", async () => {
    const term = new FakeTerminal(100, 30);
    const screen = trackScreen(
      createTuiScreen({
        approvalGuardMs: 0,
        terminal: term,
        color: false,
        customShortcuts: [{ keys: "Ctrl+K", description: "Custom command" }],
      }),
    );
    screen.start();
    screen.setDraft("keep draft");

    // Open generic picker and pick second item
    const pickPromise = screen.openPicker({
      title: "Select session",
      items: [
        { id: "s1", label: "Refactor auth", value: "s1", description: "2m ago" },
        { id: "s2", label: "Fix parser", value: "s2", description: "1h ago" },
      ],
    });
    expect(screen.hasOverlay()).toBe(true);
    term.send("\x1b[B"); // Down
    term.send("\r");
    const picked = await pickPromise;
    expect(picked?.value).toBe("s2");
    expect(screen.hasOverlay()).toBe(false);

    // Cancel generic picker with Esc -> resolves null
    const cancelPromise = screen.openPicker({
      title: "Select session",
      items: [{ id: "s1", label: "Refactor auth", value: "s1" }],
    });
    term.send("\x1b");
    expect(await cancelPromise).toBeNull();

    // F1 toggles Help overlay on and off, and scrolls to render custom shortcuts
    term.send("\x1bOP"); // F1
    expect(screen.hasOverlay()).toBe(true);
    term.clearWrites();
    screen.renderNow(true);
    const helpOutput = term.lastOutputPlain();
    expect(helpOutput).toContain("Keyboard shortcuts");
    if (!helpOutput.includes("Custom command")) {
      term.clearWrites();
      term.send("\x1b[6~"); // PageDown reveals bottom sections including custom shortcuts
      screen.renderNow(true);
      expect(term.lastOutputPlain()).toContain("Custom command");
    }

    term.send("\x1bOP"); // F1 again closes Help
    expect(screen.hasOverlay()).toBe(false);
    expect(screen.getDraft()).toBe("keep draft");

    // Approval arriving while overlay is open gains focus as soon as overlay closes
    const overlayPromise = screen.openPicker({
      title: "Pick",
      items: [{ id: "a", label: "Alpha", value: "a" }],
    });
    const approvalPromise = screen.requestApproval({ id: "ap-1", toolName: "exec_command" });
    term.send("\x1b"); // closes picker
    expect(await overlayPromise).toBeNull();
    term.send("y"); // now reaches approval panel!
    expect(await approvalPromise).toEqual({ id: "ap-1", decision: "allow", optionId: "allow" });
  });

  it("emits open-external-editor on Ctrl+G and restores terminal across runSuspended errors", async () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();
    screen.setDraft("draft for editor");

    term.send("\x07"); // Ctrl+G
    expect(intents).toEqual([{ type: "open-external-editor", draft: "draft for editor" }]);

    // runSuspended stops raw terminal while external process runs and resumes afterwards
    let stoppedInside = false;
    const value = await screen.runSuspended(async () => {
      stoppedInside = !term.started && term.cursorVisible;
      return "edited text";
    });
    expect(stoppedInside).toBe(true);
    expect(value).toBe("edited text");
    expect(term.started).toBe(true);
    expect(term.startCount).toBe(2);
    expect(term.stopCount).toBe(1);

    // Even when the callback throws, terminal resumes cleanly
    await expect(
      screen.runSuspended(() => {
        throw new Error("editor crashed");
      }),
    ).rejects.toThrow("editor crashed");
    expect(term.started).toBe(true);
    expect(term.startCount).toBe(3);
  });

  it("drains input, settles pending prompts, and stops cleanly on idempotent dispose()", async () => {
    const term = new FakeTerminal();
    const intents: ScreenIntent[] = [];
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        onIntent: (intent) => intents.push(intent),
      }),
    );
    screen.start();

    const approvalPromise = screen.requestApproval({ id: "pending-ap", toolName: "exec_command" });
    const pickerPromise = screen.openPicker({
      title: "Pending",
      items: [{ id: "1", label: "One", value: "1" }],
    });

    await screen.dispose();
    await screen.dispose(); // idempotent

    expect(term.drainCount).toBe(1);
    expect(term.stopCount).toBe(1);
    expect(term.started).toBe(false);
    expect(term.cursorVisible).toBe(true);
    expect(await approvalPromise).toEqual({
      id: "pending-ap",
      decision: "deny",
      optionId: "deny",
    });
    expect(await pickerPromise).toBeNull();
    // Dispose must not emit a user approval intent
    expect(intents).toEqual([]);
  });

  it("handles custom approval shortcuts, superseding requests, non-searchable pickers, and empty/no-match picker states", async () => {
    const term = new FakeTerminal(90, 26);
    const screen = trackScreen(
      createTuiScreen({ approvalGuardMs: 0, terminal: term, color: false }),
    );
    screen.start();

    // Long approval payload pages to reveal the tail and custom digit shortcut resolves directly
    const longPayload = Array.from({ length: 28 }, (_, i) => `payload-row-${i + 1}`).join("\n");
    const first = screen.requestApproval({
      id: "ap-custom",
      toolName: "exec_command",
      origin: "agent-a1b",
      payload: longPayload,
      options: [
        { id: "once", label: "Allow once", shortcut: "y", decision: "allow" },
        { id: "session", label: "Allow session", shortcut: "a", decision: "allow" },
        { id: "deny", label: "Deny", shortcut: "n", decision: "deny" },
      ],
    });
    const headView = screen.getRenderedLines(90).join("\n");
    expect(headView).toContain("Subagent: agent-a1b");
    expect(headView).toContain("payload-row-1");
    expect(headView).toMatch(/Lines 1-\d+\/28/);
    expect(headView).not.toContain("payload-row-28");

    term.send("\x1b[6~"); // PageDown reveals the tail of the long payload
    const tailView = screen.getRenderedLines(90).join("\n");
    expect(tailView).toContain("payload-row-28");
    expect(tailView).toMatch(/Lines \d+-28\/28/);
    expect(tailView).not.toMatch(/Lines 1-\d+\/28/);

    term.send("2"); // Digit selects "Allow session"
    expect(await first).toEqual({ id: "ap-custom", decision: "allow", optionId: "session" });

    // Superseding a pending approval resolves the older promise as deny
    const older = screen.requestApproval({ id: "ap-old", toolName: "write_file" });
    const newer = screen.requestApproval({ id: "ap-new", toolName: "edit_file" });
    expect(await older).toEqual({ id: "ap-old", decision: "deny", optionId: "deny" });
    term.send("n");
    expect(await newer).toEqual({ id: "ap-new", decision: "deny", optionId: "deny" });

    // Empty picker renders empty state and cancels on Esc
    const emptyPick = screen.openPicker({
      title: "Empty",
      emptyMessage: "Nothing here",
      items: [],
    });
    screen.renderNow(true);
    expect(term.lastOutputPlain()).toContain("Nothing here");
    term.send("\x1b");
    expect(await emptyPick).toBeNull();

    // Non-searchable picker navigates with j/k and PageDown
    const listPick = screen.openPicker({
      title: "Choose mode",
      searchable: false,
      maxVisible: 3,
      items: [
        { id: "m1", label: "One", value: 1 },
        { id: "m2", label: "Two", value: 2 },
        { id: "m3", label: "Three", value: 3 },
        { id: "m4", label: "Four", value: 4 },
      ],
    });
    term.send("j");
    term.send("k");
    term.send("\x1b[6~"); // PageDown
    term.send("\r");
    expect((await listPick)?.value).toBe(4);
  });

  it("handles quoted `@` paths with spaces, directory completions without trailing space, and split bracketed pastes", async () => {
    const term = new FakeTerminal();
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: false,
        remote: true,
        workspacePathProvider: () => [
          { path: "my docs/readme.md" },
          { path: "packages/cli/", isDirectory: true },
        ],
      }),
    );
    screen.start();

    // Directory completion omits trailing space so user can keep drilling into the directory
    term.type("see @pack");
    term.send("\t");
    await vi.waitFor(() => {
      expect(screen.getDraft()).toBe("see @packages/cli/");
    });

    // Path with space wraps in @"..."
    screen.setDraft("open @readme");
    term.send("\t");
    await vi.waitFor(() => {
      expect(screen.getDraft()).toBe('open @"my docs/readme.md" ');
    });

    // Multi-chunk bracketed paste sanitizes control sequences split across chunks
    screen.setDraft("");
    term.send("\x1b[200~part1 \x1b]0;bad");
    term.send("\x07part2\x1b[201~!");
    expect(screen.getDraft()).toBe("part1 part2!");
  });

  it("supports Ctrl+R incremental history search through the screen, excludes secrets, and loads into editor without submitting", () => {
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

    screen.addHistory("deploy staging cluster");
    screen.addHistory("export OPENAI_API_KEY=sk-proj-secretvalue1234567890");
    screen.addHistory("/login sk-live-secret999");
    screen.addHistory("deploy preview service");

    // Open Ctrl+R, filter by "deploy", cycle to older match, and press Enter -> draft only, zero submit.
    term.send("\x12");
    term.type("deploy");
    expect(screen.getRenderedLines(90).join("\n")).toContain("→ deploy preview service");

    term.send("\x12"); // next older match
    expect(screen.getRenderedLines(90).join("\n")).toContain("→ deploy staging cluster");

    term.send("\r");
    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("deploy staging cluster");

    // Excluded secret entries never surface in Ctrl+R search.
    term.send("\x12");
    term.type("secret");
    expect(screen.getRenderedLines(90).join("\n")).toContain("No matching history.");
    term.send("\r");
    expect(intents).toEqual([]);
  });

  it("guards unbracketed multiline paste chunks while preserving IME and env opt-out", () => {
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

    // Unbracketed multiline paste with embedded escape sequence does not submit.
    term.send("echo alpha\x1b]0;spoof\x07\recho beta\r");
    expect(intents).toEqual([]);
    expect(screen.getDraft()).toBe("echo alpha\necho beta\n");

    // IME multi-char commit (no CR/LF) passes through and submits on Enter.
    screen.setDraft("");
    term.send("你好世界");
    expect(screen.getDraft()).toBe("你好世界");
    term.send("\r");
    expect(intents).toEqual([{ type: "submit", text: "你好世界" }]);

    // Opt-out via PENGUIN_TUI_PASTE_GUARD=0 disables the unbracketed paste guard.
    vi.stubEnv("PENGUIN_TUI_PASTE_GUARD", "0");
    term.send("raw\nchunk");
    expect(intents).toHaveLength(1);
    expect(screen.getDraft()).toContain("raw");
  });

  it("shades the composer in capable terminals, falls back on NO_COLOR, and enhances slash suggestions", async () => {
    vi.stubEnv("TERM", "xterm-256color");
    vi.stubEnv("COLORTERM", "truecolor");

    const term = new FakeTerminal(40, 24);
    const screen = trackScreen(
      createTuiScreen({
        terminal: term,
        color: true,
        initialState: {
          editorPlaceholder: "/ for commands",
          commands: [
            { name: "model", description: "Pick or switch the active model for this session" },
            { name: "settings", description: "Open quick settings menu" },
          ],
        },
      }),
    );
    screen.start();

    const shaded = screen.getRenderedLines(40);
    const promptIdx = shaded.findIndex((line) =>
      stripTerminalSequences(line).includes("/ for commands"),
    );
    expect(promptIdx).toBeGreaterThan(0);
    expect(shaded[promptIdx - 1]).toMatch(/\x1b\[48;2;/);
    expect(shaded[promptIdx]).toMatch(/\x1b\[48;2;/);
    expect(shaded[promptIdx + 1]).toMatch(/\x1b\[48;2;/);
    expect(stripTerminalSequences(shaded[promptIdx - 1]!)).not.toContain("─");

    // Narrow slash menu highlights `mo` and wraps the selected item's description cleanly.
    term.type("/mo");
    await flushMicrotasks();
    const withMenu = screen.getRenderedLines(40);
    const modelLine = withMenu.find((line) => stripTerminalSequences(line).includes("/model"))!;
    expect(modelLine).toContain("\x1b[1;36mmo\x1b[0m");
    const menuPlain = stripTerminalSequences(withMenu.join("\n"));
    expect(menuPlain).toContain("Pick or switch");
    expect(menuPlain).toContain("session");

    // NO_COLOR falls back to plain borders with zero ANSI SGR codes.
    const noColorTerm = new FakeTerminal(40, 24);
    const noColorScreen = trackScreen(
      createTuiScreen({
        terminal: noColorTerm,
        color: false,
        env: { NO_COLOR: "1" },
        initialState: { editorPlaceholder: "/ for commands" },
      }),
    );
    noColorScreen.start();
    const plainLines = noColorScreen.getRenderedLines(40);
    expect(plainLines.some((line) => line === "─".repeat(40))).toBe(true);
    for (const line of plainLines) {
      expect(line).not.toMatch(/\x1b\[[0-9;]*m/);
    }
  });
});
