/**
 * Standard 2-table VFS / 9P Scope namespace contract: separates immutable entity identity
 * (ScopeInode: id, uid, nlink, deletedAt) from mutable mount edges (ScopeDentry: parentId,
 * kind, slug -> targetId). Supports O(1) rename/reparent, non-destructive unlink/tombstone,
 * and future multi-mount links (nlink > 1) without schema changes.
 */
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

export interface ScopeUnlinkResult {
  inode: ScopeInode;
  /** All inode ids whose nlink reached 0 and received a deletedAt tombstone. */
  tombstonedIds: number[];
}

@Interface("@prismshadow/penguin-server#ScopeNodes")
export abstract class ScopeNodes {
  /** The bare server root inode. */
  abstract root(): ScopeInode;
  /** 9P Twalk over live dentries from root; null if any segment is absent. */
  abstract walk(containers: readonly ScopeContainer[]): ScopeInode | null;
  /** Looks up an inode by local integer id (including tombstones with nlink === 0). */
  abstract byId(id: number): ScopeInode | null;
  /** Looks up an inode by immutable external uid (including tombstones). */
  abstract byUid(uid: string): ScopeInode | null;
  /** Returns id plus all reachable live descendant inode ids. */
  abstract subtreeIds(id: number): number[];
  /** Ensures every segment along containers is mounted and returns the leaf inode. */
  abstract ensure(containers: readonly ScopeContainer[]): ScopeInode;
  /** Mounts (or re-mounts) an existing inode at (parentId, kind, slug), incrementing nlink. */
  abstract link(parentId: number, kind: string, slug: string, targetId: number): ScopeDentry;
  /** Unlinks (parentId, kind, slug), decrementing nlink; tombstones unreferenced subtree when nlink hits 0. */
  abstract unlink(
    parentId: number,
    kind: string,
    slug: string,
    at?: string,
  ): ScopeUnlinkResult | null;
  /** Lists tombstoned inodes (nlink === 0, deletedAt !== null). */
  abstract listDeleted(kind?: string): ScopeInode[];
}
