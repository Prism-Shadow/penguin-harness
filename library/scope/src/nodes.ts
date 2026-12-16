/** VFS inode + dentry capability for Scope addressing (integer scope_id + logical trash tombstones). */
import { Interface } from "@prismshadow/penguin-core/kernel";

export interface ScopeInode {
  id: number;
  uid: string;
  vers: number;
  nlink: number;
  createdAt: string;
  deletedAt: string | null;
}

@Interface()
export abstract class ScopeNodes {
  abstract root(): ScopeInode;
  abstract walk(path: readonly string[]): ScopeInode | null;
  abstract path(id: number): string[] | null;
  abstract subtreeIds(id: number): number[];
  /** Deleted targets for this exact former parent and entry name, in target ID order. */
  abstract tombstonedIds(parentId: number, name: string): number[];
  abstract ensure(path: readonly string[]): ScopeInode;
  /** Ensure a direct root entry that unlink cannot remove. */
  abstract ensureFixedRoot(name: string): ScopeInode;
  abstract unlink(parentId: number, name: string, at?: string): ScopeInode | null;
}
