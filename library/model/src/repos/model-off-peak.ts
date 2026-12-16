/**
 * Per-Project platform peak/off-peak schedules: the windows Penguin Go's catalog says a row it
 * lists is billed on, outside which its rate comes off the row's list (peak) price.
 *
 * Not a cache, for the reason the promotions are not: `.project_config.toml` keeps only the list
 * price, so these rows are the one record of each schedule. Penguin Go authorization and sync
 * write them, a whole-table save drops the ones whose row changed price or reference, "Restore
 * defaults" drops the group's, and cost reads them; a row lost here prices that model at its list
 * price (or on the catalog's schedule, where the row stores the catalog's price) until the next
 * sync writes it back. Both replace methods swap their whole set in one transaction.
 *
 * Stored as JSON and read back through offPeakScheduleOf, so a row this build cannot read is
 * skipped rather than priced on a schedule nobody validated.
 */
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { OffPeakDiscount } from "../model-catalog/catalog.js";
import type { ModelOffPeak, ModelOffPeakSchedules } from "../model.js";
import { offPeakScheduleOf } from "../off-peak-schedule.js";

@Component()
export class ModelOffPeakRepo implements ModelOffPeakSchedules {
  @Use() private readonly db!: Db;

  get(projectId: string, provider: string, modelId: string): OffPeakDiscount | undefined {
    const r = this.db
      .prepare(
        "SELECT schedule FROM model_off_peak WHERE project_id = ? AND provider = ? AND model_id = ?",
      )
      .get(projectId, provider, modelId);
    return r ? parse(r.schedule) : undefined;
  }

  list(projectId: string): ModelOffPeak[] {
    return this.db
      .prepare("SELECT provider, model_id, schedule FROM model_off_peak WHERE project_id = ?")
      .all(projectId)
      .flatMap((r) => {
        const schedule = parse(r.schedule);
        return schedule === undefined
          ? []
          : [{ provider: r.provider as string, modelId: r.model_id as string, schedule }];
      });
  }

  replaceAll(projectId: string, rows: readonly ModelOffPeak[]): void {
    this.replace(projectId, undefined, rows);
  }

  replaceProvider(projectId: string, provider: string, rows: readonly ModelOffPeak[]): void {
    this.replace(projectId, provider, rows);
  }

  /** Deletes the Project's rows (one group's, when `provider` is given) and inserts `rows`, atomically. */
  private replace(
    projectId: string,
    provider: string | undefined,
    rows: readonly ModelOffPeak[],
  ): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (provider === undefined) {
        this.db.prepare("DELETE FROM model_off_peak WHERE project_id = ?").run(projectId);
      } else {
        this.db
          .prepare("DELETE FROM model_off_peak WHERE project_id = ? AND provider = ?")
          .run(projectId, provider);
      }
      const insert = this.db.prepare(
        `INSERT INTO model_off_peak (project_id, provider, model_id, schedule, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      );
      const updatedAt = new Date().toISOString();
      for (const row of rows) {
        // A group's replace must not reach into another group's rows it never deleted.
        if (provider !== undefined && row.provider !== provider) {
          throw new Error(
            `A ${provider} schedule replace was given a ${row.provider} row: ${row.modelId}.`,
          );
        }
        if (offPeakScheduleOf(row.schedule) === undefined) {
          throw new Error(`An invalid off-peak schedule was given for ${row.modelId}.`);
        }
        insert.run(projectId, row.provider, row.modelId, JSON.stringify(row.schedule), updatedAt);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

function parse(value: unknown): OffPeakDiscount | undefined {
  if (typeof value !== "string") return undefined;
  try {
    return offPeakScheduleOf(JSON.parse(value));
  } catch {
    return undefined;
  }
}
