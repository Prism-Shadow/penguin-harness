/**
 * The price in a model's row (model-price.tsx): one line of what goes in and what comes out. The
 * column's head says "per million Tokens", so a price in another unit has to name it, and a side
 * that costs nothing is left out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalogEntryFor } from "@prismshadow/penguin-library-model/model-catalog";
import { rowPrice } from "@prismshadow/penguin-library-model/web/models/model-price";
import type { RowState } from "@prismshadow/penguin-library-model/web/models/models-page";
import { S } from "@prismshadow/penguin-web/internal";

/** The row a built-in model gets: its stored prices are the catalogue's list prices. */
function builtIn(provider: string, modelId: string): RowState {
  const entry = catalogEntryFor(provider, modelId)!;
  const { cache_read, cache_write, output, image, audio, tool } = entry.pricing!;
  const side = (p: typeof image) =>
    p && { cacheRead: p.cache_read, cacheWrite: p.cache_write, output: p.output };
  return {
    provider,
    modelId,
    chatEligible: entry.tool !== true,
    cacheRead: String(cache_read),
    cacheWrite: String(cache_write),
    output: String(output),
    modalityPrices: { image: side(image), audio: side(audio), tool: side(tool) },
  } as unknown as RowState;
}
const price = (provider: string, modelId: string) => {
  const found = rowPrice(builtIn(provider, modelId), "CNY");
  if (typeof found !== "object") throw new Error(`${modelId} has no price`);
  return found;
};

beforeEach(() => {
  // A Friday, 04:30 in Beijing: off-peak.
  vi.useFakeTimers({ now: new Date("2026-12-24T20:30:00Z"), toFake: ["Date"] });
});
afterEach(() => void vi.useRealTimers());

describe("a price that isn't per million Tokens", () => {
  it.each([
    ["deepseek", "deepseek-tts", `¥300${S.models.priceUnits.character}`],
    ["deepseek", "deepseek-asr", `¥0.78${S.models.priceUnits.second}`],
    ["openrouter", "bytedance-seed/seedream-5-0-flash", `¥0.126${S.models.priceUnits.image}`],
    ["openrouter", "fish-audio/drama-3", `¥70${S.models.priceUnits.byte}`],
  ])("%s/%s names its unit, once", (provider, modelId, line) => {
    const { billed, byToken, note } = price(provider, modelId);
    expect(billed).toEqual([line]);
    expect(byToken).toBe(false);
    expect(note).toBeUndefined();
  });

  it("is a call's for a web search", () => {
    expect(price("deepseek", "deepseek-search").billed).toEqual([
      `¥0.005${S.models.priceUnitPerCall}`,
    ]);
  });
});

it("a model that makes pictures is priced by them, its text in the note", () => {
  const { billed, note } = price("google", "gemini-nano-banana-3");
  expect(billed).toEqual(["¥10.5", "¥210"]);
  expect(note).toContain("¥52.5");
});

it("says the off-peak hours while they run and while they don't", () => {
  const off = price("deepseek", "deepseek-v4-pro");
  expect(off.saving?.label).toContain("50%");
  vi.setSystemTime(new Date("2026-12-25T02:00:00Z"));
  const peak = price("deepseek", "deepseek-v4-pro");
  expect(peak.saving).toBeUndefined();
  expect(Number.parseFloat(peak.billed[0]!.slice(1))).toBeGreaterThan(
    Number.parseFloat(off.billed[0]!.slice(1)),
  );
  for (const { hours, note } of [off, peak]) {
    expect(hours).toBeTruthy();
    expect(note).toContain(hours);
  }
});
