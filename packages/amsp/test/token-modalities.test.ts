import { describe, expect, it } from "vitest";
import { addTokenCounts, emptyModalityCounts, tokenCountsOf } from "../src/records/index.js";
import type { ModalityCounts, TokenCounts } from "../src/records/index.js";

const bucket = (over: Partial<ModalityCounts>): ModalityCounts => ({
  ...emptyModalityCounts(),
  ...over,
});

describe("token counts split by modality", () => {
  it("writes no breakdown when every Token is text and no tool call was billed", () => {
    const counts = tokenCountsOf({
      cache_read: bucket({ text: 100 }),
      cache_write: bucket({ text: 20 }),
      output: bucket({ text: 5 }),
    });
    expect(counts).toEqual({ cache_read: 100, cache_write: 20, output: 5, total: 125 });
  });

  it("keeps the breakdown and sums Tokens only, leaving billed tool calls out of every sum", () => {
    const counts = tokenCountsOf({
      cache_read: bucket({ text: 10 }),
      cache_write: bucket({ text: 40, image: 1000 }),
      output: bucket({ text: 7, tool: 2 }),
    });
    expect(counts.cache_write).toBe(1040);
    expect(counts.output).toBe(7);
    expect(counts.total).toBe(1057);
    expect(counts.modalities?.output.tool).toBe(2);
    expect(counts.modalities?.cache_write.image).toBe(1000);
  });

  it("adds a record written before the split as text to one that carries it", () => {
    const old: TokenCounts = { cache_read: 30, cache_write: 10, output: 4, total: 44 };
    const media = tokenCountsOf({
      cache_read: bucket({}),
      cache_write: bucket({ audio: 300 }),
      output: bucket({ image: 1000, tool: 1 }),
    });
    const sum = addTokenCounts(old, media);
    expect(sum).toMatchObject({ cache_read: 30, cache_write: 310, output: 1004, total: 1344 });
    expect(sum.modalities).toEqual({
      cache_read: bucket({ text: 30 }),
      cache_write: bucket({ text: 10, audio: 300 }),
      output: bucket({ text: 4, image: 1000, tool: 1 }),
    });
  });

  it("adds two text-only records without growing a breakdown", () => {
    const a: TokenCounts = { cache_read: 1, cache_write: 2, output: 3, total: 6 };
    expect(addTokenCounts(a, a)).toEqual({ cache_read: 2, cache_write: 4, output: 6, total: 12 });
  });
});
