/**
 * Picker overlay and slash-menu geometry stability across navigation, filtering, CJK, compact
 * heights, scrolling, tight resizes, NO_COLOR, and clickable row mapping.
 *
 * - Mixed short, wrapped English/CJK, and no-detail picker items keep bounds, rows, and columns
 *   fixed across selection moves, with detail strictly after options and before hints.
 * - Small/empty pickers stay compact; filtering (1/0 matches, clear, scroll-off) preserves layout.
 * - 250 mixed English/CJK options stay drift-free across scrolling/tight resizes with zero ANSI.
 * - `renderSlashSuggestionMenu` keeps wide/filtered/narrow CJK/scrolled/compact geometry, NO_COLOR,
 *   and `rowToVisibleOffset` click mapping stable.
 */
import { stripTerminalSequences as strip, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { PickerOverlay } from "../src/tui/screen/overlays.js";
import { renderSlashSuggestionMenu } from "../src/tui/screen/slash-menu.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { PickerItem, PickerOptions, ScreenLocale } from "../src/tui/screen/types.js";

const ANSI = /\x1b\[[0-9;]*m/;
const rowOf = (lines: readonly string[], s: string) => lines.findIndex((l) => l.includes(s));
const colOf = (l: string, s: string) =>
  l.includes(s) ? visibleWidth(l.slice(0, l.indexOf(s))) : -1;
const item = (label: string, description?: string, detail?: string): PickerItem<string> => ({
  id: label,
  label,
  value: label,
  ...(description ? { description } : {}),
  ...(detail ? { detail } : {}),
});
const send = (p: PickerOverlay<string>, s: string) => [...s].forEach((c) => p.handleInput(c));

function picker(
  options: PickerOptions<string>,
  { cols = 80, rows = 24, color = true, locale = "en" as ScreenLocale } = {},
) {
  const state = { selected: null as PickerItem<string> | null, cancelled: false };
  const cbs = {
    onSelect: (i: PickerItem<string>) => (state.selected = i),
    onCancel: () => (state.cancelled = true),
  };
  const overlay = new PickerOverlay(
    options,
    createScreenTheme(color),
    getScreenCopy(locale),
    cbs,
    () => rows,
    () => cols,
  );
  return { overlay, state, resize: (c: number, r: number) => ((cols = c), (rows = r)) };
}

describe("PickerOverlay and slash menu geometry stability", () => {
  it("preserves picker geometry and post-option detail across English, CJK, and no-detail items", () => {
    const en =
      "Balanced coding model with extended reasoning and long context for multi-file edits.";
    const zh = "主力中文推理模型，适合复杂代码重构、长文档总结以及跨模块接口一致性核查。";
    const items = [
      item("fast", "openai", "Low-latency tier."),
      item("claude-sonnet-4-extended", "anthropic", en),
      item("bare-model", "local"),
      item("深度求索 DeepSeek", "deepseek", zh),
    ];
    const { overlay, state } = picker(
      { title: "Select model", subtitle: "Compare without jump", saveHint: "save default", items },
      { cols: 72, rows: 24 },
    );
    const frames = items.map((_, i) => {
      const f = overlay.render(72).map(strip);
      if (i < items.length - 1) overlay.handleInput("\x1b[B");
      return f;
    });
    const base = frames[0]!;
    const optRows = items.map((it) => rowOf(base, it.label));
    const lCol = colOf(base[optRows[0]!]!, items[0]!.label);
    const dCol = colOf(base[optRows[0]!]!, items[0]!.description!);
    const hintsRow = rowOf(base, "Enter select");
    const chrome = (f: readonly string[]) => [
      f.length,
      f[0],
      f.at(-1),
      rowOf(f, "Select model"),
      rowOf(f, "/ "),
      rowOf(f, "Enter select"),
    ];

    expect([base[0], base.at(-1)]).toEqual(["─".repeat(72), "─".repeat(72)]);
    for (const f of frames) {
      expect(chrome(f)).toEqual(chrome(base));
      expect(f.every((l) => visibleWidth(l) <= 72)).toBe(true);
      expect(
        items.map((it, j) => [
          rowOf(f, it.label),
          colOf(f[optRows[j]!]!, it.label),
          colOf(f[optRows[j]!]!, it.description!),
        ]),
      ).toEqual(optRows.map((r) => [r, lCol, dCol]));
    }

    const lastOpt = Math.max(...optRows);
    const detailRow = rowOf(frames[0]!, "Low-latency");
    expect(detailRow > lastOpt && detailRow < hintsRow).toBe(true);
    expect([rowOf(frames[1]!, "Balanced coding"), rowOf(frames[3]!, "主力中文推理模型")]).toEqual([
      detailRow,
      detailRow,
    ]);
    expect(frames[2]!.slice(lastOpt + 1, hintsRow).every((l) => !l.trim())).toBe(true);
    overlay.handleInput("\x1b");
    expect(state.cancelled).toBe(true);
  });

  it("keeps search row and columns fixed during filtering and sizes small pickers compactly", () => {
    const tall = { cols: 80, rows: 40, color: false };
    const h = (items: PickerItem<string>[], searchable = false) =>
      picker({ title: "T", searchable, items }, tall).overlay.render(80).length;
    const noDetailH = h([item("Yes"), item("No")]);
    const oneDetailH = h([item("Yes", undefined, "Short."), item("No")]);
    expect(h([], true)).toBeLessThanOrEqual(8);
    expect(noDetailH).toBeLessThanOrEqual(9);
    expect(oneDetailH > noDetailH && oneDetailH <= 12).toBe(true);

    const wrap = "Long detail wrapping cleanly across two lines inside an eighty column panel.";
    const items = [
      item("short", "fast", "Short"),
      item("very-long-provider-entry", "primary", wrap),
      item("mid-tier", "balanced"),
    ];
    const { overlay } = picker({ title: "Pick endpoint", items }, tall);
    const base = overlay.render(80);
    const anchor = [base.length, rowOf(base, "/ "), rowOf(base, "Enter select")];
    const check = (f: readonly string[], q: string) =>
      expect([f.length, rowOf(f, q), rowOf(f, "Enter select")]).toEqual(anchor);
    const firstRow = rowOf(base, "short");
    const descCol = colOf(base[firstRow]!, "fast");

    send(overlay, "short");
    const one = overlay.render(80);
    check(one, "/ short");
    expect([rowOf(one, "fast"), colOf(one[firstRow]!, "fast")]).toEqual([firstRow, descCol]);
    send(overlay, "zzz");
    const zero = overlay.render(80);
    check(zero, "/ shortzzz");
    expect(zero.join("\n")).toContain("No matching items");
    overlay.handleInput("\x15");
    check(overlay.render(80), "/ ");

    const zhItems = Array.from({ length: 12 }, (_, i) => item(`model-${i + 1}`, "p"));
    const { overlay: zh } = picker(
      { title: "切换模型", items: zhItems },
      { cols: 64, rows: 20, color: false, locale: "zh" },
    );
    const before = zh.render(64);
    expect(before.join("\n")).toContain("1/12 ↓");
    send(zh, "model-1");
    const after = zh.render(64);
    expect([after.length, rowOf(after, "/ model-1")]).toEqual([before.length, rowOf(before, "/ ")]);
    expect(after[1]).toContain("1/4");
    expect(after.join("\n")).not.toContain("↓");
  });

  it("handles 250 options across scrolling, tight resizes, and NO_COLOR without drift or ANSI", () => {
    const items = Array.from({ length: 250 }, (_, i) => {
      const label = i === 120 ? "very-long-mid-list-option-name" : i % 7 ? `opt-${i}` : `中文-${i}`;
      const detail =
        i % 3 === 0 ? `Detail ${i} routing and 中文说明.` : i % 3 === 1 ? `Note ${i}` : undefined;
      return item(label, `tier-${(i % 4) + 1}`, detail);
    });
    const { overlay, state, resize } = picker(
      { title: "Catalog", items },
      { cols: 76, rows: 22, color: false },
    );
    const frames = [null, "\x1b[B", "\x1b[6~", "\x1b[6~", "\x1b[5~"].map((k) => {
      if (k) overlay.handleInput(k);
      return overlay.render(76);
    });
    const base = frames[0]!;
    const anchor = [base.length, rowOf(base, "/ "), rowOf(base, "Enter select")];
    const descCol = colOf(base[rowOf(base, "tier-")]!, "tier-");
    expect(descCol).toBeGreaterThan(20);
    for (const f of frames) {
      expect([f.length, rowOf(f, "/ "), rowOf(f, "Enter select")]).toEqual(anchor);
      expect(f.every((l) => !ANSI.test(l) && visibleWidth(l) <= 76)).toBe(true);
      for (const l of f) if (l.includes("tier-")) expect(colOf(l, "tier-")).toBe(descCol);
    }
    for (const [c, r] of [
      [56, 13],
      [48, 10],
    ] as const) {
      resize(c, r);
      const before = overlay.render(c);
      overlay.handleInput("\x1b[B");
      const after = overlay.render(c);
      expect(after).toHaveLength(before.length);
      expect([...before, ...after].every((l) => !ANSI.test(l) && visibleWidth(l) <= c)).toBe(true);
    }
    overlay.handleInput("\r");
    expect(state.selected).not.toBeNull();
  });

  it("keeps slash menu geometry, filtering, narrow CJK detail, NO_COLOR, and row mapping stable", () => {
    const cmd = (label: string, description?: string) => ({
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
    const [color, plain] = [createScreenTheme(true), createScreenTheme(false)];
    const menu = (o: Partial<Parameters<typeof renderSlashSuggestionMenu>[0]> = {}) =>
      renderSlashSuggestionMenu({
        items,
        prefix: "/",
        selectedIndex: 0,
        maxVisible: 5,
        width: 80,
        paddingX: 2,
        theme: color,
        ...o,
      });
    const rowMap = (n: number, len: number) =>
      Array.from({ length: len }, (_, i) => (i < n ? i : undefined));
    const toks = ["Pick", "打开", "Run", "", "Compact"];

    const wide = items.map((_, selectedIndex) => menu({ selectedIndex }));
    const base = wide[0]!.lines.map(strip);
    const descCol = colOf(base[0]!, "Pick");
    expect(descCol).toBeGreaterThan(20);
    for (const m of wide) {
      const p = m.lines.map(strip);
      expect(p).toHaveLength(base.length);
      expect(p.every((l) => visibleWidth(l) <= 80)).toBe(true);
      expect(m.rowToVisibleOffset).toEqual(rowMap(5, p.length));
      expect(p.slice(0, 5).map((l) => colOf(l, "/"))).toEqual([4, 4, 4, 4, 4]);
      expect([0, 1, 2, 4].map((r) => colOf(p[r]!, toks[r]!))).toEqual([
        descCol,
        descCol,
        descCol,
        descCol,
      ]);
    }
    expect(wide[2]!.lines.slice(5).map(strip).join("\n")).toContain(items[2]!.label);
    const filt = strip(menu({ items: [items[0]!], prefix: "/mo" }).lines[0]!);
    expect(colOf(filt, "Pick")).toBe(descCol);

    const narrow = [0, 1, 3].map((i) => menu({ width: 34, theme: plain, selectedIndex: i }));
    const compactRow = rowOf(narrow[0]!.lines, "/compact");
    for (const m of narrow) {
      expect(m.lines).toHaveLength(narrow[0]!.lines.length);
      expect(rowOf(m.lines, "/compact")).toBe(compactRow);
      expect(m.rowToVisibleOffset).toEqual(rowMap(5, m.lines.length));
      expect(m.lines.every((l) => !ANSI.test(l) && visibleWidth(l) <= 34)).toBe(true);
    }
    expect(narrow[1]!.lines.slice(5).join("\n")).toContain("打开快捷设置");
    expect(narrow[2]!.lines.slice(5).every((l) => !l.trim())).toBe(true);

    const scrolled = menu({ width: 34, maxVisible: 3, theme: plain });
    expect(scrolled.rowToVisibleOffset).toEqual(rowMap(3, scrolled.lines.length));
    expect(scrolled.lines.at(-1)).toContain("(1/5)");

    const compact = menu({ items: [cmd("/help", "Help"), cmd("/clear", "Clear")], theme: plain });
    expect([compact.lines.length, compact.rowToVisibleOffset]).toEqual([2, [0, 1]]);
    expect(compact.lines.every((l) => !ANSI.test(l))).toBe(true);
  });
});
