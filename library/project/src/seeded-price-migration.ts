/**
 * The one-time migration of the prices a Project's built-in rows still hold from the catalog
 * before usage and prices were split by modality (MMSP 0.6.0, MMSP-RFC-0012; owner decision
 * 2026-12-10).
 *
 * MMSP 0.6.0 counts some requests differently, so some of those prices now bill wrongly: a
 * DeepSeek, TokenDance or Penguin Go search or fetch reports one billed call where it reported
 * prompt Tokens, so its old Token price bills it nothing; a Seedream image is 1,000 image Tokens
 * where it was 4,096 output Tokens, so its old price bills about a quarter. A row whose `pricing`
 * is still exactly what the previous catalog seeded for it (the three text prices, no modality
 * table) gets the current catalog's price, modality tables included. Every row whose seeded
 * price changed with the split is listed, those two kinds and the rest alike (an audio or video
 * price stated apart, a text output price corrected). A row the previous catalog seeded without
 * a price (the Gemini image and TTS rows, Nano Banana) and that still has none gets the current
 * catalog's price too (owner decision 2026-12-11). A price the user changed in any way is left
 * alone, and so is a custom row.
 *
 * Once per Project, recorded in the server's `project_data_migrations` ledger under
 * {@link SEEDED_PRICES_MIGRATION}: begun before the file is written, finished after, and never
 * run again once finished — so a price the user sets afterwards stands, whatever it is. A
 * Project this build creates is recorded finished at its creation (the server's
 * ProjectServiceProvider), its rows being seeded at the current prices already. Run by
 * ProjectConfigService.migrateStoredConfigs as the App starts.
 *
 * BACKWARD COMPATIBILITY. Kept until 1.0. Whoever prepares 1.0 removes this file, its call in
 * ProjectConfigService.migrateStoredConfigs and the ledger field it uses there, the
 * SEEDED_PRICES_MIGRATION line in the server's ProjectServiceProvider, and
 * test/seeded-price-migration.test.ts; see
 * changelog/0.2.23/2026-12-09-backward-compatibility.md.
 */
import {
  PENGUIN_GO_PROVIDER_ID,
  catalogEntryFor,
} from "@prismshadow/penguin-library-model/model-catalog/catalog";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";

type RawTable = Record<string, unknown>;

/** The ledger's name for this migration. */
export const SEEDED_PRICES_MIGRATION = "2026-12-10-modality-prices";

/** A price as the previous catalog stored it: the three text prices, USD per million Tokens. */
interface PreviousSeed {
  cache_read: number;
  cache_write: number;
  output: number;
}

/** The previous catalog's `usd(…)`. */
function usd(cacheRead: number, cacheWrite: number, output: number): PreviousSeed {
  return { cache_read: cacheRead, cache_write: cacheWrite, output };
}

/** The previous catalog's `cny(…)`: CNY at 7 to the dollar, rounded to six decimals, as it stored them. */
function cny(cacheRead: number, cacheWrite: number, output: number): PreviousSeed {
  const r = (v: number): number => Math.round((v / 7) * 1e6) / 1e6;
  return usd(r(cacheRead), r(cacheWrite), r(output));
}

/**
 * Every built-in row whose seeded price changed with the split by modality, and the price the
 * previous catalog seeded it with — the catalog's lines as they read before, verbatim; `null`
 * for a row it seeded with no price.
 */
const PREVIOUS_SEEDS: readonly (readonly [
  provider: string,
  modelId: string,
  seed: PreviousSeed | null,
])[] = [
  [PENGUIN_GO_PROVIDER_ID, "gemini-3.1-flash-lite", usd(0.025, 0.25, 1.5)],
  [PENGUIN_GO_PROVIDER_ID, "gemini-omni-1.2-flash", usd(1.5, 1.5, 12)],
  [PENGUIN_GO_PROVIDER_ID, "gemini-3.8-flash-tts", usd(0, 0.5, 9)],
  [PENGUIN_GO_PROVIDER_ID, "deepseek-asr", cny(0, 216.666667, 0)],
  [PENGUIN_GO_PROVIDER_ID, "deepseek-search", cny(0, 5000, 0)],
  [PENGUIN_GO_PROVIDER_ID, "deepseek-fetch", cny(0, 5000, 0)],
  ["google", "gemini-3.1-flash-lite", usd(0.025, 0.25, 1.5)],
  ["google", "gemini-3-flash-preview", usd(0.05, 0.5, 3)],
  ["google", "gemini-omni-1.2-flash", usd(1.5, 1.5, 12)],
  ["openai", "gpt-image-2.5-flare", usd(1.25, 5, 30)],
  ["deepseek", "deepseek-search", cny(5, 5, 0)],
  ["deepseek", "deepseek-fetch", cny(5, 5, 0)],
  ["deepseek", "deepseek-asr", cny(216.666667, 216.666667, 0)],
  ["openrouter", "bytedance-seed/seedream-5-5", usd(0, 0, 4.790419)],
  ["openrouter", "bytedance-seed/seedream-5-0-flash", usd(0, 0, 4.311377)],
  ["openrouter", "fish-audio/transcribe-1", usd(100, 100, 0)],
  ["tokendance", "deepseek-search", cny(5, 5, 0)],
  ["tokendance", "deepseek-fetch", cny(5, 5, 0)],
  ["tokendance", "deepseek-asr", cny(110, 110, 0)],
  ["tokendance", "seedream-5.0-lite", cny(0, 0, 13.427734)],
  [PENGUIN_GO_PROVIDER_ID, "gemini-nano-banana-2.1", null],
  ["google", "gemini-nano-banana-2.1", null],
  ["google", "gemini-nano-banana-3", null],
  ["google", "gemini-3.1-flash-lite-image", null],
  ["google", "gemini-3.1-flash-image", null],
  ["google", "gemini-3.8-flash-tts", null],
  ["google", "gemini-3.8-flash-lite-tts", null],
  ["openrouter", "google/gemini-nano-banana-2.1", null],
  ["openrouter", "google/gemini-nano-banana-3", null],
];

function isTable(value: unknown): value is RawTable {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Whether a stored `pricing` is exactly the seed: its unit and three prices, and nothing else; for
 * a row seeded unpriced, no `pricing` at all.
 */
function isSeed(value: unknown, seed: PreviousSeed | null): boolean {
  if (seed === null) return value === undefined;
  if (!isTable(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.length === 4 &&
    value.unit === "usd_per_mtok" &&
    value.cache_read === seed.cache_read &&
    value.cache_write === seed.cache_write &&
    value.output === seed.output
  );
}

/**
 * Rewrites, in `table` (a parsed `.project_config.toml`), each built-in row whose `pricing` is
 * still its previous seed to the catalog's current price; every other field of the row stays.
 * Returns how many rows it rewrote.
 */
export function migrateSeededPrices(table: RawTable): number {
  if (!Array.isArray(table.models)) return 0;
  let rewritten = 0;
  table.models = table.models.map((row: unknown) => {
    if (!isTable(row) || typeof row.provider !== "string" || typeof row.model_id !== "string") {
      return row;
    }
    const previous = PREVIOUS_SEEDS.find(([p, m]) => p === row.provider && m === row.model_id);
    if (previous === undefined || !isSeed(row.pricing, previous[2])) return row;
    const current = catalogEntryFor(row.provider, row.model_id)?.pricing;
    if (current === undefined) return row;
    rewritten++;
    return { ...row, pricing: structuredClone(current) };
  });
  return rewritten;
}

export interface SeededPriceMigrationDeps {
  ledger: ProjectDataMigrations;
  projectId: string;
  /** The Project's parsed config as read (not mutated); null when it has none. */
  table: RawTable | null;
  /** Writes the migrated config back. */
  write: (table: RawTable) => Promise<void>;
  clock?: Clock;
}

/**
 * Migrates one Project unless the ledger records it finished. A failed write leaves it begun
 * and unfinished, for the next start to try again; the error reaches the caller.
 */
export async function migrateSeededPricesOnce(deps: SeededPriceMigrationDeps): Promise<void> {
  const { ledger, projectId } = deps;
  const clock = deps.clock ?? systemClock;
  const progress = ledger.get(SEEDED_PRICES_MIGRATION, projectId);
  if (progress !== null && progress.finishedAt !== null) return;
  if (deps.table !== null) {
    const next = structuredClone(deps.table);
    if (migrateSeededPrices(next) > 0) {
      ledger.begin(SEEDED_PRICES_MIGRATION, projectId, clock.now().toISOString());
      await deps.write(next);
    }
  }
  ledger.finish(SEEDED_PRICES_MIGRATION, projectId, clock.now().toISOString());
}
