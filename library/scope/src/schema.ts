/**
 * L1 Scope VFS and server-identity database schema contribution
 * (`scope_inodes`, `scope_dentries`, `scope_trash`, `scope_server_identity`).
 *
 * Contributes to `DbModule.migrations` with zero `@Use(Db)` dependency so it always runs
 * before `DbModule` exposes `Db`.
 */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { MigrationPack } from "@prismshadow/penguin-library-db";

export const SCOPE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS scope_inodes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  uid        TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL,
  vers       INTEGER NOT NULL DEFAULT 0,
  nlink      INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  deleted_at TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS scope_dentries (
  parent_id  INTEGER NOT NULL REFERENCES scope_inodes(id),
  kind       TEXT NOT NULL,
  slug       TEXT NOT NULL,
  target_id  INTEGER NOT NULL REFERENCES scope_inodes(id),
  PRIMARY KEY (parent_id, kind, slug)
) WITHOUT ROWID, STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_dentries_target ON scope_dentries(target_id);
CREATE TABLE IF NOT EXISTS scope_trash (
  target_id        INTEGER PRIMARY KEY REFERENCES scope_inodes(id),
  former_parent_id INTEGER NOT NULL REFERENCES scope_inodes(id),
  kind             TEXT NOT NULL,
  slug             TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS idx_scope_trash_kind_slug ON scope_trash(kind, slug);
CREATE TABLE IF NOT EXISTS scope_server_identity (
  singleton  INTEGER PRIMARY KEY CHECK (singleton = 1),
  server_id  TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS scope_id_reservations (
  kind       TEXT NOT NULL,
  local_date TEXT NOT NULL,
  suffix     TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (kind, local_date, suffix)
) WITHOUT ROWID, STRICT;
`;

export const SCOPE_MIGRATION_PACK: MigrationPack = {
  namespace: "scope",
  order: 30,
  schemaSql: SCOPE_SCHEMA_SQL,
  migrations: [],
};

@Component({
  contributes: {
    "DbModule.migrations": [{ id: "scope.schema", namespace: "scope", order: 30 }],
  },
})
export class ScopeSchema {
  @Bind("scope.schema") pack!: MigrationPack;
  setup() {
    this.pack = SCOPE_MIGRATION_PACK;
  }
}
