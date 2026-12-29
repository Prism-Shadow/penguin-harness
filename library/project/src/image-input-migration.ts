/**
 * The one-time migration of the image-input flag built-in image-generation rows still hold from
 * a catalog that marked them as taking no images (owner decision 2026-12-11).
 *
 * Reference images go to an image model only when its row takes image input (`vision` is not
 * false), and MMSP lists these models as taking images, the reference images they are based on;
 * the previous catalog seeded them with `vision = false`, which would refuse every reference. A
 * listed built-in row whose stored `vision` is still `false` loses the flag, as the current
 * catalog seeds it (a row that takes images stores none); every other field of the row stays. A
 * row that stores no flag, or `true`, is left alone, and so is a custom row and every row not
 * listed.
 *
 * Once per Project, recorded in the server's `project_data_migrations` ledger under
 * {@link IMAGE_INPUT_MIGRATION}: begun before the file is written, finished after, and never run
 * again once finished — so a user who turns image input off again afterwards keeps it off. A
 * Project this build creates is recorded finished at its creation (the server's
 * ProjectServiceProvider), its rows being seeded with the current flags already. Run by
 * ProjectConfigService.migrateStoredConfigs as the App starts, after the seeded-price migration.
 *
 * BACKWARD COMPATIBILITY. Kept until 1.0. Whoever prepares 1.0 removes this file, its call in
 * ProjectConfigService.migrateStoredConfigs, the IMAGE_INPUT_MIGRATION line in the server's
 * ProjectServiceProvider, and test/image-input-migration.test.ts; see
 * changelog/0.2.23/2026-12-11-backward-compatibility.md.
 */
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";

type RawTable = Record<string, unknown>;

/** The ledger's name for this migration. */
export const IMAGE_INPUT_MIGRATION = "2026-12-11-image-input-flags";

/**
 * Every built-in row the previous catalog seeded with `vision = false` that the current catalog
 * marks as taking images.
 */
const PREVIOUSLY_WITHOUT_IMAGE_INPUT: readonly (readonly [provider: string, modelId: string])[] = [
  ["openai", "gpt-image-2.5-flare"],
  ["openrouter", "google/gemini-nano-banana-3"],
  ["openrouter", "google/gemini-nano-banana-2.1"],
  ["openrouter", "bytedance-seed/seedream-5-0-flash"],
  ["openrouter", "bytedance-seed/seedream-5-5"],
];

function isTable(value: unknown): value is RawTable {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Drops, in `table` (a parsed `.project_config.toml`), the `vision = false` of each listed
 * built-in row that still holds it. Returns how many rows it changed.
 */
export function migrateImageInputFlags(table: RawTable): number {
  if (!Array.isArray(table.models)) return 0;
  let changed = 0;
  table.models = table.models.map((row: unknown) => {
    if (!isTable(row) || row.vision !== false) return row;
    const listed = PREVIOUSLY_WITHOUT_IMAGE_INPUT.some(
      ([provider, modelId]) => provider === row.provider && modelId === row.model_id,
    );
    if (!listed) return row;
    changed++;
    const { vision: _seeded, ...rest } = row;
    return rest;
  });
  return changed;
}

export interface ImageInputMigrationDeps {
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
export async function migrateImageInputFlagsOnce(deps: ImageInputMigrationDeps): Promise<void> {
  const { ledger, projectId } = deps;
  const clock = deps.clock ?? systemClock;
  const progress = ledger.get(IMAGE_INPUT_MIGRATION, projectId);
  if (progress !== null && progress.finishedAt !== null) return;
  if (deps.table !== null) {
    const next = structuredClone(deps.table);
    if (migrateImageInputFlags(next) > 0) {
      ledger.begin(IMAGE_INPUT_MIGRATION, projectId, clock.now().toISOString());
      await deps.write(next);
    }
  }
  ledger.finish(IMAGE_INPUT_MIGRATION, projectId, clock.now().toISOString());
}
