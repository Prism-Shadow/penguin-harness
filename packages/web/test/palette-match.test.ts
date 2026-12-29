/**
 * The search palette's pure parts (src/lib/palette/): how a match ranks, what of a row is lit, the
 * recent searches of an account, and how many Agents one question to the server may hold.
 */
import { describe, expect, it } from "vitest";
import { litParts, matchItems, matchRanges, queryTokens } from "../src/lib/palette/palette-match";
import {
  RECENT_QUERIES_MAX,
  forgetQuery,
  readRecentQueries,
  rememberQuery,
} from "../src/lib/palette/recent-queries";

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

describe("what a row lights", () => {
  it("lights the detail for the words the title does not have, and only those", () => {
    const row = item("Plan the harbour", { detail: "General / harbour-notes" });
    expect(litParts(row, "harbour")).toEqual({ title: [[9, 16]], detail: [] });
    expect(litParts(row, "harbour general")).toEqual({ title: [[9, 16]], detail: [[0, 7]] });
    expect(litParts(row, "general")).toEqual({ title: [], detail: [[0, 7]] });
    expect(litParts({ ...row, detailFinds: false }, "general")).toEqual({ title: [], detail: [] });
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
