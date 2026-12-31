import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { openBareDatabase, withSavepoint } from "../src/index.js";

describe("withSavepoint", () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = openBareDatabase(":memory:");
    db.exec("CREATE TABLE items (id TEXT PRIMARY KEY)");
  });

  afterEach(() => {
    db.close();
  });

  const ids = () =>
    (db.prepare("SELECT id FROM items ORDER BY id").all() as { id: string }[]).map((r) => r.id);

  it("commits on success and rolls back on failure while preserving the original error", () => {
    expect(
      withSavepoint(db, () => {
        db.prepare("INSERT INTO items (id) VALUES (?)").run("a");
        return 42;
      }),
    ).toBe(42);
    expect(ids()).toEqual(["a"]);

    const boom = new Error("inner failure");
    expect(() =>
      withSavepoint(db, () => {
        db.prepare("INSERT INTO items (id) VALUES (?)").run("b");
        throw boom;
      }),
    ).toThrow(boom);
    expect(ids()).toEqual(["a"]);
  });

  it("supports nested savepoints and preserves the original error if the outer transaction rolled back", () => {
    db.exec("BEGIN");
    withSavepoint(db, () => {
      db.prepare("INSERT INTO items (id) VALUES (?)").run("outer");
      expect(() =>
        withSavepoint(db, () => {
          db.prepare("INSERT INTO items (id) VALUES (?)").run("inner");
          throw new Error("nested abort");
        }),
      ).toThrow("nested abort");
    });
    db.exec("COMMIT");
    expect(ids()).toEqual(["outer"]);

    const rootCause = new Error("rolled back externally");
    expect(() =>
      withSavepoint(db, () => {
        db.exec("ROLLBACK");
        throw rootCause;
      }),
    ).toThrow(rootCause);
  });
});
