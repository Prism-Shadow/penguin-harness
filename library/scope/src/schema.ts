/** Scope tables are contributed before Db is published, without depending on Db. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";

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

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "scope.schema" }],
  },
})
export class ScopeSchema {
  @Bind("scope.schema") readonly sql: string = SCOPE_SCHEMA_SQL;
}
