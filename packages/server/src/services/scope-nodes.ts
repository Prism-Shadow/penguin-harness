/**
 * SQLite-backed 2-table VFS ScopeNodes store (scope_inodes + scope_dentries) with an
 * eager-loaded zero-allocation nested Map dcache (parentId -> kind -> slug -> targetId).
 * Hot-path walk() and subtreeIds() execute in RAM with zero SQL and zero string allocation.
 */
import crypto from "node:crypto";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import {
  ScopeNodes,
  type ScopeContainer,
  type ScopeDentry,
  type ScopeInode,
  type ScopeUnlinkResult,
} from "@prismshadow/penguin-library-scope";

interface InodeRow {
  id: number;
  uid: string;
  kind: string;
  vers: number;
  nlink: number;
  created_at: string;
  deleted_at: string | null;
}

interface DentryRow {
  parent_id: number;
  kind: string;
  slug: string;
  target_id: number;
}

function mapInode(r: InodeRow): ScopeInode {
  return {
    id: Number(r.id),
    uid: r.uid,
    kind: r.kind,
    vers: Number(r.vers),
    nlink: Number(r.nlink),
    createdAt: r.created_at,
    deletedAt: r.deleted_at,
  };
}

function mintScopeUid(kind: string): string {
  return `${kind}_${crypto.randomBytes(8).toString("hex")}`;
}

@Component()
export class ScopeNodesRepo implements ScopeNodes {
  @Use() private readonly db!: Db;

  private rootInode!: ScopeInode;
  private readonly inodesById = new Map<number, ScopeInode>();
  private readonly inodesByUid = new Map<string, ScopeInode>();
  /** Zero-allocation nested dcache: parentId -> kind -> slug -> targetId. */
  private readonly edges = new Map<number, Map<string, Map<string, number>>>();

  setup() {
    this.reload();
  }

  private reload(): void {
    this.inodesById.clear();
    this.inodesByUid.clear();
    this.edges.clear();

    const now = new Date().toISOString();
    this.db
      .prepare(
        "INSERT OR IGNORE INTO scope_inodes (uid, kind, nlink, created_at) VALUES ('root', 'root', 1, ?)",
      )
      .run(now);

    const inodeRows = this.db
      .prepare(
        "SELECT id, uid, kind, vers, nlink, created_at, deleted_at FROM scope_inodes ORDER BY id ASC",
      )
      .all() as unknown as InodeRow[];

    let foundRoot: ScopeInode | undefined;
    for (const r of inodeRows) {
      const inode = mapInode(r);
      this.inodesById.set(inode.id, inode);
      this.inodesByUid.set(inode.uid, inode);
      if (inode.uid === "root") foundRoot = inode;
    }
    if (foundRoot === undefined) {
      throw new Error("ScopeNodesRepo: root inode missing");
    }
    this.rootInode = foundRoot;

    const dentryRows = this.db
      .prepare("SELECT parent_id, kind, slug, target_id FROM scope_dentries")
      .all() as unknown as DentryRow[];
    for (const r of dentryRows) {
      this.putEdge(Number(r.parent_id), r.kind, r.slug, Number(r.target_id));
    }
  }

  private getEdge(parentId: number, kind: string, slug: string): number | undefined {
    return this.edges.get(parentId)?.get(kind)?.get(slug);
  }

  private putEdge(parentId: number, kind: string, slug: string, targetId: number): void {
    let byKind = this.edges.get(parentId);
    if (byKind === undefined) {
      byKind = new Map();
      this.edges.set(parentId, byKind);
    }
    let bySlug = byKind.get(kind);
    if (bySlug === undefined) {
      bySlug = new Map();
      byKind.set(kind, bySlug);
    }
    bySlug.set(slug, targetId);
  }

  private deleteEdge(parentId: number, kind: string, slug: string): void {
    const byKind = this.edges.get(parentId);
    if (byKind === undefined) return;
    const bySlug = byKind.get(kind);
    if (bySlug === undefined) return;
    bySlug.delete(slug);
    if (bySlug.size === 0) byKind.delete(kind);
    if (byKind.size === 0) this.edges.delete(parentId);
  }

  private setInode(inode: ScopeInode): void {
    this.inodesById.set(inode.id, inode);
    this.inodesByUid.set(inode.uid, inode);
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
    return this.inodesById.get(cur) ?? null;
  }

  byId(id: number): ScopeInode | null {
    return this.inodesById.get(id) ?? null;
  }

  byUid(uid: string): ScopeInode | null {
    return this.inodesByUid.get(uid) ?? null;
  }

  subtreeIds(id: number): number[] {
    const start = this.inodesById.get(id);
    if (start === undefined || start.deletedAt !== null) return [];
    const seen = new Set<number>([id]);
    const out = [id];
    for (let i = 0; i < out.length; i++) {
      const byKind = this.edges.get(out[i]!);
      if (byKind === undefined) continue;
      for (const bySlug of byKind.values()) {
        for (const targetId of bySlug.values()) {
          if (!seen.has(targetId)) {
            seen.add(targetId);
            out.push(targetId);
          }
        }
      }
    }
    return out;
  }

  ensure(containers: readonly ScopeContainer[]): ScopeInode {
    let cur = this.rootInode;
    for (const { kind, id: slug } of containers) {
      const existingId = this.getEdge(cur.id, kind, slug);
      if (existingId !== undefined) {
        cur = this.inodesById.get(existingId)!;
        continue;
      }
      const dbDentry = this.db
        .prepare(
          "SELECT target_id FROM scope_dentries WHERE parent_id = ? AND kind = ? AND slug = ?",
        )
        .get(cur.id, kind, slug) as { target_id: number } | undefined;
      if (dbDentry !== undefined) {
        const targetId = Number(dbDentry.target_id);
        let inode = this.inodesById.get(targetId);
        if (inode === undefined) {
          const row = this.db
            .prepare(
              "SELECT id, uid, kind, vers, nlink, created_at, deleted_at FROM scope_inodes WHERE id = ?",
            )
            .get(targetId) as unknown as InodeRow;
          inode = mapInode(row);
          this.setInode(inode);
        }
        this.putEdge(cur.id, kind, slug, targetId);
        cur = inode;
        continue;
      }

      const createdAt = new Date().toISOString();
      const uid = mintScopeUid(kind);
      this.db.exec("BEGIN");
      let created: ScopeInode;
      try {
        const res = this.db
          .prepare("INSERT INTO scope_inodes (uid, kind, nlink, created_at) VALUES (?, ?, 1, ?)")
          .run(uid, kind, createdAt);
        const id = Number(res.lastInsertRowid);
        this.db
          .prepare(
            "INSERT INTO scope_dentries (parent_id, kind, slug, target_id) VALUES (?, ?, ?, ?)",
          )
          .run(cur.id, kind, slug, id);
        this.db.exec("COMMIT");
        created = { id, uid, kind, vers: 0, nlink: 1, createdAt, deletedAt: null };
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      }
      this.setInode(created);
      this.putEdge(cur.id, kind, slug, created.id);
      cur = created;
    }
    return cur;
  }

  link(parentId: number, kind: string, slug: string, targetId: number): ScopeDentry {
    const target = this.inodesById.get(targetId);
    if (target === undefined) {
      throw new Error(`ScopeNodesRepo.link: unknown target inode ${targetId}`);
    }
    this.db.exec("BEGIN");
    try {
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
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    this.setInode({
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
  ): ScopeUnlinkResult | null {
    const targetId = this.getEdge(parentId, kind, slug);
    if (targetId === undefined || targetId === this.rootInode.id) return null;

    const tombstonedIds: number[] = [];
    const removedEdges: ScopeDentry[] = [];
    const delDentry = this.db.prepare(
      "DELETE FROM scope_dentries WHERE parent_id = ? AND kind = ? AND slug = ?",
    );
    const decNlink = this.db.prepare(
      "UPDATE scope_inodes SET nlink = MAX(0, nlink - 1), vers = vers + 1 WHERE id = ?",
    );
    const markDeleted = this.db.prepare(
      "UPDATE scope_inodes SET deleted_at = ? WHERE id = ? AND nlink = 0 AND deleted_at IS NULL",
    );

    const unlinkEdge = (pId: number, k: string, s: string, tId: number) => {
      delDentry.run(pId, k, s);
      decNlink.run(tId);
      removedEdges.push({ parentId: pId, kind: k, slug: s, targetId: tId });
      const cur = this.inodesById.get(tId)!;
      const nextNlink = Math.max(0, cur.nlink - 1);
      this.setInode({ ...cur, nlink: nextNlink, vers: cur.vers + 1 });
      if (nextNlink === 0) {
        markDeleted.run(at, tId);
        tombstonedIds.push(tId);
        const byKind = this.edges.get(tId);
        if (byKind !== undefined) {
          for (const [ck, bySlug] of [...byKind.entries()]) {
            for (const [cs, ct] of [...bySlug.entries()]) {
              unlinkEdge(tId, ck, cs, ct);
            }
          }
        }
      }
    };

    this.db.exec("BEGIN");
    try {
      unlinkEdge(parentId, kind, slug, targetId);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      this.reload();
      throw err;
    }

    for (const e of removedEdges) this.deleteEdge(e.parentId, e.kind, e.slug);
    for (const tid of tombstonedIds) {
      const n = this.inodesById.get(tid)!;
      this.setInode({ ...n, deletedAt: at });
    }
    return { inode: this.inodesById.get(targetId)!, tombstonedIds };
  }

  listDeleted(kind?: string): ScopeInode[] {
    const out: ScopeInode[] = [];
    for (const n of this.inodesById.values()) {
      if (n.deletedAt === null) continue;
      if (kind !== undefined && n.kind !== kind) continue;
      out.push(n);
    }
    return out.sort((a, b) => a.id - b.id);
  }
}
