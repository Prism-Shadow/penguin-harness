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

/** Runtime behavior supplied by the module that owns a directory. */
export interface DirectoryOps {
  child(name: string): DirectoryOps | null;
  create(name: string): "link" | null;
  unlink(name: string): "detach" | null;
}

export class Directory implements DirectoryOps {
  child(_name: string): DirectoryOps | null {
    return null;
  }

  create(_name: string): "link" | null {
    return "link";
  }

  unlink(_name: string): "detach" | null {
    return "detach";
  }
}

/** Read relative to this view; [] names its root. */
export interface ScopeFs {
  walk(relativeSegments: readonly string[]): ScopeInode | null;
}

/** Retained by the contributing module, never returned by path lookup. */
export interface DirectoryWriter extends ScopeFs {
  readonly id: number;
  create(name: string, parentId?: number): ScopeInode;
}

@Interface()
export abstract class ScopeNodes {
  abstract root(): ScopeInode;
  abstract walk(path: readonly string[]): ScopeInode | null;
  abstract path(id: number): string[] | null;
  abstract subtreeIds(id: number): number[];
  /** Deleted targets for this exact former parent and entry name, in target ID order. */
  abstract tombstonedIds(parentId: number, name: string): number[];
  abstract register(name: string, directory: DirectoryOps): DirectoryWriter;
  abstract unlink(parentId: number, name: string, at?: string): ScopeInode | null;
}
