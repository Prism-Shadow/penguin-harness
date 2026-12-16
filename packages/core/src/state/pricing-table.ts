/**
 * A model row's `[models.pricing]` table read into the prices the cost formula takes, and written
 * back from them.
 *
 * The three scalars are the text prices. `[models.pricing.image]`, `.video` and `.audio` override
 * them bucket by bucket with the same three keys, and `[models.pricing.tool]` holds `output`, the
 * price of one billed tool call. A table written before the modality tables existed has none of
 * them and reads as text prices throughout — the same three-bucket cost it always had, so no file
 * on disk is rewritten (compatibility kept until 1.0, see
 * changelog/unreleased/2026-12-09-backward-compatibility.md; the reading is the format itself, so
 * there is nothing to remove then but this note).
 * Design: specs/05-ARCHITECTURE.md § "模型价格"; docs: /docs/configuration.
 */
import { PRICED_MODALITIES, type BucketRates, type UsageRates } from "./usage-cost.js";

type RawTable = Record<string, unknown>;

function asTable(v: unknown): RawTable | undefined {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as RawTable) : undefined;
}

function optNum(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** One modality table's prices; undefined when it states none. */
function bucketRatesOf(value: unknown): BucketRates | undefined {
  const t = asTable(value);
  if (t === undefined) return undefined;
  const out: BucketRates = {};
  const cacheRead = optNum(t.cache_read);
  const cacheWrite = optNum(t.cache_write);
  const output = optNum(t.output);
  if (cacheRead !== undefined) out.cacheRead = cacheRead;
  if (cacheWrite !== undefined) out.cacheWrite = cacheWrite;
  if (output !== undefined) out.output = output;
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * A stored `pricing` table as prices, or undefined when it holds none: one present text bucket is
 * a price, and a missing one reads as 0. A modality or tool price alone also makes a priced row —
 * an image model billed only for its pictures — with text at 0.
 */
export function pricingRatesOf(value: unknown): UsageRates | undefined {
  const pricing = asTable(value) ?? {};
  const cacheRead = optNum(pricing.cache_read);
  const cacheWrite = optNum(pricing.cache_write);
  const output = optNum(pricing.output);
  const rates: UsageRates = {
    cacheRead: cacheRead ?? 0,
    cacheWrite: cacheWrite ?? 0,
    output: output ?? 0,
  };
  let priced = cacheRead !== undefined || cacheWrite !== undefined || output !== undefined;
  for (const m of PRICED_MODALITIES) {
    const r = bucketRatesOf(pricing[m]);
    if (r === undefined) continue;
    rates[m] = r;
    priced = true;
  }
  const tool = optNum(asTable(pricing.tool)?.output);
  if (tool !== undefined) {
    rates.tool = { output: tool };
    priced = true;
  }
  return priced ? rates : undefined;
}

/** Prices as the `pricing` table a row stores: the three text prices, then each table it has. */
export function pricingTableOf(rates: UsageRates): RawTable {
  const table: RawTable = {
    unit: "usd_per_mtok",
    cache_read: rates.cacheRead,
    cache_write: rates.cacheWrite,
    output: rates.output,
  };
  for (const m of PRICED_MODALITIES) {
    const r = rates[m];
    if (r === undefined) continue;
    const sub: RawTable = {};
    if (r.cacheRead !== undefined) sub.cache_read = r.cacheRead;
    if (r.cacheWrite !== undefined) sub.cache_write = r.cacheWrite;
    if (r.output !== undefined) sub.output = r.output;
    if (Object.keys(sub).length > 0) table[m] = sub;
  }
  if (rates.tool?.output !== undefined) table.tool = { output: rates.tool.output };
  return table;
}
