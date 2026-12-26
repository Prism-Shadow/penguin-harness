/**
 * The one-time migration that gives a Project's built-in rows the model's own output limit
 * (`max_output_tokens`) the catalog now records (issue #2122; owner decision 2026-12-11).
 *
 * Every request's output cap is at most the row's `max_output_tokens`, but only rows written
 * after the field existed carry it: a Project created earlier holds the same rows without it, so
 * an Agent seeded with the 128000 ceiling would still ask, say, `stepfun/step-5` (64K) for more
 * than it returns. A row that matches a catalog row by `(provider, model_id)`, lacks the field,
 * and whose catalog row states a limit gets the catalog's value. A value already on the row
 * (the user's, or a Penguin Go delivery's) stays, and so does every row the catalog does not
 * list.
 *
 * Once per Project, recorded in the server's `project_data_migrations` ledger under
 * {@link MAX_OUTPUT_TOKENS_MIGRATION}: begun before the file is written, finished after, and
 * never run again once finished — so a value the user removes afterwards stays removed. A
 * Project this build creates is recorded finished at its creation (the server's
 * ProjectServiceProvider), its rows being seeded with the limit already. Run by
 * ProjectConfigService.migrateStoredConfigs as the App starts.
 *
 * BACKWARD COMPATIBILITY. Kept until 1.0. Whoever prepares 1.0 removes this file, its call in
 * ProjectConfigService.migrateStoredConfigs and the ledger field it uses there, the
 * MAX_OUTPUT_TOKENS_MIGRATION line in the server's ProjectServiceProvider, and
 * test/max-output-tokens-migration.test.ts; see
 * changelog/0.2.23/2026-12-11-backward-compatibility.md.
 */
import { catalogEntryFor } from "@prismshadow/penguin-library-model/model-catalog/catalog";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";

type RawTable = Record<string, unknown>;

/** The ledger's name for this migration. */
export const MAX_OUTPUT_TOKENS_MIGRATION = "2026-12-11-max-output-tokens";

function isTable(value: unknown): value is RawTable {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Gives, in `table` (a parsed `.project_config.toml`), each catalog row that lacks
 * `max_output_tokens` the catalog's value where it states one; every other field of the row
 * stays. Returns how many rows it changed.
 */
export function migrateMaxOutputTokens(table: RawTable): number {
  if (!Array.isArray(table.models)) return 0;
  let changed = 0;
  table.models = table.models.map((row: unknown) => {
    if (!isTable(row) || typeof row.provider !== "string" || typeof row.model_id !== "string") {
      return row;
    }
    if (row.max_output_tokens !== undefined) return row;
    const limit = catalogEntryFor(row.provider, row.model_id)?.maxOutputTokens;
    if (limit === undefined) return row;
    changed++;
    return { ...row, max_output_tokens: limit };
  });
  return changed;
}

export interface MaxOutputTokensMigrationDeps {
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
export async function migrateMaxOutputTokensOnce(
  deps: MaxOutputTokensMigrationDeps,
): Promise<void> {
  const { ledger, projectId } = deps;
  const clock = deps.clock ?? systemClock;
  const progress = ledger.get(MAX_OUTPUT_TOKENS_MIGRATION, projectId);
  if (progress !== null && progress.finishedAt !== null) return;
  if (deps.table !== null) {
    const next = structuredClone(deps.table);
    if (migrateMaxOutputTokens(next) > 0) {
      ledger.begin(MAX_OUTPUT_TOKENS_MIGRATION, projectId, clock.now().toISOString());
      await deps.write(next);
    }
  }
  ledger.finish(MAX_OUTPUT_TOKENS_MIGRATION, projectId, clock.now().toISOString());
}
