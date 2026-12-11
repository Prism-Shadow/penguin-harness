/**
 * TEMPORARY guard on the Penguin Go price sync (owner decision 2026-12-11): the platform's catalog
 * does not send modality prices yet, only the three text prices. While a platform model states no
 * `image` / `video` / `audio` / `tool` price at all, authorization and sync replace only its text
 * prices and keep the row's own modality tables, so a per-call or image price the catalog seeded
 * (or the seeded-price migration wrote) is not stripped by a platform that cannot state one. Once
 * the platform states any modality price for a model, that model's whole table is the platform's,
 * as the design has it (specs/05-ARCHITECTURE.md §「模型价格」).
 *
 * BACKWARD COMPATIBILITY. Remove once the Penguin Go platform ships modality prices, and by 1.0 at
 * the latest: delete this file and its use in ProjectConfigService's platformPricingTable, and the
 * test that a text-only platform model keeps the local tables (server platform-auth.test.ts); see
 * changelog/unreleased/2026-12-09-backward-compatibility.md §4.
 */
import { PRICED_MODALITIES } from "@prismshadow/penguin-core";
import type { PlatformCatalogPricing } from "@prismshadow/penguin-library-model";

type RawTable = Record<string, unknown>;

/** Whether the platform states any modality or per-call price for a model. */
export function platformStatesModalityPrices(pricing: PlatformCatalogPricing): boolean {
  return PRICED_MODALITIES.some((m) => pricing[m] !== undefined) || pricing.tool !== undefined;
}

/**
 * The table a sync writes for a model whose platform price states no modality price: the
 * platform's text prices (`platformTable`), with the stored row's own modality tables kept.
 */
export function withLocalModalityTables(platformTable: RawTable, stored: unknown): RawTable {
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) return platformTable;
  const local = stored as RawTable;
  const kept: RawTable = {};
  for (const key of [...PRICED_MODALITIES, "tool"]) {
    if (local[key] !== undefined) kept[key] = local[key];
  }
  return { ...platformTable, ...kept };
}
