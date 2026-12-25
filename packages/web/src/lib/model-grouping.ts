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
  MODEL_PROVIDERS,
  catalogEntryFor,
  offPeakAt,
  type ModelProviderInfo,
  type OffPeakDiscount,
  retainedCatalogPricing,
} from "@prismshadow/penguin-server/model-catalog";

import { orderModelGroups } from "./model-group-order";
import { pricingRatesOf } from "@prismshadow/penguin-core/pricing-table";
import {
  hasNonZeroRate,
  mapRates,
  sameRates,
  type UsageRates,
} from "@prismshadow/penguin-core/usage-cost";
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
  /**
   * The platform's peak/off-peak schedule the server prices the row on (Penguin Go's sync stores
   * it), as the models endpoint reports it. Absent when the platform sent none.
   */
  offPeak?: OffPeakDiscount;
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
  /** Built-in groups that stay without a model too, so that they can be connected. */
  always: (id: string) => boolean = (id) => id === "custom",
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
  return ordered.filter((g) => g.rows.length > 0 || (!searching && always(g.provider.id)));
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
 * The off-peak schedule a row's price follows, inside its peak hours too: the platform's, else the
 * catalog's while the stored price is still exactly the catalog's peak price (discountedPrice).
 */
export function offPeakScheduleOf(
  row: ModelRowLike & PricingBucketsLike,
): OffPeakDiscount | undefined {
  if (row.offPeak) return row.offPeak;
  const entry = catalogEntryFor(row.provider, row.modelId);
  // The whole table is compared, modality prices included.
  const peak = pricingRatesOf(entry?.pricing);
  const cacheRead = bucketValue(row.cacheRead);
  const cacheWrite = bucketValue(row.cacheWrite);
  const output = bucketValue(row.output);
  if (cacheRead === undefined || cacheWrite === undefined || output === undefined) return undefined;
  const stored = { cacheRead, cacheWrite, output, ...pickModalityPrices(row.modalityPrices ?? {}) };
  return peak !== undefined && sameRates(stored, peak) ? entry?.offPeakDiscount : undefined;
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
  const schedule = offPeakScheduleOf(row);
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

/** A card's price slot: the text price, or a modality's where that is what the bucket mostly bills. */
export interface CardPriceSlot {
  usd: number;
  /** The modality whose price the slot shows instead of text's. */
  tag?: "image" | "video" | "audio" | "tool";
}

/**
 * What a card prints for one bucket. The output slot shows what the model makes: a row with an
 * output price of its own for images or video is an image or video model, and its text price is
 * only that of its thoughts and captions (Nano Banana 3: $30 for images, $7.50 for text).
 * Otherwise text first; a bucket whose text price is 0 while a modality has its own (a speech
 * model's output) shows that modality's, tagged, so the card does not read as free. Image, then
 * video, then audio; the output slot falls back to the per-call price last.
 */
export function cardPriceSlot(
  rates: UsageRates,
  bucket: "cacheRead" | "cacheWrite" | "output",
): CardPriceSlot {
  const text = rates[bucket];
  if (bucket === "output") {
    for (const m of ["image", "video"] as const) {
      const v = rates[m]?.output;
      // The text price repeated is no price of its own.
      if (v !== undefined && v !== 0 && v !== text) return { usd: v, tag: m };
    }
  }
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
