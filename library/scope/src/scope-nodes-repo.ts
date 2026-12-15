/** SQLite VFS ScopeNodes store (scope_inodes + scope_dentries + logical scope_trash) — direct WAL queries, zero stale dcache. */
import crypto from "node:crypto";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { withSavepoint, type Db } from "@prismshadow/penguin-library-db";
import { ScopeNodes, type ScopeInode } from "./nodes.js";
import type { ScopeContainer } from "./scope.js";

type Row = Record<string, unknown>;

const UID_SUFFIX_HEX_RE = /^[0-9a-f]{12}$/;

function mapInode(r: Row): ScopeInode {
  return {
    id: Number(r.id),
    uid: r.uid as string,
    kind: r.kind as string,
    vers: Number(r.vers),
    nlink: Number(r.nlink),
    createdAt: r.created_at as string,
    deletedAt: (r.deleted_at as string | null) ?? null,
  };
}

@Component()
export class ScopeNodesRepo implements ScopeNodes {
  @Use() private readonly db!: Db;

  setup() {
    this.root();
  }

  private getInode(id: number): ScopeInode | null {
    const r = this.db.prepare("SELECT * FROM scope_inodes WHERE id = ?").get(id) as Row | undefined;
    return r ? mapInode(r) : null;
  }

  private lookupEdge(parentId: number, kind: string, slug: string): number | undefined {
    const r = this.db
      .prepare("SELECT target_id FROM scope_dentries WHERE parent_id = ? AND kind = ? AND slug = ?")
      .get(parentId, kind, slug) as { target_id: number } | undefined;
    return r === undefined ? undefined : Number(r.target_id);
  }

  root(): ScopeInode {
    const existing = this.db.prepare("SELECT * FROM scope_inodes WHERE uid = 'root'").get() as
      Row | undefined;
    if (existing) return mapInode(existing);
    this.db
      .prepare(
        "INSERT OR IGNORE INTO scope_inodes (uid, kind, nlink, created_at) VALUES ('root', 'root', 1, ?)",
      )
      .run(new Date().toISOString());
    return mapInode(this.db.prepare("SELECT * FROM scope_inodes WHERE uid = 'root'").get() as Row);
  }

  walk(containers: readonly ScopeContainer[]): ScopeInode | null {
    let cur = this.root().id;
    for (const c of containers) {
      const next = this.lookupEdge(cur, c.kind, c.id);
      if (next === undefined) return null;
      cur = next;
    }
    const inode = this.getInode(cur);
    return inode && inode.deletedAt === null ? inode : null;
  }

  /** Resolves a live path from `root()` to `id` (cycle-safe; returns null for detached/trashed subtrees). */
  path(id: number): ScopeContainer[] | null {
    const rid = this.root().id;
    const start = this.getInode(id);
    if (!start || start.deletedAt !== null) return null;
    if (id === rid) return [];
    const stmt = this.db.prepare(
      `SELECT d.parent_id, d.kind, d.slug
       FROM scope_dentries d
       JOIN scope_inodes p ON p.id = d.parent_id
       WHERE d.target_id = ? AND p.deleted_at IS NULL`,
    );
    const parentLink = new Map<number, { from: number; step: ScopeContainer }>();
    const queue = [id];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i]!;
      for (const edge of stmt.all(cur) as { parent_id: number; kind: string; slug: string }[]) {
        const parentId = Number(edge.parent_id);
        if (parentId === id || parentLink.has(parentId)) continue;
        parentLink.set(parentId, { from: cur, step: { kind: edge.kind, id: edge.slug } });
        if (parentId === rid) {
          const steps: ScopeContainer[] = [];
          let node = rid;
          while (node !== id) {
            const link = parentLink.get(node)!;
            steps.push(link.step);
            node = link.from;
          }
          return steps;
        }
        queue.push(parentId);
      }
    }
    return null;
  }

  subtreeIds(id: number): number[] {
    if (this.path(id) === null) return [];
    const stmt = this.db.prepare(
      `SELECT d.target_id
       FROM scope_dentries d
       JOIN scope_inodes i ON i.id = d.target_id
       WHERE d.parent_id = ? AND i.deleted_at IS NULL`,
    );
    const seen = new Set<number>([id]);
    const out = [id];
    for (let i = 0; i < out.length; i++) {
      for (const r of stmt.all(out[i]!) as { target_id: number }[]) {
        const t = Number(r.target_id);
        if (!seen.has(t)) {
          seen.add(t);
          out.push(t);
        }
      }
    }
    return out;
  }

  tombstonedIds(kind: string, slug: string): number[] {
    const ids = new Set<number>();
    const trashRows = this.db
      .prepare("SELECT target_id FROM scope_trash WHERE kind = ? AND slug = ?")
      .all(kind, slug) as { target_id: number }[];
    for (const r of trashRows) ids.add(Number(r.target_id));

    // Legacy compatibility: tombstones written before `scope_trash` existed.
    const prefix = `${kind}:${slug}:`;
    const legacyRows = this.db
      .prepare(
        `SELECT id, uid FROM scope_inodes
         WHERE deleted_at IS NOT NULL
           AND kind = ?
           AND length(uid) = length(?) + 12
           AND substr(uid, 1, length(?)) = ?
           AND NOT EXISTS (SELECT 1 FROM scope_trash t WHERE t.target_id = scope_inodes.id)`,
      )
      .all(kind, prefix, prefix, prefix) as { id: number; uid: string }[];
    for (const r of legacyRows) {
      if (UID_SUFFIX_HEX_RE.test(r.uid.slice(prefix.length))) ids.add(Number(r.id));
    }
    return [...ids].sort((a, b) => a - b);
  }

  ensure(containers: readonly ScopeContainer[]): ScopeInode {
    return withSavepoint(this.db, () => {
      let cur = this.root();
      for (const { kind, id: slug } of containers) {
        const hit = this.lookupEdge(cur.id, kind, slug);
        if (hit !== undefined) {
          cur = this.getInode(hit)!;
          continue;
        }
        const createdAt = new Date().toISOString();
        const uid = `${kind}:${slug}:${crypto.randomBytes(6).toString("hex")}`;
        const id = Number(
          this.db
            .prepare("INSERT INTO scope_inodes (uid, kind, nlink, created_at) VALUES (?, ?, 1, ?)")
            .run(uid, kind, createdAt).lastInsertRowid,
        );
        this.db
          .prepare(
            "INSERT INTO scope_dentries (parent_id, kind, slug, target_id) VALUES (?, ?, ?, ?)",
          )
          .run(cur.id, kind, slug, id);
        cur = { id, uid, kind, vers: 0, nlink: 1, createdAt, deletedAt: null };
      }
      return cur;
    });
  }

  unlink(
    parentId: number,
    kind: string,
    slug: string,
    at = new Date().toISOString(),
  ): ScopeInode | null {
    return withSavepoint(this.db, () => {
      if (this.path(parentId) === null) return null;
      const targetId = this.lookupEdge(parentId, kind, slug);
      if (targetId === undefined || targetId === this.root().id) return null;
      this.db
        .prepare("DELETE FROM scope_dentries WHERE parent_id = ? AND kind = ? AND slug = ?")
        .run(parentId, kind, slug);
      const row = this.db
        .prepare(
          `UPDATE scope_inodes
           SET nlink = MAX(0, nlink - 1),
               vers = vers + 1,
               deleted_at = CASE WHEN nlink <= 1 THEN COALESCE(deleted_at, ?) ELSE deleted_at END
           WHERE id = ?
           RETURNING *`,
        )
        .get(at, targetId) as Row | undefined;
      const target = row ? mapInode(row) : null;
      if (target && target.nlink === 0) {
        this.db
          .prepare(
            "INSERT INTO scope_trash (target_id, former_parent_id, kind, slug) VALUES (?, ?, ?, ?)",
          )
          .run(targetId, parentId, kind, slug);
      }
      return target;
    });
  }
}
