/**
 * Real in-memory SQLite repos for the Project one-time config migration tests:
 * `ProjectDataMigrationsRepo` (over `SETTINGS_SCHEMA`) and `ModelOffPeakRepo`
 * (over `MODEL_SCHEMA`, with `AUTH_SCHEMA`, `SCOPE_SCHEMA`, and `PROJECTS_SCHEMA`
 * so `model_off_peak`'s foreign key on `projects` is enforced through real repos).
 */
import type { DatabaseSync } from "node:sqlite";
import { wire } from "@prismshadow/penguin-core/kernel";
import { AUTH_SCHEMA } from "@prismshadow/penguin-library-auth";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { MODEL_SCHEMA, ModelOffPeakRepo } from "@prismshadow/penguin-library-model";
import { UsersRepo } from "@prismshadow/penguin-library-principal";
import { SCOPE_SCHEMA, ScopeNodesRepo } from "@prismshadow/penguin-library-scope";
import { SETTINGS_SCHEMA } from "@prismshadow/penguin-library-setting";
import { ProjectDataMigrationsRepo } from "@prismshadow/penguin-library-setting/repos/project-data-migrations";
import { ProjectsRepo } from "../src/repos/projects.js";
import { PROJECTS_SCHEMA } from "../src/schema.js";

export interface MigrationTestDb {
  db: DatabaseSync;
  ledger: ProjectDataMigrationsRepo;
  schedules: ModelOffPeakRepo;
  /** Recorded migrations for `projectId` in the order their rows were inserted. */
  recorded(projectId: string): Array<{ name: string; finished: boolean }>;
  close(): void;
}

/**
 * Opens an in-memory SQLite database with the migration ledger and off-peak schedule schemas.
 * Pass `projectIds` when a test writes `model_off_peak` rows (which reference `projects`).
 */
export function openMigrationTestDb(projectIds: readonly string[] = []): MigrationTestDb {
  const db = openDatabase(":memory:", [
    AUTH_SCHEMA,
    SCOPE_SCHEMA,
    PROJECTS_SCHEMA,
    SETTINGS_SCHEMA,
    MODEL_SCHEMA,
  ]);
  if (projectIds.length > 0) {
    const scopeNodes = wire(ScopeNodesRepo, { db });
    scopeNodes.setup();
    const users = wire(UsersRepo, { db });
    const projects = wire(ProjectsRepo, { db, scopeNodes });
    const now = new Date().toISOString();
    users.insert({
      userId: "migration_test_owner",
      passwordHash: "",
      isAdmin: true,
      passwordIsInitial: false,
      displayName: null,
      avatar: null,
      createdAt: now,
    });
    for (const projectId of projectIds) {
      projects.insert({
        projectId,
        ownerUserId: "migration_test_owner",
        createdAt: now,
      });
    }
  }
  const ledger = wire(ProjectDataMigrationsRepo, { db });
  const schedules = wire(ModelOffPeakRepo, { db });
  return {
    db,
    ledger,
    schedules,
    recorded(projectId: string) {
      return db
        .prepare(
          "SELECT name, finished_at FROM project_data_migrations WHERE project_id = ? ORDER BY rowid",
        )
        .all(projectId)
        .map((row) => ({
          name: String(row.name),
          finished: row.finished_at !== null,
        }));
    },
    close() {
      db.close();
    },
  };
}
