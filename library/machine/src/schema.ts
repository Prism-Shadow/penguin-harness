/** Machine identity, remote machine registry, and browser extension pairing tables. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import {
  AddColumn,
  CreateIndex,
  CreateTable,
  type DbSchema,
} from "@prismshadow/penguin-library-db";

export const MACHINE_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS machine (
  singleton  INTEGER PRIMARY KEY CHECK (singleton = 1),
  machine_id TEXT NOT NULL
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS machines (
  address      TEXT PRIMARY KEY,
  machine_id   TEXT,
  version      TEXT,
  installed_at TEXT,
  session_pid  INTEGER,
  remote_port  INTEGER,
  platform     TEXT,
  adopted_at   TEXT
);`),
  new AddColumn("ALTER TABLE machines ADD COLUMN session_pid INTEGER;"),
  new AddColumn("ALTER TABLE machines ADD COLUMN remote_port INTEGER;"),
  new AddColumn("ALTER TABLE machines ADD COLUMN platform TEXT;"),
  new AddColumn("ALTER TABLE machines ADD COLUMN adopted_at TEXT;"),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS machine_project (
  project_id TEXT PRIMARY KEY REFERENCES projects(project_id) ON DELETE CASCADE,
  addresses  TEXT NOT NULL
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS browser_extensions (
  extension_id TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  version      TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT,
  revoked_at   TEXT
);`),
  new CreateIndex(
    `CREATE INDEX IF NOT EXISTS idx_browser_extensions_user ON browser_extensions(user_id);`,
  ),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "machine.schema" }],
  },
})
export class MachineSchema {
  @Bind("machine.schema") readonly schema: DbSchema = MACHINE_SCHEMA;
}
