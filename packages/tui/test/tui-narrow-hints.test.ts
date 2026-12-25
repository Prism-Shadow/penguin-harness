/**
 * Focused tests for narrow-width tool expand hints and honest omission copy in TranscriptView.
 *
 * Scenarios:
 * - >3-row truncated command with a single output line (`passed`) at 48/60 cols still shows a
 *   compact `Ctrl+O` expand hint on the first tool in a run and deduplicates subsequent tools.
 * - Visual wrap overflow (`droppedVisualLines > 0`) and noncontiguous failure/diff omissions
 *   render generic localized folded hints without mixing logical + visual counts.
 * - Simple contiguous shell tail keeps exact `earlier lines` counts (with per-run Ctrl+O dedup).
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { ScreenLocale, TranscriptItem } from "../src/screen/types.js";

function makeView(locale: ScreenLocale = "en"): TranscriptView {
  return new TranscriptView(null, {
    theme: createScreenTheme(false, { colorDepth: "none", appearance: "dark" }),
    copy: getScreenCopy(locale),
    toolsExpanded: false,
    thinkingVisible: false,
    toolCollapseHead: 4,
    toolCollapseTail: 5,
    maxExpandedToolLines: 200,
    maxStoredToolLines: 1000,
  });
}

function renderPlain(view: TranscriptView, width: number): string[] {
  const lines = view.render(width);
  for (const line of lines) {
    expect(visibleWidth(line)).toBeLessThanOrEqual(width);
  }
  return lines.map((line) => stripTerminalSequences(line));
}

function countOccurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

const LONG_CMD =
  "pnpm --filter @prismshadow/penguin-tui exec vitest run --reporter=verbose --sequence.shuffle " +
  "packages/tui/test/tui-narrow-hints.test.ts packages/tui/test/tui-tool-layout.test.ts " +
  "--testNamePattern=verify-narrow-truncated-header-expand-hint-behavior";

describe("narrow tool expand hints and omission honesty", () => {
  it("shows Ctrl+O on first >3-row command with 1-line 'passed' output at 48/60 cols and dedups per run", () => {
    const items: TranscriptItem[] = [
      {
        id: "cmd-1",
        kind: "tool",
        name: "exec_command",
        summary: `$ ${LONG_CMD}`,
        status: "done",
        output: "passed\n",
      },
      {
        id: "cmd-2",
        kind: "tool",
        name: "exec_command",
        summary: `$ ${LONG_CMD} --second`,
        status: "done",
        output: "passed\n",
      },
    ];

    for (const width of [48, 60]) {
      const enRows = renderPlain(
        (() => {
          const v = makeView("en");
          v.setItems(items);
          return v;
        })(),
        width,
      );
      const enText = enRows.join("\n");
      expect(enText).toContain("…");
      expect(enText).toContain("passed");
      expect(enText).toContain("... (Ctrl+O to expand)");
      expect(countOccurrences(enText, "Ctrl+O")).toBe(1);

      const zhRows = renderPlain(
        (() => {
          const v = makeView("zh");
          v.setItems(items);
          return v;
        })(),
        width,
      );
      const zhText = zhRows.join("\n");
      expect(zhText).toContain("…");
      expect(zhText).toContain("passed");
      expect(zhText).toContain("Ctrl+O 展开");
      expect(countOccurrences(zhText, "Ctrl+O")).toBe(1);
    }
  });

  it("uses generic localized folded hint without fake counts when visual wraps drop rows", () => {
    // 7 logical lines (2 hidden logical) where each visible tail line wraps across multiple visual rows.
    const wrappedOutput = Array.from(
      { length: 7 },
      (_, i) => `row-${i + 1}: ${"abcdefghij".repeat(8)}`,
    ).join("\n");

    const items: TranscriptItem[] = [
      {
        id: "wrap-1",
        kind: "tool",
        name: "exec_command",
        summary: "$ cat wrapped.log",
        status: "done",
        output: wrappedOutput,
      },
      {
        id: "wrap-2",
        kind: "tool",
        name: "exec_command",
        summary: "$ cat wrapped-only.log",
        status: "done",
        // 3 logical lines (0 hidden logical), but >5 visual rows at 48 cols.
        output: [1, 2, 3].map((i) => `only-${i}: ${"klmnopqrst".repeat(12)}`).join("\n"),
      },
    ];

    const enView = makeView("en");
    enView.setItems(items);
    const enText = renderPlain(enView, 48).join("\n");
    expect(enText).toContain("... (output folded, Ctrl+O to expand)");
    expect(enText).toContain("... (output folded)");
    expect(enText).not.toMatch(/\d+\s+earlier\s+line/i);
    expect(countOccurrences(enText, "Ctrl+O")).toBe(1);

    const zhView = makeView("zh");
    zhView.setItems(items);
    const zhText = renderPlain(zhView, 48).join("\n");
    expect(zhText).toContain("…（部分输出已折叠，Ctrl+O 展开）");
    expect(zhText).toContain("…（部分输出已折叠）");
    expect(zhText).not.toMatch(/前\s*\d+\s*行/);
    expect(countOccurrences(zhText, "Ctrl+O")).toBe(1);
  });

  it("uses generic folded hint for noncontiguous failure and diff omissions with per-run dedup", () => {
    const items: TranscriptItem[] = [
      {
        id: "fail-1",
        kind: "tool",
        name: "exec_command",
        summary: "$ npm test",
        status: "error",
        output: [
          "step 1 init",
          "step 2 load",
          "TypeError: cannot read property 'x' of undefined",
          "    at run (app.ts:12:4)",
          "step 3 cleanup",
          "[exit code: 1]",
        ].join("\n"),
      },
      {
        id: "diff-2",
        kind: "tool",
        name: "edit_file",
        summary: "src/app.ts",
        status: "done",
        isDiff: true,
        output: [
          "diff --git a/src/app.ts b/src/app.ts",
          "@@ -1,4 +1,4 @@",
          " const keep = true;",
          "-const before = 1;",
          "+const after = 2;",
          " export { keep };",
        ].join("\n"),
      },
    ];

    const enView = makeView("en");
    enView.setItems(items);
    const enText = renderPlain(enView, 60).join("\n");
    expect(enText).toContain("... (output folded, Ctrl+O to expand)");
    expect(enText).toContain("... (output folded)");
    expect(enText).not.toMatch(/\d+\s+earlier\s+line/i);
    expect(countOccurrences(enText, "Ctrl+O")).toBe(1);

    const zhView = makeView("zh");
    zhView.setItems(items);
    const zhText = renderPlain(zhView, 60).join("\n");
    expect(zhText).toContain("…（部分输出已折叠，Ctrl+O 展开）");
    expect(zhText).toContain("…（部分输出已折叠）");
    expect(zhText).not.toMatch(/前\s*\d+\s*行/);
    expect(countOccurrences(zhText, "Ctrl+O")).toBe(1);
  });

  it("preserves exact earlier line count for simple contiguous shell tail output", () => {
    const tenLines = Array.from({ length: 10 }, (_, i) => `line-${i + 1}`).join("\n");
    const items: TranscriptItem[] = [
      {
        id: "tail-1",
        kind: "tool",
        name: "exec_command",
        summary: "$ printf tail-a",
        status: "done",
        output: tenLines,
      },
      {
        id: "tail-2",
        kind: "tool",
        name: "exec_command",
        summary: "$ printf tail-b",
        status: "done",
        output: tenLines,
      },
    ];

    const enView = makeView("en");
    enView.setItems(items);
    const enText = renderPlain(enView, 60).join("\n");
    expect(enText).toContain("... (5 earlier lines, Ctrl+O to expand)");
    expect(enText).toContain("... (5 earlier lines)");
    expect(enText).not.toContain("output folded");
    expect(countOccurrences(enText, "Ctrl+O")).toBe(1);

    const zhView = makeView("zh");
    zhView.setItems(items);
    const zhText = renderPlain(zhView, 60).join("\n");
    expect(zhText).toContain("……（前 5 行已省略，Ctrl+O 展开）");
    expect(zhText).toContain("……（前 5 行已省略）");
    expect(zhText).not.toContain("部分输出已折叠");
    expect(countOccurrences(zhText, "Ctrl+O")).toBe(1);
  });
});
