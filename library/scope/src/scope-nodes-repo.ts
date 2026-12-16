/** SQLite VFS ScopeNodes store (scope_inodes + scope_dentries + logical scope_trash) — direct WAL queries, zero stale dcache. */
import crypto from "node:crypto";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { withSavepoint, type Db } from "@prismshadow/penguin-library-db";
import { ScopeNodes, type ScopeInode } from "./nodes.js";

type Row = Record<string, unknown>;

function assertValidName(name: string): void {
  if (
    typeof name !== "string" ||
    name.length === 0 ||
    name === "." ||
    name === ".." ||
    name.includes("/") ||
    name.includes("\0") ||
    /[\uD800-\uDFFF]/u.test(name)
  ) {
    throw new RangeError(`Invalid scope path segment: ${JSON.stringify(name)}`);
  }
}

function assertValidPath(segments: readonly string[]): void {
  if (!Array.isArray(segments)) throw new TypeError("Scope path must be an array");
  for (const name of segments) assertValidName(name);
}

function mapInode(r: Row): ScopeInode {
  return {
    id: Number(r.id),
    uid: r.uid as string,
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

  private lookupEdge(parentId: number, name: string): number | undefined {
    const r = this.db
      .prepare("SELECT target_id FROM scope_dentries WHERE parent_id = ? AND name = ?")
      .get(parentId, name) as { target_id: number } | undefined;
    return r === undefined ? undefined : Number(r.target_id);
  }

  root(): ScopeInode {
    const existing = this.db.prepare("SELECT * FROM scope_inodes WHERE uid = 'root'").get() as
      Row | undefined;
    if (existing) return mapInode(existing);
    this.db
      .prepare("INSERT OR IGNORE INTO scope_inodes (uid, nlink, created_at) VALUES ('root', 1, ?)")
      .run(new Date().toISOString());
    return mapInode(this.db.prepare("SELECT * FROM scope_inodes WHERE uid = 'root'").get() as Row);
  }

  walk(segments: readonly string[]): ScopeInode | null {
    assertValidPath(segments);
    let cur = this.root().id;
    for (const name of segments) {
      const next = this.lookupEdge(cur, name);
      if (next === undefined) return null;
      cur = next;
    }
    const inode = this.getInode(cur);
    return inode && inode.deletedAt === null ? inode : null;
  }

  /** Resolves a live path from `root()` to `id` (cycle-safe; returns null for detached/trashed subtrees). */
  path(id: number): string[] | null {
    const rid = this.root().id;
    const start = this.getInode(id);
    if (!start || start.deletedAt !== null) return null;
    if (id === rid) return [];
    const stmt = this.db.prepare(
      `SELECT d.parent_id, d.name
       FROM scope_dentries d
       JOIN scope_inodes p ON p.id = d.parent_id
       WHERE d.target_id = ? AND p.deleted_at IS NULL`,
    );
    const parentLink = new Map<number, { from: number; name: string }>();
    const queue = [id];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i]!;
      for (const edge of stmt.all(cur) as { parent_id: number; name: string }[]) {
        const parentId = Number(edge.parent_id);
        if (parentId === id || parentLink.has(parentId)) continue;
        parentLink.set(parentId, { from: cur, name: edge.name });
        if (parentId === rid) {
          const steps: string[] = [];
          let node = rid;
          while (node !== id) {
            const link = parentLink.get(node)!;
            steps.push(link.name);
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

  tombstonedIds(parentId: number, name: string): number[] {
    assertValidName(name);
    const rows = this.db
      .prepare(
        `SELECT target_id FROM scope_trash
         WHERE former_parent_id = ? AND name = ?
         ORDER BY target_id`,
      )
      .all(parentId, name) as { target_id: number }[];
    return rows.map((row) => Number(row.target_id));
  }

  ensure(segments: readonly string[]): ScopeInode {
    assertValidPath(segments);
    return withSavepoint(this.db, () => {
      let cur = this.root();
      for (const name of segments) {
        const hit = this.lookupEdge(cur.id, name);
        if (hit !== undefined) {
          cur = this.getInode(hit)!;
          continue;
        }
        const createdAt = new Date().toISOString();
        const uid = crypto.randomUUID();
        const id = Number(
          this.db
            .prepare("INSERT INTO scope_inodes (uid, nlink, created_at) VALUES (?, 1, ?)")
            .run(uid, createdAt).lastInsertRowid,
        );
        this.db
          .prepare("INSERT INTO scope_dentries (parent_id, name, target_id) VALUES (?, ?, ?)")
          .run(cur.id, name, id);
        cur = { id, uid, vers: 0, nlink: 1, createdAt, deletedAt: null };
      }
      return cur;
    });
  }

  ensureFixedRoot(name: string): ScopeInode {
    return withSavepoint(this.db, () => {
      const entry = this.ensure([name]);
      this.db.prepare("INSERT OR IGNORE INTO scope_fixed_roots (name) VALUES (?)").run(name);
      return entry;
    });
  }

  unlink(parentId: number, name: string, at = new Date().toISOString()): ScopeInode | null {
    assertValidName(name);
    return withSavepoint(this.db, () => {
      if (this.path(parentId) === null) return null;
      const targetId = this.lookupEdge(parentId, name);
      const rootId = this.root().id;
      if (targetId === undefined || targetId === rootId) return null;
      if (
        parentId === rootId &&
        this.db.prepare("SELECT 1 FROM scope_fixed_roots WHERE name = ?").get(name)
      ) {
        return null;
      }
      this.db
        .prepare("DELETE FROM scope_dentries WHERE parent_id = ? AND name = ?")
        .run(parentId, name);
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
          .prepare("INSERT INTO scope_trash (target_id, former_parent_id, name) VALUES (?, ?, ?)")
          .run(targetId, parentId, name);
      }
      return target;
    });
  }
}
