/**
 * The databases people have when they get this build: of the last release, of main since each
 * package declares its own tables (#2506), and of the preview builds, which ran four
 * migrations of their own. What those made is declared like the rest now (session and trace
 * `schema.ts`), but for the table of the users' fonts: a table that nothing declares stays, with
 * its rows.
 *
 * - Given any of the three, the App starts on it; every table, column and index is what a new
 *   database has, and every row is as it was. A second start changes nothing. One column of a preview
 *   build is left over, `trace_files.marks`: nothing reads it, and it stays.
 * - Given a ledger that names our four migrations, it keeps them, each once.
 * - Given a server that runs, a hot update brings its open database up to date, with its rows.
 */
import { copyFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { applySchemas, openBareDatabase } from "@prismshadow/penguin-library-db";
import { SCOPE_SCHEMA } from "@prismshadow/penguin-library-scope";
import { createTestApp, restartTestApp } from "../helpers.js";
import type { TestApp } from "../helpers.js";
import { SCHEMA_0_2_23 } from "./schema-0.2.23.js";

const AT = "2026-12-20T08:00:00.000Z";

/** The ledger's last entries in each; the older ones are of no matter here. */
const RELEASE_LEDGER = ["2026-09-02-drop-goal-state", "2026-12-09-usage-records-modalities"];
const MAIN_LEDGER = ["2026-09-02-drop-goal-state", "2026-09-16-company-mode-channels"];

/** What the preview builds ran, by the names they left in the ledger. FROZEN. */
const OUR_STEPS: Record<string, string> = {
  "2026-12-22-sessions-parent": "ALTER TABLE sessions ADD COLUMN parent_session_id TEXT",
  "2026-12-22-queued-messages": `
    CREATE TABLE IF NOT EXISTS queued_messages (
      seq        INTEGER PRIMARY KEY AUTOINCREMENT,
      id         TEXT NOT NULL UNIQUE,
      session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE ON UPDATE CASCADE,
      sender     TEXT REFERENCES users(user_id) ON DELETE CASCADE,
      recall     TEXT NOT NULL,
      taken_at   TEXT,
      sent_at    TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_queued_messages_session ON queued_messages(session_id);`,
  "2026-12-24-user-fonts": `
    CREATE TABLE IF NOT EXISTS user_fonts (
      user_id  TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      font_id  TEXT NOT NULL,
      name     TEXT NOT NULL,
      format   TEXT NOT NULL,
      weight   INTEGER NOT NULL,
      italic   INTEGER NOT NULL,
      variable INTEGER NOT NULL,
      added_at TEXT NOT NULL,
      bytes    BLOB NOT NULL,
      PRIMARY KEY (user_id, font_id)
    );`,
  "2026-12-29-trace-files-marks": "ALTER TABLE trace_files ADD COLUMN marks TEXT",
};

/** The one column of a preview build that a new database doesn't have. */
const LEFT_OVER = "trace_files.marks";

const PEOPLE = `
  INSERT INTO users (user_id, password_hash, is_admin, display_name, created_at)
    VALUES ('admin', 'x', 1, 'Ada', '${AT}'), ('ben', 'x', 0, NULL, '${AT}');
  INSERT INTO sessions (session_id, project_id, agent_id, provider, model_id, workspace, approval_mode, title, last_active_at, created_at)
    VALUES ('s1', 'default_project', 'default_agent', 'custom', 'm1', '/w', 'read-only', 'Kept', '${AT}', '${AT}'),
           ('s2', 'default_project', 'default_agent', 'custom', 'm1', '/w', 'allow-all', NULL, '${AT}', '${AT}');
  INSERT INTO user_drafts (user_id, draft_key, session_id, value_json, updated_at)
    VALUES ('ben', 'session:s1', 's1', '{"text":"half a sentence"}', '${AT}');`;

/** What only the preview builds could hold. */
const OUR_ROWS = `
  UPDATE sessions SET parent_session_id = 's1' WHERE session_id = 's2';
  INSERT INTO queued_messages (id, session_id, sender, recall, sent_at)
    VALUES ('q1', 's1', 'ben', '{"text":"and then?"}', '${AT}');
  INSERT INTO user_fonts VALUES ('ben', 'f1', 'Own Sans', 'ttf', 400, 0, 1, '${AT}', x'00010000FF');`;

function form(file: string, ledger: readonly string[], ours: boolean): void {
  const db = openBareDatabase(file);
  try {
    db.exec("BEGIN");
    db.exec(SCHEMA_0_2_23);
    if (ledger !== RELEASE_LEDGER || ours) applySchemas(db, [SCOPE_SCHEMA]);
    db.exec("CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    const names = [...ledger, ...(ours ? Object.keys(OUR_STEPS) : [])];
    if (ours) for (const sql of Object.values(OUR_STEPS)) db.exec(sql);
    for (const name of names) {
      db.prepare("INSERT INTO schema_migrations VALUES (?, ?)").run(name, AT);
    }
    db.exec(PEOPLE);
    if (ours) db.exec(OUR_ROWS);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

/** Every table, column and index that is declared. A column added later stands last, so their order is left out, and so is `leftOver`. */
function shape(db: DatabaseSync, leftOver?: string): unknown {
  const objects = db
    .prepare(
      "SELECT type, name, tbl_name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND tbl_name NOT IN ('schema_migrations', 'user_fonts') ORDER BY type, name",
    )
    .all() as { type: string; name: string; tbl_name: string }[];
  return objects.map((o) => ({
    ...o,
    has: db
      .prepare(
        o.type === "table"
          ? `SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${o.name}') ORDER BY name`
          : `SELECT name, seqno FROM pragma_index_info('${o.name}') ORDER BY seqno`,
      )
      .all()
      .filter((part) => `${o.name}.${String(part.name)}` !== leftOver),
    references: db
      .prepare(
        `SELECT "table", "from", "to", on_update, on_delete FROM pragma_foreign_key_list('${o.name}') ORDER BY "from"`,
      )
      .all(),
    unique: db
      .prepare(`SELECT "unique" FROM pragma_index_list('${o.tbl_name}') WHERE name = '${o.name}'`)
      .get(),
  }));
}

/** The rows a person would miss, with every column `of` has for them. */
function rows(db: DatabaseSync, of: DatabaseSync = db): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const table of ["users", "sessions", "user_drafts", "queued_messages", "user_fonts"]) {
    const columns = of.prepare(`SELECT name FROM pragma_table_info('${table}')`).all();
    if (columns.length === 0) continue;
    const names = columns.map((column) => `"${String(column.name)}"`).join(", ");
    out[table] = db.prepare(`SELECT ${names} FROM "${table}" ORDER BY 1, 2`).all();
  }
  return out;
}

const ledger = (db: DatabaseSync) =>
  db
    .prepare("SELECT name FROM schema_migrations ORDER BY rowid")
    .all()
    .map((row) => row.name as string);

describe("a database that is there already", () => {
  let app: TestApp | undefined;
  const open: DatabaseSync[] = [];
  afterEach(async () => {
    for (const db of open.splice(0)) db.close();
    await app?.cleanup();
    app = undefined;
  });

  /** The shape of a database this build makes. */
  const fresh = async () => {
    const made = await createTestApp();
    try {
      return shape(made.deps.db);
    } finally {
      await made.cleanup();
    }
  };

  it.each([
    ["the last release, 0.2.23", RELEASE_LEDGER, false],
    ["main since #2506", MAIN_LEDGER, false],
    ["a preview build", RELEASE_LEDGER, true],
  ])(
    "opens after %s with its rows, as a new one is",
    async (_from, names, ours) => {
      app = await createTestApp({
        durableDatabase: true,
        beforeSeed: async (root) => {
          form(path.join(root, "web.db"), names, ours);
          copyFileSync(path.join(root, "web.db"), path.join(root, "before.db"));
        },
      });
      const before = openBareDatabase(path.join(app.root, "before.db"));
      open.push(before);
      const expected = await fresh();
      for (let start = 1; start <= 2; start++) {
        const { db } = app.deps;
        expect(shape(db, ours ? LEFT_OVER : undefined)).toEqual(expected);
        if (ours) expect(shape(db)).not.toEqual(expected);
        expect(rows(db, before)).toEqual(rows(before));
        expect(ledger(db).slice(0, ledger(before).length)).toEqual(ledger(before));
        expect(ledger(db).filter((name) => name in OUR_STEPS)).toEqual(
          ours ? Object.keys(OUR_STEPS) : [],
        );
        if (start === 1) app = await restartTestApp(app);
      }
    },
    60_000,
  );

  it("is brought up to date by a hot update while the server runs", async () => {
    app = await createTestApp({
      durableDatabase: true,
      beforeSeed: async (root) => form(path.join(root, "web.db"), RELEASE_LEDGER, false),
    });
    const { db } = app.deps;
    const [now, kept] = [shape(db), rows(db)];
    db.exec(`
      DROP TABLE queued_messages;
      ALTER TABLE sessions DROP COLUMN parent_session_id;`);
    expect(await app.reload()).toBe(true);
    expect(shape(db)).toEqual(now);
    expect(rows(db)).toEqual(kept);
  }, 60_000);
});
