/**
 * The one-time migration that gives a Project already connected to Penguin Go the off-peak
 * schedule of its DeepSeek rows (issue #2195; owner decision 2026-12-14).
 *
 * Connecting Penguin Go and Sync models now store the schedule the platform sends beside its
 * list price (web.db `model_off_peak`). A Project connected before that holds the platform's
 * list price — the catalog's only to six decimals, so the catalog's schedule does not apply —
 * and no stored schedule, which prices its off-peak DeepSeek usage at the peak rate until its
 * next sync. In a Project whose Penguin Go group holds a key, every `penguin-go` row whose
 * built-in row declares an off-peak schedule and that has none stored gets the built-in one,
 * which is the schedule the platform sends. A schedule already stored stays, and so does every
 * other row.
 *
 * Once per Project, recorded in the server's `project_data_migrations` ledger under
 * {@link PENGUIN_GO_OFF_PEAK_MIGRATION}: begun before the schedules are written, finished after,
 * and never run again once finished. A Project this build creates is recorded finished at its
 * creation (the server's ProjectServiceProvider): connecting it stores the platform's schedule.
 * Run by ProjectConfigService.migrateStoredConfigs as the App starts.
 *
 * BACKWARD COMPATIBILITY. Kept until 1.0. Whoever prepares 1.0 removes this file, its call in
 * ProjectConfigService.migrateStoredConfigs, the PENGUIN_GO_OFF_PEAK_MIGRATION line in the
 * server's ProjectServiceProvider, and test/penguin-go-off-peak-migration.test.ts; see
 * changelog/0.2.23/2026-12-14-backward-compatibility.md.
 */
import {
  PENGUIN_GO_PROVIDER_ID,
  catalogEntryFor,
} from "@prismshadow/penguin-library-model/model-catalog/catalog";
import type { ModelOffPeak, ModelOffPeakSchedules } from "@prismshadow/penguin-library-model";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";

type RawTable = Record<string, unknown>;

/** The ledger's name for this migration. */
export const PENGUIN_GO_OFF_PEAK_MIGRATION = "2026-12-14-penguin-go-off-peak";

const PENGUIN_GO = PENGUIN_GO_PROVIDER_ID;

function isTable(value: unknown): value is RawTable {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The schedules `table` (a parsed `.project_config.toml`) is missing: one per `penguin-go` row
 * whose built-in row declares an off-peak schedule and that `stored` has none for. Empty unless
 * the Penguin Go group holds a key.
 */
export function missingPenguinGoSchedules(
  table: RawTable,
  stored: readonly ModelOffPeak[],
): ModelOffPeak[] {
  const group = isTable(table.providers) ? table.providers[PENGUIN_GO] : undefined;
  const key = isTable(group) ? group.api_key : undefined;
  if (typeof key !== "string" || key.trim() === "") return [];
  if (!Array.isArray(table.models)) return [];
  const have = new Set(stored.filter((s) => s.provider === PENGUIN_GO).map((s) => s.modelId));
  const missing: ModelOffPeak[] = [];
  for (const row of table.models) {
    if (!isTable(row) || row.provider !== PENGUIN_GO || typeof row.model_id !== "string") continue;
    if (have.has(row.model_id)) continue;
    const schedule = catalogEntryFor(PENGUIN_GO, row.model_id)?.offPeakDiscount;
    if (schedule === undefined) continue;
    have.add(row.model_id);
    missing.push({ provider: PENGUIN_GO, modelId: row.model_id, schedule });
  }
  return missing;
}

export interface PenguinGoOffPeakMigrationDeps {
  ledger: ProjectDataMigrations;
  schedules: ModelOffPeakSchedules;
  projectId: string;
  /** The Project's parsed config as read; null when it has none. */
  table: RawTable | null;
  clock?: Clock;
}

/** Migrates one Project unless the ledger records it finished. */
export function migratePenguinGoOffPeakOnce(deps: PenguinGoOffPeakMigrationDeps): void {
  const { ledger, schedules, projectId } = deps;
  const clock = deps.clock ?? systemClock;
  const progress = ledger.get(PENGUIN_GO_OFF_PEAK_MIGRATION, projectId);
  if (progress !== null && progress.finishedAt !== null) return;
  if (deps.table !== null) {
    const stored = schedules.list(projectId);
    const missing = missingPenguinGoSchedules(deps.table, stored);
    if (missing.length > 0) {
      ledger.begin(PENGUIN_GO_OFF_PEAK_MIGRATION, projectId, clock.now().toISOString());
      schedules.replaceProvider(projectId, PENGUIN_GO, [
        ...stored.filter((s) => s.provider === PENGUIN_GO),
        ...missing,
      ]);
    }
  }
  ledger.finish(PENGUIN_GO_OFF_PEAK_MIGRATION, projectId, clock.now().toISOString());
}
