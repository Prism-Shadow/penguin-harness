import type { Migration } from "../migration.js";

export const scopeVfs: Migration = {
  name: "2026-12-03-scope-vfs",
  // Additive: two new VFS tables (scope_inodes + scope_dentries). Existing tables are
  // untouched, so predecessor builds survive a rollback safely.
  swapSafe: true,
  up(db) {
    const hadInodes =
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'scope_inodes'")
        .get() !== undefined &&
      db.prepare("SELECT 1 FROM scope_inodes LIMIT 1").get() !== undefined;
    const alreadyExisted = hadInodes;
    db.exec(`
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
    `);
    if (alreadyExisted) return;
    const projects = db
      .prepare("SELECT project_id, created_at FROM projects ORDER BY created_at ASC")
      .all() as Array<{ project_id: string; created_at: string }>;
    if (projects.length === 0) return;
    const now = new Date().toISOString();
    db.prepare(
      "INSERT OR IGNORE INTO scope_inodes (uid, kind, nlink, created_at) VALUES ('root', 'root', 1, ?)",
    ).run(now);
    const rootRow = db.prepare("SELECT id FROM scope_inodes WHERE uid = 'root'").get() as
      { id: number } | undefined;
    if (rootRow !== undefined) {
      const insInode = db.prepare(
        "INSERT OR IGNORE INTO scope_inodes (uid, kind, nlink, created_at) VALUES (?, 'project', 1, ?)",
      );
      const getInode = db.prepare("SELECT id FROM scope_inodes WHERE uid = ?");
      const insDentry = db.prepare(
        "INSERT OR IGNORE INTO scope_dentries (parent_id, kind, slug, target_id) VALUES (?, 'project', ?, ?)",
      );
      for (const p of projects) {
        const uid = `proj_${p.project_id}`;
        insInode.run(uid, p.created_at);
        const inode = getInode.get(uid) as { id: number } | undefined;
        if (inode !== undefined) {
          insDentry.run(rootRow.id, p.project_id, inode.id);
        }
      }
    }
  },
  down(db) {
    db.exec("DROP TABLE IF EXISTS scope_dentries; DROP TABLE IF EXISTS scope_inodes;");
  },
};
