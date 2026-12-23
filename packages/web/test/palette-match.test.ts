/**
 * The search palette's pure parts (src/lib/palette/):
 *
 * - matching: every token must be found; a title that is the query ranks over one that starts with
 *   it, over one with a word that does, over one that merely holds it, over an item found only by
 *   its other words; a detail that is a path does not find the item;
 * - what is lit: the spans of the title, and of the detail for a word the title does not have;
 * - the store: opening records the tab and text, a second opening starts over, a toggle closes;
 *   a registered source is listed until it is taken out;
 * - recent searches: newest first, once each, at most five, and a blank query is not kept.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clipToMatch,
  litParts,
  matchItems,
  matchRanges,
  queryTokens,
  rankItem,
} from "../src/lib/palette/palette-match";
import {
  addedPaletteSources,
  closePalette,
  hostPaletteField,
  openPalette,
  paletteState,
  registerPaletteSource,
  togglePalette,
} from "../src/lib/palette/palette-store";
import {
  RECENT_QUERIES_MAX,
  forgetQuery,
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
    expect(rankItem(folder, ["palette"])).toBeNull();
    expect(rankItem({ ...folder, detailFinds: true }, ["palette"])).not.toBeNull();
  });

  it("puts the exact name first, and a whole prefix before scattered words", () => {
    const items = [
      item("Dock the ship"),
      item("Fix dock padding", { detail: "General / fix dock" }),
      item("Fix the dock"),
      item("Fix  Dock"),
    ];
    expect(matchItems(items, "fix dock").map((i) => i.title)).toEqual([
      "Fix  Dock",
      "Fix dock padding",
      "Fix the dock",
    ]);
  });

  it("puts a name before an item whose other words are the query, and that before its detail", () => {
    const items = [
      item("Plan the week", { detail: "harbour / notes" }),
      item("Toggle the panel", { keywords: ["harbour"] }),
      item("The harbour chart"),
      item("Harbour plan", { detail: "General" }),
    ];
    expect(matchItems(items, "harbour").map((i) => i.title)).toEqual([
      "Harbour plan",
      "The harbour chart",
      "Toggle the panel",
      "Plan the week",
    ]);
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

  it("lights the word that starts with the token, not an earlier piece of another word", () => {
    expect(matchRanges("Undocked: the dock", "dock")).toEqual([[14, 18]]);
  });

  it("lights a title whose folded form has another length", () => {
    // The ligature folds to two letters, the full-width letters to plain ones.
    expect(matchRanges("The ﬁne harbour", "harbour")).toEqual([[8, 15]]);
    expect(matchRanges("The ﬁne harbour", "fine")).toEqual([[4, 7]]);
    expect(matchRanges("ＡＢＣ report", "abc")).toEqual([[0, 3]]);
    expect(matchRanges("Cafe\u0301 notes", "notes")).toEqual([[6, 11]]);
  });
});

describe("what a row lights", () => {
  it("lights the detail for the words the title does not have, and only those", () => {
    const row = item("Plan the harbour", { detail: "General / harbour-notes" });
    expect(litParts(row, "harbour")).toEqual({ title: [[9, 16]], detail: [] });
    expect(litParts(row, "harbour general")).toEqual({ title: [[9, 16]], detail: [[0, 7]] });
    expect(litParts(row, "general")).toEqual({ title: [], detail: [[0, 7]] });
    expect(litParts({ ...row, detailFinds: false }, "general")).toEqual({ title: [], detail: [] });
  });

  it("cuts the front of a long detail so that the lit words are on screen", () => {
    const detail =
      "Watches the release train and writes the notes that go out with every harbour plan";
    const lit = matchRanges(detail, "harbour");
    const cut = clipToMatch(detail, lit, 40);
    expect(cut.text.startsWith("…")).toBe(true);
    expect(cut.text.endsWith("harbour plan")).toBe(true);
    const [start, end] = cut.ranges[0]!;
    expect(cut.text.slice(start, end)).toBe("harbour");
    expect(end).toBeLessThanOrEqual(40);
    // What already fits is left alone.
    expect(clipToMatch("General / harbour", [[10, 17]], 40)).toEqual({
      text: "General / harbour",
      ranges: [[10, 17]],
    });
    // What is left does not open with the separator before the match.
    const place = "A General Agent of many words / harbour";
    expect(clipToMatch(place, matchRanges(place, "harbour"), 18).text).toBe("…harbour");
    // A CJK character is two wide.
    const zh = "负责整理每周的发布说明并且核对所有的港口地图";
    const zhCut = clipToMatch(zh, matchRanges(zh, "港口"), 20);
    expect(zhCut.text.startsWith("…")).toBe(true);
    expect(zhCut.text).toContain("港口");
  });
});

describe("the palette store", () => {
  afterEach(() => closePalette());

  it("opens on the asked tab and text, focuses on a bare second opening, and toggles closed", () => {
    const takeCaret = vi.fn();
    const withdraw = hostPaletteField(takeCaret);
    openPalette({ scope: "agents", query: "code" });
    // The field has the caret before the press that opens the panel is over.
    expect(takeCaret).toHaveBeenCalledTimes(1);
    const first = paletteState();
    expect(first).toMatchObject({ open: true, tab: "agents", query: "code" });
    // Asked again with nothing named (the sidebar's Search row): it stays as it is and the field
    // takes the caret; it never closes.
    openPalette();
    expect(paletteState()).toMatchObject({ open: true, tab: "agents", query: "code" });
    expect(paletteState().opening).toBe(first.opening);
    expect(takeCaret).toHaveBeenCalledTimes(2);
    openPalette({ scope: "all" });
    expect(paletteState()).toMatchObject({ open: true, tab: "all", query: "" });
    expect(paletteState().opening).toBe(first.opening + 1);
    togglePalette();
    expect(paletteState().open).toBe(false);
    togglePalette({ scope: "commands" });
    expect(paletteState()).toMatchObject({ open: true, tab: "commands" });
    // A panel that is gone is asked no more.
    withdraw();
    takeCaret.mockClear();
    openPalette();
    expect(takeCaret).not.toHaveBeenCalled();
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
    forgetQuery("u1");
    for (const q of ["a", "b", "a", "  ", "c", "d", "e", "f"]) rememberQuery("u1", q);
    expect(readRecentQueries("u1")).toEqual(["f", "e", "d", "c", "a"]);
    expect(readRecentQueries("u1")).toHaveLength(RECENT_QUERIES_MAX);
    expect(readRecentQueries("u2")).toEqual([]);
    forgetQuery("u1");
    expect(readRecentQueries("u1")).toEqual([]);
  });
});

describe("the sessions batch, in runs the server takes", () => {
  it("asks a Project of more Agents than one batch holds in several batches, none over the cap", async () => {
    const { chunks, BATCH_MAX } = await import("../src/lib/palette/palette-match");
    const ids = Array.from({ length: 600 }, (_, i) => `agent_${i}`);
    const runs = chunks(ids, BATCH_MAX);
    expect(runs.map((r) => r.length)).toEqual([256, 256, 88]);
    expect(runs.flat()).toEqual(ids);
    expect(chunks([], BATCH_MAX)).toEqual([]);
  });
});
