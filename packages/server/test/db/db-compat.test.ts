/**
 * Pre-0.3.0 DB compatibility tests — COMPAT(0.3.0): remove together with `src/hmr/compat.ts`.
 */
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { appliedMigrations, openBareDatabase } from "@prismshadow/penguin-library-db";
import { runPostBootDbCompat, runPreBootDbCompat } from "../../src/hmr/compat.js";

const openDbs: DatabaseSync[] = [];
function openMem(): DatabaseSync {
  const db = openBareDatabase(":memory:");
  openDbs.push(db);
  return db;
}

afterEach(() => {
  while (openDbs.length > 0) openDbs.pop()!.close();
});

const hasTable = (db: DatabaseSync, name: string): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !==
  undefined;

describe("v0.2.x DB compatibility bridges (remove in v0.3.0)", () => {
  it("runPostBootDbCompat defers goal_state drop on swapPath and applies both cleanups on cold start", () => {
    const db = openMem();
    db.exec(`
      CREATE TABLE goal_state (id INTEGER PRIMARY KEY);
      CREATE INDEX idx_goal_session ON goal_state(id);
      CREATE TABLE org_chat_state (id TEXT PRIMARY KEY);
      CREATE TABLE org_chat_reads (id TEXT PRIMARY KEY);
      CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
      INSERT INTO schema_migrations (name, applied_at)
        VALUES ('2026-08-31-messaging-bindings', '2026-08-31T00:00:00.000Z');
    `);

    expect(runPostBootDbCompat(db, { swapPath: true })).toEqual({
      applied: ["2026-09-16-company-mode-channels"],
      deferred: ["2026-09-02-drop-goal-state"],
    });
    expect(hasTable(db, "goal_state")).toBe(true);
    expect(hasTable(db, "org_chat_state")).toBe(false);
    expect(hasTable(db, "org_chat_reads")).toBe(false);

    expect(runPostBootDbCompat(db)).toEqual({
      applied: ["2026-09-02-drop-goal-state"],
      deferred: [],
    });
    expect(hasTable(db, "goal_state")).toBe(false);
    expect(appliedMigrations(db)).toEqual([
      "2026-08-31-messaging-bindings",
      "2026-09-16-company-mode-channels",
      "2026-09-02-drop-goal-state",
    ]);

    // Subsequent open is a no-op.
    expect(runPostBootDbCompat(db)).toEqual({ applied: [], deferred: [] });
  });

  it("runPreBootDbCompat is a no-op on a bare DB and handles mixed-case legacy Sessions tables", () => {
    const bare = openMem();
    runPreBootDbCompat(bare);
    expect(hasTable(bare, "sessions")).toBe(false);

    const legacy = openMem();
    legacy.exec(`
      CREATE TABLE Sessions (
        session_id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL
      );
      INSERT INTO Sessions (session_id, created_at) VALUES ('s1', '2026-01-01T00:00:00.000Z');
    `);
    runPreBootDbCompat(legacy);
    expect(legacy.prepare("SELECT session_id, last_active_at FROM Sessions").all()).toEqual([
      { session_id: "s1", last_active_at: "2026-01-01T00:00:00.000Z" },
    ]);
  });
});
