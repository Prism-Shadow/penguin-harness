import type { Migration } from "../migration.js";
import { SCOPE_VFS_DDL } from "../../schema-scope.js";

export const scopeVfs: Migration = {
  name: "2026-12-03-scope-vfs",
  swapSafe: true,
  up(db) {
    const hadInodes =
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'scope_inodes'")
        .get() !== undefined &&
      db.prepare("SELECT 1 FROM scope_inodes LIMIT 1").get() !== undefined;
    db.exec(SCOPE_VFS_DDL);
    if (hadInodes) return;
    const projects = db
      .prepare("SELECT project_id, created_at FROM projects ORDER BY created_at ASC")
      .all() as Array<{ project_id: string; created_at: string }>;
    if (projects.length === 0) return;
    db.prepare(
      "INSERT OR IGNORE INTO scope_inodes (uid, kind, nlink, created_at) VALUES ('root', 'root', 1, ?)",
    ).run(new Date().toISOString());
    const rootRow = db.prepare("SELECT id FROM scope_inodes WHERE uid = 'root'").get() as
      { id: number } | undefined;
    if (rootRow === undefined) return;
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
      if (inode !== undefined) insDentry.run(rootRow.id, p.project_id, inode.id);
    }
  },
  down(db) {
    db.exec("DROP TABLE IF EXISTS scope_dentries; DROP TABLE IF EXISTS scope_inodes;");
  },
};
