/**
 * model-grouping.ts unit tests: search filtering (id / display name / provider name,
 * case-insensitive) and grouping by provider — grouping reads the row's **provider field**
 * directly ((provider, model_id) are stored as separate columns; id is never concatenated
 * or split anywhere); built-in group order follows MODEL_PROVIDERS with custom last, and any
 * provider not in the catalog becomes a custom-built group — each forms its own
 * group, sorted by name and appended after custom; empty groups are hidden, except the
 * custom group, which is always shown when there's no search query, hosting the generic
 * "add model" entry point. Also covers the chat dropdown's visibility rule (visibleChatModels):
 * models with a key only by default (a stored masked key or a masked env fallback, judged by
 * hasConfiguredKey), selected/default always visible, everything listed when nothing is
 * configured or on showAll. turnPricing prices a chat turn on the Project's row, and on the
 * catalog's price for a former default model the table no longer has, nothing for any other.
 */
import { describe, expect, it } from "vitest";
import {
  MODEL_CATALOG,
  MODEL_PROVIDERS,
  catalogEntryFor,
  effectivePricing,
  providerInfo,
} from "@prismshadow/penguin-server/model-catalog";
import {
  cardPriceSlot,
  discountedPrice,
  groupModelRows,
  hasConfiguredKey,
  isFreeModel,
  matchesQuery,
  orderModelsLikeLibrary,
  peakWindows,
  promotedPricing,
  turnPricing,
  visibleChatModels,
  type ModelCredentialRowLike,
  type ModelRowLike,
} from "../src/lib/model-grouping";

import { zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import {
  SCHEDULED,
  listPriceRow,
  offPeakInstant,
  peakInstant,
  peakOfOneOnly,
  scheduledEntry,
} from "./helpers/off-peak";

/**
 * Three built-in groups in the catalogue's own order, taken by position rather than by name, so
 * the library order below holds whatever the catalogue is curated to.
 */
const [FIRST, SECOND, THIRD] = MODEL_PROVIDERS.map((p) => p.id).filter((id) => id !== "custom") as [
  string,
  string,
  string,
];

const rows: ModelRowLike[] = [
  { provider: SECOND, modelId: "claude-sonnet-4-6", displayName: "Claude Sonnet 4.6" },
  { provider: SECOND, modelId: "claude-opus-4-8", displayName: "Claude Opus 4.8" },
  { provider: THIRD, modelId: "kimi-k2.6", displayName: "Kimi K2.6" },
  { provider: FIRST, modelId: "MiniMax-M3", displayName: "MiniMax M3" },
  { provider: "custom", modelId: "my-proxy-model" },
  { provider: "unknown-vendor", modelId: "weird-model" }, // provider not in the catalog → custom-built group
];

describe("matchesQuery", () => {
  it("an empty query is always true", () => {
    expect(matchesQuery(rows[0]!, "")).toBe(true);
    expect(matchesQuery(rows[0]!, "   ")).toBe(true);
  });

  it("matches by model_id / display name / provider name, case-insensitive", () => {
    expect(matchesQuery(rows[0]!, "SONNET")).toBe(true); // display name
    expect(matchesQuery(rows[0]!, "claude-sonnet")).toBe(true); // upstream id
    expect(matchesQuery(rows[0]!, SECOND)).toBe(true); // provider
    expect(matchesQuery(rows[2]!, providerInfo(THIRD)!.label)).toBe(true); // provider label
    expect(matchesQuery(rows[0]!, "gemini")).toBe(false);
  });

  it("custom models without a display name match by id and the Custom group name", () => {
    const customRow = rows.find((row) => row.provider === "custom")!;
    const customBuiltRow = rows.find((row) => row.provider === "unknown-vendor")!;
    expect(matchesQuery(customRow, "proxy")).toBe(true);
    expect(matchesQuery(customRow, "custom")).toBe(true);
    // Custom-built groups are searchable by their group name (raw provider value); no longer folded into the Custom bucket.
    expect(matchesQuery(customBuiltRow, "unknown-vendor")).toBe(true);
    expect(matchesQuery(customBuiltRow, "custom")).toBe(false);
  });
});

describe("groupModelRows", () => {
  it("groups by the row's provider (order follows MODEL_PROVIDERS), custom last, custom-built groups appended after", () => {
    const groups = groupModelRows(rows, "");
    // The built-in groups stand in the catalog's own order, whatever it is curated to be.
    expect(groups.map((g) => g.provider.id)).toEqual([
      FIRST,
      SECOND,
      THIRD,
      "custom",
      "unknown-vendor",
    ]);
    const rowsOf = (id: string) =>
      groups.find((g) => g.provider.id === id)!.rows.map((r) => r.modelId);
    expect(rowsOf(SECOND)).toEqual(["claude-sonnet-4-6", "claude-opus-4-8"]);
    expect(rowsOf(FIRST)).toEqual(["MiniMax-M3"]);
    expect(rowsOf("custom")).toEqual(["my-proxy-model"]);
    // Custom-built group: synthesized provider info — label is the group name, OpenAI-protocol semantics (env falls back to OPENAI_*).
    const built = groups.at(-1)!;
    expect(built.provider.label).toBe("unknown-vendor");
    expect(built.provider.envKey).toBe("OPENAI_API_KEY");
    expect(built.rows.map((r) => r.modelId)).toEqual(["weird-model"]);
  });

  it("the custom group always shows without a search query (returned even when empty, hosting the add entry point)", () => {
    const vendorOnly: ModelRowLike[] = [{ provider: THIRD, modelId: "kimi-k2.6" }];
    const groups = groupModelRows(vendorOnly, "");
    expect(groups.map((g) => g.provider.id)).toEqual([THIRD, "custom"]);
    expect(groups[1]!.rows).toEqual([]);
    // Empty groups for other providers stay hidden (only that vendor and custom appear above).
    // With a search query, the empty custom group no longer appears.
    expect(groupModelRows(vendorOnly, "kimi").map((g) => g.provider.id)).toEqual([THIRD]);
  });

  it("searching keeps only matching rows; empty groups are not returned", () => {
    const groups = groupModelRows(rows, "kimi");
    expect(groups).toHaveLength(1);
    expect(groups[0]!.provider.id).toBe(THIRD);
    expect(groups[0]!.rows.map((r) => r.modelId)).toEqual(["kimi-k2.6"]);
    expect(groupModelRows(rows, "no-such-model")).toEqual([]);
  });

  it("a `/` inside the upstream id (gateway models) is just a character: grouping reads only the provider field", () => {
    const gateway: ModelRowLike[] = [{ provider: SECOND, modelId: "xiaomi/mimo-v2.5" }];
    const groups = groupModelRows(gateway, "");
    expect(groups.map((g) => g.provider.id)).toEqual([SECOND, "custom"]);
    expect(groups[0]!.rows[0]!.modelId).toBe("xiaomi/mimo-v2.5");
    expect(matchesQuery(gateway[0]!, "mimo")).toBe(true);
  });

  it("the same model_id under different providers coexists: each in its own group, never merged", () => {
    const dup: ModelRowLike[] = [
      { provider: THIRD, modelId: "kimi-k2.6" },
      { provider: SECOND, modelId: "kimi-k2.6" },
    ];
    const groups = groupModelRows(dup, "");
    expect(groups.map((g) => g.provider.id)).toEqual([SECOND, THIRD, "custom"]);
    expect(groups[0]!.rows).toHaveLength(1);
    expect(groups[1]!.rows).toHaveLength(1);
  });

  it("multiple custom-built groups sort by name and append after custom", () => {
    const mixed: ModelRowLike[] = [
      { provider: "zeta-lab", modelId: "z-1" },
      { provider: "alpha-proxy", modelId: "a-1" },
    ];
    const groups = groupModelRows(mixed, "");
    expect(groups.map((g) => g.provider.id)).toEqual(["custom", "alpha-proxy", "zeta-lab"]);
    // Search matches a custom-built group's name: only that group is kept.
    expect(groupModelRows(mixed, "zeta").map((g) => g.provider.id)).toEqual(["zeta-lab"]);
  });
});

describe("hasConfiguredKey", () => {
  it("a stored (masked) key counts as configured", () => {
    expect(
      hasConfiguredKey({
        provider: "anthropic",
        modelId: "m",
        credential: { apiKeyMasked: "sk-a***xyz" },
      }),
    ).toBe(true);
    expect(hasConfiguredKey({ provider: "anthropic", modelId: "m" })).toBe(false);
    expect(hasConfiguredKey({ provider: "anthropic", modelId: "m", credential: {} })).toBe(false);
  });

  it("a masked env fallback counts too: the server reports it only for a variable that holds a value", () => {
    expect(
      hasConfiguredKey({ provider: "anthropic", modelId: "m", envKeyMasked: "sk-a\u20263456" }),
    ).toBe(true);
    // Stored key absent but the environment behind it: still configured, same as the model card shows.
    expect(
      hasConfiguredKey({
        provider: "anthropic",
        modelId: "m",
        credential: {},
        envKeyMasked: "sk-a\u20263456",
      }),
    ).toBe(true);
  });

  it("envKey alone is merely the NAME of a fallback var (nothing says it is set): never counts", () => {
    const envOnly = { provider: "anthropic", modelId: "m", envKey: "ANTHROPIC_API_KEY" };
    expect(hasConfiguredKey(envOnly)).toBe(false);
  });
});

describe("visibleChatModels", () => {
  const configured = (provider: string, modelId: string): ModelCredentialRowLike => ({
    provider,
    modelId,
    credential: { apiKeyMasked: "sk-***" },
  });
  const keyless = (provider: string, modelId: string): ModelCredentialRowLike => ({
    provider,
    modelId,
  });
  const pool: ModelCredentialRowLike[] = [
    keyless(FIRST, "alpha-v4"),
    configured(SECOND, "beta-sonnet"),
    keyless(SECOND, "beta-opus-q7"),
    configured(THIRD, "gamma-kimi-q7"),
    keyless("custom", "my-proxy"),
  ];

  it("by default lists only key-configured models, in library order", () => {
    expect(visibleChatModels(pool, { showAll: false, query: "" }).map((m) => m.modelId)).toEqual([
      "beta-sonnet",
      "gamma-kimi-q7",
    ]);
  });

  it("an env-backed model is listed like a stored-key one, not hidden behind show-all", () => {
    const envBacked: ModelCredentialRowLike = {
      provider: SECOND,
      modelId: "beta-opus-q7",
      envKeyMasked: "sk-a\u20263456",
    };
    const withEnv = [...pool.filter((m) => m.modelId !== "beta-opus-q7"), envBacked];
    expect(visibleChatModels(withEnv, { showAll: false, query: "" }).map((m) => m.modelId)).toEqual(
      [
        "beta-sonnet",
        "beta-opus-q7", // env fallback only — still counts as having a key
        "gamma-kimi-q7",
      ],
    );
    // The "show models without key" expander counts only the two genuinely key-less rows.
    expect(
      visibleChatModels(withEnv, { showAll: true, query: "" }).length -
        visibleChatModels(withEnv, { showAll: false, query: "" }).length,
    ).toBe(2);
    // Knowing the variable's NAME is not knowing it is set: such a row stays hidden.
    const nameOnly = { provider: SECOND, modelId: "beta-opus-q7", envKey: "ANTHROPIC_API_KEY" };
    const withNameOnly = [...pool.filter((m) => m.modelId !== "beta-opus-q7"), nameOnly];
    expect(
      visibleChatModels(withNameOnly, { showAll: false, query: "" }).map((m) => m.modelId),
    ).toEqual(["beta-sonnet", "gamma-kimi-q7"]);
  });

  it("showAll lists everything, still in library order", () => {
    expect(visibleChatModels(pool, { showAll: true, query: "" }).map((m) => m.modelId)).toEqual([
      "alpha-v4",
      "beta-sonnet",
      "beta-opus-q7",
      "gamma-kimi-q7",
      "my-proxy",
    ]);
  });

  it("the selected and the default model stay visible even without a key", () => {
    const visible = visibleChatModels(pool, {
      showAll: false,
      query: "",
      selected: { provider: SECOND, modelId: "beta-opus-q7" },
      defaultModel: { provider: FIRST, modelId: "alpha-v4" },
    });
    expect(visible.map((m) => m.modelId)).toEqual([
      "alpha-v4", // default, key-less — kept
      "beta-sonnet",
      "beta-opus-q7", // selected, key-less — kept
      "gamma-kimi-q7",
    ]);
  });

  it("a tool model is never offered for chat, even with a key or on showAll, unless it is the selected one", () => {
    const image = { ...configured(SECOND, "beta-image"), chatEligible: false };
    const withTool = [...pool, image];
    for (const showAll of [false, true]) {
      expect(
        visibleChatModels(withTool, { showAll, query: "" }).map((m) => m.modelId),
      ).not.toContain("beta-image");
    }
    expect(
      visibleChatModels(withTool, {
        showAll: false,
        query: "",
        selected: { provider: SECOND, modelId: "beta-image" },
      }).map((m) => m.modelId),
    ).toContain("beta-image");
  });

  it("when no model has a configured key, everything is listed (never an empty dropdown)", () => {
    const none = [keyless(SECOND, "a"), keyless(THIRD, "b")];
    expect(visibleChatModels(none, { showAll: false, query: "" }).map((m) => m.modelId)).toEqual([
      "a",
      "b",
    ]);
  });

  it("the query filters what's visible: hidden key-less models only match once showAll", () => {
    expect(visibleChatModels(pool, { showAll: false, query: "opus-q7" })).toEqual([]);
    expect(
      visibleChatModels(pool, { showAll: true, query: "opus-q7" }).map((m) => m.modelId),
    ).toEqual(["beta-opus-q7"]);
    // The query also narrows the configured-only view.
    expect(
      visibleChatModels(pool, { showAll: false, query: "kimi-q7" }).map((m) => m.modelId),
    ).toEqual(["gamma-kimi-q7"]);
    // ...and a key-less selected model kept by the exception is still searchable.
    expect(
      visibleChatModels(pool, {
        showAll: false,
        query: "opus-q7",
        selected: { provider: SECOND, modelId: "beta-opus-q7" },
      }).map((m) => m.modelId),
    ).toEqual(["beta-opus-q7"]);
  });
});

describe("orderModelsLikeLibrary", () => {
  it("flattens to the library page's order: built-in provider order, user groups after, custom last", () => {
    const rows: ModelRowLike[] = [
      { provider: "custom", modelId: "my-proxy" },
      { provider: "my-gateway", modelId: "own-1" },
      { provider: THIRD, modelId: "gamma-1" },
      { provider: FIRST, modelId: "alpha-1" },
      { provider: SECOND, modelId: "beta-1" },
      { provider: FIRST, modelId: "alpha-2" },
    ];
    expect(orderModelsLikeLibrary(rows).map((r) => `${r.provider} ${r.modelId}`)).toEqual([
      // The built-in groups in the catalogue's order (in-group order preserved), then custom,
      // then the user-defined group appended after the built-ins.
      `${FIRST} alpha-1`,
      `${FIRST} alpha-2`,
      `${SECOND} beta-1`,
      `${THIRD} gamma-1`,
      "custom my-proxy",
      "my-gateway own-1",
    ]);
  });
});

describe("isFreeModel", () => {
  it("numeric buckets (the DTO shape): free ⇔ pricing exists and all three buckets are 0", () => {
    expect(isFreeModel({ cacheRead: 0, cacheWrite: 0, output: 0 })).toBe(true);
    expect(isFreeModel({ cacheRead: 0, cacheWrite: 0, output: 1.2 })).toBe(false);
    expect(isFreeModel({ cacheRead: 0.5, cacheWrite: 6.25, output: 25 })).toBe(false);
    // No pricing at all = costs merely unknown, not free.
    expect(isFreeModel(undefined)).toBe(false);
  });

  it('string-typed edit fields (the model page\'s RowState shape): "" means unpriced, not $0', () => {
    expect(isFreeModel({ cacheRead: "0", cacheWrite: "0", output: "0" })).toBe(true);
    expect(isFreeModel({ cacheRead: "", cacheWrite: "", output: "" })).toBe(false);
    // Partially filled pricing never counts as free.
    expect(isFreeModel({ cacheRead: "0", cacheWrite: "", output: "0" })).toBe(false);
    expect(isFreeModel({ cacheRead: "0", cacheWrite: "0", output: "3" })).toBe(false);
  });

  it("a row priced only by modality or per call is not free", () => {
    expect(isFreeModel({ cacheRead: 0, cacheWrite: 0, output: 0, image: { output: 20 } })).toBe(
      false,
    );
    expect(isFreeModel({ cacheRead: 0, cacheWrite: 0, output: 0, tool: { output: 0.005 } })).toBe(
      false,
    );
    expect(
      isFreeModel({
        cacheRead: "0",
        cacheWrite: "0",
        output: "0",
        modalityPrices: { audio: { output: 9 } },
      }),
    ).toBe(false);
    expect(isFreeModel({ cacheRead: 0, cacheWrite: 0, output: 0, image: { output: 0 } })).toBe(
      true,
    );
  });
});

describe("cardPriceSlot", () => {
  it("shows the text price, or a modality's where the text price is 0, so a priced row never reads as free", () => {
    const seedream = { cacheRead: 0, cacheWrite: 0, output: 0, image: { output: 20 } };
    expect(cardPriceSlot(seedream, "output")).toEqual({ usd: 20, tag: "image" });
    expect(cardPriceSlot(seedream, "cacheWrite")).toEqual({ usd: 0 });
    const search = { cacheRead: 0, cacheWrite: 0, output: 0, tool: { output: 0.005 } };
    expect(cardPriceSlot(search, "output")).toEqual({ usd: 0.005, tag: "tool" });
  });

  it("shows an image or video model's output at the price of what it makes, not of its text", () => {
    const banana = { cacheRead: 1.5, cacheWrite: 1.5, output: 7.5, image: { output: 30 } };
    expect(cardPriceSlot(banana, "output")).toEqual({ usd: 30, tag: "image" });
    expect(cardPriceSlot(banana, "cacheWrite")).toEqual({ usd: 1.5 });
    const omni = { cacheRead: 1.5, cacheWrite: 1.5, output: 9, video: { output: 12 } };
    expect(cardPriceSlot(omni, "output")).toEqual({ usd: 12, tag: "video" });
  });

  it("keeps the text price of a chat model that also reads images, speaks, or repeats it", () => {
    const chat = { cacheRead: 0.1, cacheWrite: 1, output: 4 };
    expect(cardPriceSlot({ ...chat, image: { cacheWrite: 2 } }, "output")).toEqual({ usd: 4 });
    expect(cardPriceSlot({ ...chat, audio: { output: 12 } }, "output")).toEqual({ usd: 4 });
    expect(cardPriceSlot({ ...chat, image: { output: 4 } }, "output")).toEqual({ usd: 4 });
  });
});
describe("discountedPrice", () => {
  /**
   * A row carrying what the catalog hands a Project: its list price (the peak one for a scheduled
   * entry) and no promotion. The promotion is the server's to report, so each case adds its own.
   */
  const presetRow = (provider: string, modelId: string) => {
    const pricing = catalogEntryFor(provider, modelId)!.pricing!;
    return {
      provider,
      modelId,
      cacheRead: String(pricing.cache_read),
      cacheWrite: String(pricing.cache_write),
      output: String(pricing.output),
    };
  };

  /** A scheduled entry, by capability, and instants either side of its own peak. */
  const entry = scheduledEntry();
  const schedule = entry.offPeakDiscount;
  const rate = schedule.rate;
  const PEAK = peakInstant(schedule);
  const OFF_PEAK = offPeakInstant(schedule);

  it("a promotion takes its rate off the stored list price, on any row", () => {
    // Off the catalog on purpose: the promotion is the row's own, as a platform sync reports it
    // for a model the built-in catalog has never heard of.
    const row = {
      provider: "penguin-go",
      modelId: "gemini-future",
      cacheRead: "0.1",
      cacheWrite: "0.5",
      output: "2",
      discount: 0.5,
    };
    expect(discountedPrice(row)).toEqual({
      percent: 50,
      billed: { cacheRead: 0.05, cacheWrite: 0.25, output: 1 },
    });
    // No price check of its own: the server clears a promotion whose price a save changes.
    expect(discountedPrice({ ...row, output: "4" })?.billed.output).toBe(2);
  });

  it("reads the promotion off the row, never off the catalog entry", () => {
    const promoted = MODEL_CATALOG.find(
      (e) =>
        e.pricing !== undefined &&
        e.offPeakDiscount === undefined &&
        e.discount !== undefined &&
        e.discount > 0 &&
        e.discount < 1,
    )!;
    const row = presetRow(promoted.provider, promoted.modelId);
    expect(discountedPrice(row)).toBeUndefined();
    expect(discountedPrice({ ...row, discount: promoted.discount })?.percent).toBe(
      Math.round(promoted.discount! * 100),
    );
    // A file still holding the promotional price itself, with nothing reported beside it, is
    // billed at that number and says nothing about a saving.
    const effective = effectivePricing(promoted)!;
    expect(
      discountedPrice({
        ...row,
        cacheRead: String(effective.cache_read),
        cacheWrite: String(effective.cache_write),
        output: String(effective.output),
      }),
    ).toBeUndefined();
  });

  it("a scheduled row is marked and discounted off-peak, and left at list price at peak", () => {
    const row = listPriceRow(entry);

    const off = discountedPrice(row, OFF_PEAK)!;
    expect(off.percent).toBe(Math.round(rate * 100));
    expect(off.peak).toEqual(peakWindows(schedule));
    expect(off.billed.output).toBeCloseTo(entry.pricing.output * (1 - rate), 6);

    // At peak the row carries no mark at all: the stored price is the price.
    expect(discountedPrice(row, PEAK)).toBeUndefined();
  });

  it("each scheduled row follows its own seller's windows", () => {
    // Two sellers whose peaks differ, and a moment inside one's peak and outside the other's.
    const pair = SCHEDULED.flatMap((a) =>
      SCHEDULED.map((b) => ({ a, b, at: peakOfOneOnly(a.offPeakDiscount, b.offPeakDiscount) })),
    ).find((p) => p.at !== undefined);
    expect(pair, "the catalogue holds two sellers with different peaks").toBeDefined();
    const { a, b, at } = pair!;
    expect(discountedPrice(listPriceRow(a), at)).toBeUndefined();
    const off = discountedPrice(listPriceRow(b), at)!;
    expect(off.percent).toBe(Math.round(b.offPeakDiscount.rate * 100));
    expect(off.peak).toEqual(peakWindows(b.offPeakDiscount));
  });

  it("spells a schedule's peak windows into the badge's title, in both languages", () => {
    // Two schedules of this file's own: split weekday windows, and one window every day.
    const weekdays = peakWindows({
      rate: 0.5,
      utcOffsetMinutes: 480,
      peakDays: [1, 2, 3, 4, 5],
      peakHours: [
        [9, 12],
        [14, 18],
      ],
    });
    const everyDay = peakWindows({
      rate: 0.5,
      utcOffsetMinutes: 480,
      peakDays: [1, 2, 3, 4, 5, 6, 7],
      peakHours: [[8, 22]],
    });
    expect(weekdays).toMatchObject({ days: [[1, 5]], everyDay: false });
    expect(everyDay).toMatchObject({ days: [[1, 7]], everyDay: true });
    // The windows as each language spells them; the sentence around them is the dictionary's.
    expect(zh.models.offPeakTitle(50, weekdays)).toContain("周一至周五 9:00–12:00、14:00–18:00");
    expect(en.models.offPeakTitle(50, weekdays)).toContain("09:00–12:00 and 14:00–18:00");
    expect(en.models.offPeakTitle(50, weekdays)).toContain("Monday to Friday");
    expect(zh.models.offPeakTitle(50, everyDay)).toContain("每天 8:00–22:00");
    expect(en.models.offPeakTitle(50, everyDay)).toContain("08:00–22:00");
    expect(en.models.offPeakTitle(50, everyDay)).toContain("every day");
    expect(en.models.offPeakTitle(50, everyDay)).not.toContain("Monday to Friday");
  });

  it("a promotion on a scheduled row multiplies with the live off-peak tier", () => {
    const row = { ...listPriceRow(entry), discount: 0.2 };
    const output = entry.pricing.output;

    // 20% off, then the tier off the rest, explained as the promotion.
    const off = discountedPrice(row, OFF_PEAK)!;
    expect(off.percent).toBe(Math.round((0.2 + rate - 0.2 * rate) * 100));
    expect(off.peak).toBeUndefined();
    expect(off.billed.output).toBeCloseTo(output * 0.8 * (1 - rate), 5);

    const peak = discountedPrice(row, PEAK)!;
    expect(peak.percent).toBe(20);
    expect(peak.billed.output).toBeCloseTo(output * 0.8, 5);
  });

  it("a scheduled row whose price was edited is never discounted by the tier, though a promotion still applies", () => {
    const edited = entry.pricing.output * 2 + 1.234;
    const row = { ...listPriceRow(entry), output: String(edited) };
    expect(discountedPrice(row, OFF_PEAK)).toBeUndefined();
    expect(discountedPrice(row, PEAK)).toBeUndefined();
    const promoted = discountedPrice({ ...row, discount: 0.2 }, OFF_PEAK)!;
    expect(promoted.percent).toBe(20);
    expect(promoted.billed.output).toBeCloseTo(edited * 0.8, 5);
  });

  it("a row the platform schedules follows the platform's schedule, though its price is not the catalog's", () => {
    // Penguin Go's sync stores its schedule with the price it writes, which is the catalog's
    // only to six decimals: the badge must not wait for the two to match to the digit.
    const row = {
      ...listPriceRow(entry),
      cacheRead: String(entry.pricing.cache_read + 1e-9),
      offPeak: schedule,
      discount: 0.4,
    };
    const off = discountedPrice(row, OFF_PEAK)!;
    expect(off.percent).toBe(Math.round((0.4 + rate - 0.4 * rate) * 100));
    expect(off.billed.output).toBeCloseTo(entry.pricing.output * 0.6 * (1 - rate), 5);
    expect(discountedPrice(row, PEAK)?.percent).toBe(40);
    // Without the platform's schedule the same edited price is never put on the tier.
    const { offPeak: _offPeak, ...unscheduled } = row;
    expect(discountedPrice(unscheduled, OFF_PEAK)?.percent).toBe(40);
  });

  it("ignores a discount outside (0, 1)", () => {
    const priced = {
      provider: "custom",
      modelId: "my-proxy",
      cacheRead: "1",
      cacheWrite: "2",
      output: "3",
    };
    const scheduled = listPriceRow(entry);
    for (const discount of [0, 1, -0.2, 1.5, Number.NaN]) {
      expect(discountedPrice({ ...priced, discount })).toBeUndefined();
      // Only the tier is left to report.
      expect(discountedPrice({ ...scheduled, discount }, OFF_PEAK)).toMatchObject({
        percent: Math.round(rate * 100),
        peak: peakWindows(schedule),
      });
    }
  });

  it("rows with nothing to take off, and unpriced rows, report nothing", () => {
    expect(
      discountedPrice({
        provider: "custom",
        modelId: "my-proxy",
        cacheRead: "1",
        cacheWrite: "2",
        output: "3",
      }),
    ).toBeUndefined();
    // A promotion needs a price to come off.
    expect(
      discountedPrice({ provider: "tokendance", modelId: "kimi-k3", discount: 0.2 }),
    ).toBeUndefined();
    expect(
      discountedPrice({
        provider: "tokendance",
        modelId: "kimi-k3",
        cacheRead: "",
        cacheWrite: "",
        output: "",
        discount: 0.2,
      }),
    ).toBeUndefined();
  });

  it("accepts the DTO's numeric buckets as well as the edit form's strings", () => {
    const strings = {
      provider: "custom",
      modelId: "my-proxy",
      cacheRead: "1",
      cacheWrite: "2",
      output: "3",
      discount: 0.1,
    };
    expect(discountedPrice(strings)?.percent).toBe(10);
    expect(discountedPrice({ ...strings, cacheRead: 1, cacheWrite: 2, output: 3 })?.billed).toEqual(
      { cacheRead: 0.9, cacheWrite: 1.8, output: 2.7 },
    );
  });
});

describe("turnPricing", () => {
  const formerDefault = MODEL_CATALOG.find((m) => m.retired === true && m.wasDefault === true)!;
  const ref = { provider: formerDefault.provider, modelId: formerDefault.modelId };
  const own = { cacheRead: 1, cacheWrite: 2, output: 3 };

  it("prices a turn on the Project's row, promotion off, even where the catalog has another price", () => {
    expect(turnPricing([{ ...ref, pricing: own, discount: 0.5 }], ref)).toEqual({
      cacheRead: 0.5,
      cacheWrite: 1,
      output: 1.5,
    });
  });

  it("keeps the catalog price for a former default the table no longer has, and nothing for another model", () => {
    const list = formerDefault.pricing!;
    expect(turnPricing([], ref)).toEqual({
      cacheRead: list.cache_read,
      cacheWrite: list.cache_write,
      output: list.output,
    });
    expect(turnPricing([], { provider: "custom", modelId: "mine" })).toBeUndefined();
    expect(turnPricing(undefined, ref)).toBeUndefined();
  });
});

describe("promotedPricing", () => {
  it("takes a running promotion off every bucket, and leaves a price without one as it is", () => {
    const list = { cacheRead: 0.5, cacheWrite: 2, output: 8 };
    expect(promotedPricing(list, 0.25)).toEqual({ cacheRead: 0.375, cacheWrite: 1.5, output: 6 });
    expect(promotedPricing(list, undefined)).toBe(list);
    expect(promotedPricing(list, 1)).toBe(list);
    expect(promotedPricing(undefined, 0.25)).toBeUndefined();
  });
});
