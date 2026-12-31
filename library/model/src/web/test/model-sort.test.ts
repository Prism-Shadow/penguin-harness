/**
 * The order of a provider's models, and where the choice is kept.
 *
 * - By the price billed now, weighted as Agents use a model; a free model leads low to high, one without a price ends either way.
 * - By name as the card shows it, digit runs as numbers.
 * - Newest first by the version in the name.
 * - A choice belongs to one provider, also one named like an Object method.
 */
import { describe, expect, it } from "vitest";
import {
  groupModelRows,
  type ModelRowLike,
  type PricingBucketsLike,
} from "@prismshadow/penguin-web/internal";
import {
  MODEL_GROUP_SORTS_KEY,
  blendedPrice,
  initialModelGroupSorts,
  modelLine,
  modelGroupSortOf,
  sortGroupRows,
  sortModelGroups,
  storeModelGroupSorts,
  withModelGroupSort,
} from "@prismshadow/penguin-library-model/web/models/model-sort";
import { blockedStorage, memoryStorage } from "@prismshadow/penguin-web/test-helpers/storage";

type Row = ModelRowLike & PricingBucketsLike;

/** A row in a group of hand-added models, priced in USD per million Tokens ("" = no price). */
const row = (
  modelId: string,
  [cacheRead, cacheWrite, output]: [string, string, string],
  extra: Partial<Row> = {},
): Row => ({ provider: "openrouter", modelId, cacheRead, cacheWrite, output, ...extra });

const NOW = new Date("2026-10-10T12:00:00Z");
const ids = (rows: readonly Row[]): string[] => rows.map((r) => r.modelId);

/** Different cache, input and output prices, in increasing blended-price order. */
const cheap = row("cheap", ["0.1", "0.5", "2"]);
const mid = row("mid", ["0.2", "2", "8"]);
const tiny = row("tiny", ["0.01", "0.2", "1.4"]);
const dear = row("dear", ["1", "5", "13"]);
const free = row("free", ["0", "0", "0"]);
const unpriced = row("unpriced", ["", "", ""]);

describe("sorting a group's models", () => {
  it("with price, low to high, a group lists the cheapest by the price billed now first", () => {
    const sorts = withModelGroupSort({}, "openrouter", "price-asc");
    const [group] = sortModelGroups(groupModelRows([mid, dear, cheap, tiny], ""), sorts, NOW, "en");
    expect(ids(group!.rows)).toEqual(["tiny", "cheap", "mid", "dear"]);
  });

  it("price orders use 85% cache hits, 10% cache misses and 5% output", () => {
    // Cheap uncached input loses to cheap cache reads.
    const inputCheap = row("input-cheap", ["1", "0.1", "0.1"]);
    const cacheCheap = row("cache-cheap", ["0.01", "2", "6"]);
    const evenlyPriced = row("evenly-priced", ["0.6", "0.6", "0.6"]);
    expect(blendedPrice(cacheCheap, NOW)).toBeCloseTo(0.5085, 9);
    const rows = [inputCheap, evenlyPriced, cacheCheap];
    const lowFirst = ["cache-cheap", "evenly-priced", "input-cheap"];
    expect(ids(sortGroupRows(rows, "price-asc", NOW, "en"))).toEqual(lowFirst);
    expect(ids(sortGroupRows(rows, "price-desc", NOW, "en"))).toEqual(lowFirst.toReversed());
  });

  it.each(["en", "zh"])(
    "by name (%s), models are listed by the name their card shows, digit runs read as numbers",
    (locale) => {
      const rows = [
        row("z-ai/glm-5.10", ["1", "1", "1"], { displayName: "GLM-5.10" }),
        row("z-ai/glm-5.2", ["9", "9", "9"], { displayName: "GLM-5.2" }),
        // No display name: the card shows the id, and so does the order.
        row("deepseek-flash", ["1", "1", "1"]),
        // A name cleared to blanks reads as no name at all.
        row("ant/claude", ["1", "1", "1"], { displayName: "  " }),
        row("x/glm-5.3", ["1", "1", "1"], { displayName: "glm-5.3" }),
      ];
      expect(ids(sortGroupRows(rows, "name", NOW, locale))).toEqual([
        "ant/claude",
        "deepseek-flash",
        "z-ai/glm-5.2",
        "x/glm-5.3",
        "z-ai/glm-5.10",
      ]);
    },
  );

  it("a free model leads low to high, and a model with no price ends the list either way", () => {
    const rows = [unpriced, cheap, free, dear];
    expect(ids(sortGroupRows(rows, "price-asc", NOW, "en"))).toEqual([
      "free",
      "cheap",
      "dear",
      "unpriced",
    ]);
    expect(ids(sortGroupRows(rows, "price-desc", NOW, "en"))).toEqual([
      "dear",
      "cheap",
      "free",
      "unpriced",
    ]);
    // A price missing a bucket saves as no price at all, so it sorts as one.
    const partial = row("partial", ["", "0.1", "0.1"]);
    expect(blendedPrice(partial, NOW)).toBeUndefined();
    expect(ids(sortGroupRows([partial, cheap], "price-asc", NOW, "en"))).toEqual([
      "cheap",
      "partial",
    ]);
  });
});

describe("newest first", () => {
  const named = (provider: string, models: [id: string, displayName?: string][]) =>
    models.map(([modelId, displayName]) =>
      row(modelId, ["1", "1", "1"], { provider, ...(displayName && { displayName }) }),
    );
  const newest = (rows: Row[]) => ids(sortGroupRows(rows, "newest", NOW, "en"));

  it("reads a model's line and version from its name or its id", () => {
    expect(modelLine("Claude Opus 4.8")).toEqual({ line: "claude opus", version: [4, 8] });
    expect(modelLine("anthropic/claude-opus-4-8-20250929")).toEqual({
      line: "claude opus",
      version: [4, 8],
    });
    expect(modelLine("Qwen4 Max")).toEqual({ line: "qwen", version: [4] });
    expect(modelLine("deepseek-v4-flash-0731")).toEqual({ line: "deepseek v", version: [4] });
    expect(modelLine("Qwen 3.6-35B")).toEqual({ line: "qwen", version: [3, 6] });
    expect(modelLine("Jina Reader")).toEqual({ line: "jina reader", version: [] });
  });

  it("puts the higher version of a line first, whatever order the table has", () => {
    // TokenDance lists its GLM from the lowest up.
    expect(
      newest(
        named("tokendance", [
          ["glm-5.2", "GLM-5.2"],
          ["glm-5.10", "GLM-5.10"],
          ["glm-5.4", "GLM-5.4"],
        ]),
      ),
    ).toEqual(["glm-5.10", "glm-5.4", "glm-5.2"]);
  });
});

describe("remembering each group's sort", () => {
  it("a choice is kept for its group alone, and read back after a reload", () => {
    const storage = memoryStorage();
    const chosen = withModelGroupSort({}, "openrouter", "name");
    storeModelGroupSorts(chosen, storage);
    const reloaded = initialModelGroupSorts(storage);
    expect(modelGroupSortOf(reloaded, "openrouter")).toBe("name");
    expect(modelGroupSortOf(reloaded, "tokendance")).toBe("newest");
  });

  it.each<[string, () => Storage]>([
    ["blocked", () => blockedStorage()],
    ["unparseable", () => memoryStorage({ [MODEL_GROUP_SORTS_KEY]: "{not json" })],
    ["not an object", () => memoryStorage({ [MODEL_GROUP_SORTS_KEY]: '["name"]' })],
    ["null", () => memoryStorage({ [MODEL_GROUP_SORTS_KEY]: "null" })],
  ])("%s storage leaves every group on the newest first", (_, storage) => {
    const sorts = initialModelGroupSorts(storage());
    expect(modelGroupSortOf(sorts, "openrouter")).toBe("newest");
  });

  it("a user-defined group named like an Object method keeps its own choice", () => {
    for (const id of ["constructor", "toString", "__proto__"]) {
      expect(modelGroupSortOf({}, id), id).toBe("newest");
      const chosen = withModelGroupSort({}, id, "name");
      expect(modelGroupSortOf(chosen, id), id).toBe("name");
      const storage = memoryStorage();
      storeModelGroupSorts(chosen, storage);
      expect(modelGroupSortOf(initialModelGroupSorts(storage), id), id).toBe("name");
    }
  });
});
