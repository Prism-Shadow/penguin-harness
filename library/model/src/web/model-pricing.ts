/**
 * Model pricing, promotions, off-peak tier discounts, and billed-rate calculations for the
 * models page and chat model picker (pure functions, unit tested).
 */
import {
  catalogEntryFor,
  offPeakAt,
  retainedCatalogPricing,
  type OffPeakDiscount,
} from "@prismshadow/penguin-server/model-catalog";
import { pricingRatesOf } from "@prismshadow/penguin-core/pricing-table";
import {
  hasNonZeroRate,
  mapRates,
  sameRates,
  type UsageRates,
} from "@prismshadow/penguin-core/usage-cost";
import { sameModelRef, type ModelRefValue, type ModelRowLike } from "./model-grouping";

/**
 * A schedule's peak windows reduced to the parts a sentence about them needs. Each dictionary
 * spells this one digest in its own words, so the explanation follows the schedule a row
 * actually declares; the catalog carries more than one vendor's windows. Both name the zone as
 * Beijing time: every catalog schedule is written in UTC+8, which the catalog's tests pin.
 */
export interface PeakWindows {
  /**
   * The ISO weekdays the windows fall on (1 = Monday … 7 = Sunday), as inclusive runs of
   * consecutive days: `[[1, 5]]` is Monday to Friday.
   */
  days: Array<[number, number]>;
  /** The runs cover the whole week, so the windows recur daily. */
  everyDay: boolean;
  /** The windows on those days, as whole-hour `[start, end)` pairs in Beijing time. */
  hours: OffPeakDiscount["peakHours"];
}

/** The per-modality and per-call prices of a row (the DTO's beyond its three text prices). */
export type ModalityPrices = Pick<UsageRates, "image" | "video" | "audio" | "tool">;

/** Whether any modality or per-call price is above zero. */
export function hasNonZeroModalityPrice(m: ModalityPrices): boolean {
  return hasNonZeroRate({ cacheRead: 0, cacheWrite: 0, output: 0, ...pickModalityPrices(m) });
}

/** Only the modality and per-call prices of a price table, nothing absent written out. */
export function pickModalityPrices(m: ModalityPrices): ModalityPrices {
  return {
    ...(m.image !== undefined ? { image: m.image } : {}),
    ...(m.video !== undefined ? { video: m.video } : {}),
    ...(m.audio !== undefined ? { audio: m.audio } : {}),
    ...(m.tool !== undefined ? { tool: m.tool } : {}),
  };
}

/**
 * Free model detection (drives the light-yellow "Free" badge on the model card and in the
 * chat model picker): the entry carries explicit pricing and all three buckets are 0 — covers the
 * catalog's :free variants and the openrouter/free router — while unpriced models (no pricing
 * at all, costs merely unknown) stay unbadged. Accepts the DTO's numeric pricing buckets or
 * the model page's string-typed edit fields ("" = unpriced).
 */
export function isFreeModel(
  pricing:
    | ({ cacheRead: number | string; cacheWrite: number | string; output: number | string } & {
        modalityPrices?: ModalityPrices;
      } & ModalityPrices)
    | undefined,
): boolean {
  if (!pricing) return false;
  const textFree = [pricing.cacheRead, pricing.cacheWrite, pricing.output].every((b) =>
    typeof b === "string" ? b.trim() !== "" && Number(b) === 0 : b === 0,
  );
  // A modality or per-call price above zero is a price: an image model free for its text input
  // is not free. The DTO carries them on the pricing; the page's row beside the text fields.
  return textFree && !hasNonZeroModalityPrice(pricing.modalityPrices ?? pricing);
}

/**
 * The three price buckets as the page carries them: the DTO's numbers, or the model page's
 * string-typed edit fields ("" = unpriced) — the same pair of shapes isFreeModel accepts.
 */
export interface PricingBucketsLike {
  cacheRead?: number | string;
  cacheWrite?: number | string;
  output?: number | string;
  /** The row's per-modality and per-call prices, USD (absent: text prices throughout). */
  modalityPrices?: ModalityPrices;
}

/** The discount decoration for one model card, and the price it makes the row cost right now. */
export interface DiscountedPrice {
  /**
   * Whole-percent saving off the list price, as the badge shows it (50 for a half-price row). A
   * promotion and a live off-peak tier combine into one figure: 20% off, then half of the rest,
   * is 60.
   */
  percent: number;
  /**
   * What the seller bills for this row right now, in USD per million tokens — the figure the
   * card prints: the stored list price less the running promotion and, while the off-peak tier
   * is live, less its rate as well.
   */
  billed: BucketPrices;
  /**
   * When the saving is the time-of-day tier alone, the peak windows of the row's own schedule —
   * the hours it bills at list price instead — so the badge can explain when the rate applies.
   * Absent otherwise: a row that also runs a promotion is explained as the promotion.
   */
  peak?: PeakWindows;
}

/** The digest of one schedule's peak windows (see PeakWindows). */
export function peakWindows(schedule: OffPeakDiscount): PeakWindows {
  const days: Array<[number, number]> = [];
  for (const day of schedule.peakDays) {
    const run = days.at(-1);
    if (run !== undefined && run[1] === day - 1) run[1] = day;
    else days.push([day, day]);
  }
  return {
    days,
    everyDay: days.length === 1 && days[0]![0] === 1 && days[0]![1] === 7,
    hours: schedule.peakHours,
  };
}

/**
 * A row's prices in the numeric shape the DTO carries: three text prices in USD per million
 * tokens, and its per-modality and per-call prices where it has them.
 */
export type BucketPrices = UsageRates;

/** One bucket as a finite number, or undefined for an unpriced ("" / absent) field. */
function bucketValue(v: number | string | undefined): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (v === undefined || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * `value` as a fraction off a price, or undefined when it is not one. Only (0, 1) says anything:
 * a badge built from a value outside that range reads as `-0%`, as `-100%` beside a "Free" tag,
 * or as `--20%`.
 */
export function fractionOff(value: number | undefined): number | undefined {
  return value !== undefined && value > 0 && value < 1 ? value : undefined;
}

/**
 * A price as the row's running promotion bills it: every bucket less `discount`, or `pricing`
 * itself when there is no promotion. Stored prices are list prices, so anything estimating what
 * usage costs from them has to take off the promotion the server takes off when it records that
 * cost. A time-of-day tier is not applied here.
 */
export function promotedPricing(
  pricing: BucketPrices | undefined,
  discount: number | undefined,
): BucketPrices | undefined {
  const promotion = fractionOff(discount);
  if (pricing === undefined || promotion === undefined) return pricing;
  return mapRates(pricing, (v) => v * (1 - promotion));
}

/**
 * What a turn on `ref` is estimated to cost per million Tokens: the Project's row, its promotion
 * taken off (promotedPricing), or, when the Project no longer has the row, the catalog price the
 * server still costs a former default model's usage at (retainedCatalogPricing), so a reply on
 * a model "Restore defaults" deleted keeps its figure. Undefined while the table has not loaded,
 * and for any other model it lacks.
 */
export function turnPricing(
  rows: ReadonlyArray<ModelRefValue & { pricing?: BucketPrices; discount?: number }> | undefined,
  ref: ModelRefValue | null | undefined,
): BucketPrices | undefined {
  if (rows === undefined || !ref) return undefined;
  const row = rows.find((m) => sameModelRef(m, ref));
  if (row !== undefined) return promotedPricing(row.pricing, row.discount);
  return pricingRatesOf(retainedCatalogPricing(ref.provider, ref.modelId));
}

/**
 * The discount decoration for one model row, or undefined for a row billed at its stored price.
 *
 * The stored price is always the list price, and two things can take something off it:
 *
 * - A **promotion** is the row's `discount`, which the server keeps apart from the config file:
 *   presets are seeded and synced with the catalog's, a platform sync writes the platform's, and
 *   a save that changes the row's price clears it. Keeping it true to the price stored beside
 *   it is the server's job, so it is taken as given here.
 * - An **off-peak tier** comes from a schedule: the platform's, when the server reports one for
 *   the row (`offPeak`, which Penguin Go's sync stores beside the price it writes), else the
 *   catalog entry's. The reduction changes twice a day, so nothing stores it: it is applied here,
 *   against `now`, and inside the peak windows the row is simply at list price. The catalog's
 *   schedule applies only while the stored price is still exactly the catalog's peak price.
 *   Prices are editable, and a hand-typed number has nothing to do with the seller's peak price —
 *   halving it would invent a saving the user is not getting. The server prices usage by the
 *   same two rules (project-config-service's `tieredRates`).
 *
 * When both apply, the two reductions multiply.
 */
export function discountedPrice(
  row: ModelRowLike & PricingBucketsLike,
  now: Date = new Date(),
): DiscountedPrice | undefined {
  const cacheRead = bucketValue(row.cacheRead);
  const cacheWrite = bucketValue(row.cacheWrite);
  const output = bucketValue(row.output);
  // An unpriced row has no price to take anything off.
  if (cacheRead === undefined || cacheWrite === undefined || output === undefined) return undefined;
  const promotion = fractionOff(row.discount) ?? 0;
  const entry = catalogEntryFor(row.provider, row.modelId);
  // "Still the catalog's peak price" compares the whole table, modality prices included.
  const peak = pricingRatesOf(entry?.pricing);
  const schedule =
    row.offPeak ??
    (entry?.offPeakDiscount !== undefined &&
    peak !== undefined &&
    sameRates(
      { cacheRead, cacheWrite, output, ...pickModalityPrices(row.modalityPrices ?? {}) },
      peak,
    )
      ? entry.offPeakDiscount
      : undefined);
  const tier =
    schedule !== undefined && offPeakAt(schedule, now) ? (fractionOff(schedule.rate) ?? 0) : 0;
  if (promotion === 0 && tier === 0) return undefined;
  const off = (v: number): number => Math.round(v * (1 - promotion) * (1 - tier) * 1e6) / 1e6;
  return {
    percent: Math.round((promotion + tier - promotion * tier) * 100),
    // The whole table comes off: the card's modality prices are billed prices too.
    billed: mapRates(
      { cacheRead, cacheWrite, output, ...pickModalityPrices(row.modalityPrices ?? {}) },
      off,
    ),
    ...(schedule !== undefined && tier > 0 && promotion === 0
      ? { peak: peakWindows(schedule) }
      : {}),
  };
}

/** A card's price slot: the text price, or — where text is 0 and a modality has a price — that one. */
export interface CardPriceSlot {
  usd: number;
  /** The modality whose price the slot shows instead of text's. */
  tag?: "image" | "video" | "audio" | "tool";
}

/**
 * What a card prints for one bucket. Text first, as everywhere prices are shown; a bucket whose
 * text price is 0 while a modality has its own (an image model's output) shows that modality's,
 * tagged, so the card does not read as free. Image, then video, then audio; the output slot falls
 * back to the per-call price last.
 */
export function cardPriceSlot(
  rates: UsageRates,
  bucket: "cacheRead" | "cacheWrite" | "output",
): CardPriceSlot {
  const text = rates[bucket];
  if (text !== 0) return { usd: text };
  for (const m of ["image", "video", "audio"] as const) {
    const v = rates[m]?.[bucket];
    if (v !== undefined && v !== 0) return { usd: v, tag: m };
  }
  const call = rates.tool?.output;
  if (bucket === "output" && call !== undefined && call !== 0) return { usd: call, tag: "tool" };
  return { usd: text };
}

/**
 * What the seller bills for one row at `now`, bucket by bucket: the figures its card prints, so
 * the stored list price less whatever discountedPrice takes off at that moment. Undefined for a
 * row without a full price (a bucket blank or not a number), the shape that saves as no pricing
 * at all.
 */
export function billedPrice(
  row: ModelRowLike & PricingBucketsLike,
  now: Date = new Date(),
): BucketPrices | undefined {
  const cacheRead = bucketValue(row.cacheRead);
  const cacheWrite = bucketValue(row.cacheWrite);
  const output = bucketValue(row.output);
  if (cacheRead === undefined || cacheWrite === undefined || output === undefined) return undefined;
  return (
    discountedPrice(row, now)?.billed ?? {
      cacheRead,
      cacheWrite,
      output,
      ...pickModalityPrices(row.modalityPrices ?? {}),
    }
  );
}
