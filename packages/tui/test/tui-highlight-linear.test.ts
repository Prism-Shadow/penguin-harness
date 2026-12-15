import { afterEach, describe, expect, it, vi } from "vitest";

const pathCheckStats = vi.hoisted(() => ({
  calls: 0,
  totalChars: 0,
  reset() {
    this.calls = 0;
    this.totalChars = 0;
  },
}));

vi.mock("../src/screen/markdown/highlight.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/screen/markdown/highlight.js")>();
  return {
    ...actual,
    isLikelyPathToken: (token: string): boolean => {
      pathCheckStats.calls += 1;
      pathCheckStats.totalChars += token.length;
      return actual.isLikelyPathToken(token);
    },
  };
});

import { createHighlightBudget } from "../src/screen/markdown/highlight.js";
import {
  createToolHighlightPalette,
  highlightPathText,
  highlightToolOutputLine,
  highlightToolTarget,
  inferLanguageFromPath,
  isLikelyJsonLine,
  resolveToolOutputMode,
} from "../src/screen/tool-highlight.js";

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g;
const stripAnsi = (s: string): string => s.replace(ANSI_RE, "");

const palette = createToolHighlightPalette({
  colorEnabled: true,
  colorDepth: "truecolor",
  appearance: "dark",
});

afterEach(() => {
  pathCheckStats.reset();
  vi.restoreAllMocks();
});

describe("tool-highlight linear complexity", () => {
  it("scans pathological ':' and '=' lines without quadratic path-token rescans", () => {
    for (const ch of [":", "="] as const) {
      for (const n of [2_000, 6_000, 12_000]) {
        pathCheckStats.reset();
        const line = ch.repeat(n);
        const execSpy = vi.spyOn(RegExp.prototype, "exec");
        const budget = createHighlightBudget(2, () => 0);

        const res = highlightToolOutputLine(line, { toolName: "exec_command" }, palette, "", {
          budget,
        });

        expect(res.line).toBe(line);
        expect(res.budgetDegraded).toBe(false);
        expect(res.lengthBounded).toBe(false);
        expect(pathCheckStats.calls).toBe(0);
        expect(pathCheckStats.totalChars).toBe(0);
        expect(execSpy.mock.calls.length).toBeLessThanOrEqual(32);
        execSpy.mockRestore();
      }
    }
  });

  it("checks each delimited token span at most once even when path-like characters appear", () => {
    const cases = [
      ":".repeat(6_000) + "." + ":".repeat(5_999),
      "=".repeat(6_000) + "." + "=".repeat(5_999),
      "a:b=c:".repeat(2_000),
      "k=v=k=v=".repeat(1_500),
      "0::".repeat(4_000),
      "--flag=" + ":".repeat(6_000),
      "-/".repeat(4_000),
      "@scope/" + "a:b=".repeat(2_000),
      "https://" + "a:b=".repeat(2_000) + "/file.ts",
    ];

    for (const line of cases) {
      pathCheckStats.reset();
      const res = highlightToolOutputLine(line, { toolName: "exec_command" }, palette, "", {
        budget: createHighlightBudget(2, () => 0),
      });

      expect(stripAnsi(res.line)).toBe(line);
      expect(res.budgetDegraded).toBe(false);
      expect(pathCheckStats.calls).toBeLessThanOrEqual(2);
      expect(pathCheckStats.totalChars).toBeLessThanOrEqual(line.length);
    }

    // URLs must not have their tail re-scanned and highlighted as a local path.
    const url = "https://" + "a:b=".repeat(1_000) + "/src/app.ts";
    pathCheckStats.reset();
    const urlRes = highlightToolOutputLine(url, { toolName: "exec_command" }, palette);
    expect(urlRes.line).toBe(url);
    expect(pathCheckStats.calls).toBe(1);
    expect(pathCheckStats.totalChars).toBe(url.length);
  });

  it("handles pathological unclosed quotes, error prefixes, numbers, JSON keys, and search targets linearly", () => {
    const unclosedDouble = '"' + '\\"'.repeat(4_000);
    const unclosedSingle = "'" + "\\'".repeat(4_000);
    const longErrorSpace = "error" + " ".repeat(8_000);
    const longUpper = "A".repeat(8_000);
    const longNumFail = "0".repeat(8_000) + "z";
    const longQuotedNonJson = '"' + "a".repeat(8_000) + '"' + " ".repeat(2_000);

    for (const line of [
      unclosedDouble,
      unclosedSingle,
      longErrorSpace,
      longUpper,
      longNumFail,
      longQuotedNonJson,
    ]) {
      pathCheckStats.reset();
      const execSpy = vi.spyOn(RegExp.prototype, "exec");
      const res = highlightToolOutputLine(line, { toolName: "exec_command" }, palette, "", {
        budget: createHighlightBudget(2, () => 0),
      });
      expect(stripAnsi(res.line)).toBe(line);
      expect(pathCheckStats.totalChars).toBeLessThanOrEqual(line.length);
      expect(execSpy.mock.calls.length).toBeLessThanOrEqual(32);
      execSpy.mockRestore();
    }

    // Formerly O(n²) backtracking in SEARCH_SCOPED_RE on trailing spaces without `(`.
    const execSpy = vi.spyOn(RegExp.prototype, "exec");
    const longSearch = "a" + " ".repeat(6_000);
    const styledSearch = highlightToolTarget("search", longSearch, palette, {
      preSanitized: true,
    });
    expect(stripAnsi(styledSearch)).toBe(longSearch);
    expect(styledSearch).toBe(palette.string(longSearch));
    const longSearchWithParen = "a" + " ".repeat(6_000) + "(b)";
    const styledWithParen = highlightToolTarget("search", longSearchWithParen, palette, {
      preSanitized: true,
    });
    expect(stripAnsi(styledWithParen)).toBe(longSearchWithParen);
    expect(execSpy.mock.calls.length).toBeLessThanOrEqual(32);
    execSpy.mockRestore();

    // Right-to-left location splitting avoids scanning long prefixes with lazy regexes.
    const longPath = "a" + ":".repeat(6_000) + ":12:3";
    const styledPath = highlightPathText(longPath, palette);
    expect(stripAnsi(styledPath)).toBe(longPath);
    expect(styledPath).toContain(palette.number("12"));
    expect(styledPath).toContain(palette.number("3"));
    expect(inferLanguageFromPath("src/app.ts:42:7")).toBe("ts");
    expect(inferLanguageFromPath("src/app.py(12,3)")).toBe("python");

    expect(isLikelyJsonLine('"' + "a".repeat(8_000) + '"' + " ".repeat(1_000))).toBe(false);
    expect(isLikelyJsonLine('"' + "a".repeat(8_000) + '"  : 1')).toBe(true);
  });

  it("degrades deterministically under a synthetic budget clock on long lines", () => {
    let ticks = 0;
    const clock = (): number => {
      ticks += 1;
      return ticks;
    };
    const budget = createHighlightBudget(3, clock);
    const line = ":".repeat(12_000);

    const res = highlightToolOutputLine(line, { toolName: "exec_command" }, palette, "", {
      budget,
    });

    expect(res.budgetDegraded).toBe(true);
    expect(budget.exhausted).toBe(true);
    expect(stripAnsi(res.line)).toBe(line);
    expect(ticks).toBeLessThanOrEqual(5);
    expect(pathCheckStats.calls).toBe(0);
  });

  it("preserves semantic highlighting around '=', ':', '/', numbers, errors, and scoped search targets", () => {
    const flagPath = highlightToolOutputLine(
      "run --config=src/app.ts:12:3",
      { toolName: "exec_command" },
      palette,
    );
    expect(flagPath.line).toBe(
      `run ${palette.flag("--config")}=${palette.path("src/app.ts")}${palette.operator(":")}${palette.number("12")}${palette.operator(":")}${palette.number("3")}`,
    );

    const leadFlagPath = highlightToolOutputLine(
      "--config=src/app.ts",
      { toolName: "exec_command" },
      palette,
    );
    expect(leadFlagPath.line).toBe(`${palette.flag("--config")}=${palette.path("src/app.ts")}`);

    const kvLine = highlightToolOutputLine(
      "status=PASS count=42ms 10KiB/s pct=10%foo hex=0xdead err=TypeError",
      { toolName: "exec_command" },
      palette,
    );
    expect(kvLine.line).toContain(palette.passStrong("PASS"));
    expect(kvLine.line).toContain(palette.number("42ms"));
    expect(kvLine.line).toContain(palette.number("10KiB/s"));
    expect(kvLine.line).toContain(`${palette.number("10")}%foo`);
    expect(kvLine.line).toContain(palette.number("0xdead"));
    expect(kvLine.line).toContain(palette.failStrong("TypeError"));

    const errLine = highlightToolOutputLine(
      "error TS2322 ERR_ENOENT NullPointerException Error TypeError_2 error: failed",
      { toolName: "exec_command" },
      palette,
    );
    expect(errLine.line).toContain(palette.failStrong("error TS2322"));
    expect(errLine.line).toContain(palette.failStrong("ERR_ENOENT"));
    expect(errLine.line).toContain(palette.failStrong("NullPointerException"));
    expect(errLine.line).toContain(" Error TypeError_2 ");
    expect(errLine.line).toContain(palette.failStrong("error:"));
    expect(errLine.line).toContain(palette.fail("failed"));

    expect(highlightToolTarget("search", "foo (src/app.ts:12)", palette)).toBe(
      `${palette.string("foo")}${palette.operator(" (")}${palette.path("src/app.ts")}${palette.operator(":")}${palette.number("12")}${palette.operator(")")}`,
    );
    expect(
      highlightToolTarget("search", "foo   (src/app.ts:12)", palette, { preSanitized: true }),
    ).toBe(
      `${palette.string("foo")}${palette.operator("   (")}${palette.path("src/app.ts")}${palette.operator(":")}${palette.number("12")}${palette.operator(")")}`,
    );
    expect(highlightToolTarget("search", " (foo)", palette, { preSanitized: true })).toBe(
      palette.string(" (foo)"),
    );
  });
});

describe("read_file six-wide padStart line gutter support", () => {
  it("highlights real read_file tab gutters after sanitization to two spaces", () => {
    const res = highlightToolOutputLine(
      "     1\tconst answer = 42;",
      { toolName: "read_file", summary: "Read packages/tui/src/app.ts" },
      palette,
    );
    expect(stripAnsi(res.line)).toBe("     1  const answer = 42;");
    expect(res.line.startsWith(`${palette.muted("     1")}  `)).toBe(true);
    expect(res.line).toContain(palette.keyword("const"));
    expect(res.line).toContain(palette.number("42"));
    expect(res.line).not.toContain(palette.number("1"));
  });

  it("preserves code indentation, 6+/7+ digit line numbers, empty lines, and leading pipe chars", () => {
    const indented = highlightToolOutputLine(
      "    42\t  return x;",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
    );
    expect(stripAnsi(indented.line)).toBe("    42    return x;");
    expect(indented.line.startsWith(`${palette.muted("    42")}    `)).toBe(true);
    expect(indented.line).toContain(palette.keyword("return"));

    const sixDigits = highlightToolOutputLine(
      "123456\tconst y = 1;",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
    );
    expect(sixDigits.line.startsWith(`${palette.muted("123456")}  `)).toBe(true);
    expect(sixDigits.line).toContain(palette.keyword("const"));

    const sevenDigits = highlightToolOutputLine(
      "1234567\tconst z = 2;",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
    );
    expect(sevenDigits.line.startsWith(`${palette.muted("1234567")}  `)).toBe(true);
    expect(sevenDigits.line).toContain(palette.keyword("const"));

    const emptyCode = highlightToolOutputLine(
      "     7\t",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
    );
    expect(emptyCode.line).toBe(`${palette.muted("     7")}  `);

    // Leading `|` in file content must not be misread as a pipe gutter separator.
    const pipeContent = highlightToolOutputLine(
      "     1\t| const x = 1;",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
    );
    expect(pipeContent.line.startsWith(`${palette.muted("     1")}  |`)).toBe(true);
    expect(pipeContent.line).toContain(palette.keyword("const"));
  });

  it("supports preSanitized tab and two-space gutters across languages and preserves multiline state", () => {
    const rawTab = highlightToolOutputLine(
      "     1\tdef greet():",
      { toolName: "read_file", summary: "Read src/app.py" },
      palette,
      "",
      { preSanitized: true },
    );
    expect(rawTab.line.startsWith(`${palette.muted("     1")}\t`)).toBe(true);
    expect(rawTab.line).toContain(palette.keyword("def"));

    const jsonRead = highlightToolOutputLine(
      '     1\t{"ok": true}',
      { toolName: "read_file", summary: "Read package.json" },
      palette,
    );
    expect(jsonRead.line.startsWith(`${palette.muted("     1")}  `)).toBe(true);
    expect(jsonRead.line).toContain(palette.key('"ok"'));

    const autoReadUpper = highlightToolOutputLine(
      "     1\tERROR: boom",
      { toolName: "read_file", summary: "Read notes.txt" },
      palette,
    );
    expect(autoReadUpper.line.startsWith(`${palette.muted("     1")}  `)).toBe(true);
    expect(autoReadUpper.line).toContain(`${palette.failStrong("ERROR")}:`);

    const autoReadLower = highlightToolOutputLine(
      "     1\terror: boom",
      { toolName: "read_file", summary: "Read notes.txt" },
      palette,
    );
    expect(autoReadLower.line.startsWith(`${palette.muted("     1")}  `)).toBe(true);
    expect(autoReadLower.line).toContain(palette.failStrong("error:"));

    const line1 = highlightToolOutputLine(
      "     1\t/* block start",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
      "",
    );
    expect(line1.state).toBe("*/");
    const line2 = highlightToolOutputLine(
      "     2\tstill comment */ const done = true;",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
      line1.state,
    );
    expect(line2.state).toBe("");
    expect(line2.line.startsWith(`${palette.muted("     2")}  `)).toBe(true);
    expect(line2.line).toContain(palette.comment("still comment */"));
    expect(line2.line).toContain(palette.keyword("const"));
  });

  it("keeps legacy pipe/colon gutters working and ignores non-6-wide space prefixes", () => {
    const pipeGutter = highlightToolOutputLine(
      "   1 | const a = 1;",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
    );
    expect(pipeGutter.line.startsWith(`${palette.muted("   1")}${palette.operator(" | ")}`)).toBe(
      true,
    );
    expect(pipeGutter.line).toContain(palette.keyword("const"));

    const colonGutter = highlightToolOutputLine(
      "12: const b = 2;",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
    );
    expect(colonGutter.line.startsWith(`${palette.muted("12")}${palette.operator(": ")}`)).toBe(
      true,
    );

    // 4-wide space-padded number is not a six-wide read_file gutter.
    const notSixWide = highlightToolOutputLine(
      "  12  const x = 1;",
      { toolName: "read_file", summary: "Read src/app.ts" },
      palette,
    );
    expect(notSixWide.line.startsWith(palette.muted("  12"))).toBe(false);
    expect(notSixWide.line).toContain(palette.number("12"));
  });
});

describe("exec_command exit trailers after inferred json mode", () => {
  it("preserves explicit failure/success/signal trailer coloring for exec_command in inferred json mode without affecting read_file", () => {
    const sampleLines = ['{"ok": false}', "[exit code: 7]"];
    const inferredMode = resolveToolOutputMode({ toolName: "exec_command" }, sampleLines);
    expect(inferredMode).toBe("json");

    const execJsonCtx = { toolName: "exec_command", mode: inferredMode } as const;
    const jsonLine = highlightToolOutputLine('{"ok": false}', execJsonCtx, palette);
    expect(jsonLine.line).toContain(palette.key('"ok"'));

    const failTrailer = highlightToolOutputLine("[exit code: 7]", execJsonCtx, palette);
    expect(failTrailer.line).toBe(palette.failStrong("[exit code: 7]"));
    expect(failTrailer.state).toBe("");

    const okTrailer = highlightToolOutputLine("[exit code: 0]", execJsonCtx, palette);
    expect(okTrailer.line).toBe(palette.pass("[exit code: 0]"));

    const signalTrailer = highlightToolOutputLine(
      "[terminated by signal SIGKILL]",
      execJsonCtx,
      palette,
    );
    expect(signalTrailer.line).toBe(palette.failStrong("[terminated by signal SIGKILL]"));

    // Styling-only contract: output highlighting never synthesizes header status metadata.
    expect(Object.keys(failTrailer).sort()).toEqual([
      "budgetDegraded",
      "lengthBounded",
      "line",
      "state",
    ]);

    // `read_file` content matching trailer text must not be styled as command exit trailers.
    const readJsonCtx = { toolName: "read_file", summary: "Read data.json" } as const;
    expect(resolveToolOutputMode(readJsonCtx)).toBe("json");
    for (const text of ["[exit code: 7]", "[exit code: 0]", "[terminated by signal SIGKILL]"]) {
      const readJsonRes = highlightToolOutputLine(text, readJsonCtx, palette);
      expect(readJsonRes.line).not.toBe(palette.failStrong(text));
      expect(readJsonRes.line).not.toBe(palette.pass(text));

      const readAutoRes = highlightToolOutputLine(
        `     1\t${text}`,
        { toolName: "read_file", summary: "Read notes.txt" },
        palette,
      );
      expect(readAutoRes.line).not.toContain(palette.failStrong(text));
      expect(readAutoRes.line).not.toContain(palette.pass(text));
    }
  });
});
