/** Forward-only named migration ledger (`migrate` and `appliedMigrations`). */
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { appliedMigrations, migrate, openBareDatabase, type Migration } from "../src/index.js";

const openDbs: DatabaseSync[] = [];
function openMem(): DatabaseSync {
  const db = openBareDatabase(":memory:");
  openDbs.push(db);
  return db;
}

afterEach(() => {
  while (openDbs.length > 0) openDbs.pop()!.close();
});

describe("forward-only migrate", () => {
  it("applies pending migrations once in order, passes a narrow Db handle, and ignores user_version", () => {
    const db = openMem();
    db.exec("PRAGMA user_version = 42;");

    let runs = 0;
    let sawClose: boolean | undefined;
    const steps: Migration[] = [
      {
        name: "2026-12-25-create-notes",
        swapSafe: true,
        up(handle) {
          runs++;
          sawClose = "close" in handle;
          handle.exec("CREATE TABLE notes (id TEXT PRIMARY KEY);");
        },
      },
      {
        name: "2026-12-26-seed-note",
        swapSafe: true,
        up(handle) {
          handle.prepare("INSERT INTO notes (id) VALUES (?)").run("n1");
        },
      },
    ];

    expect(appliedMigrations(db)).toEqual([]);
    expect(migrate(db, steps)).toEqual({
      applied: ["2026-12-25-create-notes", "2026-12-26-seed-note"],
      deferred: [],
    });
    expect(runs).toBe(1);
    expect(sawClose).toBe(false);
    expect(appliedMigrations(db)).toEqual(["2026-12-25-create-notes", "2026-12-26-seed-note"]);
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 42 });

    // Second run is a no-op.
    expect(migrate(db, steps)).toEqual({ applied: [], deferred: [] });
    expect(runs).toBe(1);

    // Unknown ledger rows (plugins, newer builds, legacy 0.2.x entries) are preserved.
    db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
      "plugin/2026-12-27-extra",
      "2026-12-27T00:00:00.000Z",
    );
    expect(migrate(db, steps)).toEqual({ applied: [], deferred: [] });
    expect(appliedMigrations(db)).toContain("plugin/2026-12-27-extra");
  });

  it("defers swapSafe: false contracts on swapPath: true and applies them on cold start", () => {
    const db = openMem();
    db.exec("CREATE TABLE legacy_tmp (id TEXT PRIMARY KEY);");

    const steps: Migration[] = [
      {
        name: "2026-12-25-expand",
        swapSafe: true,
        up(handle) {
          handle.exec("CREATE TABLE live_items (id TEXT PRIMARY KEY);");
        },
      },
      {
        name: "2026-12-26-contract",
        swapSafe: false,
        up(handle) {
          handle.exec("DROP TABLE IF EXISTS legacy_tmp;");
        },
      },
    ];

    expect(migrate(db, steps, { swapPath: true })).toEqual({
      applied: ["2026-12-25-expand"],
      deferred: ["2026-12-26-contract"],
    });
    expect(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'legacy_tmp'")
        .get(),
    ).toEqual({ name: "legacy_tmp" });

    expect(migrate(db, steps)).toEqual({
      applied: ["2026-12-26-contract"],
      deferred: [],
    });
    expect(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'legacy_tmp'")
        .get(),
    ).toBeUndefined();
  });

  it("rolls back a failing step without recording it and retries cleanly", () => {
    const db = openMem();
    let fail = true;
    const step: Migration = {
      name: "2026-12-26-retryable",
      swapSafe: true,
      up(handle) {
        handle.exec("CREATE TABLE staged (id TEXT PRIMARY KEY);");
        if (fail) throw new Error("boom");
      },
    };

    expect(() => migrate(db, [step])).toThrow(/2026-12-26-retryable failed.*boom/);
    expect(appliedMigrations(db)).toEqual([]);
    expect(
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
        .get(),
    ).toBeUndefined();
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'staged'").get(),
    ).toBeUndefined();

    fail = false;
    expect(migrate(db, [step])).toEqual({ applied: ["2026-12-26-retryable"], deferred: [] });
    expect(appliedMigrations(db)).toEqual(["2026-12-26-retryable"]);
  });

  it("rejects duplicate, empty, async, and Promise-returning migrations before writing", () => {
    const db = openMem();
    expect(() => migrate(db, [{ name: "", swapSafe: true, up() {} }])).toThrow(TypeError);

    expect(() =>
      migrate(db, [
        { name: "dup", swapSafe: true, up() {} },
        { name: "dup", swapSafe: true, up() {} },
      ]),
    ).toThrow(/duplicate migration 'dup'/);

    expect(() =>
      migrate(db, [
        {
          name: "async-fn",
          swapSafe: true,
          up: (async () => {}) as unknown as Migration["up"],
        },
      ]),
    ).toThrow(/must be synchronous/);

    expect(() =>
      migrate(db, [
        {
          name: "promise-ret",
          swapSafe: true,
          up: (() => Promise.reject(new Error("late"))) as unknown as Migration["up"],
        },
      ]),
    ).toThrow(/must be synchronous/);
    expect(
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
        .get(),
    ).toBeUndefined();

    expect(appliedMigrations(db)).toEqual([]);
  });
});
