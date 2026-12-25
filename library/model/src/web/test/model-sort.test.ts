/**
 * The order of the models inside each group on the models page (model-sort.ts), and where each
 * group's choice is kept.
 *
 * - Given no choice for a group, its models are listed newest first: the catalog's lines in its
 *   order, and within a line the higher version first.
 * - Given "price, low to high", the cheapest by the blended price billed right now comes first; the
 *   blend weighs 85% cache hits, 10% cache misses and 5% output.
 * - Given competing cache, input and output prices, both price orders use that token mix.
 * - Given "price, high to low", the dearest model comes first.
 * - Given "name", models are listed by the name their card shows (the model id when they have
 *   none), case ignored and digit runs read as numbers — GLM-5.2 before GLM-5.10 — in either UI
 *   language.
 * - A free model leads the low-to-high order; a model with no price ends the list in both
 *   directions; equal prices fall back to the name.
 * - A running promotion, and an off-peak hour, move a model exactly as far as they move the
 *   price on its card; at peak it is back at its list price and its place.
 * - A search's matches keep their group's sort, and sorting never moves a group.
 * - A choice is kept per group, in this browser: another group stays on the newest first, and the
 *   choice is read back after a reload. Choosing the newest first again forgets it; a choice that
 *   changes nothing is not written.
 * - Storage that throws, or holds anything but known sorts, leaves every group on the newest first,
 *   and a failed write is swallowed.
 * - A user-defined group named like an Object method keeps its own choice.
 */
import { describe, expect, it } from "vitest";
import {
  groupModelRows,
  type ModelRowLike,
  type PricingBucketsLike,
} from "@prismshadow/penguin-web/internal";
import { MODEL_CATALOG } from "@prismshadow/penguin-library-model/model-catalog";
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
import {
  listPriceRow,
  offPeakInstant,
  peakInstant,
  scheduledEntry,
} from "@prismshadow/penguin-web/test-helpers/off-peak";
import {
  blockedStorage,
  memoryStorage,
  stubLocalStorage,
} from "@prismshadow/penguin-web/test-helpers/storage";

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
    // Cheap uncached input loses to cheap cache reads on the requested workload.
    const inputCheap = row("input-cheap", ["1", "0.1", "0.1"]);
    const cacheCheap = row("cache-cheap", ["0.01", "2", "6"]);
    const evenlyPriced = row("evenly-priced", ["0.6", "0.6", "0.6"]);
    expect(blendedPrice(cacheCheap, NOW)).toBeCloseTo(0.5085, 9);
    const rows = [inputCheap, evenlyPriced, cacheCheap];
    expect(ids(sortGroupRows(rows, "price-asc", NOW, "en"))).toEqual([
      "cache-cheap",
      "evenly-priced",
      "input-cheap",
    ]);
    expect(ids(sortGroupRows(rows, "price-desc", NOW, "en"))).toEqual([
      "input-cheap",
      "evenly-priced",
      "cache-cheap",
    ]);
  });

  it("price high to low lists the dearest model first", () => {
    expect(ids(sortGroupRows([cheap, dear, tiny, mid], "price-desc", NOW, "en"))).toEqual([
      "dear",
      "mid",
      "cheap",
      "tiny",
    ]);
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

  it("equal prices, and models with no price, fall back to the name", () => {
    const rows = [
      row("b-twin", ["0.1", "0.5", "2"]),
      row("unpriced-b", ["", "", ""]),
      row("a-twin", ["0.1", "0.5", "2"]),
      row("unpriced-a", ["", "", ""]),
    ];
    for (const sort of ["price-asc", "price-desc"] as const) {
      expect(ids(sortGroupRows(rows, sort, NOW, "en")), sort).toEqual([
        "a-twin",
        "b-twin",
        "unpriced-a",
        "unpriced-b",
      ]);
    }
  });

  it("a running promotion moves a model as far as it moves the price on its card", () => {
    const list = row("promoted", ["0.2", "1", "4"]); // 0.47 at list price
    const rival = row("rival", ["0.2", "1", "2"]); // 0.37
    expect(ids(sortGroupRows([list, rival], "price-asc", NOW, "en"))).toEqual([
      "rival",
      "promoted",
    ]);
    // Half off: all three displayed rates, and the blended price, halve.
    const promoted = { ...list, discount: 0.5 };
    expect(blendedPrice(promoted, NOW)).toBeCloseTo(0.235, 9);
    expect(ids(sortGroupRows([promoted, rival], "price-asc", NOW, "en"))).toEqual([
      "promoted",
      "rival",
    ]);
  });

  it("an off-peak hour moves a scheduled model ahead, and the peak hour puts it back", () => {
    // A scheduled entry's own row as a new Project stores it: its peak (list) price.
    const entry = scheduledEntry();
    const scheduled: Row = listPriceRow(entry);
    const { pricing, offPeakDiscount: schedule } = entry;
    // Halfway between the entry's peak rate and its off-peak one: dearer than the tier, cheaper
    // than peak, whatever the tier's rate.
    const between = 1 - schedule.rate / 2;
    const rival = row(
      "rival",
      [
        String(pricing.cache_read * between),
        String(pricing.cache_write * between),
        String(pricing.output * between),
      ],
      { provider: entry.provider },
    );
    expect(
      ids(sortGroupRows([scheduled, rival], "price-asc", peakInstant(schedule), "en")),
    ).toEqual(["rival", entry.modelId]);
    expect(
      ids(sortGroupRows([scheduled, rival], "price-asc", offPeakInstant(schedule), "en")),
    ).toEqual([entry.modelId, "rival"]);
  });

  it("a search's matches keep their group's sort, and no group moves", () => {
    const rows = [
      dear,
      row("glm-b", ["0.1", "0.4", "1"], { provider: "zhipu" }),
      mid,
      row("glm-a", ["0.1", "0.9", "1"], { provider: "zhipu" }),
      cheap,
    ];
    // Z.AI dragged to the top and sorted by name; OpenRouter by its price.
    const order = ["zhipu"];
    const sorts = withModelGroupSort(
      withModelGroupSort({}, "zhipu", "name"),
      "openrouter",
      "price-asc",
    );
    const unsorted = groupModelRows(rows, "", order);
    const groups = sortModelGroups(unsorted, sorts, NOW, "en");
    expect(groups.map((g) => g.provider.id)).toEqual(unsorted.map((g) => g.provider.id));
    expect(groups.map((g) => [g.provider.id, ids(g.rows)])).toEqual([
      ["zhipu", ["glm-a", "glm-b"]],
      ["openrouter", ["cheap", "mid", "dear"]],
      ["custom", []],
    ]);
    // "ea" finds dear and cheap, in the order the whole group would list them.
    const found = sortModelGroups(groupModelRows(rows, "ea", order), sorts, NOW, "en");
    expect(found.map((g) => [g.provider.id, ids(g.rows)])).toEqual([
      ["openrouter", ["cheap", "dear"]],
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

  it("keeps the catalog's order of lines, and of two models with one version", () => {
    const google = MODEL_CATALOG.filter((m) => m.provider === "google" && !m.retired && !m.tool);
    const rows = named(
      "google",
      google.map((m) => [m.modelId, m.displayName]),
    );
    expect(newest([...rows].reverse())).toEqual(newest(rows));
    expect(newest(rows).indexOf("gemini-4-neon")).toBeLessThan(
      newest(rows).indexOf("gemini-3.8-flash"),
    );
  });

  it("puts a model the catalog lacks into its line, and an unknown line at the end", () => {
    expect(
      newest(
        named("openrouter", [
          ["acme/own-model"],
          ["anthropic/claude-opus-4.8", "Claude Opus 4.8"],
          ["anthropic/claude-opus-9"],
        ]),
      ),
    ).toEqual(["anthropic/claude-opus-9", "anthropic/claude-opus-4.8", "acme/own-model"]);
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

  it("choosing the newest first again forgets the group's choice, and a no-op is not written", () => {
    const storage = memoryStorage();
    const chosen = withModelGroupSort(
      withModelGroupSort({}, "openrouter", "price-desc"),
      "tokendance",
      "name",
    );
    const reset = withModelGroupSort(chosen, "openrouter", "newest");
    storeModelGroupSorts(reset, storage);
    expect(JSON.parse(storage.map.get(MODEL_GROUP_SORTS_KEY)!)).toEqual({ tokendance: "name" });
    // The page skips the write when the same object comes back.
    expect(withModelGroupSort(reset, "tokendance", "name")).toBe(reset);
    expect(withModelGroupSort(reset, "deepseek", "newest")).toBe(reset);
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

  it("keeps only known sorts under a group id, and swallows a write that fails", () => {
    const stored = memoryStorage({
      [MODEL_GROUP_SORTS_KEY]: JSON.stringify({
        openrouter: "name",
        tokendance: "cheapest",
        deepseek: 3,
        "": "price-desc",
        google: "newest",
      }),
    });
    expect(initialModelGroupSorts(stored)).toEqual({ openrouter: "name" });
    expect(() => storeModelGroupSorts({ openrouter: "name" }, blockedStorage())).not.toThrow();
  });

  it("reads and writes this browser's localStorage when no storage is given", () => {
    const storage = stubLocalStorage();
    storeModelGroupSorts(withModelGroupSort({}, "openrouter", "name"));
    expect(storage.map.has(MODEL_GROUP_SORTS_KEY)).toBe(true);
    expect(modelGroupSortOf(initialModelGroupSorts(), "openrouter")).toBe("name");
    // A browser with site data blocked throws on every call, the global included.
    stubLocalStorage(blockedStorage());
    expect(modelGroupSortOf(initialModelGroupSorts(), "openrouter")).toBe("newest");
    expect(() => storeModelGroupSorts({ openrouter: "name" })).not.toThrow();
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
