/**
 * Search filtering and grouping-by-provider for the models page (pure functions, easy to
 * unit test): grouping uses the entry's **provider field** directly ((provider, model_id) is
 * the entry's unique key, with no `<provider>/<id>` concatenation anywhere in the pipeline).
 * A provider not in the catalog list is a **user-defined group**: each
 * forms its own group, keeping its original value, with OpenAI protocol semantics (env
 * fallback OPENAI_*), sorted by name and appended after custom. Matches model_id /
 * display name / provider / vendor name case-insensitively; built-in group order follows
 * the MODEL_PROVIDERS definition. Empty groups aren't returned, except the custom group,
 * which is always shown when there's no search query (rendered even when empty, to host
 * the generic "add model" entry point).
 *
 * That automatic sequence is the DEFAULT, not the last word: every entry point takes an
 * optional `groupOrder` — the user's dragged arrangement, stored per Project by
 * model-group-order.ts — and applies it to the assembled group list. An empty order is
 * the identity, so a profile that has never dragged a group sees exactly the catalog
 * order. Storage stays out of this module: the caller loads the array and passes it in.
 */
import {
  resolveModelPricingRates,
  roundPricingRate,
  type ModelPricingTier,
} from "@prismshadow/penguin-core/model-connection";
import {
  MODEL_PROVIDERS,
  catalogEntryFor,
  offPeakAt,
  type ModelProviderInfo,
  type OffPeakDiscount,
  retainedCatalogPricing,
} from "@prismshadow/penguin-server/model-catalog";

import { orderModelGroups } from "./model-group-order";
import type { PeakWindows } from "./peak-windows";

/** Paired model reference (same shape as the server DTO's ModelRefDto; a model is always referenced as (provider, modelId)). */
export interface ModelRefValue {
  provider: string;
  modelId: string;
}

/** Paired-reference equality (the sole comparison standard; either side missing counts as unequal). */
export function sameModelRef(
  a: ModelRefValue | null | undefined,
  b: ModelRefValue | null | undefined,
): boolean {
  return !!a && !!b && a.provider === b.provider && a.modelId === b.modelId;
}

/**
 * The model a new chat starts on: the Project's default, when it names a chat model of the table.
 * Nothing otherwise — a Project with no default (a new one starts with none) leaves the new chat
 * without a model until one is chosen, rather than running it on whichever model is listed first.
 */
export function defaultChatModel<T extends ModelRefValue & { chatEligible?: boolean }>(
  models: readonly T[],
  preferred: ModelRefValue | null | undefined,
): T | undefined {
  return models.find((m) => m.chatEligible !== false && sameModelRef(m, preferred));
}

/** Minimal row shape needed for grouping/filtering (models-page's RowState and the DTO's ModelInfo are both supersets of this). */
export interface ModelRowLike {
  /** Vendor id (entry field): a value not in the catalog list is a user-defined group, forming its own group while keeping its original value. */
  provider: string;
  /** Upstream model id (i.e. the stored model_id). */
  modelId: string;
  displayName?: string;
  /**
   * The row's running promotion, as the models endpoint reports it: a fraction off the stored
   * price, which is the list price (0.5 = half price). The server keeps it apart from the config
   * file and applies it when it prices usage. Absent when the row has none.
   */
  discount?: number;
}

/** Synthesized vendor info for a user-defined group: OpenAI protocol semantics (env fallback OPENAI_*), no external links or gateway endpoint. */
export function userProviderInfo(id: string): ModelProviderInfo {
  return { id, label: id, envKey: "OPENAI_API_KEY", envBaseUrlKey: "OPENAI_BASE_URL" };
}

/** Case-insensitive match against model_id / display name / raw provider value / vendor display name; empty query always matches. */
export function matchesQuery(row: ModelRowLike, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const provider = MODEL_PROVIDERS.find((p) => p.id === row.provider);
  return (
    row.modelId.toLowerCase().includes(q) ||
    (row.displayName ?? "").toLowerCase().includes(q) ||
    row.provider.toLowerCase().includes(q) ||
    (provider?.label ?? "").toLowerCase().includes(q)
  );
}

/** The user-defined group ids present in `rows` (anything not in the catalog list), sorted by name. */
function userGroupIds(rows: readonly ModelRowLike[]): string[] {
  return [
    ...new Set(rows.map((r) => r.provider).filter((p) => !MODEL_PROVIDERS.some((k) => k.id === p))),
  ].sort();
}

/**
 * Every group key the library can show, in its automatic order: the built-in providers in
 * MODEL_PROVIDERS order — **including the ones holding no models**, which groupModelRows
 * drops from the render — then the user-defined groups. This is the sequence a group drop
 * is committed against, so a group that happens to be empty today keeps its catalog place
 * instead of arriving as a newcomer the first time a model is added to it.
 */
export function allGroupKeys(rows: readonly ModelRowLike[]): string[] {
  return [...MODEL_PROVIDERS.map((p) => p.id), ...userGroupIds(rows)];
}

export interface ProviderGroup<T extends ModelRowLike> {
  provider: ModelProviderInfo;
  rows: T[];
}

/**
 * Filter + group by vendor; rows within a group keep their original order (the models page
 * then orders each group by that group's sort, model-sort.ts; the chat model picker keeps
 * this order). Built-in groups follow MODEL_PROVIDERS order (the custom group is returned
 * even when empty, when there's no search query); user-defined groups each form their own
 * group, sorted by name and appended after custom.
 *
 * `groupOrder` then rearranges that list: groups it names take its order, groups it does
 * not keep their automatic order and TRAIL (orderModelGroups — a group the user just
 * created appears where the control that created it sits, at the bottom of the page).
 * Reordering happens before empty groups are dropped, so a stored key for a group holding
 * no models costs nothing and is not visible.
 */
export function groupModelRows<T extends ModelRowLike>(
  rows: T[],
  query: string,
  groupOrder: readonly string[] = [],
): ProviderGroup<T>[] {
  const searching = query.trim() !== "";
  const filtered = rows.filter((r) => matchesQuery(r, query));
  const builtin = MODEL_PROVIDERS.map((provider) => ({
    provider,
    rows: filtered.filter((r) => r.provider === provider.id),
  }));
  const extras = userGroupIds(filtered).map((id) => ({
    provider: userProviderInfo(id),
    rows: filtered.filter((r) => r.provider === id),
  }));
  const ordered = orderModelGroups([...builtin, ...extras], (g) => g.provider.id, groupOrder);
  return ordered.filter((g) => g.rows.length > 0 || (!searching && g.provider.id === "custom"));
}

/**
 * Flattens the library grouping into one ordered list (the chat model picker uses this):
 * rows ordered exactly as the model page shows them — built-in provider groups in
 * MODEL_PROVIDERS order (custom last), then user-defined groups, with `groupOrder` applied
 * on top; in-group row order preserved. Passing the page's stored order here is what keeps
 * "exactly as the model page shows them" true once a user has dragged their groups.
 */
export function orderModelsLikeLibrary<T extends ModelRowLike>(
  rows: T[],
  groupOrder: readonly string[] = [],
): T[] {
  return groupModelRows(rows, "", groupOrder).flatMap((g) => g.rows);
}

/**
 * Row shape for the configured-key filter: adds the read-only credential display, the masked
 * env-fallback preview and the effective connection's key source (the DTO's ModelInfo is a
 * superset).
 */
export interface ModelCredentialRowLike extends ModelRowLike {
  credential?: { apiKeyMasked?: string };
  /**
   * Masked preview of the env-fallback value: the server emits it only for a variable that
   * currently holds a non-empty value, so its presence is proof the environment can authenticate
   * this entry.
   */
  envKeyMasked?: string;
  /** Where the key the row is used with comes from (GET /models' `effective`); its group's key included. */
  effective?: { apiKeySource: "model" | "provider" | "env" | "none" };
  /** False for a tool model (GET /models): an image, speech or web model, never a chat candidate. */
  chatEligible?: boolean;
}

/**
 * Whether the model has an API key behind it — the single rule shared by the model library, the
 * chat model picker and the chat credential guide: a key of its own, its group's key, or a masked
 * env fallback, since a user who exported the variable has configured the key just as
 * deliberately as one who typed it into the dialog. `envKey` is only the NAME of that variable
 * and says nothing about whether it is set, so it never counts on its own.
 */
export function hasConfiguredKey(m: ModelCredentialRowLike): boolean {
  return (
    !!m.credential?.apiKeyMasked ||
    !!m.envKeyMasked ||
    (m.effective !== undefined && m.effective.apiKeySource !== "none")
  );
}

/**
 * Free model detection (drives the light-yellow "Free" badge on the model card and in the
 * chat model picker): the entry carries explicit pricing and every effective bucket across its base
 * rates and any prompt-length tiers is 0 — covers the catalog's :free variants and the
 * openrouter/free router — while unpriced models (no pricing at all, costs merely unknown) stay
 * unbadged. Accepts the DTO's numeric pricing buckets or the model page's string-typed edit fields
 * ("" = unpriced).
 */
export function isFreeModel(pricing: PricingBucketsLike | undefined): boolean {
  if (!pricing) return false;
  const isZero = (v: number | string | undefined): boolean => bucketValue(v) === 0;
  const isBlankOrZero = (v: number | string | undefined): boolean =>
    v === undefined || (typeof v === "string" && v.trim() === "") || bucketValue(v) === 0;
  if (pricing.input !== undefined) {
    if (!isZero(pricing.input) || !isZero(pricing.cacheRead) || !isZero(pricing.output)) {
      return false;
    }
    if (!isBlankOrZero(pricing.cacheWrite)) return false;
  } else {
    if (!isZero(pricing.cacheRead) || !isZero(pricing.cacheWrite) || !isZero(pricing.output)) {
      return false;
    }
  }
  if (pricing.tiers !== undefined && pricing.tiers.length > 0) {
    return pricing.tiers.every(
      (t) =>
        isZero(t.input) && isZero(t.cacheRead) && isZero(t.output) && isBlankOrZero(t.cacheWrite),
    );
  }
  return true;
}

/** One prompt-length tier in either numeric DTO shape or string-typed edit-form shape. */
export interface PricingTierLike {
  abovePromptTokens?: number | string;
  input?: number | string;
  cacheRead?: number | string;
  cacheWrite?: number | string;
  output?: number | string;
}

/**
 * The four price buckets (and optional prompt-length tiers) as the page carries them: the DTO's
 * numbers, or the model page's string-typed edit fields ("" = unpriced).
 */
export interface PricingBucketsLike {
  input?: number | string;
  cacheRead?: number | string;
  cacheWrite?: number | string;
  output?: number | string;
  tiers?: readonly PricingTierLike[];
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

/** One prompt-length rate tier in USD per million tokens. */
export interface BucketPriceTier {
  abovePromptTokens: number;
  input: number;
  cacheRead: number;
  cacheWrite?: number;
  output: number;
}

/**
 * The four price buckets (and optional prompt-length tiers) in USD per million tokens, in the
 * numeric shape the DTO carries. `input` is optional only for legacy three-bucket call sites;
 * `cacheWrite` is optional when cache creation inherits `input`.
 */
export interface BucketPrices {
  input?: number;
  cacheRead: number;
  cacheWrite?: number;
  output: number;
  tiers?: readonly BucketPriceTier[];
}

/** One bucket as a finite number, or undefined for an unpriced ("" / absent) field. */
function bucketValue(v: number | string | undefined): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (v === undefined || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function isBlankBucket(v: number | string | undefined): boolean {
  return v === undefined || (typeof v === "string" && v.trim() === "");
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
 * A price as the row's running promotion bills it: every bucket and tier less `discount`, or
 * `pricing` itself when there is no promotion. Stored prices are list prices, so anything
 * estimating what usage costs from them has to take off the promotion the server takes off when it
 * records that cost. A time-of-day tier is not applied here.
 */
export function promotedPricing(
  pricing: BucketPrices | undefined,
  discount: number | undefined,
): BucketPrices | undefined {
  const promotion = fractionOff(discount);
  if (pricing === undefined || promotion === undefined) return pricing;
  const scale = (v: number): number => roundPricingRate(v * (1 - promotion));
  return {
    ...(pricing.input !== undefined ? { input: scale(pricing.input) } : {}),
    cacheRead: scale(pricing.cacheRead),
    ...(pricing.cacheWrite !== undefined ? { cacheWrite: scale(pricing.cacheWrite) } : {}),
    output: scale(pricing.output),
    ...(pricing.tiers !== undefined
      ? {
          tiers: pricing.tiers.map((t) => ({
            abovePromptTokens: t.abovePromptTokens,
            input: scale(t.input),
            cacheRead: scale(t.cacheRead),
            ...(t.cacheWrite !== undefined ? { cacheWrite: scale(t.cacheWrite) } : {}),
            output: scale(t.output),
          })),
        }
      : {}),
  };
}

function retainedBucketPrices(provider: string, modelId: string): BucketPrices | undefined {
  const kept = retainedCatalogPricing(provider, modelId);
  if (!kept) return undefined;
  return {
    input: kept.input ?? kept.cache_write ?? 0,
    cacheRead: kept.cache_read,
    ...(kept.cache_write !== undefined ? { cacheWrite: kept.cache_write } : {}),
    output: kept.output,
    ...(kept.tiers
      ? {
          tiers: kept.tiers.map((t: ModelPricingTier) => ({
            abovePromptTokens: t.above_prompt_tokens,
            input: t.input,
            cacheRead: t.cache_read,
            ...(t.cache_write !== undefined ? { cacheWrite: t.cache_write } : {}),
            output: t.output,
          })),
        }
      : {}),
  };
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
  return retainedBucketPrices(ref.provider, ref.modelId);
}

/** Parses `PricingBucketsLike` into numeric base + tier list rates, or undefined when incomplete/invalid. */
function parseRowPricing(row: PricingBucketsLike):
  | {
      hasInput: boolean;
      input: number;
      cacheRead: number;
      cacheWrite: number | undefined;
      output: number;
      tiers: BucketPriceTier[] | undefined;
    }
  | undefined {
  const hasInput = row.input !== undefined && !isBlankBucket(row.input);
  const input = hasInput ? bucketValue(row.input) : bucketValue(row.cacheWrite);
  const cacheRead = bucketValue(row.cacheRead);
  const hasCw = !isBlankBucket(row.cacheWrite);
  const cacheWrite = hasCw ? bucketValue(row.cacheWrite) : undefined;
  const output = bucketValue(row.output);
  if (input === undefined || cacheRead === undefined || output === undefined) return undefined;
  if (hasCw && cacheWrite === undefined) return undefined;
  if (
    !hasInput &&
    row.input !== undefined &&
    typeof row.input === "string" &&
    row.input.trim() === "" &&
    !hasCw
  ) {
    return undefined;
  }
  let tiers: BucketPriceTier[] | undefined;
  if (row.tiers !== undefined && row.tiers.length > 0) {
    tiers = [];
    for (const raw of row.tiers) {
      const threshold = bucketValue(raw.abovePromptTokens);
      const tInput = bucketValue(raw.input);
      const tCacheRead = bucketValue(raw.cacheRead);
      const tHasCw = !isBlankBucket(raw.cacheWrite);
      const tCacheWrite = tHasCw ? bucketValue(raw.cacheWrite) : undefined;
      const tOutput = bucketValue(raw.output);
      if (
        threshold === undefined ||
        !Number.isInteger(threshold) ||
        threshold <= 0 ||
        tInput === undefined ||
        tCacheRead === undefined ||
        tOutput === undefined ||
        (tHasCw && tCacheWrite === undefined)
      ) {
        return undefined;
      }
      tiers.push({
        abovePromptTokens: threshold,
        input: tInput,
        cacheRead: tCacheRead,
        ...(tCacheWrite !== undefined ? { cacheWrite: tCacheWrite } : {}),
        output: tOutput,
      });
    }
  }
  return { hasInput, input, cacheRead, cacheWrite, output, tiers };
}

function matchesCatalogPeak(
  parsed: NonNullable<ReturnType<typeof parseRowPricing>>,
  provider: string,
  modelId: string,
): OffPeakDiscount | undefined {
  const entry = catalogEntryFor(provider, modelId);
  const schedule = entry?.offPeakDiscount;
  const peak = entry?.pricing;
  if (schedule === undefined || peak === undefined) return undefined;
  const catBase = resolveModelPricingRates(peak, 0);
  const effCw = parsed.cacheWrite ?? parsed.input;
  if (
    parsed.input !== catBase.input ||
    parsed.cacheRead !== catBase.cache_read ||
    effCw !== catBase.cache_write ||
    parsed.output !== catBase.output
  ) {
    return undefined;
  }
  const catTiers = peak.tiers ?? [];
  const rowTiers = parsed.tiers ?? [];
  if (
    rowTiers.length !== catTiers.length ||
    !rowTiers.every((rt, i) => {
      const ct = catTiers[i]!;
      return (
        rt.abovePromptTokens === ct.above_prompt_tokens &&
        rt.input === ct.input &&
        rt.cacheRead === ct.cache_read &&
        (rt.cacheWrite ?? rt.input) === (ct.cache_write ?? ct.input) &&
        rt.output === ct.output
      );
    })
  ) {
    return undefined;
  }
  return schedule;
}

/**
 * Resolves effective four-bucket USD/MTok rates for one metered LLM attempt on `ref` at
 * `promptTokens` and `timestamp`, applying:
 * 1. Ascending `abovePromptTokens` tier selection (`promptTokens > abovePromptTokens`).
 * 2. Active model promotion `discount` AND (when stored base + tier list rates match the catalog's
 *    peak rates) any scheduled off-peak discount at `timestamp`, rounded once to 6 decimals.
 */
export function attemptPricing(
  rows: ReadonlyArray<ModelRefValue & { pricing?: BucketPrices; discount?: number }> | undefined,
  ref: ModelRefValue | null | undefined,
  promptTokens: number,
  timestamp?: string,
): { input: number; cacheRead: number; cacheWrite: number; output: number } | undefined {
  if (rows === undefined || !ref) return undefined;
  const row = rows.find((m) => sameModelRef(m, ref));
  const rawPricing = row ? row.pricing : retainedBucketPrices(ref.provider, ref.modelId);
  if (!rawPricing) return undefined;
  const parsed = parseRowPricing(rawPricing);
  if (!parsed) return undefined;

  let selInput = parsed.input;
  let selCacheRead = parsed.cacheRead;
  let selCacheWrite = parsed.cacheWrite ?? parsed.input;
  let selOutput = parsed.output;
  if (parsed.tiers) {
    for (const t of parsed.tiers) {
      if (promptTokens > t.abovePromptTokens) {
        selInput = t.input;
        selCacheRead = t.cacheRead;
        selCacheWrite = t.cacheWrite ?? t.input;
        selOutput = t.output;
      }
    }
  }

  const promotion = fractionOff(row?.discount) ?? 0;
  const schedule = matchesCatalogPeak(parsed, ref.provider, ref.modelId);
  const tsMs = timestamp ? Date.parse(timestamp) : Number.NaN;
  const offPeakRate =
    schedule !== undefined && Number.isFinite(tsMs) && offPeakAt(schedule, new Date(tsMs))
      ? (fractionOff(schedule.rate) ?? 0)
      : 0;
  const kept = (1 - promotion) * (1 - offPeakRate);
  if (kept === 1) {
    return {
      input: selInput,
      cacheRead: selCacheRead,
      cacheWrite: selCacheWrite,
      output: selOutput,
    };
  }
  return {
    input: roundPricingRate(selInput * kept),
    cacheRead: roundPricingRate(selCacheRead * kept),
    cacheWrite: roundPricingRate(selCacheWrite * kept),
    output: roundPricingRate(selOutput * kept),
  };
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
 * - An **off-peak tier** comes from the catalog entry's schedule. It changes twice a day, so
 *   nothing stores it: the reduction is applied here, against `now`, and inside the peak windows
 *   the row is simply at list price. It applies only while the stored base and tier prices are
 *   still exactly the catalog's peak prices. Prices are editable, and a hand-typed number has
 *   nothing to do with the seller's peak price — halving it would invent a saving the user is not
 *   getting.
 *
 * When both apply, the two reductions multiply.
 */
export function discountedPrice(
  row: ModelRowLike & PricingBucketsLike,
  now: Date = new Date(),
): DiscountedPrice | undefined {
  const parsed = parseRowPricing(row);
  if (!parsed) return undefined;
  const promotion = fractionOff(row.discount) ?? 0;
  const schedule = matchesCatalogPeak(parsed, row.provider, row.modelId);
  const tier =
    schedule !== undefined && offPeakAt(schedule, now) ? (fractionOff(schedule.rate) ?? 0) : 0;
  if (promotion === 0 && tier === 0) return undefined;
  const off = (v: number): number => roundPricingRate(v * (1 - promotion) * (1 - tier));
  return {
    percent: Math.round((promotion + tier - promotion * tier) * 100),
    billed: {
      ...(parsed.hasInput ? { input: off(parsed.input) } : {}),
      cacheRead: off(parsed.cacheRead),
      ...(parsed.cacheWrite !== undefined ? { cacheWrite: off(parsed.cacheWrite) } : {}),
      output: off(parsed.output),
      ...(parsed.tiers !== undefined
        ? {
            tiers: parsed.tiers.map((t) => ({
              abovePromptTokens: t.abovePromptTokens,
              input: off(t.input),
              cacheRead: off(t.cacheRead),
              ...(t.cacheWrite !== undefined ? { cacheWrite: off(t.cacheWrite) } : {}),
              output: off(t.output),
            })),
          }
        : {}),
    },
    ...(schedule !== undefined && tier > 0 && promotion === 0
      ? { peak: peakWindows(schedule) }
      : {}),
  };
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
  const parsed = parseRowPricing(row);
  if (!parsed) return undefined;
  return (
    discountedPrice(row, now)?.billed ?? {
      ...(parsed.hasInput ? { input: parsed.input } : {}),
      cacheRead: parsed.cacheRead,
      ...(parsed.cacheWrite !== undefined ? { cacheWrite: parsed.cacheWrite } : {}),
      output: parsed.output,
      ...(parsed.tiers !== undefined ? { tiers: parsed.tiers } : {}),
    }
  );
}

export interface VisibleChatModelsOptions {
  /** true = list every model (the dropdown's expanded "show all" state). */
  showAll: boolean;
  query: string;
  /** Currently selected model: always visible even without a configured key (the active choice must never be invisible). */
  selected?: ModelRefValue | null;
  /** Project default model: always visible even without a configured key. */
  defaultModel?: ModelRefValue | null;
  /** The models page's stored group order; omitted = the catalog's automatic order. */
  groupOrder?: readonly string[];
  /**
   * The list is a tool binding's candidates (an image, speech or web operation), not chat's:
   * the tool models stay in it.
   */
  tools?: boolean;
}

/**
 * Candidate list for the chat model picker: library order → drop the tool models (an image,
 * speech or web model the catalog marks, which cannot hold a conversation) unless one is the
 * selected model or the list is a tool binding's (`tools`) → keep only models with a key (hasConfiguredKey: its own, its group's or
 * env-backed; plus the selected and the default model, unless showAll) → the query then filters
 * whatever is visible. When NO model has a key, the filter degrades to showAll (everything
 * listed), so the picker is never uselessly empty.
 */
export function visibleChatModels<T extends ModelCredentialRowLike>(
  models: T[],
  { showAll, query, selected, defaultModel, groupOrder, tools }: VisibleChatModelsOptions,
): T[] {
  const ordered = orderModelsLikeLibrary(
    tools ? models : models.filter((m) => m.chatEligible !== false || sameModelRef(m, selected)),
    groupOrder,
  );
  const keep =
    showAll || !ordered.some(hasConfiguredKey)
      ? ordered
      : ordered.filter(
          (m) => hasConfiguredKey(m) || sameModelRef(m, selected) || sameModelRef(m, defaultModel),
        );
  return keep.filter((m) => matchesQuery(m, query));
}

export type { PeakWindows } from "./peak-windows";
