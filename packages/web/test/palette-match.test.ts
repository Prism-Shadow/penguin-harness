/**
 * The search palette's pure parts (src/lib/palette/):
 *
 * - matching: every token must be found; a title that starts with the query ranks over one with a
 *   word that does, over one that merely holds it, over an item found only by its other words; a
 *   detail that is a path does not find the item; the highlighted spans merge and stay in order;
 * - the store: opening records the tab and text, a second opening starts over, a toggle closes;
 *   a registered source is listed until it is taken out;
 * - recent searches: newest first, once each, at most five, and a blank query is not kept.
 */
import { afterEach, describe, expect, it } from "vitest";
import { matchItems, matchRanges, scoreItem, queryTokens } from "../src/lib/palette/palette-match";
import {
  addedPaletteSources,
  closePalette,
  openPalette,
  paletteState,
  registerPaletteSource,
  togglePalette,
} from "../src/lib/palette/palette-store";
import {
  RECENT_QUERIES_MAX,
  clearRecentQueries,
  readRecentQueries,
  rememberQuery,
} from "../src/lib/palette/recent-queries";
import type { PaletteSource } from "../src/lib/palette/palette-types";

const item = (
  title: string,
  more: { detail?: string; keywords?: string[]; detailFinds?: boolean } = {},
) => ({
  title,
  ...more,
});

describe("matchItems", () => {
  it("ranks a title that starts with the query over a word start over a substring over other words", () => {
    const items = [
      item("Compare palettes"),
      item("Review the dock", { keywords: ["palette"] }),
      item("Redesign apalette"),
      item("Palette redesign"),
    ];
    expect(matchItems(items, "pal").map((i) => i.title)).toEqual([
      "Palette redesign",
      "Compare palettes",
      "Redesign apalette",
      "Review the dock",
    ]);
  });

  it("needs every token, in any order, and keeps everything for an empty query", () => {
    const items = [item("Draft release notes"), item("Release manager")];
    expect(matchItems(items, "notes release").map((i) => i.title)).toEqual(["Draft release notes"]);
    expect(matchItems(items, "   ")).toHaveLength(2);
    expect(queryTokens("  A  b ")).toEqual(["a", "b"]);
  });

  it("does not find an item by a detail that is a path", () => {
    const folder = item("release-notes", {
      detail: "/tmp/palette-seed/release-notes",
      detailFinds: false,
    });
    expect(scoreItem(folder, ["palette"])).toBe(0);
    expect(scoreItem({ ...folder, detailFinds: true }, ["palette"])).toBeGreaterThan(0);
  });

  it("finds Chinese titles and lights the matched spans, merged and in order", () => {
    expect(matchItems([item("分析上周的用户留存数据")], "留存").map((i) => i.title)).toHaveLength(
      1,
    );
    expect(matchRanges("Redesign the command palette", "pal com")).toEqual([
      [13, 16],
      [21, 24],
    ]);
    expect(matchRanges("aaaa", "aa a")).toEqual([[0, 2]]);
    expect(matchRanges("anything", "")).toEqual([]);
  });
});

describe("the palette store", () => {
  afterEach(() => closePalette());

  it("opens on the asked tab and text, focuses on a bare second opening, and toggles closed", () => {
    openPalette({ scope: "agents", query: "code" });
    const first = paletteState();
    expect(first).toMatchObject({ open: true, tab: "agents", query: "code" });
    // Asked again with nothing named (the sidebar's Search row): it stays as it is and the field
    // takes the caret; it never closes.
    openPalette();
    expect(paletteState()).toMatchObject({ open: true, tab: "agents", query: "code" });
    expect(paletteState().opening).toBe(first.opening);
    expect(paletteState().focus).toBe(first.focus + 1);
    openPalette({ scope: "all" });
    expect(paletteState()).toMatchObject({ open: true, tab: "all", query: "" });
    expect(paletteState().opening).toBe(first.opening + 1);
    togglePalette();
    expect(paletteState().open).toBe(false);
    togglePalette({ scope: "commands" });
    expect(paletteState()).toMatchObject({ open: true, tab: "commands" });
  });

  it("lists a registered source until it is taken out, one per id", () => {
    const source = (id: string): PaletteSource => ({
      id,
      tab: "apps",
      order: 1,
      heading: () => id,
      use: () => ({ items: [] }),
    });
    const offA = registerPaletteSource(source("apps"));
    const offB = registerPaletteSource(source("apps"));
    expect(addedPaletteSources()).toHaveLength(1);
    offA();
    expect(addedPaletteSources()).toHaveLength(1);
    offB();
    expect(addedPaletteSources()).toHaveLength(0);
  });
});

describe("recent searches", () => {
  const map = new Map<string, string>();
  globalThis.localStorage ??= {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  } as Storage;

  it("keeps the newest first, once each, five at most, per account, and never a blank one", () => {
    clearRecentQueries("u1");
    for (const q of ["a", "b", "a", "  ", "c", "d", "e", "f"]) rememberQuery("u1", q);
    expect(readRecentQueries("u1")).toEqual(["f", "e", "d", "c", "a"]);
    expect(readRecentQueries("u1")).toHaveLength(RECENT_QUERIES_MAX);
    expect(readRecentQueries("u2")).toEqual([]);
    clearRecentQueries("u1");
    expect(readRecentQueries("u1")).toEqual([]);
  });
});

describe("the sessions batch, in runs the server takes", () => {
  it("asks a Project of more Agents than one batch holds in several batches, none over the cap", async () => {
    const { chunks, BATCH_MAX } = await import("../src/web-app/palette/shell-palette");
    const ids = Array.from({ length: 600 }, (_, i) => `agent_${i}`);
    const runs = chunks(ids, BATCH_MAX);
    expect(runs.map((r) => r.length)).toEqual([256, 256, 88]);
    expect(runs.flat()).toEqual(ids);
    expect(chunks([], BATCH_MAX)).toEqual([]);
  });
});
