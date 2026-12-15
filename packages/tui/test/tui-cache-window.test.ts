import { describe, expect, it } from "vitest";
import { createHighlightBudget } from "../src/screen/markdown/highlight.js";
import {
  createToolHighlightPalette,
  highlightToolOutputLine,
  type ToolThemeLike,
} from "../src/screen/tool-highlight.js";
import { ToolOutputHighlightCache } from "../src/screen/tool-highlight-cache.js";
import { REDACTED_PEM_BLOCK } from "../src/screen/tool-redact.js";

const COLOR_THEME: ToolThemeLike = {
  colorEnabled: true,
  colorDepth: "truecolor",
  appearance: "dark",
};

const NO_COLOR_THEME: ToolThemeLike = {
  colorEnabled: false,
  colorDepth: "none",
  appearance: "dark",
};

describe("ToolOutputHighlightCache visible-window fixes", () => {
  it("redacts raw multi-line PEM blocks in color and NO_COLOR modes while preserving line indices", () => {
    const rawPem = [
      "-----BEGIN PRIVATE KEY-----",
      "FAKEKEYBYTES",
      "-----END PRIVATE KEY-----",
      "after = ok",
    ];

    for (const theme of [COLOR_THEME, NO_COLOR_THEME]) {
      const cache = new ToolOutputHighlightCache();
      const full = cache.highlightVisibleWindow(
        rawPem,
        { start: 0, end: 3 },
        { toolName: "exec_command" },
        theme,
      );
      expect(full.start).toBe(0);
      expect(full.end).toBe(3);
      expect(full.lines).toHaveLength(3);
      for (const line of full.lines) {
        expect(line).toContain(REDACTED_PEM_BLOCK);
        expect(line).not.toContain("FAKEKEYBYTES");
        expect(line).not.toContain("BEGIN PRIVATE KEY");
        expect(line).not.toContain("END PRIVATE KEY");
      }

      // Only the middle secret body line is visible.
      const middle = cache.highlightVisibleWindow(
        rawPem,
        { start: 1, end: 2 },
        { toolName: "exec_command" },
        theme,
      );
      expect(middle.start).toBe(1);
      expect(middle.end).toBe(2);
      expect(middle.lines).toHaveLength(1);
      expect(middle.lines[0]).toContain(REDACTED_PEM_BLOCK);
      expect(middle.lines[0]).not.toContain("FAKEKEYBYTES");

      // Line after END marker is outside the PEM block and preserved at index 3.
      const after = cache.highlightVisibleWindow(
        rawPem,
        { start: 3, end: 4 },
        { toolName: "exec_command" },
        theme,
      );
      expect(after.lines).toHaveLength(1);
      expect(after.lines[0]).toContain("after");
      expect(after.lines[0]).not.toContain(REDACTED_PEM_BLOCK);
    }
  });

  it("handles ANSI-wrapped raw PEM headers and keeps preSanitized:true as fast trusted path", () => {
    const cache = new ToolOutputHighlightCache();
    const ansiPem = [
      "\x1b[31m-----BEGIN RSA PRIVATE KEY-----\x1b[0m",
      "SECRET_BODY_LINE",
      "\x1b[31m-----END RSA PRIVATE KEY-----\x1b[0m",
    ];
    const middle = cache.highlightVisibleWindow(
      ansiPem,
      { start: 1, end: 2 },
      { toolName: "exec_command" },
      NO_COLOR_THEME,
    );
    expect(middle.lines).toEqual([REDACTED_PEM_BLOCK]);

    // Caller preSanitized:true trusts already-sanitized input without scanning PEM spans.
    const trusted = cache.highlightVisibleWindow(
      ["-----BEGIN PRIVATE KEY-----", "TRUSTED_LINE", "-----END PRIVATE KEY-----"],
      { start: 1, end: 2 },
      { toolName: "exec_command", preSanitized: true },
      NO_COLOR_THEME,
    );
    expect(trusted.lines).toEqual(["TRUSTED_LINE"]);
  });

  it("recomputes TS stateful highlight when earlier rows change and start > 0", () => {
    const cache = new ToolOutputHighlightCache();
    const palette = createToolHighlightPalette(COLOR_THEME);
    const lines = ["/*", "const x = 123;", "*/"];

    const initial = cache.highlightVisibleWindow(
      lines,
      { start: 0, end: 3 },
      { mode: "ts" },
      palette,
    );
    expect(initial.lines[1]).toBe(palette.comment("const x = 123;"));

    // Unchanged prefix still hits slot cache for [1, 2).
    const hit = cache.highlightVisibleWindow(lines, { start: 1, end: 2 }, { mode: "ts" }, palette);
    expect(hit.lines[0]).toBe(palette.comment("const x = 123;"));
    expect(hit.stats.cacheHits).toBe(1);

    // Replace row 0 with single-line comment and draw [1, 2): comment color must NOT persist.
    const edited = ["//", "const x = 123;", "*/"];
    const updated = cache.highlightVisibleWindow(
      edited,
      { start: 1, end: 2 },
      { mode: "ts" },
      palette,
    );
    const expectedCode = highlightToolOutputLine(
      "const x = 123;",
      { mode: "ts", preSanitized: true },
      palette,
      "",
    ).line;
    expect(updated.lines[0]).toBe(expectedCode);
    expect(updated.lines[0]).not.toBe(palette.comment("const x = 123;"));
    expect(updated.stats.cacheHits).toBe(0);
    expect(updated.stats.highlightedCount).toBe(1);

    // Re-opening /* at row 0 must switch [1, 2) back to comment color.
    const reopened = cache.highlightVisibleWindow(
      ["/*", "const x = 123;", "*/"],
      { start: 1, end: 2 },
      { mode: "ts" },
      palette,
    );
    expect(reopened.lines[0]).toBe(palette.comment("const x = 123;"));
  });

  it("propagates multi-row prefix edits across TS, Python, JSON, and respects exhausted budgets", () => {
    const palette = createToolHighlightPalette(COLOR_THEME);

    // Multi-row cascade: row 0 changes while row 1 is unchanged and viewport starts at row 2.
    const tsCache = new ToolOutputHighlightCache();
    tsCache.highlightVisibleWindow(
      ["/*", "middle", "const n = 42;", "*/"],
      { start: 0, end: 4 },
      { mode: "ts", preSanitized: true },
      palette,
    );
    const tsAfter = tsCache.highlightVisibleWindow(
      ["//", "middle", "const n = 42;", "*/"],
      { start: 2, end: 3 },
      { mode: "ts", preSanitized: true },
      palette,
    );
    expect(tsAfter.lines[0]).toBe(
      highlightToolOutputLine("const n = 42;", { mode: "ts", preSanitized: true }, palette, "")
        .line,
    );

    // Python triple-quoted string edit above viewport.
    const pyCache = new ToolOutputHighlightCache();
    pyCache.highlightVisibleWindow(
      ['"""', "def f():", '"""'],
      { start: 0, end: 3 },
      { mode: "python", preSanitized: true },
      palette,
    );
    const pyAfter = pyCache.highlightVisibleWindow(
      ["# note", "def f():", '"""'],
      { start: 1, end: 2 },
      { mode: "python", preSanitized: true },
      palette,
    );
    expect(pyAfter.lines[0]).toBe(
      highlightToolOutputLine("def f():", { mode: "python", preSanitized: true }, palette, "").line,
    );

    // JSONC block comment edit above viewport.
    const jsonCache = new ToolOutputHighlightCache();
    jsonCache.highlightVisibleWindow(
      ["/*", '{"a": 1}', "*/"],
      { start: 0, end: 3 },
      { mode: "json", preSanitized: true },
      palette,
    );
    const jsonAfter = jsonCache.highlightVisibleWindow(
      ["// ok", '{"a": 1}', "*/"],
      { start: 1, end: 2 },
      { mode: "json", preSanitized: true },
      palette,
    );
    expect(jsonAfter.lines[0]).toBe(
      highlightToolOutputLine('{"a": 1}', { mode: "json", preSanitized: true }, palette, "").line,
    );

    // Exhausted budget with start > 0 must degrade safely instead of returning stale comment color.
    const budgetCache = new ToolOutputHighlightCache();
    budgetCache.highlightVisibleWindow(
      ["/*", "const y = 7;", "*/"],
      { start: 0, end: 3 },
      { mode: "ts", preSanitized: true },
      palette,
    );
    const degraded = budgetCache.highlightVisibleWindow(
      ["//", "const y = 7;", "*/"],
      { start: 1, end: 2 },
      { mode: "ts", preSanitized: true },
      palette,
      createHighlightBudget(0),
    );
    expect(degraded.lines).toEqual(["const y = 7;"]);
    expect(degraded.stats.budgetDegradedCount).toBe(1);
    expect(degraded.stats.cacheHits).toBe(0);
  });
});
