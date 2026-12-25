/**
 * Penguin TUI transcript and theme behavior.
 *
 * Scenarios:
 * - Given an 80x24 turn (banner, user, hidden thinking, Vitest, read_file, answer, editor, footer),
 *   everything fits within 24x80 with reads compressed to path + line count (no source comments),
 *   tests to concise command + one pass count (no repeated description or Ctrl+O rows), and no
 *   truncation; Ctrl+O reveals original Vitest and read_file details.
 * - Given an empty (or notice-only) transcript with a SessionBanner, onboarding displays a
 *   compact text-only Penguin header (zero pixel-art logo, emoji, or box chrome), version, model,
 *   setup guidance for `missing` / `unavailable` states (with and without ready models), and
 *   startup shortcuts in EN/ZH and NO_COLOR; starting a conversation shrinks it to one line, and
 *   clearing restores onboarding cleanly.
 * - Given local default vs remote custom compact banners, user/steering prompts (with timestamps
 *   and trailing-blank cleanup), streaming placeholders, and Markdown blockquotes with leading
 *   blank lines, compact banners stay one line, rhythm stays tight without double blank gaps,
 *   color mode keeps high contrast, and NO_COLOR emits zero ANSI.
 * - Given hidden thinking items (opted into `thinkingVisible: false`), collapsed mode leaves zero
 *   blank gaps and preserves cached line identity across hidden thinking streams; enabling
 *   visibility reveals a quiet indented italic body (non-dim on truecolor/256, dim-italic fallback
 *   on basic 16-color) with a distinct short heading and one restrained Ctrl+T hint.
 * - Given failed commands with `[exit code: 2]` or signal markers, denied/error statuses, and a
 *   `read_file` literally containing `[exit code: 2]`, failures render red `✗` with error rows
 *   (expanding stack frames on Ctrl+O) while `read_file` stays green `✓`.
 * - Given consecutive tools (across hidden thinking) and notices, running tails, bounded elision,
 *   narrow CJK widths, and duplicate-id updates, items stack tightly, fit width, and reconcile.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import { createScreenTheme, type ScreenThemeOptions } from "../src/screen/theme.js";
import { BannerComponent, TranscriptView } from "../src/screen/transcript.js";
import type { ToolRunStatus, TranscriptItem } from "../src/screen/types.js";

function createStubTerminal(columns = 80, rows = 24): Terminal & { send: (data: string) => void } {
  let onInput: ((data: string) => void) | undefined;
  const noop = (): void => {};
  const keys =
    "write moveBy hideCursor showCursor clearLine clearFromCursor clearScreen setTitle setProgress setProgramStatus";
  const base = Object.fromEntries(keys.split(" ").map((k) => [k, noop])) as unknown as Terminal;
  return {
    ...base,
    columns,
    rows,
    kittyProtocolActive: false,
    start: (cb) => void (onInput = cb),
    stop: () => void (onInput = undefined),
    drainInput: async () => {},
    send: (data) => onInput?.(data),
  };
}

const tool = (
  id: string,
  name: string,
  summary: string,
  status: ToolRunStatus = "done",
  output?: string,
): TranscriptItem => ({ id, kind: "tool", name, summary, status, ...(output ? { output } : {}) });

const makeTranscript = (
  color = false,
  locale: "en" | "zh" = "en",
  maxLines = 2000,
  themeOptions?: ScreenThemeOptions,
) =>
  new TranscriptView(
    null,
    {
      theme: createScreenTheme(color, themeOptions),
      copy: getScreenCopy(locale),
      toolsExpanded: false,
      thinkingVisible: false,
      toolCollapseHead: 4,
      toolCollapseTail: 4,
      maxExpandedToolLines: maxLines < 2000 ? Math.max(8, maxLines - 2) : 400,
      maxStoredToolLines: maxLines,
    },
    {
      createFrameBudget: () => ({
        now: () => 0,
        deadlineMs: Number.POSITIVE_INFINITY,
        exhausted: false,
      }),
    },
  );

const expectAll = (text: string, needles: readonly string[]): void => {
  for (const needle of needles) expect(text).toContain(needle);
};
const renderPlain = (view: TranscriptView, width = 80): string =>
  stripTerminalSequences(view.render(width).join("\n"));

const activeScreens: PenguinTuiScreen[] = [];
afterEach(async () => {
  while (activeScreens.length > 0) await activeScreens.pop()!.dispose();
});

describe("TUI transcript layout, theme, and tool summaries", () => {
  it("fits an 80x24 turn (user, Vitest, read_file, answer, editor) cleanly and reveals original details on Ctrl+O", () => {
    const term = createStubTerminal(80, 24);
    const vitestOut = [
      '> @prismshadow/penguin-cli@0.2.22 test\n[WARN] Issue while reading ".npmrc"',
      " RUN  v4.1.12 /repo/packages/cli\n Test Files 0 passed (1)\n      Tests 0 passed (0)",
      " Test Files  1 passed (1)\n      Tests  28 passed (28)\n   Duration  414ms",
    ].join("\n");
    const readOut =
      "/** Internal file header comment */\nexport const PORT = 4123;\nexport function loadConfig() {\n  return { port: PORT };\n}";
    const cmd = "Run CLI tests ($ pnpm --filter @prismshadow/penguin-cli test)";
    const meta = { agent: "default_agent", model: "claude-opus-4", workspace: "/repo/app" };
    const screen = createTuiScreen({
      terminal: term,
      color: false,
      initialState: {
        banner: { ...meta, version: "0.2.22", connection: "http://127.0.0.1:4123", sessionId: "s" },
        items: [
          { id: "u1", kind: "user", text: "Run the CLI tests and inspect config." },
          { id: "th1", kind: "assistant", text: "", thinking: "Let me run vitest and inspect." },
          tool("t1", "exec_command", cmd, "done", vitestOut),
          tool("t2", "read_file", "src/config.ts", "done", readOut),
          {
            id: "a1",
            kind: "assistant",
            thinking: "All checks green.",
            text: "All **28** CLI tests passed after reading `src/config.ts`.",
          },
        ],
        editorPlaceholder: "/ for commands",
        footer: meta,
        thinkingVisible: false,
      },
    });
    activeScreens.push(screen);
    screen.start();

    const lines = screen.getRenderedLines(80);
    const plain = lines.map(stripTerminalSequences).join("\n");
    expect(lines.length).toBeLessThanOrEqual(24);
    for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    expectAll(plain, [
      "Penguin 0.2.22",
      "› Run the CLI tests and inspect config.",
      "$ pnpm --filter @prismshadow/penguin-cli test",
      "... (3 earlier lines, Ctrl+O to expand)",
      "Test Files  1 passed (1)",
      "Tests  28 passed (28)",
      "Duration  414ms",
      "Read src/config.ts (5 lines)",
      "All 28 CLI tests passed after reading src/config.ts.",
      "› / for commands",
    ]);
    expect(plain).not.toMatch(
      /Run CLI tests|Internal file header comment|PORT = 4123|Issue while reading|RUN {2}v4\.1\.12|Let me run vitest|Thinking|127\.0\.0\.1|default_agent|…/,
    );
    const plainLines = lines.map(stripTerminalSequences);
    const dividerIdx = plainLines.findIndex((line) => line.startsWith("─"));
    const transcriptPlain = (dividerIdx === -1 ? plainLines : plainLines.slice(0, dividerIdx)).join(
      "\n",
    );
    expect(transcriptPlain.split("Ctrl+O").length - 1).toBe(1);

    term.send("\x0f");
    const expandedLines = screen.getRenderedLines(80).map(stripTerminalSequences);
    const expanded = expandedLines.join("\n");
    expectAll(expanded, [
      "Run CLI tests",
      "RUN  v4.1.12",
      "Test Files  1 passed (1)",
      "Duration  414ms",
      "/** Internal file header comment */",
      "export function loadConfig()",
    ]);
    const expDivider = expandedLines.findIndex((line) => line.startsWith("─"));
    const expTranscript = (
      expDivider === -1 ? expandedLines : expandedLines.slice(0, expDivider)
    ).join("\n");
    expect(expTranscript.split("Ctrl+O to collapse").length - 1).toBe(1);
  });

  it("shows text-only onboarding and setup guidance on empty state, shrinks to one line on conversation, and restores on clear", () => {
    const view = new TranscriptView(
      {
        version: "0.2.22-3-gabcdef1-dirty",
        agent: "default_agent",
        model: "claude-opus-4 (anthropic)",
        workspace: "/repo/app",
      },
      {
        theme: createScreenTheme(true),
        copy: getScreenCopy("en"),
        toolsExpanded: false,
        thinkingVisible: false,
        toolCollapseHead: 4,
        toolCollapseTail: 4,
        maxExpandedToolLines: 400,
        maxStoredToolLines: 2000,
      },
    );

    const welcomeColored = view.render(80);
    const welcomePlain = stripTerminalSequences(welcomeColored.join("\n"));
    expect(welcomeColored.length).toBeLessThanOrEqual(8);
    expectAll(welcomePlain, [
      "Penguin 0.2.22",
      "claude-opus-4 (anthropic)",
      "/model (Ctrl+L)",
      "/login",
      "/settings",
      "/resume",
      "F1",
    ]);
    // No pixel-art logo, no emoji, no middle dots, no frame boxes around onboarding.
    expect(welcomePlain).not.toMatch(/\p{Extended_Pictographic}|·|[▄▀█▌▐▾┌┐└┘]/u);
    for (const line of welcomeColored) expect(visibleWidth(line)).toBeLessThanOrEqual(80);

    // Notice-only transcript still counts as empty state (no actual conversation yet).
    view.upsertItem({ id: "n0", kind: "notice", text: "Thinking set to high.", tone: "info" });
    expectAll(renderPlain(view, 80), ["claude-opus-4 (anthropic)", "/settings"]);

    // Once an actual conversation turn arrives, onboarding shrinks cleanly to one line.
    view.upsertItem({ id: "u1", kind: "user", text: "Hello Penguin" });
    const afterTurn = renderPlain(view, 80);
    expect(afterTurn).toContain("Penguin 0.2.22");
    expect(afterTurn).not.toContain("claude-opus-4 (anthropic)");
    expect(afterTurn).not.toContain("/settings");
    expect(afterTurn).not.toMatch(/[▄▀█▌▐▾┌┐└┘]/);

    // Clearing the transcript restores onboarding cleanly.
    view.clearItems();
    expectAll(renderPlain(view, 80), ["claude-opus-4 (anthropic)", "/settings"]);

    // Setup missing (no ready models) highlights /login action; with ready models highlights /model & /default.
    view.setBanner({ version: "0.2.22", agent: "default", setup: "missing" });
    const missingPlain = renderPlain(view, 80);
    expectAll(missingPlain, [
      "No model configured",
      "Run /login to connect a provider",
      "/model (Ctrl+L)",
      "F1",
    ]);

    view.setBanner({
      version: "0.2.22",
      agent: "default",
      setup: "missing",
      hasReadyModels: true,
    });
    const missingDefaultPlain = renderPlain(view, 80);
    expectAll(missingDefaultPlain, [
      "No default model",
      "Use /model (Ctrl+L) to choose a model",
      "Use /default to set the Project default",
    ]);

    view.setBanner({
      version: "0.2.22",
      agent: "default",
      model: "deepseek-chat (deepseek)",
      setup: "missing",
      hasReadyModels: true,
    });
    expectAll(renderPlain(view, 80), [
      "Model not configured",
      "deepseek-chat (deepseek)",
      "/model (Ctrl+L)",
    ]);

    // Setup unavailable highlights credentials action, preserves notices, and stays compact after conversation.
    view.setBanner({
      version: "0.2.22",
      agent: "reviewer",
      model: "deepseek-chat (deepseek)",
      remote: true,
      connection: "https://remote.example",
      setup: "unavailable",
      notices: [{ text: "Or set DEEPSEEK_API_KEY in the server environment.", tone: "warning" }],
    });
    const unavailPlain = renderPlain(view, 80);
    expectAll(unavailPlain, [
      "Model unavailable",
      "deepseek-chat (deepseek)",
      "Run /login to add a key, or /model (Ctrl+L)",
      "DEEPSEEK_API_KEY",
      "remote",
      "Agent reviewer",
      "https://remote.example",
    ]);
    // Narrow stacked widths and Chinese NO_COLOR stay within columns with zero ANSI escapes.
    for (const width of [50, 36, 24]) {
      for (const line of view.render(width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
    }

    const zhNoColor = new BannerComponent(
      {
        version: "0.2.22",
        agent: "代码助手",
        model: "deepseek-chat (deepseek)",
        setup: "unavailable",
        hasReadyModels: true,
      },
      createScreenTheme(false),
      getScreenCopy("zh"),
      false,
    );
    const zhWide = zhNoColor.render(80);
    expect(zhWide.join("\n")).not.toContain("\x1b[");
    expectAll(zhWide.join("\n"), [
      "当前模型不可用",
      "/model（Ctrl+L）",
      "/login",
      "/settings",
      "/resume",
      "F1",
    ]);
    for (const width of [40, 26]) {
      const narrow = zhNoColor.render(width);
      expect(narrow.join("\n")).not.toContain("\x1b[");
      for (const line of narrow) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
    }
    zhNoColor.setCompact(true);
    expect(zhNoColor.render(80)[0]).toContain("/login 配置模型");
  });

  it("renders compact one-line banners, crisp user/assistant rhythm, timestamps, and zero ANSI under NO_COLOR", () => {
    const en = getScreenCopy("en");
    const banner = new BannerComponent(
      { version: "0.2.22", agent: "default_agent", connection: "http://127.0.0.1:4123" },
      createScreenTheme(true),
      en,
      true,
    );
    const local = banner.render(80);
    expect(local).toHaveLength(2);
    expectAll(local[0]!, ["\x1b[1;36mPenguin\x1b[0m", "\x1b[2m0.2.22\x1b[0m"]);
    expect(stripTerminalSequences(local[0]!)).toBe("Penguin 0.2.22");
    banner.update({ agent: "default", connection: "localhost:4123" }, en);
    expect(stripTerminalSequences(banner.render(80)[0]!)).toBe("Penguin");

    const remoteZh = new BannerComponent(
      {
        version: "0.2.22",
        agent: "代码助手",
        remote: true,
        connection: "https://remote.example",
        notices: [{ text: "Missing API key", tone: "warning" }],
      },
      createScreenTheme(false),
      getScreenCopy("zh"),
      true,
    ).render(80);
    expect(remoteZh).toEqual([
      "Penguin 0.2.22  远程  Agent 代码助手  https://remote.example",
      "Missing API key",
      "",
    ]);

    const items: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "Explain caching.\n\nBrief.\n\n", timestamp: "14:05" },
      { id: "u2", kind: "user", text: "focus", steering: true },
      { id: "a1", kind: "assistant", text: "\n\n> Quoted.\n\nUse `View`.\n\n" },
      { id: "a2", kind: "assistant", text: "", streaming: true },
    ];
    const colored = makeTranscript(true, "en", 2000, {
      env: { COLORTERM: "truecolor", COLORFGBG: "15;0" },
    });
    colored.setItems(items);
    const cLines = colored.render(80);
    const cOut = cLines.join("\n");
    const cPlain = stripTerminalSequences(cOut);
    const darkSurfaceBg = "\x1b[48;2;48;52;60m";
    expectAll(cOut, [
      `\x1b[1;36m›\x1b[0m${darkSurfaceBg} Explain caching.`,
      "\x1b[2m14:05\x1b[0m",
      `\x1b[1;36m»\x1b[0m${darkSurfaceBg} \x1b[36mSteer:\x1b[0m${darkSurfaceBg} focus`,
      "\x1b[38;2;184;160;240m│ \x1b[39m\x1b[38;2;182;190;214m\x1b[3mQuoted.",
      "\x1b[38;2;134;228;146mView\x1b[39m",
      "\x1b[36m◦\x1b[0m \x1b[2mstreaming\x1b[0m",
    ]);
    expect(cOut).not.toContain("\x1b[1mExplain caching.");
    expect(cOut).not.toContain("\x1b[1mfocus");
    expect(cOut).not.toContain("\x1b[2mQuoted.");
    // Trimmed trailing/leading blanks prevent double-blank rhythm gaps between blocks.
    expect(cPlain).not.toContain("\n\n\n");
    expect(stripTerminalSequences(cLines[0]!)).toMatch(/^ › Explain caching\.\s+14:05 $/);
    expect(visibleWidth(cLines[0]!)).toBe(80);

    // Low-color terminal omits surface background shading while keeping non-bold user rows and accents.
    const lowColor = makeTranscript(true, "en", 2000, { env: { TERM: "vt100" } });
    lowColor.setItems(items);
    const lowLines = lowColor.render(80);
    const lowOut = lowLines.join("\n");
    expectAll(lowOut, [
      "\x1b[1;36m›\x1b[0m Explain caching.",
      "\x1b[2m14:05\x1b[0m",
      "\x1b[1;36m»\x1b[0m \x1b[36mSteer:\x1b[0m focus",
      "\x1b[32mView\x1b[39m",
      "\x1b[36m◦\x1b[0m \x1b[2mstreaming\x1b[0m",
    ]);
    expect(lowOut).not.toMatch(/\x1b\[(?:4[0-8]|10[0-7])(?:;|m)/);
    expect(lowOut).not.toContain("\x1b[1mExplain caching.");
    expect(lowOut).not.toContain("\x1b[1mfocus");
    expect(stripTerminalSequences(lowLines[0]!)).toMatch(/^ › Explain caching\.\s+14:05$/);
    expect(visibleWidth(lowLines[0]!)).toBeLessThanOrEqual(80);

    const plain = makeTranscript();
    plain.setItems(items);
    const pOut = plain.render(80).join("\n");
    expect(pOut).not.toContain("\x1b[");
    expectAll(pOut, ["› Explain caching.", "» Steer: focus", "◦ streaming"]);
  });

  it("hides thinking with zero blank gap, keeps cached line refs while hidden, and reveals readable italic body with one Ctrl+T hint", () => {
    const view = makeTranscript(true, "en", 2000, { colorDepth: "truecolor", appearance: "dark" });
    const th = {
      id: "th",
      kind: "assistant",
      text: "",
      thinking: "Step 1",
      thinkingStreaming: true,
    } as const;
    const items: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "Check layout" },
      th,
      tool("t1", "read_file", "src/app.ts"),
      { id: "a1", kind: "assistant", thinking: "Internal note", text: "Looks good." },
    ];
    view.setItems(items);

    const before = view.render(80);
    expect(stripTerminalSequences(before.join("\n"))).not.toMatch(/Thinking|Step 1|\n\n\n/);
    view.upsertItem({ ...th, thinking: "Step 1\nMore steps..." });
    const after = view.render(80);
    expect(after).toEqual(before);
    for (let i = 0; i < before.length; i += 1) expect(after[i]).toBe(before[i]);

    view.updateRenderOptions({ thinkingVisible: true });
    const revealed = view.render(80).join("\n");
    const revealedPlain = stripTerminalSequences(revealed);
    expect(revealedPlain).toContain("Thinking  Ctrl+T to hide");
    expect(revealedPlain.split("Ctrl+T to hide").length - 1).toBe(1);
    expect(revealed).toContain("\x1b[38;2;182;190;214mThinking\x1b[0m");
    expect(revealed).toContain("\x1b[3;38;2;162;170;194mMore steps...\x1b[0m");
    expect(revealed).not.toContain("\x1b[2;3mMore steps...");

    const basicView = makeTranscript(true, "en", 2000, { colorDepth: "basic", appearance: "dark" });
    basicView.setItems([
      { id: "th", kind: "assistant", text: "", thinking: "Step 1\nMore steps..." },
    ]);
    basicView.updateRenderOptions({ thinkingVisible: true });
    const basicRevealed = basicView.render(80).join("\n");
    expect(basicRevealed).toContain("\x1b[2mThinking\x1b[0m");
    expect(basicRevealed).toContain("\x1b[2;3mMore steps...\x1b[0m");
  });

  it("marks failed commands via [exit code: 2] and statuses without misclassifying read_file", () => {
    const tscFail =
      "> tsc --noEmit\nsrc/app.ts(18,5): error TS2322: bad type\n    at compile (tsc.js:12:4)\n[exit code: 2]";
    const readLiteral = "const m = '[exit code: 2]';\n[exit code: 2]";
    const items: TranscriptItem[] = [
      tool("f1", "exec_command", "exec_command <- $ pnpm typecheck", "done", tscFail),
      tool("f2", "exec_command", "$ sleep 99", "done", "worker\n[terminated by signal SIGKILL]"),
      tool("f3", "exec_command", "$ rm -rf /", "denied"),
      tool("f4", "read_file", "src/missing.ts", "error"),
      tool("ok1", "read_file", "src/session.ts", "done", readLiteral),
      tool("ok2", "exec_command", "pnpm test ($ pnpm test)"),
    ];

    const view = makeTranscript(true, "en", 2000, { colorDepth: "truecolor", appearance: "dark" });
    view.setItems(items);

    const raw = view.render(95).join("\n");
    const plain = stripTerminalSequences(raw);
    expectAll(raw, [
      "\x1b[48;2;56;38;42m",
      "\x1b[38;2;118;224;196msrc/app.ts\x1b[39m",
      "\x1b[1;38;2;243;139;168merror TS2322\x1b[22;39m",
      "\x1b[1;38;2;243;139;168m[exit code: 2]\x1b[22;39m",
      "\x1b[31mfailed\x1b[0m",
      "\x1b[48;2;34;48;42m",
    ]);
    expect(raw).toMatch(
      /\x1b\[1m\$\x1b\[0m(?:\x1b\[48;[0-9;]+m)? \x1b\[38;2;122;186;255mpnpm\x1b\[39m typecheck/,
    );
    expect(raw).toMatch(
      /\x1b\[1mRead\x1b\[0m(?:\x1b\[48;[0-9;]+m)? \x1b\[38;2;118;224;196msrc\/session\.ts\x1b\[39m/,
    );
    expectAll(plain, [
      "$ pnpm typecheck",
      "error TS2322",
      "$ sleep 99",
      "[terminated by signal SIGKILL]",
      "$ rm -rf /",
      "Read src/session.ts (2 lines)",
      "$ pnpm test",
    ]);
    expect(plain).toMatch(/\$ rm -rf \/\s*\n\s*denied/);
    expect(plain).toMatch(/Read src\/missing\.ts\s*\n\s*error/);
    expect(plain).not.toMatch(/at compile \(tsc\.js:12:4\)|exec_command| {2}done/);

    const basicView = makeTranscript(true, "en", 2000, { colorDepth: "basic" });
    basicView.setItems(items);
    expectAll(basicView.render(95).join("\n"), [
      "\x1b[1m$\x1b[0m \x1b[36mpnpm\x1b[39m typecheck",
      "\x1b[1;31m[exit code: 2]\x1b[22;39m",
      "\x1b[31mfailed\x1b[0m",
      "\x1b[1mRead\x1b[0m \x1b[36msrc/session.ts\x1b[39m",
    ]);

    view.updateRenderOptions({ toolsExpanded: true });
    expect(renderPlain(view, 95)).toContain("at compile (tsc.js:12:4)");
    view.updateRenderOptions({ toolsExpanded: false, copy: getScreenCopy("zh") });
    expect(renderPlain(view, 95)).toContain("读取 src/session.ts（2 行）");
  });

  it("stacks consecutive tools and notices, bounds elision and CJK widths, and reconciles updates", () => {
    const view = makeTranscript(false, "zh", 10);
    const longLog = Array.from({ length: 20 }, (_, i) => `log-row-${i + 1}`).join("\n");
    const runOut = "step-1\nstep-2\nstep-3\nstep-4\nstep-5\nstep-6 中文进度完成";
    view.setItems([
      tool("t1", "read_file", "src/a.ts"),
      { id: "th", kind: "assistant", text: "", thinking: "Hidden step" },
      tool("t2", "edit_file", "src/a.ts"),
      tool("t3", "exec_command", "$ task --flag 中文参数", "running", runOut),
      tool("t4", "exec_command", "$ dump-log", "done", longLog),
      { id: "n1", kind: "notice", text: "Resumed.", tone: "info" },
      { id: "n2", kind: "notice", text: "Done.", tone: "success" },
    ]);

    const lines80 = view.render(80);
    const readIdx = lines80.findIndex((l) => l.includes("读取 src/a.ts"));
    const editIdx = lines80.findIndex((l) => l.includes("编辑 src/a.ts"));
    expect(readIdx).toBeGreaterThanOrEqual(0);
    expect(editIdx).toBe(readIdx + 2);
    expect(lines80[readIdx + 1]).toBe("");
    expect(lines80[lines80.indexOf("Resumed.") + 1]).toBe("Done.");
    expectAll(lines80.join("\n"), ["step-5", "step-6 中文进度完成"]);
    expect(lines80.join("\n")).not.toMatch(/step-1|log-row-10/);

    view.updateRenderOptions({ toolsExpanded: true });
    const expanded = view.render(60).join("\n");
    expectAll(expanded, ["log-row-3", "log-row-20", "已省略"]);
    expect(expanded).not.toContain("log-row-10");
    for (const width of [16, 48, 80]) {
      for (const line of view.render(width)) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
    }

    view.setItems([
      { id: "d", kind: "user", text: "a" },
      { id: "d", kind: "user", text: "latest" },
    ]);
    expect(renderPlain(view, 40)).toContain("latest");
    view.upsertItem({ id: "d", kind: "notice", text: "swapped", tone: "muted" });
    expect(renderPlain(view, 40)).toContain("swapped");
  });
});
