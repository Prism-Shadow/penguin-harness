/**
 * Picker overlay and slash-menu geometry stability across navigation, filtering, CJK, compact
 * heights, 250-item scrolling, tight resizes, NO_COLOR, and clickable `rowToVisibleOffset`.
 * - Mixed short/wrapped English/CJK/no-detail picker items keep rules, rows, and columns fixed.
 * - Empty/small pickers stay compact; filtering (1/0/clear/scroll-off) preserves frame geometry.
 * - 250 mixed options under NO_COLOR stay drift-free across scrolling and tight resizes (0 ANSI).
 * - `renderSlashSuggestionMenu` keeps wide/filtered/narrow CJK/scrolled/compact geometry stable.
 */
import { stripTerminalSequences as strip, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { getScreenCopy } from "../src/tui/screen/copy.js";
import { PickerOverlay } from "../src/tui/screen/overlays.js";
import { renderSlashSuggestionMenu as renderMenu } from "../src/tui/screen/slash-menu.js";
import { createScreenTheme } from "../src/tui/screen/theme.js";
import type { PickerItem, PickerOptions, ScreenLocale } from "../src/tui/screen/types.js";

const ANSI = /\x1b\[[0-9;]*m/;
const rowOf = (lines: readonly string[], s: string) => lines.findIndex((l) => l.includes(s));
const col = (l: string, s: string) => (l.includes(s) ? visibleWidth(l.slice(0, l.indexOf(s))) : -1);
const send = (p: PickerOverlay<string>, s: string) => [...s].forEach((c) => p.handleInput(c));
const rowMap = (n: number, k: number) =>
  Array.from({ length: k }, (_, i) => (i < n ? i : undefined));
function item(l: string, d = "", x = ""): PickerItem<string> {
  return { id: l, label: l, value: l, description: d, detail: x };
}

function picker(
  options: PickerOptions<string>,
  { cols = 80, rows = 24, color = true, locale = "en" as ScreenLocale } = {},
) {
  const state = { selected: null as PickerItem<string> | null, cancelled: false };
  const overlay = new PickerOverlay(
    options,
    createScreenTheme(color),
    getScreenCopy(locale),
    { onSelect: (i) => (state.selected = i), onCancel: () => (state.cancelled = true) },
    () => rows,
    () => cols,
  );
  return { overlay, state, resize: (c: number, r: number) => ((cols = c), (rows = r)) };
}

describe("PickerOverlay and slash menu geometry stability", () => {
  it("preserves picker geometry and post-option detail across English, CJK, and no-detail items", () => {
    const en = "Balanced coding model with extended reasoning and long multi-file edit context.";
    const zh = "主力中文推理模型，适合复杂代码重构、长文档总结以及跨模块接口一致性核查。";
    const items = [
      item("fast", "openai", "Low-latency tier."),
      item("claude-sonnet-4-extended", "anthropic", en),
      item("bare-model", "local"),
      item("深度求索 DeepSeek", "deepseek", zh),
    ];
    const opts = { title: "Select model", subtitle: "Compare", saveHint: "save default", items };
    const { overlay, state } = picker(opts, { cols: 72, rows: 24 });
    const frames = items.map((_, i) => {
      const f = overlay.render(72).map(strip);
      if (i < items.length - 1) overlay.handleInput("\x1b[B");
      return f;
    });
    const base = frames[0]!;
    const optRows = items.map((it) => rowOf(base, it.label));
    const [lCol, dCol] = [col(base[optRows[0]!]!, "fast"), col(base[optRows[0]!]!, "openai")];
    const hintsRow = rowOf(base, "Enter select");
    const marks = ["Select model", "/ ", "Enter select"];
    const chrome = (f: readonly string[]) => [f.length, ...marks.map((t) => rowOf(f, t))];
    for (const f of frames) {
      expect([f[0], f.at(-1)]).toEqual(["─".repeat(72), "─".repeat(72)]);
      expect(chrome(f)).toEqual(chrome(base));
      expect(f.every((l) => visibleWidth(l) <= 72)).toBe(true);
      expect(items.map((it) => rowOf(f, it.label))).toEqual(optRows);
      expect(items.every((it, j) => col(f[optRows[j]!]!, it.label) === lCol)).toBe(true);
      expect(items.every((it, j) => col(f[optRows[j]!]!, it.description!) === dCol)).toBe(true);
    }
    const lastOpt = Math.max(...optRows);
    const detailRow = rowOf(frames[0]!, "Low-latency");
    expect(detailRow > lastOpt && detailRow < hintsRow).toBe(true);
    expect(rowOf(frames[1]!, "Balanced coding")).toBe(detailRow);
    expect(rowOf(frames[3]!, "主力中文推理模型")).toBe(detailRow);
    expect(frames[2]!.slice(lastOpt + 1, hintsRow).every((l) => !l.trim())).toBe(true);
    overlay.handleInput("\x1b");
    expect(state.cancelled).toBe(true);
  });

  it("keeps search row and columns fixed during filtering and sizes small pickers compactly", () => {
    const tall = { cols: 80, rows: 40, color: false };
    const h = (items: PickerItem<string>[], searchable = false) =>
      picker({ title: "T", searchable, items }, tall).overlay.render(80).length;
    const noDetailH = h([item("Yes"), item("No")]);
    const oneDetailH = h([item("Yes", "", "Short."), item("No")]);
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
    const descCol = col(base[firstRow]!, "fast");
    send(overlay, "short");
    const one = overlay.render(80);
    check(one, "/ short");
    expect([rowOf(one, "fast"), col(one[firstRow]!, "fast")]).toEqual([firstRow, descCol]);
    send(overlay, "zzz");
    const zero = overlay.render(80);
    check(zero, "/ shortzzz");
    expect(zero.join("\n")).toContain("No matching items");
    overlay.handleInput("\x15");
    check(overlay.render(80), "/ ");

    const zhItems = Array.from({ length: 12 }, (_, i) => item(`model-${i + 1}`, "p"));
    const zhOpts = { cols: 64, rows: 20, color: false, locale: "zh" as const };
    const zh = picker({ title: "切换模型", items: zhItems }, zhOpts).overlay;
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
      const detail = i % 3 === 0 ? `Detail ${i} routing 中文说明.` : i % 3 === 1 ? `Note ${i}` : "";
      return item(label, `tier-${(i % 4) + 1}`, detail);
    });
    const p = picker({ title: "Catalog", items }, { cols: 76, rows: 22, color: false });
    const frames = [null, "\x1b[B", "\x1b[6~", "\x1b[6~", "\x1b[5~"].map((k) => {
      if (k) p.overlay.handleInput(k);
      return p.overlay.render(76);
    });
    const base = frames[0]!;
    const anchor = [base.length, rowOf(base, "/ "), rowOf(base, "Enter select")];
    const descCol = col(base[rowOf(base, "tier-")]!, "tier-");
    expect(descCol).toBeGreaterThan(20);
    for (const f of frames) {
      expect([f.length, rowOf(f, "/ "), rowOf(f, "Enter select")]).toEqual(anchor);
      expect(f.every((l) => !ANSI.test(l) && visibleWidth(l) <= 76)).toBe(true);
      for (const l of f) if (l.includes("tier-")) expect(col(l, "tier-")).toBe(descCol);
    }
    for (const c of [56, 48]) {
      p.resize(c, c === 56 ? 13 : 10);
      const before = p.overlay.render(c);
      p.overlay.handleInput("\x1b[B");
      const after = p.overlay.render(c);
      expect(after).toHaveLength(before.length);
      expect([...before, ...after].every((l) => !ANSI.test(l) && visibleWidth(l) <= c)).toBe(true);
    }
    p.overlay.handleInput("\r");
    expect(p.state.selected).not.toBeNull();
  });

  it("keeps slash menu geometry, filtering, narrow CJK detail, NO_COLOR, and row mapping stable", () => {
    const cmd = (l: string, d = "") => ({ value: l.slice(1), label: l, description: d });
    const cmds = [
      cmd("/model", "Pick or switch the active model with routing details"),
      cmd("/settings", "打开快捷设置菜单并管理模型、凭证与思考等级"),
      cmd("/penguin-harness-shared-prefix-command-alpha", "Run alpha workflow"),
      cmd("/plan"),
      cmd("/compact", "Compact context"),
    ];
    const [color, plain] = [createScreenTheme(true), createScreenTheme(false)];
    const menu = (o: Partial<Parameters<typeof renderMenu>[0]> = {}) =>
      renderMenu({
        items: cmds,
        prefix: "/",
        selectedIndex: 0,
        maxVisible: 5,
        width: 80,
        paddingX: 2,
        theme: color,
        ...o,
      });
    const toks = ["Pick", "打开", "Run", "", "Compact"];
    const wide = cmds.map((_, selectedIndex) => menu({ selectedIndex }));
    const base = wide[0]!.lines.map(strip);
    const descCol = col(base[0]!, "Pick");
    expect(descCol).toBeGreaterThan(20);
    for (const m of wide) {
      const p = m.lines.map(strip);
      expect(p).toHaveLength(base.length);
      expect(p.every((l) => visibleWidth(l) <= 80)).toBe(true);
      expect(m.rowToVisibleOffset).toEqual(rowMap(5, p.length));
      expect(p.slice(0, 5).map((l) => col(l, "/"))).toEqual([4, 4, 4, 4, 4]);
      expect([0, 1, 2, 4].every((r) => col(p[r]!, toks[r]!) === descCol)).toBe(true);
    }
    expect(wide[2]!.lines.slice(5).map(strip).join("\n")).toContain(cmds[2]!.label);
    expect(col(strip(menu({ items: [cmds[0]!], prefix: "/mo" }).lines[0]!), "Pick")).toBe(descCol);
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
