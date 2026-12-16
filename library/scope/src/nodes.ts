/** VFS inode + dentry capability for Scope addressing (integer scope_id + logical trash tombstones). */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { ScopeContainer } from "./scope.js";

export interface ScopeInode {
  id: number;
  uid: string;
  kind: string;
  vers: number;
  nlink: number;
  createdAt: string;
  deletedAt: string | null;
}

export interface ScopeDentry {
  parentId: number;
  kind: string;
  slug: string;
  targetId: number;
}

@Interface()
export abstract class ScopeNodes {
  abstract root(): ScopeInode;
  abstract walk(containers: readonly ScopeContainer[]): ScopeInode | null;
  abstract path(id: number): ScopeContainer[] | null;
  abstract subtreeIds(id: number): number[];
  /** Deleted targets for this exact former parent, kind and slug, in target ID order. */
  abstract tombstonedIds(parentId: number, kind: string, slug: string): number[];
  abstract ensure(containers: readonly ScopeContainer[]): ScopeInode;
  abstract unlink(parentId: number, kind: string, slug: string, at?: string): ScopeInode | null;
}
