/**
 * Bounded per-tool incremental memoization of final wrapped expanded lines in `ToolCallComponent`.
 *
 * Scenarios:
 * - Given append-only and sliding-tail expanded streams at a fixed width, unchanged styled lines
 *   reuse cached wrapped output in O(1) without calling `wrapTextWithAnsi`, only changed/new lines
 *   repopulate, evicted lines are dropped (never retained indefinitely), and output matches a fresh
 *   unmemoized render byte-for-byte.
 * - Given terminal width changes and CJK/ANSI wrapping, the memo clears cleanly on width change,
 *   re-wraps all visible lines to exact width bounds, and never retains stale entries from prior widths.
 * - Given budget-degraded frames followed by a fresh-budget retry, unchanged highlighted lines stay
 *   memoized, upgraded ANSI lines wrap cleanly with exact styled-string keys, stale degraded plain
 *   entries are dropped on retry, and collapsing/emptying clears the memo without leaking memory.
 */
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { TranscriptItem } from "../src/screen/types.js";

const wrapCalls = vi.hoisted(() => [] as Array<{ readonly text: string; readonly width: number }>);

vi.mock("@earendil-works/pi-tui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@earendil-works/pi-tui")>();
  return {
    ...actual,
    wrapTextWithAnsi: (text: string, width: number) => {
      wrapCalls.push({ text, width });
      return actual.wrapTextWithAnsi(text, width);
    },
  };
});

function makeView(
  color: boolean,
  opts: {
    readonly toolsExpanded?: boolean;
    readonly toolCollapseHead?: number;
    readonly toolCollapseTail?: number;
    readonly maxExpandedToolLines?: number;
    readonly maxStoredToolLines?: number;
  } = {},
): TranscriptView {
  return new TranscriptView(null, {
    theme: createScreenTheme(color, {
      colorDepth: color ? "truecolor" : "none",
      appearance: "dark",
    }),
    copy: getScreenCopy("en"),
    toolsExpanded: opts.toolsExpanded ?? true,
    thinkingVisible: false,
    toolCollapseHead: opts.toolCollapseHead ?? 2,
    toolCollapseTail: opts.toolCollapseTail ?? 2,
    maxExpandedToolLines: opts.maxExpandedToolLines ?? 12,
    maxStoredToolLines: opts.maxStoredToolLines ?? 20,
  });
}

beforeEach(() => {
  wrapCalls.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ToolCallComponent expanded wrapped-line incremental memo", () => {
  it("wraps only newly visible lines across append-only and sliding-tail updates, drops evicted entries, and matches fresh renders exactly", () => {
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    const view = makeView(true, {
      toolCollapseHead: 2,
      toolCollapseTail: 2,
      maxExpandedToolLines: 6,
      maxStoredToolLines: 6,
    });

    const mkJsonLines = (nums: readonly number[]): string =>
      nums.map((n) => `{"seq":${n},"status":"ok","msg":"line-${n}"}`).join("\n");

    // Initial 6 lines fill the expanded window cleanly.
    const item1: TranscriptItem = {
      id: "t-slide",
      kind: "tool",
      name: "exec_command",
      summary: "$ stream-json",
      status: "running",
      output: mkJsonLines([1, 2, 3, 4, 5, 6]),
    };
    view.setItems([item1]);
    view.render(80);
    expect(wrapCalls).toHaveLength(6);

    // Append line 7: head keeps [1, 2], tail slides from [3, 4, 5, 6] -> [4, 5, 6, 7].
    // Lines 1, 2, 4, 5, 6 are identical styled strings -> only line 7 should call wrapTextWithAnsi.
    wrapCalls.length = 0;
    const item2: TranscriptItem = {
      ...item1,
      output: mkJsonLines([1, 2, 3, 4, 5, 6, 7]),
    };
    view.upsertItem(item2);
    const slideLines = view.render(80);
    expect(wrapCalls).toHaveLength(1);
    expect(stripTerminalSequences(wrapCalls[0]!.text)).toContain('"seq":7');

    // Exact byte-for-byte parity with a brand-new TranscriptView.
    const fresh = makeView(true, {
      toolCollapseHead: 2,
      toolCollapseTail: 2,
      maxExpandedToolLines: 6,
      maxStoredToolLines: 6,
    });
    fresh.setItems([item2]);
    expect(slideLines).toEqual(fresh.render(80));

    // Re-introducing previously evicted line 3 must miss the memo (proving stale entries were dropped).
    wrapCalls.length = 0;
    const item3: TranscriptItem = {
      ...item1,
      output: mkJsonLines([1, 2, 4, 5, 6, 7, 3]),
    };
    view.upsertItem(item3);
    const reintroduced = view.render(80);
    expect(wrapCalls).toHaveLength(1);
    expect(stripTerminalSequences(wrapCalls[0]!.text)).toContain('"seq":3');

    const fresh3 = makeView(true, {
      toolCollapseHead: 2,
      toolCollapseTail: 2,
      maxExpandedToolLines: 6,
      maxStoredToolLines: 6,
    });
    fresh3.setItems([item3]);
    expect(reintroduced).toEqual(fresh3.render(80));
  });

  it("clears the memo on width change and preserves exact wrapping across narrow ANSI, CJK, and NO_COLOR", () => {
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    const lines = [
      '{"note":"中文宽字符增量换行测试与颜色保持","path":"packages/tui/src/screen/transcript.ts:950:12"}',
      "PASS packages/tui/test/tui-tool-wrap-cache.test.ts --width=40 (12ms)",
      "+ const wrapped = wrapTextWithAnsi(styled, bodyWidth); // 保持样式与宽度边界",
    ];
    for (const color of [true, false]) {
      wrapCalls.length = 0;
      const view = makeView(color);
      const item: TranscriptItem = {
        id: `t-w-${color ? "c" : "p"}`,
        kind: "tool",
        name: "exec_command",
        // Include a short description so width-aware collapse-hint probing short-circuits and
        // wrapCalls isolates the expanded body line memoization across width changes.
        summary: "Run vitest ($ vitest run)",
        status: "done",
        output: lines.join("\n"),
      };
      view.setItems([item]);
      const wide = view.render(100);
      expect(wrapCalls).toHaveLength(3);

      // Width change to 38 clears width-100 memo and re-wraps all 3 lines to bodyWidth 36.
      wrapCalls.length = 0;
      const narrow = view.render(38);
      expect(wrapCalls).toHaveLength(3);
      for (const row of narrow) expect(visibleWidth(row)).toBeLessThanOrEqual(38);

      // Resizing back to 100 wraps fresh again (width-100 memo was discarded, not leaked).
      wrapCalls.length = 0;
      const wideAgain = view.render(100);
      expect(wrapCalls).toHaveLength(3);
      expect(wideAgain).toEqual(wide);

      // Narrow render matches fresh unmemoized render byte-for-byte.
      const fresh = makeView(color);
      fresh.setItems([item]);
      expect(narrow).toEqual(fresh.render(38));
    }
  });

  it("drops stale degraded entries on budget-retry upgrade without re-wrapping already highlighted lines, and clears on collapse", () => {
    let calls = 0;
    const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => {
      calls += 1;
      if (calls === 1) return 100; // Shared budget start -> deadline = 102ms
      if (calls <= 10) return 100.5; // Header + first line highlight within budget
      return 103; // Remaining lines degrade to plain text
    });

    const view = makeView(true);
    const item: TranscriptItem = {
      id: "t-retry",
      kind: "tool",
      name: "exec_command",
      summary: "$ echo json",
      status: "running",
      output: ['{"k":"line-a","n":1}', '{"k":"line-b","n":2}', '{"k":"line-c","n":3}'].join("\n"),
    };
    view.setItems([item]);

    // Frame 1: line-a highlighted, line-c degraded to plain foreground text (surface bg tint preserved).
    const frame1 = view.render(80);
    const f1A = frame1.find((l) => stripTerminalSequences(l).includes("line-a"))!;
    const f1C = frame1.find((l) => stripTerminalSequences(l).includes("line-c"))!;
    expect(f1A).toContain("\x1b[38;2;");
    expect(f1C).not.toMatch(/\x1b\[38;2;/);
    expect(f1C).toMatch(/\x1b\[48;2;/);
    expect(wrapCalls).toHaveLength(3);

    // Frame 2 (fresh budget retry): already-highlighted line-a hits memo; upgraded lines re-wrap with ANSI.
    wrapCalls.length = 0;
    nowSpy.mockReturnValue(200);
    view.invalidate();
    const frame2 = view.render(80);
    const f2C = frame2.find((l) => stripTerminalSequences(l).includes("line-c"))!;
    expect(f2C).toContain("\x1b[38;2;");
    expect(wrapCalls.some((c) => stripTerminalSequences(c.text).includes("line-a"))).toBe(false);
    expect(wrapCalls.some((c) => stripTerminalSequences(c.text).includes("line-c"))).toBe(true);

    // Frame 3 (append line-d): upgraded line-a/b/c all hit memo; only line-d wraps.
    wrapCalls.length = 0;
    view.upsertItem({
      ...item,
      output: [
        '{"k":"line-a","n":1}',
        '{"k":"line-b","n":2}',
        '{"k":"line-c","n":3}',
        '{"k":"line-d","n":4}',
      ].join("\n"),
    });
    const frame3 = view.render(80);
    expect(wrapCalls).toHaveLength(1);
    expect(stripTerminalSequences(wrapCalls[0]!.text)).toContain("line-d");

    // Exact parity against fresh unmemoized render.
    const fresh = makeView(true);
    fresh.setItems([
      {
        ...item,
        output: [
          '{"k":"line-a","n":1}',
          '{"k":"line-b","n":2}',
          '{"k":"line-c","n":3}',
          '{"k":"line-d","n":4}',
        ].join("\n"),
      },
    ]);
    expect(frame3).toEqual(fresh.render(80));

    // Collapsing clears memo so re-expanding wraps fresh (no lingering memo entries while collapsed).
    view.updateRenderOptions({ toolsExpanded: false });
    view.render(80);
    wrapCalls.length = 0;
    view.updateRenderOptions({ toolsExpanded: true });
    view.render(80);
    expect(wrapCalls).toHaveLength(4);
  });

  it("caches shaded expanded rows without re-shading unchanged rows and invalidates on tone, width, and collapse changes", () => {
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    const mkLines = (n: number): string =>
      Array.from({ length: n }, (_, i) => `{"seq":${i + 1},"msg":"row-${i + 1}"}`).join("\n");

    for (const color of [true, false]) {
      const theme = createScreenTheme(color, {
        colorDepth: color ? "truecolor" : "none",
        appearance: "dark",
      });
      const shadeSpy = vi.spyOn(theme.toolSurface, "shadeRow");
      const view = new TranscriptView(null, {
        theme,
        copy: getScreenCopy("en"),
        toolsExpanded: true,
        thinkingVisible: false,
        toolCollapseHead: 2,
        toolCollapseTail: 2,
        maxExpandedToolLines: 8,
        maxStoredToolLines: 20,
      });

      const item1: TranscriptItem = {
        id: `t-shade-${color ? "c" : "p"}`,
        kind: "tool",
        name: "exec_command",
        summary: "$ stream-shade",
        status: "running",
        output: mkLines(8),
      };
      view.setItems([item1]);
      view.render(80);

      // Append 1 row (triggers head/tail elision): only newly visible row-9 is shaded among output rows.
      shadeSpy.mockClear();
      const item2: TranscriptItem = { ...item1, output: mkLines(9) };
      view.upsertItem(item2);
      const appended = view.render(80);
      const shadedOutputs = shadeSpy.mock.calls
        .map(([, line]) => stripTerminalSequences(line))
        .filter((line) => line.includes("row-"));
      expect(shadedOutputs).toHaveLength(1);
      expect(shadedOutputs[0]).toContain("row-9");

      const freshAppended = makeView(color, {
        toolCollapseHead: 2,
        toolCollapseTail: 2,
        maxExpandedToolLines: 8,
        maxStoredToolLines: 20,
      });
      freshAppended.setItems([item2]);
      expect(appended).toEqual(freshAppended.render(80));

      // Tone change (running/pending -> done/ok) invalidates shaded memo and matches a fresh render.
      shadeSpy.mockClear();
      const itemDone: TranscriptItem = { ...item2, status: "done" };
      view.upsertItem(itemDone);
      const doneLines = view.render(80);
      expect(
        shadeSpy.mock.calls.filter(([, line]) => stripTerminalSequences(line).includes("row-")),
      ).toHaveLength(8);
      const freshDone = makeView(color, {
        toolCollapseHead: 2,
        toolCollapseTail: 2,
        maxExpandedToolLines: 8,
        maxStoredToolLines: 20,
      });
      freshDone.setItems([itemDone]);
      expect(doneLines).toEqual(freshDone.render(80));
      if (color) expect(appended).not.toEqual(doneLines);

      // Width change invalidates shaded memo.
      shadeSpy.mockClear();
      const resized = view.render(60);
      expect(
        shadeSpy.mock.calls.filter(([, line]) => stripTerminalSequences(line).includes("row-")),
      ).toHaveLength(8);
      expect(resized).toEqual(freshDone.render(60));

      // Ctrl+O collapse clears memo and re-expanding re-shades cleanly.
      view.updateRenderOptions({ toolsExpanded: false });
      view.render(60);
      shadeSpy.mockClear();
      view.updateRenderOptions({ toolsExpanded: true });
      const reExpanded = view.render(60);
      expect(
        shadeSpy.mock.calls.filter(([, line]) => stripTerminalSequences(line).includes("row-")),
      ).toHaveLength(8);
      expect(reExpanded).toEqual(resized);
    }
  });
});
