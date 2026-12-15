/** SQLite VFS ScopeNodes store (scope_inodes + scope_dentries) — direct WAL queries, zero stale dcache. */
import crypto from "node:crypto";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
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
  private spSeq = 0;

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

  private tx<T>(fn: () => T): T {
    const sp = `scope_nodes_${++this.spSeq}`;
    this.db.exec(`SAVEPOINT ${sp}`);
    try {
      const out = fn();
      this.db.exec(`RELEASE SAVEPOINT ${sp}`);
      return out;
    } catch (err) {
      try {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
        this.db.exec(`RELEASE SAVEPOINT ${sp}`);
      } catch {
        // Preserve original error if SQLite already rolled back the enclosing transaction.
      }
      throw err;
    }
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
    return this.getInode(cur);
  }

  path(id: number): ScopeContainer[] | null {
    const rid = this.root().id;
    if (id === rid) return [];
    const out: ScopeContainer[] = [];
    const visited = new Set<number>([id]);
    const stmt = this.db.prepare(
      "SELECT parent_id, kind, slug FROM scope_dentries WHERE target_id = ? LIMIT 1",
    );
    let cur = id;
    while (cur !== rid) {
      const edge = stmt.get(cur) as { parent_id: number; kind: string; slug: string } | undefined;
      if (!edge) return null;
      const parentId = Number(edge.parent_id);
      if (visited.has(parentId)) return null;
      visited.add(parentId);
      out.push({ kind: edge.kind, id: edge.slug });
      cur = parentId;
    }
    return out.reverse();
  }

  subtreeIds(id: number): number[] {
    const start = this.getInode(id);
    if (!start || start.deletedAt !== null) return [];
    const stmt = this.db.prepare("SELECT target_id FROM scope_dentries WHERE parent_id = ?");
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
    const prefix = `${kind}:${slug}:`;
    const rows = this.db
      .prepare(
        "SELECT id, uid FROM scope_inodes WHERE deleted_at IS NOT NULL AND kind = ? AND length(uid) = length(?) + 12 AND substr(uid, 1, length(?)) = ?",
      )
      .all(kind, prefix, prefix, prefix) as { id: number; uid: string }[];
    return rows
      .filter((r) => UID_SUFFIX_HEX_RE.test(r.uid.slice(prefix.length)))
      .map((r) => Number(r.id));
  }

  ensure(containers: readonly ScopeContainer[]): ScopeInode {
    return this.tx(() => {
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
    return this.tx(() => {
      const targetId = this.lookupEdge(parentId, kind, slug);
      if (targetId === undefined || targetId === this.root().id) return null;
      const delD = this.db.prepare(
        "DELETE FROM scope_dentries WHERE parent_id = ? AND kind = ? AND slug = ?",
      );
      const dec = this.db.prepare(
        "UPDATE scope_inodes SET nlink = MAX(0, nlink - 1), vers = vers + 1 WHERE id = ?",
      );
      const getNlink = this.db.prepare("SELECT nlink FROM scope_inodes WHERE id = ?");
      const mark = this.db.prepare(
        "UPDATE scope_inodes SET deleted_at = ? WHERE id = ? AND nlink = 0 AND deleted_at IS NULL",
      );
      const children = this.db.prepare(
        "SELECT kind, slug, target_id FROM scope_dentries WHERE parent_id = ?",
      );

      const step = (p: number, k: string, s: string, t: number) => {
        delD.run(p, k, s);
        dec.run(t);
        const row = getNlink.get(t) as { nlink: number } | undefined;
        if (row && Number(row.nlink) === 0) {
          mark.run(at, t);
          for (const c of children.all(t) as { kind: string; slug: string; target_id: number }[]) {
            step(t, c.kind, c.slug, Number(c.target_id));
          }
        }
      };

      step(parentId, kind, slug, targetId);
      return this.getInode(targetId);
    });
  }
}
