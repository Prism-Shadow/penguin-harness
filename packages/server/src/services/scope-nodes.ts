/** SQLite 2-table VFS ScopeNodes store (scope_inodes + scope_dentries) with nested Map dcache. */
import crypto from "node:crypto";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import {
  ScopeNodes,
  type ScopeContainer,
  type ScopeDentry,
  type ScopeInode,
} from "@prismshadow/penguin-library-scope";

type Row = Record<string, unknown>;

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
  private rootInode!: ScopeInode;
  private readonly inodes = new Map<number, ScopeInode>();
  /** Zero-allocation nested dcache: parentId -> kind -> slug -> targetId. */
  private readonly edges = new Map<number, Map<string, Map<string, number>>>();

  setup() {
    this.reload();
  }

  private reload(): void {
    this.inodes.clear();
    this.edges.clear();
    this.db
      .prepare(
        "INSERT OR IGNORE INTO scope_inodes (uid, kind, nlink, created_at) VALUES ('root', 'root', 1, ?)",
      )
      .run(new Date().toISOString());
    for (const r of this.db.prepare("SELECT * FROM scope_inodes ORDER BY id ASC").all() as Row[]) {
      const n = mapInode(r);
      this.inodes.set(n.id, n);
      if (n.uid === "root") this.rootInode = n;
    }
    for (const r of this.db.prepare("SELECT * FROM scope_dentries").all() as Row[]) {
      this.putEdge(Number(r.parent_id), r.kind as string, r.slug as string, Number(r.target_id));
    }
  }

  private putEdge(p: number, k: string, s: string, t: number): void {
    let byKind = this.edges.get(p);
    if (!byKind) this.edges.set(p, (byKind = new Map()));
    let bySlug = byKind.get(k);
    if (!bySlug) byKind.set(k, (bySlug = new Map()));
    bySlug.set(s, t);
  }

  private delEdge(p: number, k: string, s: string): void {
    const byKind = this.edges.get(p);
    const bySlug = byKind?.get(k);
    if (!bySlug) return;
    bySlug.delete(s);
    if (bySlug.size === 0) byKind!.delete(k);
    if (byKind!.size === 0) this.edges.delete(p);
  }

  private tx<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (err) {
      this.db.exec("ROLLBACK");
      this.reload();
      throw err;
    }
  }

  root(): ScopeInode {
    return this.rootInode;
  }

  walk(containers: readonly ScopeContainer[]): ScopeInode | null {
    let cur = this.rootInode.id;
    for (let i = 0; i < containers.length; i++) {
      const c = containers[i]!;
      const next = this.edges.get(cur)?.get(c.kind)?.get(c.id);
      if (next === undefined) return null;
      cur = next;
    }
    return this.inodes.get(cur) ?? null;
  }

  subtreeIds(id: number): number[] {
    const start = this.inodes.get(id);
    if (!start || start.deletedAt !== null) return [];
    const seen = new Set<number>([id]);
    const out = [id];
    for (let i = 0; i < out.length; i++) {
      const byKind = this.edges.get(out[i]!);
      if (!byKind) continue;
      for (const bySlug of byKind.values()) {
        for (const t of bySlug.values()) {
          if (!seen.has(t)) {
            seen.add(t);
            out.push(t);
          }
        }
      }
    }
    return out;
  }

  ensure(containers: readonly ScopeContainer[]): ScopeInode {
    let cur = this.rootInode;
    for (const { kind, id: slug } of containers) {
      const hit = this.edges.get(cur.id)?.get(kind)?.get(slug);
      if (hit !== undefined) {
        cur = this.inodes.get(hit)!;
        continue;
      }
      const dbHit = this.db
        .prepare(
          "SELECT target_id FROM scope_dentries WHERE parent_id = ? AND kind = ? AND slug = ?",
        )
        .get(cur.id, kind, slug) as { target_id: number } | undefined;
      if (dbHit !== undefined) {
        const tid = Number(dbHit.target_id);
        let inode = this.inodes.get(tid);
        if (!inode) {
          inode = mapInode(
            this.db.prepare("SELECT * FROM scope_inodes WHERE id = ?").get(tid) as Row,
          );
          this.inodes.set(tid, inode);
        }
        this.putEdge(cur.id, kind, slug, tid);
        cur = inode;
        continue;
      }
      const createdAt = new Date().toISOString();
      const uid = `${kind}_${crypto.randomBytes(8).toString("hex")}`;
      const created = this.tx(() => {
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
        return { id, uid, kind, vers: 0, nlink: 1, createdAt, deletedAt: null };
      });
      this.inodes.set(created.id, created);
      this.putEdge(cur.id, kind, slug, created.id);
      cur = created;
    }
    return cur;
  }

  link(parentId: number, kind: string, slug: string, targetId: number): ScopeDentry {
    const target = this.inodes.get(targetId);
    if (!target) throw new Error(`unknown scope inode ${targetId}`);
    this.tx(() => {
      this.db
        .prepare(
          "INSERT INTO scope_dentries (parent_id, kind, slug, target_id) VALUES (?, ?, ?, ?)",
        )
        .run(parentId, kind, slug, targetId);
      this.db
        .prepare(
          "UPDATE scope_inodes SET nlink = nlink + 1, deleted_at = NULL, vers = vers + 1 WHERE id = ?",
        )
        .run(targetId);
    });
    this.inodes.set(targetId, {
      ...target,
      nlink: target.nlink + 1,
      deletedAt: null,
      vers: target.vers + 1,
    });
    this.putEdge(parentId, kind, slug, targetId);
    return { parentId, kind, slug, targetId };
  }

  unlink(
    parentId: number,
    kind: string,
    slug: string,
    at = new Date().toISOString(),
  ): ScopeInode | null {
    const targetId = this.edges.get(parentId)?.get(kind)?.get(slug);
    if (targetId === undefined || targetId === this.rootInode.id) return null;
    const removed: ScopeDentry[] = [];
    const tombstoned: number[] = [];
    const delD = this.db.prepare(
      "DELETE FROM scope_dentries WHERE parent_id = ? AND kind = ? AND slug = ?",
    );
    const dec = this.db.prepare(
      "UPDATE scope_inodes SET nlink = MAX(0, nlink - 1), vers = vers + 1 WHERE id = ?",
    );
    const mark = this.db.prepare(
      "UPDATE scope_inodes SET deleted_at = ? WHERE id = ? AND nlink = 0 AND deleted_at IS NULL",
    );

    const step = (p: number, k: string, s: string, t: number) => {
      delD.run(p, k, s);
      dec.run(t);
      removed.push({ parentId: p, kind: k, slug: s, targetId: t });
      const cur = this.inodes.get(t)!;
      const nlink = Math.max(0, cur.nlink - 1);
      this.inodes.set(t, { ...cur, nlink, vers: cur.vers + 1 });
      if (nlink === 0) {
        mark.run(at, t);
        tombstoned.push(t);
        const byKind = this.edges.get(t);
        if (byKind) {
          for (const [ck, bySlug] of [...byKind.entries()]) {
            for (const [cs, ct] of [...bySlug.entries()]) step(t, ck, cs, ct);
          }
        }
      }
    };

    this.tx(() => step(parentId, kind, slug, targetId));
    for (const e of removed) this.delEdge(e.parentId, e.kind, e.slug);
    for (const tid of tombstoned) this.inodes.set(tid, { ...this.inodes.get(tid)!, deletedAt: at });
    return this.inodes.get(targetId)!;
  }
}
