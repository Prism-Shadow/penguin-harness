/** Typed expand-only schema contributions (`DbModule.schemas` and `applySchemas`). */
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  bootModules,
  defineModule,
  moduleDefOf,
  parseManifest,
  type IfaceDecl,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import {
  AddColumn,
  CreateIndex,
  CreateTable,
  DbModule,
  DropIndex,
  ExpandStep,
  SqlStatement,
  appliedMigrations,
  applySchemas,
  openBareDatabase,
  type Db,
  type DbSchema,
} from "../src/index.js";

const openDbs: DatabaseSync[] = [];
function openMem(): DatabaseSync {
  const db = openBareDatabase(":memory:");
  openDbs.push(db);
  return db;
}

afterEach(() => {
  while (openDbs.length > 0) openDbs.pop()!.close();
});

const sqliteNames = (db: DatabaseSync, type: "table" | "index"): string[] =>
  (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all(type) as { name: string }[]
  ).map((r) => r.name);

describe("applySchemas", () => {
  it("stages CreateTable -> AddColumn -> CreateIndex -> DropIndex -> SqlStatement and stays idempotent", () => {
    const db = openMem();
    db.exec("CREATE TABLE items (id TEXT PRIMARY KEY); CREATE INDEX idx_items_old ON items(id);");

    const schema: DbSchema = [
      // Deliberately out of execution order to prove phase staging.
      new SqlStatement(
        "CREATE VIEW IF NOT EXISTS tagged_items AS SELECT id, tag FROM items WHERE tag IS NOT NULL;",
      ),
      new DropIndex("DROP INDEX IF EXISTS idx_items_old;"),
      new CreateIndex("CREATE INDEX IF NOT EXISTS idx_items_tag ON items(tag);"),
      new AddColumn("ALTER TABLE items ADD COLUMN tag TEXT DEFAULT 'none';"),
      new CreateTable("CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, tag TEXT);"),
    ];

    expect(schema.every((s) => s instanceof SqlStatement)).toBe(true);
    applySchemas(db, [schema]);
    expect(sqliteNames(db, "index")).toEqual(["idx_items_tag"]);
    db.prepare("INSERT INTO items (id) VALUES (?)").run("a");
    expect(db.prepare("SELECT id, tag FROM tagged_items").all()).toEqual([
      { id: "a", tag: "none" },
    ]);

    applySchemas(db, [schema]);
    expect(db.prepare("SELECT id, tag FROM items").all()).toEqual([{ id: "a", tag: "none" }]);
    expect(sqliteNames(db, "index")).toEqual(["idx_items_tag"]);
  });

  it("rolls back the whole declarative batch if any DDL statement fails", () => {
    const db = openMem();
    const broken: DbSchema = [
      new CreateTable("CREATE TABLE IF NOT EXISTS alpha (id TEXT PRIMARY KEY);"),
      new CreateTable("CREATE TABLE INVALID SYNTAX ("),
    ];
    expect(() => applySchemas(db, [broken])).toThrow();
    expect(sqliteNames(db, "table")).toEqual([]);
  });

  it("runs ExpandSteps once through schema_migrations, tolerates unknown entries, and rejects duplicates", () => {
    const db = openMem();
    let runs = 0;
    let stepHasClose: boolean | undefined;
    const v1: DbSchema = [
      new CreateTable("CREATE TABLE IF NOT EXISTS counters (id TEXT PRIMARY KEY, n INTEGER);"),
      new ExpandStep("demo/2026-12-25-seed", (conn) => {
        runs++;
        stepHasClose = "close" in conn;
        conn.prepare("INSERT INTO counters (id, n) VALUES (?, ?)").run("seed", 1);
      }),
    ];

    applySchemas(db, [v1]);
    applySchemas(db, [v1]);
    expect(runs).toBe(1);
    expect(stepHasClose).toBe(false);
    expect(db.prepare("SELECT id, n FROM counters").all()).toEqual([{ id: "seed", n: 1 }]);
    expect(appliedMigrations(db)).toEqual(["demo/2026-12-25-seed"]);

    // Hot-swap rollback tolerates ledger entries written by a newer build.
    db.prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)").run(
      "demo/2026-12-26-future",
      "2026-12-26T00:00:00.000Z",
    );
    expect(() => applySchemas(db, [v1])).not.toThrow();

    const dupDb = openMem();
    expect(() =>
      applySchemas(dupDb, [
        [
          new CreateTable("CREATE TABLE IF NOT EXISTS untouched (id TEXT PRIMARY KEY);"),
          new ExpandStep("dup/step", () => {}),
        ],
        [new ExpandStep("dup/step", () => {})],
      ]),
    ).toThrow(/duplicate ExpandStep 'dup\/step'/);
    expect(sqliteNames(dupDb, "table")).toEqual([]);

    const asyncDb = openMem();
    let asyncRan = false;
    expect(() =>
      applySchemas(asyncDb, [
        [
          new CreateTable("CREATE TABLE IF NOT EXISTS async_untouched (id TEXT PRIMARY KEY);"),
          new ExpandStep("async/step", (async () => {
            asyncRan = true;
          }) as unknown as () => void),
        ],
      ]),
    ).toThrow(/must be synchronous/);
    expect(asyncRan).toBe(false);
    expect(sqliteNames(asyncDb, "table")).toEqual([]);
    expect(appliedMigrations(asyncDb)).toEqual([]);

    // A failing ExpandStep rolls back its savepoint without recording a ledger row, and the
    // same host connection remains usable for queries and a subsequent retry.
    let retryAttempt = 0;
    const retryable = () =>
      new ExpandStep("demo/2026-12-26-retryable", (conn) => {
        retryAttempt++;
        conn.prepare("INSERT INTO counters (id, n) VALUES (?, ?)").run("retry", retryAttempt);
        if (retryAttempt === 1) throw new Error("backfill failed");
      });
    expect(() => applySchemas(db, [[retryable()]])).toThrow(/backfill failed/);
    expect(db.isOpen).toBe(true);
    expect(db.prepare("SELECT id, n FROM counters ORDER BY id").all()).toEqual([
      { id: "seed", n: 1 },
    ]);
    expect(appliedMigrations(db)).toEqual(["demo/2026-12-25-seed", "demo/2026-12-26-future"]);

    applySchemas(db, [[retryable()]]);
    expect(db.prepare("SELECT id, n FROM counters ORDER BY id").all()).toEqual([
      { id: "retry", n: 2 },
      { id: "seed", n: 1 },
    ]);
    expect(appliedMigrations(db)).toEqual([
      "demo/2026-12-25-seed",
      "demo/2026-12-26-future",
      "demo/2026-12-26-retryable",
    ]);
  });
});

describe("DbModule kernel boot", () => {
  const resources: Resources = { register: () => () => {}, claim: () => undefined };
  const ifaces: Record<string, IfaceDecl> = {
    "penguin#Db": {
      name: "Db",
      methods: {
        prepare: { params: [{ data: "string" }], returns: { opaque: "@types/node#StatementSync" } },
        exec: { params: [{ data: "string" }], returns: { void: true } },
      },
      slots: { schemas: { data: {}, code: { opaque: "penguin#DbSchema" } } },
    },
  };
  const dbManifest = parseManifest({
    name: "DbModule",
    requires: {},
    provides: { db: "penguin#Db" },
    contributes: {},
    children: [],
  });
  const bootTree = (db: DatabaseSync, extras: ReturnType<typeof defineModule>[]) => {
    const dbDef = moduleDefOf(DbModule, {
      manifests: { DbModule: dbManifest },
      instances: new Map([[DbModule, new DbModule(db)]]),
    });
    const children = [...extras, dbDef];
    const root = defineModule(
      parseManifest({
        name: "Root",
        requires: {},
        provides: {},
        contributes: {},
        children: children.map((c) => c.manifest.name),
      }),
      { create: () => ({ api: {} }), children },
    );
    return bootModules(root, { ifaces, resources });
  };
  const schemaContributor = (name: string, id: string, value: unknown) =>
    defineModule(
      parseManifest({
        name,
        requires: {},
        provides: {},
        contributes: { "DbModule.schemas": [{ id }] },
        children: [],
      }),
      { create: () => ({ api: {}, bind: { [id]: value } }) },
    );

  it("applies contributed schemas before publishing Db (without close) to downstream consumers", async () => {
    const db = openMem();
    const observed: unknown[] = [];
    const consumer = defineModule(
      parseManifest({
        name: "WidgetsConsumer",
        requires: { db: { iface: "penguin#Db", from: "DbModule" } },
        provides: {},
        contributes: {},
        children: [],
      }),
      {
        create: ({ use }) => {
          const handle = use.db as Db;
          handle.prepare("INSERT INTO widgets (id) VALUES (?)").run("w1");
          observed.push(handle.prepare("SELECT id FROM widgets").all(), "close" in handle);
          return { api: {} };
        },
      },
    );

    const tree = await bootTree(db, [
      consumer,
      schemaContributor("WidgetsSchema", "widgets.schema", [
        new CreateTable("CREATE TABLE IF NOT EXISTS widgets (id TEXT PRIMARY KEY);"),
      ]),
    ]);
    try {
      expect(observed).toEqual([[{ id: "w1" }], false]);
    } finally {
      tree.dispose();
    }
  });

  it("rejects a malformed contribution before any sibling schema runs", async () => {
    const db = openMem();
    await expect(
      bootTree(db, [
        schemaContributor("WidgetsSchema", "widgets.schema", [
          new CreateTable("CREATE TABLE IF NOT EXISTS widgets (id TEXT PRIMARY KEY);"),
        ]),
        schemaContributor("BadSchema", "bad.schema", "CREATE TABLE raw_string_rejected (id TEXT);"),
      ]),
    ).rejects.toThrow(TypeError);
    expect(sqliteNames(db, "table")).toEqual([]);
  });

  it("stages AddColumn across sibling modules before CreateIndex and rejects sparse schema arrays", async () => {
    const db = openMem();
    const tree = await bootTree(db, [
      schemaContributor("BaseSchema", "base.schema", [
        new CreateTable("CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY);"),
        new AddColumn("ALTER TABLE events ADD COLUMN tag TEXT;"),
      ]),
      schemaContributor("PluginSchema", "plugin.schema", [
        new CreateIndex("CREATE INDEX IF NOT EXISTS idx_events_tag ON events(tag);"),
      ]),
    ]);
    try {
      expect(sqliteNames(db, "index")).toEqual(["idx_events_tag"]);
    } finally {
      tree.dispose();
    }

    const badDb = openMem();
    const sparse = new Array(2);
    sparse[1] = new CreateTable("CREATE TABLE IF NOT EXISTS never_created (id TEXT PRIMARY KEY);");
    await expect(
      bootTree(badDb, [schemaContributor("SparseSchema", "sparse.schema", sparse)]),
    ).rejects.toThrow(TypeError);
    expect(sqliteNames(badDb, "table")).toEqual([]);
  });
});
