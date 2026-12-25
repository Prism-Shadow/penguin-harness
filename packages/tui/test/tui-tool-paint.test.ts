/**
 * Transcript ToolCallComponent syntax highlighting, pre-sanitization, caching, and shared 2ms budget.
 *
 * Scenarios:
 * - Given a realistic `createTuiScreen` frame with `exec_command`, `bash`, JSON output, unified diff
 *   `edit_file`, adjacent read-only `read_file` grouping, and denied status, color mode emits ANSI
 *   syntax/output styling while preserving hints, statuses, grouping, wrapping, and Ctrl+O expansion,
 *   and `NO_COLOR` emits zero ANSI escapes within column bounds.
 * - Given multi-line PEM private keys straddling slice boundaries, tokens/credentials in headers,
 *   origins, and output, terminal escapes/bidi controls, and an 80 KiB line, sanitization and
 *   redaction run before slicing so secrets never leak in color or `NO_COLOR`, collapsed or expanded.
 * - Given multiple tools in one frame with a deterministic clock exceeding 2ms mid-frame, tools share
 *   one per-frame budget, degrade cleanly to redacted plain text without poisoning caches, and upgrade
 *   on the next frame; unchanged tools skip re-highlighting and append-only streams reuse cached lines.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { ToolOutputHighlightCache } from "../src/screen/tool-highlight-cache.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { TranscriptItem } from "../src/screen/types.js";

function createStubTerminal(columns = 88, rows = 28): Terminal & { send: (data: string) => void } {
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

function makeTranscript(
  color: boolean,
  toolsExpanded = false,
  maxStoredToolLines = 200,
): TranscriptView {
  return new TranscriptView(null, {
    theme: createScreenTheme(color, {
      colorDepth: color ? "truecolor" : "none",
      appearance: "dark",
    }),
    copy: getScreenCopy("en"),
    toolsExpanded,
    thinkingVisible: false,
    toolCollapseHead: 3,
    toolCollapseTail: 3,
    maxExpandedToolLines: 40,
    maxStoredToolLines,
  });
}

const activeScreens: PenguinTuiScreen[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  while (activeScreens.length > 0) await activeScreens.pop()!.dispose();
});

describe("TUI transcript tool highlighting, sanitization, caching, and shared 2ms budget", () => {
  it("paints realistic screen ANSI for exec_command, bash, JSON, diff, and preserves hints, status, and grouping", () => {
    vi.stubEnv("FORCE_COLOR", "3");
    vi.stubEnv("COLORFGBG", "15;0");
    // Isolate non-timing semantic styling assertions from cold-start JIT / CPU pressure.
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    const term = createStubTerminal(90, 32);
    const items: TranscriptItem[] = [
      {
        id: "t-exec",
        kind: "tool",
        name: "exec_command",
        summary: "Run TUI tests ($ pnpm --filter @pkg/tui test --run)",
        status: "done",
        output: "Test Files  1 passed (1)\nTests  12 passed (12)\nDuration  180ms",
      },
      {
        id: "t-bash",
        kind: "tool",
        name: "bash",
        summary: 'curl --silent https://api.example.test/status | jq ".ok"',
        status: "done",
        output: '{\n  "ok": true,\n  "count": 3\n}',
      },
      {
        id: "t-diff",
        kind: "tool",
        name: "edit_file",
        summary: "src/app.ts",
        status: "done",
        isDiff: true,
        output:
          "diff --git a/src/app.ts b/src/app.ts\n@@ -1,2 +1,2 @@\n-const oldV = 1;\n+const newV = 2;",
      },
      {
        id: "t-r1",
        kind: "tool",
        name: "read_file",
        summary: "src/a.ts",
        status: "done",
        output: "export const a = 1;",
      },
      {
        id: "t-r2",
        kind: "tool",
        name: "read_file",
        summary: "src/b.ts",
        status: "done",
        output: "export const b = 2;",
      },
      {
        id: "t-deny",
        kind: "tool",
        name: "exec_command",
        summary: "$ rm -rf /tmp/x",
        status: "denied",
      },
    ];
    const screen = createTuiScreen({
      terminal: term,
      color: true,
      initialState: {
        items,
        footer: { agent: "a", model: "m", workspace: "/repo" },
      },
    });
    activeScreens.push(screen);
    screen.start();

    const collapsedLines = screen.getRenderedLines(90);
    const collapsedRaw = collapsedLines.join("\n");
    const collapsedPlain = stripTerminalSequences(collapsedRaw);
    for (const line of collapsedLines) expect(visibleWidth(line)).toBeLessThanOrEqual(90);

    // Command headers, bash flags, diff rows, and Vitest pass summary receive truecolor ANSI.
    expect(collapsedRaw).toContain("\x1b[38;2;");
    expect(collapsedRaw).toMatch(/\x1b\[38;2;[0-9;]+mpnpm\x1b\[39m/);
    expect(collapsedRaw).toMatch(/\x1b\[38;2;[0-9;]+m--filter\x1b\[39m/);
    expect(collapsedRaw).toMatch(/\x1b\[38;2;[0-9;]+mcurl\x1b\[39m/);
    expect(collapsedRaw).toMatch(/\x1b\[38;2;[0-9;]+m--silent\x1b\[39m/);
    const diffRemRow = collapsedLines.find((l) => l.includes("-const oldV = 1;")) ?? "";
    const diffAddRow = collapsedLines.find((l) => l.includes("+const newV = 2;")) ?? "";
    expect(diffRemRow).toMatch(/\x1b\[38;2;[0-9;]+m-const oldV = 1;\x1b\[39m/);
    expect(diffAddRow).toMatch(/\x1b\[38;2;[0-9;]+m\+const newV = 2;\x1b\[39m/);
    expect(collapsedRaw).toMatch(/\x1b\[38;2;[0-9;]+mpassed\x1b\[39m/);

    // Preserves Pi-style `$ ` command, contiguous output, read-only grouping, Ctrl+O hint, and denied status.
    expect(collapsedPlain).toContain("$ pnpm --filter @pkg/tui test --run");
    expect(collapsedPlain).toContain("Tests  12 passed (12)");
    expect(collapsedPlain).toContain("Ctrl+O");
    expect(collapsedPlain).toContain("Read src/a.ts, src/b.ts");
    expect(collapsedPlain).toMatch(/\$ rm -rf \/tmp\/x\s*\n\s*denied/);

    // Ctrl+O reveals expanded JSON, unified diff hunks, TS read_file, separate explanation, and collapse hint.
    term.send("\x0f");
    const expandedLines = screen.getRenderedLines(90);
    const expandedRaw = expandedLines.join("\n");
    const expandedPlain = stripTerminalSequences(expandedRaw);
    for (const line of expandedLines) expect(visibleWidth(line)).toBeLessThanOrEqual(90);
    expect(expandedRaw).toMatch(/\x1b\[38;2;[0-9;]+m"ok"\x1b\[39m/);
    expect(expandedRaw).toMatch(/\x1b\[38;2;[0-9;]+m@@ -1,2 \+1,2 @@\x1b\[39m/);
    expect(expandedRaw).toMatch(/\x1b\[38;2;[0-9;]+mexport\x1b\[39m/);
    expect(expandedPlain).toMatch(/\$ pnpm --filter @pkg\/tui test --run\s*\n\s*Run TUI tests/);
    expect(expandedPlain).toContain("Ctrl+O to collapse");
  });

  it("emits zero ANSI in NO_COLOR mode and wraps long headers and outputs within narrow columns", () => {
    const view = makeTranscript(false, true);
    view.setItems([
      {
        id: "t1",
        kind: "tool",
        name: "bash",
        summary:
          "pnpm --filter @prismshadow/penguin-tui test --reporter=verbose packages/tui/test/tui-tool-paint.test.ts",
        status: "done",
        output:
          '{"status":"ok","message":"a very long JSON payload value that wraps cleanly across narrow columns"}',
      },
    ]);

    const lines = view.render(44);
    const raw = lines.join("\n");
    expect(raw).not.toMatch(/\x1b\[/);
    expect(raw).toContain("$ pnpm --filter");
    expect(raw).toContain('"status":"ok"');
    for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(44);
  });

  it("sanitizes controls, bounds huge lines, and redacts multi-line secrets before slicing", () => {
    const secretJwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF1234567890xyz";
    const secretKey = "sk-ant-api03-verysecretvalue1234567890";
    const pemLines = [
      "line-0-start",
      "line-1-before-pem",
      "-----BEGIN RSA PRIVATE KEY-----",
      "MIIE_SECRET_PEM_BODY_LINE_ONE_SHOULD_VANISH",
      "MIIE_SECRET_PEM_BODY_LINE_TWO_SHOULD_VANISH",
      "-----END RSA PRIVATE KEY-----",
      ...Array.from({ length: 12 }, (_, i) => `middle-row-${i}`),
      `Authorization: Bearer ${secretJwt}`,
      `\x1b[31m\x1b]0;pwned\x07\u202e${"A".repeat(80_000)}`,
    ];

    for (const color of [true, false]) {
      const view = makeTranscript(color, true, 8);
      view.setItems([
        {
          id: "sec",
          kind: "tool",
          name: "exec_command",
          origin: `worker token=${secretKey}`,
          summary: `curl -H "Authorization: Bearer ${secretJwt}" https://user:hunter2secret@api.test`,
          status: "done",
          output: pemLines.join("\n"),
        },
      ]);

      const lines = view.render(80);
      const raw = lines.join("\n");
      const plain = stripTerminalSequences(raw);

      if (!color) expect(raw).not.toMatch(/\x1b\[/);
      expect(plain).not.toContain("MIIE_SECRET_PEM_BODY");
      expect(plain).not.toContain(secretJwt);
      expect(plain).not.toContain(secretKey);
      expect(plain).not.toContain("hunter2secret");
      expect(plain).not.toContain("pwned");
      expect(plain).not.toContain("\u202e");
      expect(plain).toContain("[REDACTED PRIVATE KEY]");
      expect(plain).toContain("[REDACTED]");
      expect(plain).toContain("omitted");
      expect(plain.length).toBeLessThan(20_000);
      for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(80);
    }
  });

  it("shares one 2ms per-frame highlighter budget across tools, degrades to redacted plain text, and upgrades next frame", () => {
    let calls = 0;
    const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => {
      calls += 1;
      if (calls === 1) return 100; // Shared budget start -> deadline = 102ms
      if (calls <= 12) return 100.5; // Tool 1 fits inside the shared 2ms budget
      return 103; // Budget expires mid-frame; later tools must NOT start a fresh 2ms budget
    });

    const view = makeTranscript(true, true);
    const leakedToken = "ghp_1234567890abcdef1234567890abcdef";
    view.setItems([
      {
        id: "t1",
        kind: "tool",
        name: "exec_command",
        summary: "$ echo first",
        status: "done",
        output: '{\n  "first": 1\n}',
      },
      {
        id: "t2",
        kind: "tool",
        name: "exec_command",
        summary: "$ echo second",
        status: "done",
        output: '{\n  "second": 2\n}',
      },
      {
        id: "t3",
        kind: "tool",
        name: "exec_command",
        summary: "$ echo third",
        status: "done",
        output: `{"third": 3, "token": "${leakedToken}"}`,
      },
    ]);

    const frame1 = view.render(80);
    const firstJsonRow = frame1.find((l) => stripTerminalSequences(l).includes('"first"'))!;
    const thirdJsonRow = frame1.find((l) => stripTerminalSequences(l).includes('"third"'))!;
    expect(firstJsonRow).toContain("\x1b[38;2;");
    expect(thirdJsonRow).not.toMatch(/\x1b\[38;2;/);
    expect(thirdJsonRow).toMatch(/\x1b\[48;2;/);
    expect(thirdJsonRow).not.toContain(leakedToken);
    expect(thirdJsonRow).toContain("[REDACTED]");

    // Next frame gets a fresh 2ms budget and upgrades previously degraded Tool 3 cleanly.
    nowSpy.mockReturnValue(200);
    view.invalidate();
    const frame2 = view.render(80);
    const upgradedThirdRow = frame2.find((l) => stripTerminalSequences(l).includes('"third"'))!;
    expect(upgradedThirdRow).toContain("\x1b[38;2;");
    expect(stripTerminalSequences(upgradedThirdRow)).toContain("[REDACTED]");
  });

  it("reuses append-only cached lines and skips re-highlighting unchanged tools", () => {
    // Isolate cache-hit assertions from real-clock 2ms budget degradation under CPU pressure.
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    const windowSpy = vi.spyOn(ToolOutputHighlightCache.prototype, "highlightVisibleWindow");
    const view = makeTranscript(true, true);
    const unchanged: TranscriptItem = {
      id: "t1",
      kind: "tool",
      name: "read_file",
      summary: "src/config.ts",
      status: "done",
      output: "export const a = 1;\nexport const b = 2;",
    };
    view.setItems([
      unchanged,
      {
        id: "t2",
        kind: "tool",
        name: "exec_command",
        summary: "$ vitest run",
        status: "running",
        output: "PASS src/a.test.ts\nPASS src/b.test.ts\nPASS src/c.test.ts",
      },
    ]);

    view.render(80);
    expect(windowSpy).toHaveBeenCalledTimes(2);
    windowSpy.mockClear();

    // Append-only update to t2: t1 must not be re-highlighted, and t2 hits cache for first 3 lines.
    view.upsertItem({
      id: "t2",
      kind: "tool",
      name: "exec_command",
      summary: "$ vitest run",
      status: "running",
      output:
        "PASS src/a.test.ts\nPASS src/b.test.ts\nPASS src/c.test.ts\nPASS src/d.test.ts\nPASS src/e.test.ts",
    });
    view.render(80);
    expect(windowSpy).toHaveBeenCalledTimes(1);
    const appendResult = windowSpy.mock.results[0]!.value as ReturnType<
      ToolOutputHighlightCache["highlightVisibleWindow"]
    >;
    expect(appendResult.stats.cacheHits).toBe(3);
    expect(appendResult.stats.highlightedCount).toBe(2);

    // Adding a third item triggers a full snapshot rebuild, yet unchanged t1 & t2 still hit component cache.
    windowSpy.mockClear();
    view.upsertItem({ id: "n1", kind: "notice", text: "done" });
    view.render(80);
    expect(windowSpy).toHaveBeenCalledTimes(0);
  });
});
