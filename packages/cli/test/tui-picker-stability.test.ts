/**
 * Picker overlay and slash-menu geometry stability across navigation, filtering, CJK, compact
 * heights, scrolling, tight resizes, NO_COLOR, and clickable row mapping.
 *
 * - Mixed short, wrapped English/CJK, and no-detail picker options keep bounds, rows, and columns
 *   fixed across selection moves, with detail strictly after options and before hints.
 * - Small/empty pickers stay compact; filtering (1/0 matches, clear, scroll-off) preserves frame.
 * - 250 mixed options under NO_COLOR stay drift-free across scrolling and tight resizes with 0 ANSI.
 * - `renderSlashSuggestionMenu` keeps wide/filtered/narrow CJK/scrolled/compact geometry, NO_COLOR,
 *   and `rowToVisibleOffset` mapping stable.
 */
import {
  stripTerminalSequences,
  visibleWidth,
  type AutocompleteItem,
} from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { PickerOverlay } from "../src/tui/screen/overlays.js";
import {
  renderSlashSuggestionMenu,
  type SlashMenuRenderOptions,
} from "../src/tui/screen/slash-menu.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { PickerItem, PickerOptions, ScreenLocale } from "../src/tui/screen/types.js";

const ANSI = /\x1b\[[0-9;]*m/;
const rowOf = (lines: readonly string[], s: string) => lines.findIndex((l) => l.includes(s));
const colOf = (line: string, s: string) =>
  line.includes(s) ? visibleWidth(line.slice(0, line.indexOf(s))) : -1;
const item = (label: string, description?: string, detail?: string): PickerItem<string> => ({
  id: label,
  label,
  value: label,
  ...(description ? { description } : {}),
  ...(detail ? { detail } : {}),
});

function makePicker<T>(
  options: PickerOptions<T>,
  { cols = 80, rows = 24, color = true, locale = "en" as ScreenLocale } = {},
) {
  let selected: PickerItem<T> | null = null;
  let cancelled = false;
  const overlay = new PickerOverlay<T>(
    options,
    createScreenTheme(color),
    getScreenCopy(locale),
    { onSelect: (i) => (selected = i), onCancel: () => (cancelled = true) },
    () => rows,
    () => cols,
  );
  return {
    overlay,
    render: (w = cols) => overlay.render(w),
    type: (s: string) => [...s].forEach((c) => overlay.handleInput(c)),
    resize: (c: number, r: number) => ((cols = c), (rows = r)),
    selected: () => selected,
    cancelled: () => cancelled,
  };
}

describe("PickerOverlay and slash menu geometry stability", () => {
  it("preserves picker geometry and post-option detail across English, CJK, and no-detail items", () => {
    const items = [
      item("fast", "openai", "Low-latency tier."),
      item(
        "claude-sonnet-4-extended",
        "anthropic",
        "Balanced coding model with extended reasoning and long context for multi-file edits across large repos.",
      ),
      item("bare-model", "local"),
      item(
        "深度求索 DeepSeek",
        "deepseek",
        "主力中文推理模型，适合复杂代码重构、长文档总结以及跨模块接口一致性核查与回归验证。",
      ),
    ];
    const p = makePicker(
      { title: "Select model", subtitle: "Compare without jump", saveHint: "save default", items },
      { cols: 72, rows: 24 },
    );
    const frames = items.map((_, i) => {
      const f = p.render().map(stripTerminalSequences);
      if (i < items.length - 1) p.overlay.handleInput("\x1b[B");
      return f;
    });
    const base = frames[0]!;
    const rule = "─".repeat(72);
    const optRows = items.map((it) => rowOf(base, it.label));
    const labelCol = colOf(base[optRows[0]!]!, items[0]!.label);
    const descCol = colOf(base[optRows[0]!]!, items[0]!.description!);
    const hintsRow = rowOf(base, "Enter select");
    const chrome = (f: readonly string[]) => [
      f.length,
      f[0],
      f.at(-1),
      rowOf(f, "Select model"),
      rowOf(f, "/ "),
      rowOf(f, "Enter select"),
    ];

    for (const f of frames) {
      expect(chrome(f)).toEqual(chrome(base));
      expect([f[0], f.at(-1)]).toEqual([rule, rule]);
      expect(f.every((l) => visibleWidth(l) <= 72)).toBe(true);
      items.forEach((it, j) => {
        const r = rowOf(f, it.label);
        expect([r, colOf(f[r]!, it.label), colOf(f[r]!, it.description!)]).toEqual([
          optRows[j],
          labelCol,
          descCol,
        ]);
      });
    }

    const lastOpt = Math.max(...optRows);
    const detailRow = rowOf(frames[0]!, "Low-latency tier.");
    expect(detailRow).toBeGreaterThan(lastOpt);
    expect(detailRow).toBeLessThan(hintsRow);
    expect(rowOf(frames[1]!, "Balanced coding")).toBe(detailRow);
    expect(rowOf(frames[3]!, "主力中文推理模型")).toBe(detailRow);
    expect(frames[2]!.slice(lastOpt + 1, hintsRow).every((l) => l.trim() === "")).toBe(true);
    p.overlay.handleInput("\x1b");
    expect(p.cancelled()).toBe(true);
  });

  it("keeps search row and columns fixed during filtering and sizes small pickers compactly", () => {
    const tall = { cols: 80, rows: 40, color: false };
    const h = (options: PickerOptions<string>) => makePicker(options, tall).render().length;
    const emptyH = h({ title: "Empty", items: [] });
    const noDetailH = h({ title: "Confirm", searchable: false, items: [item("Yes"), item("No")] });
    const oneDetailH = h({
      title: "Confirm",
      searchable: false,
      items: [item("Yes", undefined, "Short."), item("No")],
    });
    expect(emptyH).toBeLessThanOrEqual(8);
    expect(noDetailH).toBeLessThanOrEqual(9);
    expect(oneDetailH).toBeGreaterThan(noDetailH);
    expect(oneDetailH).toBeLessThanOrEqual(12);

    const p = makePicker(
      {
        title: "Pick endpoint",
        items: [
          item("short", "fast", "Short detail"),
          item(
            "very-long-provider-entry",
            "primary",
            "Long detail sentence that wraps cleanly across two lines inside an eighty column panel.",
          ),
          item("mid-tier", "balanced"),
          item("archive", "cold"),
        ],
      },
      tall,
    );
    const base = p.render();
    const anchor = [base.length, rowOf(base, "/ "), rowOf(base, "Enter select")];
    const check = (f: readonly string[], q: string) =>
      expect([f.length, rowOf(f, q), rowOf(f, "Enter select")]).toEqual(anchor);
    const firstRow = rowOf(base, "short");
    const descCol = colOf(base[firstRow]!, "fast");

    p.type("short");
    const one = p.render();
    check(one, "/ short");
    expect([rowOf(one, "fast"), colOf(one[firstRow]!, "fast")]).toEqual([firstRow, descCol]);

    p.type("zzz");
    const zero = p.render();
    check(zero, "/ shortzzz");
    expect(zero.join("\n")).toContain("No matching items");

    p.overlay.handleInput("\x15");
    check(p.render(), "/ ");

    const zh = makePicker(
      {
        title: "切换模型",
        items: Array.from({ length: 12 }, (_, i) => item(`model-${i + 1}`, i % 2 ? "b" : "a")),
      },
      { cols: 64, rows: 20, color: false, locale: "zh" },
    );
    const before = zh.render();
    expect(before.join("\n")).toContain("1/12 ↓");
    zh.type("model-1");
    const after = zh.render();
    expect([after.length, rowOf(after, "/ model-1")]).toEqual([before.length, rowOf(before, "/ ")]);
    expect(after[1]).toContain("1/4");
    expect(after.join("\n")).not.toContain("↓");
  });

  it("handles 250 options across scrolling, tight resizes, and NO_COLOR without drift or ANSI leakage", () => {
    const items = Array.from({ length: 250 }, (_, i) =>
      item(
        i === 120
          ? "extremely-descriptive-mid-list-option-name"
          : i % 7 === 0
            ? `中文选项-${i + 1}`
            : `opt-${i + 1}`,
        `tier-${(i % 4) + 1}`,
        i % 3 === 0
          ? `Extended detail ${i + 1} with routing and 中文说明 text.`
          : i % 3 === 1
            ? `Short ${i + 1}`
            : undefined,
      ),
    );
    const p = makePicker({ title: "Large catalog", items }, { cols: 76, rows: 22, color: false });
    const frames = [null, "\x1b[B", "\x1b[6~", "\x1b[6~", "\x1b[5~"].map((k) => {
      if (k) p.overlay.handleInput(k);
      return p.render();
    });
    const base = frames[0]!;
    const anchor = [base.length, rowOf(base, "/ "), rowOf(base, "Enter select")];
    const descCol = colOf(
      base.find((l) => l.includes("tier-"))!,
      "tier-",
    );
    expect(descCol).toBeGreaterThan(20);
    for (const f of frames) {
      expect([f.length, rowOf(f, "/ "), rowOf(f, "Enter select")]).toEqual(anchor);
      expect(f.every((l) => !ANSI.test(l) && visibleWidth(l) <= 76)).toBe(true);
      for (const l of f) if (l.includes("tier-")) expect(colOf(l, "tier-")).toBe(descCol);
    }

    for (const [cols, rows] of [
      [56, 13],
      [48, 10],
    ] as const) {
      p.resize(cols, rows);
      const before = p.render(cols);
      p.overlay.handleInput("\x1b[B");
      const after = p.render(cols);
      expect(after).toHaveLength(before.length);
      expect([...before, ...after].every((l) => !ANSI.test(l) && visibleWidth(l) <= cols)).toBe(
        true,
      );
    }
    p.overlay.handleInput("\r");
    expect(p.selected()).not.toBeNull();
  });

  it("keeps slash menu geometry, filtering, narrow CJK detail, NO_COLOR, and row mapping stable", () => {
    const cmd = (label: string, description?: string): AutocompleteItem => ({
      value: label.slice(1),
      label,
      ...(description ? { description } : {}),
    });
    const items = [
      cmd("/model", "Pick or switch the active model with routing details"),
      cmd("/settings", "打开快捷设置菜单并管理模型、凭证与思考等级"),
      cmd("/penguin-harness-shared-prefix-command-alpha", "Run alpha workflow"),
      cmd("/plan"),
      cmd("/compact", "Compact context"),
    ];
    const [colorTheme, plainTheme] = [createScreenTheme(true), createScreenTheme(false)];
    const menu = (o: Partial<SlashMenuRenderOptions> = {}) =>
      renderSlashSuggestionMenu({
        items,
        prefix: "/",
        selectedIndex: 0,
        maxVisible: 5,
        width: 80,
        paddingX: 2,
        theme: colorTheme,
        ...o,
      });
    const rowMap = (n: number, total: number) => [
      ...Array.from({ length: n }, (_, i) => i),
      ...Array<undefined>(total - n).fill(undefined),
    ];

    const wide = items.map((_, selectedIndex) => menu({ selectedIndex }));
    const base = wide[0]!.lines.map(stripTerminalSequences);
    const descCol = colOf(base[0]!, "Pick");
    expect(descCol).toBeGreaterThan(20);
    for (const m of wide) {
      const plain = m.lines.map(stripTerminalSequences);
      expect(plain).toHaveLength(base.length);
      expect(plain.every((l) => visibleWidth(l) <= 80)).toBe(true);
      expect(m.rowToVisibleOffset).toEqual(rowMap(5, plain.length));
      for (let r = 0; r < 5; r += 1) expect(colOf(plain[r]!, "/")).toBe(4);
      for (const [r, tok] of [
        [0, "Pick"],
        [1, "打开"],
        [2, "Run"],
        [4, "Compact"],
      ] as const) {
        expect(colOf(plain[r]!, tok)).toBe(descCol);
      }
    }
    expect(wide[2]!.lines.slice(5).map(stripTerminalSequences).join("\n")).toContain(
      items[2]!.label,
    );
    const filtered = stripTerminalSequences(menu({ items: [items[0]!], prefix: "/mo" }).lines[0]!);
    expect(colOf(filtered, "Pick")).toBe(descCol);

    const narrow = [0, 1, 3].map((selectedIndex) =>
      menu({ width: 34, theme: plainTheme, selectedIndex }),
    );
    const compactRow = rowOf(narrow[0]!.lines, "/compact");
    for (const m of narrow) {
      expect([m.lines.length, rowOf(m.lines, "/compact")]).toEqual([
        narrow[0]!.lines.length,
        compactRow,
      ]);
      expect(m.rowToVisibleOffset).toEqual(rowMap(5, m.lines.length));
      expect(m.lines.every((l) => !ANSI.test(l) && visibleWidth(l) <= 34)).toBe(true);
    }
    expect(narrow[1]!.lines.slice(5).join("\n")).toContain("打开快捷设置");
    expect(narrow[2]!.lines.slice(5).every((l) => l.trim() === "")).toBe(true);

    const scrolled = menu({ width: 34, maxVisible: 3, theme: plainTheme });
    expect(scrolled.rowToVisibleOffset).toEqual(rowMap(3, scrolled.lines.length));
    expect(scrolled.lines.at(-1)).toContain("(1/5)");

    const compact = menu({
      items: [cmd("/help", "Shortcuts"), cmd("/clear", "Clear")],
      theme: plainTheme,
    });
    expect(compact.lines).toHaveLength(2);
    expect(compact.rowToVisibleOffset).toEqual([0, 1]);
    expect(compact.lines.every((l) => !ANSI.test(l))).toBe(true);
  });
});
