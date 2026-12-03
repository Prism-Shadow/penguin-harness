/**
 * Where a scope keeps its files (PRFC-0029's scope-based layout, PRFC-0030's static assets
 * and large files): the contract a `resolveLayout?` provider answers with, and the one shape
 * a consumer needs to find a scope's own folder under the data root. Narrow by design — the
 * folders INSIDE the scope stay the owning domain's vocabulary (the server's DataLayout for
 * projects, and whoever owns the next dimension after it).
 */

/** The disk layout a scope resolves to. */
export interface ScopeLayout {
  /** The scope's own folder under the data root, absolute. */
  dir: string;
  /** Optional short runtime directory (sockets, locks) for this scope. */
  runDir?: string;
  /** Whether the folder exists on disk, when the provider checked. */
  exists?: boolean;
}
