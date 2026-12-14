/**
 * PenguinEditor Codex-inspired Ctrl+R incremental history search, secret exclusion,
 * and unbracketed multiline paste protection behavior.
 *
 * Scenarios:
 * - Given a multiline unsubmitted draft with the cursor in the middle (and a large paste marker),
 *   when the user opens Ctrl+R history search, types a query, navigates matches, and cancels with
 *   Esc or Ctrl+C (legacy or Kitty CSI-u), then search closes with both draft text and exact cursor
 *   position untouched and zero submits emitted.
 * - Given multiple prompts in history (including multiline and CJK entries), when the user opens
 *   Ctrl+R, filters incrementally (typing, backspace, cursor moves, Ctrl+W, Ctrl+U, pasted query),
 *   navigates with Ctrl+R/Down/Ctrl+S/Up/PageDown/PageUp, and confirms with Enter/Tab/Alt+Enter,
 *   then the selected entry is placed back in the editor without submitting; pressing Enter with
 *   empty history or zero matches never submits.
 * - Given sensitive prompts (`/login` args, API keys, provider tokens, PEM private keys,
 *   Authorization/Cookie headers, Bearer tokens, URL credentials, or secret assignments), none are
 *   stored or surfaced in Ctrl+R, Up Arrow, or Alt+Up, while bare `/login`, `/login-help`, `/logout`,
 *   placeholder values, and normal `max_tokens=4096` prompts remain searchable.
 * - Given Chinese (`zh`) locale and narrow widths (including `NO_COLOR`), Ctrl+R renders localized
 *   copy, keeps `CURSOR_MARKER` at the query cursor only when focused, respects CJK cell widths,
 *   and emits zero ANSI SGR codes when color is disabled.
 * - Given unbracketed multiline paste chunks (`\n`, `\r`, `\r\n`, trailing `\r`, CJK multiline,
 *   and embedded escape sequences), the editor inserts sanitized multiline text without submitting,
 *   while preserving IME commits, existing bracketed pastes, and single normal keystrokes.
 * - Given rapid char-by-char unbracketed paste bursts (1-char first line, Windows CRLF, slash
 *   command lines, CJK multiline, and trailing Enter bursts), burst protection turns embedded `\r`
 *   into newlines without accidental execution, while normal typing, two-key rollover typing, and
 *   IME commits followed by human Enter still submit, and Esc/Ctrl+C cancels pending Enter timers.
 * - Given `PENGUIN_TUI_PASTE_GUARD=0` (or `false`/`off`/`no`), unbracketed paste protection is
 *   disabled while bracketed paste control-character sanitization still protects the editor.
 */
import {
  CURSOR_MARKER,
  CombinedAutocompleteProvider,
  StdinBuffer,
  TuiMainScreen,
  stripTerminalSequences,
  visibleWidth,
  type Terminal,
} from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PenguinEditor,
  type PenguinEditorCallbacks,
  type PenguinEditorOptions,
} from "../src/tui/screen/composer.js";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { isSensitiveHistoryEntry } from "../src/tui/screen/history-search.js";
import {
  UNBRACKETED_PASTE_GUARD_ENV,
  isUnbracketedPasteGuardEnabled,
} from "../src/tui/screen/paste-guard.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];

  constructor(columns = 80, rows = 24) {
    this.columns = columns;
    this.rows = rows;
  }

  start(): void {}
  stop(): void {}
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
}

const ANSI_SGR_RE = /\x1b\[[0-9;]*m/;
const activeEditors: PenguinEditor[] = [];

function createEditor(
  options: {
    readonly columns?: number;
    readonly rows?: number;
    readonly color?: boolean;
    readonly callbacks?: PenguinEditorCallbacks;
    readonly editorOptions?: PenguinEditorOptions;
  } = {},
) {
  const terminal = new FakeTerminal(options.columns ?? 80, options.rows ?? 24);
  const tui = new TuiMainScreen(terminal, true);
  const submitted: string[] = [];
  const followups: string[] = [];
  const leaves: number[] = [];
  const editor = new PenguinEditor(
    tui,
    createScreenTheme(options.color ?? false),
    {
      onFollowup: (text) => followups.push(text),
      onLeave: () => leaves.push(1),
      ...options.callbacks,
    },
    options.editorOptions,
  );
  editor.focused = true;
  editor.onSubmit = (text) => {
    submitted.push(text);
    editor.addToHistory(text);
  };
  activeEditors.push(editor);
  return { editor, terminal, tui, submitted, followups, leaves };
}

function sendChars(editor: PenguinEditor, text: string): void {
  for (const ch of text) {
    editor.handleInput(ch);
  }
}

afterEach(() => {
  vi.useRealTimers();
  while (activeEditors.length > 0) {
    activeEditors.pop()!.dispose();
  }
});

describe("PenguinEditor Ctrl+R incremental history search", () => {
  it("preserves unsubmitted multiline draft, paste markers, and exact cursor on Esc or Ctrl+C cancel", () => {
    const { editor, submitted, followups } = createEditor();
    editor.addToHistory("deploy staging cluster");
    editor.addToHistory("run integration suite");

    // Compose a multiline draft and place cursor in the middle of line 1 (after "hello").
    editor.setText("line zero\nhello world\nline two");
    editor.render(80);
    editor.handleInput("\x1b[A"); // up from line 2 -> line 1
    editor.handleInput("\x1b[H"); // Home -> col 0
    for (let i = 0; i < 5; i += 1) editor.handleInput("\x1b[C"); // right 5 -> after "hello"
    expect(editor.getCursor()).toEqual({ line: 1, col: 5 });

    // Open Ctrl+R, type a query, navigate, and cancel with legacy Esc.
    editor.handleInput("\x12");
    expect(editor.isHistorySearchActive()).toBe(true);
    expect(editor.capturesViewportInput).toBe(true);
    sendChars(editor, "deploy");
    editor.handleInput("\x1b");

    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("line zero\nhello world\nline two");
    expect(editor.getCursor()).toEqual({ line: 1, col: 5 });
    expect(submitted).toEqual([]);
    expect(followups).toEqual([]);

    // Open again via Kitty CSI-u Ctrl+R and cancel with legacy Ctrl+C.
    editor.handleInput("\x1b[114;5u");
    expect(editor.isHistorySearchActive()).toBe(true);
    sendChars(editor, "suite");
    editor.handleInput("\x03");

    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("line zero\nhello world\nline two");
    expect(editor.getCursor()).toEqual({ line: 1, col: 5 });

    // Cancel via Kitty CSI-u Ctrl+C and verify typing resumes at the exact preserved cursor.
    editor.handleInput("\x12");
    editor.handleInput("\x1b[99;5u");
    expect(editor.isHistorySearchActive()).toBe(false);
    editor.handleInput("!");
    expect(editor.getText()).toBe("line zero\nhello! world\nline two");
    expect(editor.getCursor()).toEqual({ line: 1, col: 6 });

    // Large paste marker in an unsubmitted draft also survives cancel intact.
    editor.setText("");
    const largePaste = Array.from({ length: 12 }, (_, i) => `row-${i + 1}`).join("\n");
    editor.handleInput(`\x1b[200~${largePaste}\x1b[201~`);
    const beforeCursor = editor.getCursor();
    editor.handleInput("\x12");
    editor.handleInput("\x1b");
    expect(editor.getExpandedText()).toBe(largePaste);
    expect(editor.getCursor()).toEqual(beforeCursor);
    expect(submitted).toEqual([]);
  });

  it("filters incrementally, navigates matches, puts chosen match back in editor on Enter without submitting, and ignores Enter on empty/no-match", () => {
    const { editor, submitted, followups, leaves } = createEditor({ color: true });

    // Empty history: Ctrl+R renders empty state and Enter/Ctrl+D never submit or leave.
    editor.setText("keep draft");
    editor.handleInput("\x12");
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain(
      "No prompt history yet.",
    );
    editor.handleInput("\r");
    editor.handleInput("\x04");
    expect(submitted).toEqual([]);
    expect(leaves).toEqual([]);
    expect(editor.getText()).toBe("keep draft");
    editor.handleInput("\x1b");

    // Populate history (oldest -> newest).
    const prompts = [
      "build api server",
      "deploy production api",
      "fix parser edge case\nwith multiline context",
      "deploy staging worker",
      "检查中文历史搜索",
      "deploy canary api",
      "review diff for tests",
      "deploy preview api",
    ];
    for (const p of prompts) editor.addToHistory(p);

    // Ctrl+R opens with most-recent match first and incremental filtering highlights the hit.
    editor.setText("unsent");
    editor.handleInput("\x12");
    sendChars(editor, "deploy");
    const firstRendered = editor.render(80);
    const firstPlain = stripTerminalSequences(firstRendered.join("\n"));
    expect(firstPlain).toContain("→ deploy preview api");
    expect(firstPlain).toContain("1/4");
    // Color mode highlights matched substring with brand accent.
    expect(firstRendered.join("\n")).toContain("\x1b[1;36mdeploy\x1b[0m");

    // Navigate forward (older) via Ctrl+R and Down, then backward (newer) via Ctrl+S and Up.
    editor.handleInput("\x12"); // -> deploy canary api (2/4)
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain("→ deploy canary api");
    editor.handleInput("\x1b[B"); // Down -> deploy staging worker (3/4)
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain(
      "→ deploy staging worker",
    );
    editor.handleInput("\x13"); // Ctrl+S -> deploy canary api (2/4)
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain("→ deploy canary api");
    editor.handleInput("\x1b[A"); // Up -> deploy preview api (1/4)
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain("→ deploy preview api");
    editor.handleInput("\x1b[A"); // Up wraps to oldest match (4/4)
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain(
      "→ deploy production api",
    );

    // Edit query with Left/Right/Home/End/Delete, Backspace, Ctrl+W, Ctrl+U, Kitty printable, and pastes.
    editor.handleInput("\x15"); // Ctrl+U clears query -> all 8 matches visible with single header counter
    editor.handleInput("\x1b[6~"); // PageDown moves toward older entries
    const pagedDown = stripTerminalSequences(editor.render(80).join("\n"));
    expect(pagedDown).toContain("→ fix parser edge case");
    expect(pagedDown.match(/6\/8/g)).toHaveLength(1);
    expect(pagedDown).not.toContain("(6/8)");
    editor.handleInput("\x1b[5~"); // PageUp returns to top
    const pagedUp = stripTerminalSequences(editor.render(80).join("\n"));
    expect(pagedUp).toContain("→ deploy preview api");
    expect(pagedUp.match(/1\/8/g)).toHaveLength(1);
    expect(pagedUp).not.toContain("(1/8)");

    // Query cursor editing (Home, Right, Delete, End, Kitty CSI-u printable, split bracketed paste, unbracketed paste).
    sendChars(editor, "ab");
    editor.handleInput("\x1b[H"); // Home -> col 0
    editor.handleInput("\x04"); // Ctrl+D deletes 'a' without leaving
    expect(leaves).toEqual([]);
    editor.handleInput("\x1b[F"); // End -> after 'b'
    editor.handleInput("\x1b[D"); // Left -> before 'b'
    editor.handleInput("\x1b[C"); // Right -> after 'b'
    editor.handleInput("\x7f"); // Backspace -> empty
    editor.handleInput("\x1b[97u"); // Kitty printable 'a'
    editor.handleInput("\x15"); // clear
    // Split bracketed paste into search query folds to single line without submitting.
    editor.handleInput("\x1b[200~parser\x1b]0;spoof");
    editor.handleInput("\x07\nedge\x1b[201~");
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain(
      "→ fix parser edge case with multiline context",
    );

    // Unbracketed multiline chunk pasted into search also folds safely without submitting.
    editor.handleInput("\x15");
    editor.handleInput("parser\r\nedge\r");
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain(
      "→ fix parser edge case with multiline context",
    );

    // Enter places the full multiline match back in the editor WITHOUT submitting!
    editor.handleInput("\r");
    expect(editor.isHistorySearchActive()).toBe(false);
    expect(submitted).toEqual([]);
    expect(followups).toEqual([]);
    expect(editor.getText()).toBe("fix parser edge case\nwith multiline context");

    // User can edit the recalled prompt and explicitly press Enter to submit.
    sendChars(editor, "!");
    editor.handleInput("\r");
    expect(submitted).toEqual(["fix parser edge case\nwith multiline context!"]);

    // Alt+Enter and Tab during search also accept into editor without emitting followup/submit.
    editor.handleInput("\x12");
    sendChars(editor, "中文");
    editor.handleInput("\x1b\r"); // Alt+Enter -> edit only, NOT followup
    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("检查中文历史搜索");
    expect(followups).toEqual([]);
    expect(submitted).toHaveLength(1);

    // External cancelHistorySearch() restores draft cleanly and returns false when inactive.
    editor.setText("host draft");
    expect(editor.cancelHistorySearch()).toBe(false);
    editor.handleInput("\x12");
    sendChars(editor, "a very long search query that scrolls horizontally inside narrow width");
    for (const line of editor.render(22)) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(22);
    }
    expect(editor.cancelHistorySearch()).toBe(true);
    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("host draft");

    // Zero matches: Enter does not submit and does not clobber existing draft; Backspace recovers.
    editor.setText("preserved draft");
    editor.handleInput("\x12");
    sendChars(editor, "deploy zzz");
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain("No matching history.");
    editor.handleInput("\r");
    expect(submitted).toHaveLength(1);
    expect(editor.isHistorySearchActive()).toBe(true);
    expect(editor.getText()).toBe("preserved draft");

    // Ctrl+W removes "zzz", revealing "deploy " matches; Left/Backspace/Delete edit query cleanly.
    editor.handleInput("\x17"); // Ctrl+W -> "deploy "
    editor.handleInput("\x7f"); // Backspace -> "deploy"
    editor.handleInput("\t"); // Tab puts match in editor without submitting
    expect(editor.isHistorySearchActive()).toBe(false);
    expect(editor.getText()).toBe("deploy preview api");
    expect(submitted).toHaveLength(1);
  });

  it("excludes secrets and /login arguments from history search and recall while keeping safe prompts and placeholders", () => {
    const { editor } = createEditor();

    const sensitivePrompts = [
      "/login sk-live-secret1234567890",
      "/login openai",
      "/login:token123",
      "/login=token123",
      "/login\nsecret-token",
      "use key sk-proj-abcdefghijklmnopqrstuvwxyz1234",
      "token ghp_abcdefghijklmnopqrstuvwxyz123456",
      "penguin_abcdefghijklmnopqrstuvwxyz1234",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA",
      "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.abcdefghijkl",
      "x-api-key: super-secret-api-value",
      "Cookie: session_id=verysecretcookievalue",
      "fetch https://alice:s3cr3tpass@internal.example/api",
      "export OPENAI_API_KEY=my_real_secret_value_99",
      'PASSWORD="correcthorsebatterystaple"',
    ];
    const safePrompts = [
      "/login",
      "/login-help",
      "/logout openai",
      "set max_tokens=4096 and explain Bearer auth",
      "use OPENAI_API_KEY=${OPENAI_API_KEY} or API_KEY=<your-key> or PASSWORD=****",
      "run unit tests",
    ];

    for (const secret of sensitivePrompts) {
      expect(isSensitiveHistoryEntry(secret)).toBe(true);
      editor.addToHistory(secret);
    }
    for (const safe of safePrompts) {
      expect(isSensitiveHistoryEntry(safe)).toBe(false);
      editor.addToHistory(safe);
    }

    // Ctrl+R surfaces ONLY safe entries.
    editor.handleInput("\x12");
    for (const needle of [
      "sk-proj",
      "ghp_",
      "penguin_abcd",
      "PRIVATE KEY",
      "super-secret",
      "s3cr3tpass",
      "my_real_secret",
      "correcthorse",
      "verysecretcookie",
    ]) {
      editor.handleInput("\x15");
      sendChars(editor, needle);
      expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain(
        "No matching history.",
      );
    }

    // Bare /login and placeholder prompt are both searchable and recallable.
    editor.handleInput("\x15");
    sendChars(editor, "max_tokens");
    editor.handleInput("\r");
    expect(editor.getText()).toBe("set max_tokens=4096 and explain Bearer auth");

    editor.handleInput("\x12");
    sendChars(editor, "/login");
    expect(stripTerminalSequences(editor.render(80).join("\n"))).toContain("/login-help");
    editor.handleInput("\x1b");
  });

  it("renders Chinese Ctrl+R search cleanly with CJK widths, focus cursor gating, and zero ANSI under NO_COLOR", () => {
    const { editor } = createEditor({
      color: false,
      editorOptions: { locale: "zh", env: { NO_COLOR: "1" } },
    });
    editor.addToHistory("排查终端宽字符对齐问题");
    editor.addToHistory("优化斜杠命令补全菜单");

    editor.handleInput("\x12");
    sendChars(editor, "终端");

    for (const width of [80, 40, 24, 14, 8]) {
      const lines = editor.render(width);
      for (const line of lines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
        expect(line).not.toMatch(ANSI_SGR_RE);
      }
    }

    const rendered60 = editor.render(60);
    const plain60 = stripTerminalSequences(rendered60.join("\n"));
    expect(plain60).toContain("搜索历史：");
    expect(plain60).toContain("排查终端宽字符对齐问题");
    expect(plain60).toContain("Enter 编辑");
    expect(rendered60[1]).toContain(CURSOR_MARKER);

    // Unfocused search omits CURSOR_MARKER.
    editor.focused = false;
    expect(editor.render(60)[1]).not.toContain(CURSOR_MARKER);

    // F1 help copy documents Ctrl+R compactly in both en and zh.
    for (const locale of ["en", "zh"] as const) {
      const items = getScreenCopy(locale).helpSections.flatMap((section) => section.items);
      expect(items.some((item) => item.keys.includes("Ctrl+R"))).toBe(true);
    }
  });
});

describe("PenguinEditor unbracketed paste protection", () => {
  it("protects unbracketed multiline chunks without submitting while preserving IME, bracketed pastes, and normal keystrokes", () => {
    const { editor, submitted, followups, leaves } = createEditor();

    // 1. Unbracketed multiline chunks (\n, \r, \r\n, trailing \r, CJK, embedded OSC/CSI) never submit.
    editor.handleInput("echo first\recho second\r");
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("echo first\necho second\n");

    editor.setText("");
    editor.handleInput("line A\r\nline B\x1b]0;spoof\x07\r\n中文第三行");
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("line A\nline B\n中文第三行");

    // 2. IME multi-char commits without CR/LF pass straight through and submit cleanly on Enter.
    editor.setText("");
    editor.handleInput("你好世界");
    expect(editor.getText()).toBe("你好世界");
    expect(submitted).toEqual([]);
    editor.handleInput("\r");
    expect(submitted).toEqual(["你好世界"]);
    expect(editor.getText()).toBe("");

    // 3. Existing bracketed paste behavior stays intact (including large paste markers + sanitization).
    editor.handleInput("\x1b[200~alpha\x1b[31m\nbeta\x1b[201~");
    expect(submitted).toEqual(["你好世界"]);
    expect(editor.getText()).toBe("alpha\nbeta");

    // 4. Single normal keystrokes: Shift+Enter, Ctrl+J, Alt+Enter, Ctrl+D on empty buffer.
    editor.handleInput("\x1b[13;2u"); // Shift+Enter newline
    editor.handleInput("g");
    editor.handleInput("\n"); // Ctrl+J newline
    editor.handleInput("d");
    expect(editor.getText()).toBe("alpha\nbeta\ng\nd");
    expect(submitted).toHaveLength(1);

    editor.handleInput("\x1b\r"); // Alt+Enter -> followup
    expect(followups).toEqual(["alpha\nbeta\ng\nd"]);
    expect(editor.getText()).toBe("");

    editor.handleInput("\x04"); // Ctrl+D on empty -> leave
    expect(leaves).toHaveLength(1);
  });

  it("protects rapid char-by-char unbracketed bursts while preserving normal typing, rollover Enter, and IME + Enter", () => {
    vi.useFakeTimers();
    let clock = 1000;
    const { editor, submitted } = createEditor({
      editorOptions: {
        unbracketedPasteBurst: true,
        now: () => clock,
      },
    });

    // 1. Rapid ASCII multiline burst split char-by-char (as ProcessTerminal/StdinBuffer delivers).
    for (const ch of "echo 1\recho 2\r") {
      editor.handleInput(ch);
      clock += 1;
    }
    vi.advanceTimersByTime(100);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("echo 1\necho 2\n");

    // After burst idles out, an explicit human Enter submits the pasted draft.
    clock += 120;
    editor.handleInput("\r");
    expect(submitted).toEqual(["echo 1\necho 2"]);

    // 2. Short 1-char first line ("a\rb"), blank line ("a\r\rb"), and CRLF (short & burst) never execute line 1.
    clock += 200;
    for (const ch of "a\rb") {
      editor.handleInput(ch);
      clock += 1;
    }
    vi.advanceTimersByTime(100);
    expect(submitted).toHaveLength(1);
    expect(editor.getText()).toBe("a\nb");

    editor.setText("");
    clock += 200;
    for (const ch of "a\r\rb") {
      editor.handleInput(ch);
      clock += 1;
    }
    vi.advanceTimersByTime(100);
    expect(submitted).toHaveLength(1);
    expect(editor.getText()).toBe("a\n\nb");

    editor.setText("");
    clock += 200;
    for (const ch of "x\r\ny") {
      editor.handleInput(ch);
      clock += 1;
    }
    vi.advanceTimersByTime(100);
    expect(submitted).toHaveLength(1);
    expect(editor.getText()).toBe("x\ny");

    // Multi-char ASCII prefix + CRLF collapses `\r\n` to one newline inside an active burst.
    editor.setText("");
    clock += 200;
    for (const ch of "hello\r\nworld") {
      editor.handleInput(ch);
      clock += 1;
    }
    vi.advanceTimersByTime(100);
    expect(submitted).toHaveLength(1);
    expect(editor.getText()).toBe("hello\nworld");

    // Pending Enter followed by a multiline chunk merges cleanly without submitting.
    editor.setText("");
    clock += 200;
    editor.handleInput("q");
    clock += 2;
    editor.handleInput("\r");
    clock += 2;
    editor.handleInput("w\re");
    vi.advanceTimersByTime(100);
    expect(submitted).toHaveLength(1);
    expect(editor.getText()).toBe("q\nw\ne");

    // 3. CJK multiline burst ("第一行\r第二行") never executes line 1.
    editor.setText("");
    clock += 200;
    for (const ch of "第一行\r第二行") {
      editor.handleInput(ch);
      clock += 1;
    }
    vi.advanceTimersByTime(100);
    expect(submitted).toHaveLength(1);
    expect(editor.getText()).toBe("第一行\n第二行");

    // 4. Normal human-speed typing submits immediately with zero timer delay.
    editor.setText("");
    clock += 200;
    for (const ch of "hello") {
      editor.handleInput(ch);
      clock += 80;
    }
    editor.handleInput("\r");
    expect(submitted).toEqual(["echo 1\necho 2", "hello"]);

    // 5. Two-key rollover typing ("ls" + Enter 5ms later with nothing following) submits after short hold.
    clock += 200;
    editor.handleInput("l");
    clock += 80;
    editor.handleInput("s");
    clock += 5;
    editor.handleInput("\r");
    expect(submitted).toHaveLength(2);
    expect(editor.isPasteBurstActive()).toBe(true);
    vi.advanceTimersByTime(30);
    expect(submitted).toEqual(["echo 1\necho 2", "hello", "ls"]);

    // 6. IME commit ("你好世界") followed by human Enter submits cleanly.
    clock += 200;
    editor.handleInput("你好世界");
    clock += 60;
    editor.handleInput("\r");
    expect(submitted).toEqual(["echo 1\necho 2", "hello", "ls", "你好世界"]);

    // 7. Esc arriving during a pending Enter window cancels the pending submit.
    clock += 200;
    editor.handleInput("o");
    clock += 80;
    editor.handleInput("k");
    clock += 4;
    editor.handleInput("\r");
    editor.handleInput("\x1b");
    vi.advanceTimersByTime(100);
    expect(submitted).toHaveLength(4);
    expect(editor.getText()).toBe("ok");
  });

  it("protects short ASCII, CJK, and pending-CR Tab bursts via real StdinBuffer while preserving idle Tab completion and disabled mode", async () => {
    vi.useFakeTimers();
    let clock = 1000;
    const { editor, submitted } = createEditor({
      editorOptions: {
        unbracketedPasteBurst: true,
        now: () => clock,
      },
    });
    editor.setAutocompleteProvider(
      new CombinedAutocompleteProvider([{ name: "help", description: "Show help" }], process.cwd()),
    );
    const stdin = new StdinBuffer();
    stdin.on("data", (chunk: string) => {
      editor.handleInput(chunk);
      clock += 1;
    });

    // Short (<3 char) ASCII + Tab + CR never submits.
    stdin.process("ab\t\r");
    vi.advanceTimersByTime(100);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("ab  \n");

    // CJK + Tab + CR never submits.
    editor.setText("");
    clock += 200;
    stdin.process("中文\t\r");
    vi.advanceTimersByTime(100);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("中文  \n");

    // Pending CR followed immediately by Tab (ASCII and CJK) never submits.
    editor.setText("");
    clock += 200;
    stdin.process("ab\r\t\r");
    vi.advanceTimersByTime(100);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("ab\n  \n");

    editor.setText("");
    clock += 200;
    stdin.process("中文\r\t\r");
    vi.advanceTimersByTime(100);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("中文\n  \n");

    // Idle Tab completion still works after normal typing pauses.
    editor.setText("");
    clock += 200;
    stdin.process("/");
    clock += 80;
    stdin.process("h");
    await vi.advanceTimersByTimeAsync(50);
    clock += 80;
    stdin.process("\t");
    await vi.advanceTimersByTimeAsync(50);
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe("/help ");

    // Disabled paste guard still allows raw Tab + CR to submit synchronously.
    let disabledClock = 1000;
    const disabled = createEditor({
      editorOptions: {
        unbracketedPasteBurst: true,
        now: () => disabledClock,
        env: { [UNBRACKETED_PASTE_GUARD_ENV]: "0" },
      },
    });
    const disabledStdin = new StdinBuffer();
    disabledStdin.on("data", (chunk: string) => {
      disabled.editor.handleInput(chunk);
      disabledClock += 1;
    });
    disabledStdin.process("ab\t\r");
    expect(disabled.submitted).toEqual(["ab"]);
  });

  it("can be disabled via PENGUIN_TUI_PASTE_GUARD env while keeping bracketed paste sanitization", () => {
    for (const disabledValue of ["0", "false", "OFF", "no"]) {
      expect(isUnbracketedPasteGuardEnabled({ [UNBRACKETED_PASTE_GUARD_ENV]: disabledValue })).toBe(
        false,
      );
    }
    expect(isUnbracketedPasteGuardEnabled({})).toBe(true);
    expect(isUnbracketedPasteGuardEnabled({ [UNBRACKETED_PASTE_GUARD_ENV]: "1" })).toBe(true);

    let clock = 1000;
    const { editor, submitted } = createEditor({
      editorOptions: {
        unbracketedPasteBurst: true,
        now: () => clock,
        env: { [UNBRACKETED_PASTE_GUARD_ENV]: "0" },
      },
    });

    // With guard disabled, rapid char-by-char input + Enter submits synchronously.
    for (const ch of "fast") {
      editor.handleInput(ch);
      clock += 1;
    }
    editor.handleInput("\r");
    expect(submitted).toEqual(["fast"]);

    // Bracketed paste sanitization still strips untrusted terminal escape codes.
    editor.handleInput("\x1b[200~safe \x1b]0;evil\x07paste\x1b[201~");
    expect(editor.getText()).toBe("safe paste");
  });
});
