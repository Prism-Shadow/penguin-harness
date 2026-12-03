/** 2-table VFS / 9P Scope namespace contract (ScopeInode + ScopeDentry). */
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

@Interface("@prismshadow/penguin-server#ScopeNodes")
export abstract class ScopeNodes {
  abstract root(): ScopeInode;
  abstract walk(containers: readonly ScopeContainer[]): ScopeInode | null;
  abstract path(id: number): ScopeContainer[] | null;
  abstract subtreeIds(id: number): number[];
  abstract tombstonedIds(kind: string, slug: string): number[];
  abstract ensure(containers: readonly ScopeContainer[]): ScopeInode;
  abstract link(parentId: number, kind: string, slug: string, targetId: number): ScopeDentry;
  abstract unlink(parentId: number, kind: string, slug: string, at?: string): ScopeInode | null;
}
