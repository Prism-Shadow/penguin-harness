import type { Migration } from "../migration.js";

export const modelOffPeak: Migration = {
  name: "2026-12-14-model-off-peak",
  // Additive: one new table, nothing existing touched. A predecessor build never reads it and
  // prices Penguin Go's rows as it did before (on the catalog's schedule only while a row stores
  // the catalog's price), so a rollback survives it.
  swapSafe: true,
  up(db) {
    // Frozen copy of the DDL as of the platform off-peak schedules; do not re-derive from
    // schema.ts. IF NOT EXISTS because the declarative track may already have created it
    // (RE-RUNNABLE in index.ts).
    db.exec(`
      CREATE TABLE IF NOT EXISTS model_off_peak ( -- NOT a cache rebuildable from files: the only record of the peak/off-peak schedule a platform (Penguin Go) bills a Project row on (.project_config.toml keeps the row's peak list price), written by Penguin Go authorization / sync and read by cost; lost rows price usage at list until the next sync writes them back
        project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
        provider   TEXT NOT NULL,
        model_id   TEXT NOT NULL,
        schedule   TEXT NOT NULL,  -- JSON { rate, utcOffsetMinutes, peakDays, peakHours }: billed = list × (1 − rate) outside the peak windows
        updated_at TEXT NOT NULL,
        PRIMARY KEY (project_id, provider, model_id)
      );
    `);
  },
  // LOSES every stored schedule: no file holds a copy, so Penguin Go's rows are priced at their
  // list price at every hour until the next Penguin Go authorization or sync writes them back.
  down(db) {
    db.exec("DROP TABLE IF EXISTS model_off_peak");
  },
};
