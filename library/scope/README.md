# @prismshadow/penguin-library-scope

## Overview

Server storage identity and hierarchical virtual filesystem (VFS) scope addressing for L1+.

A Scope pairs a stable server ID with a path of literal, case-sensitive names.
`[]` is root; `["docs", "Drafts", "notes.txt"]` has three segments. Names cannot
be empty, be `.` or `..`, or contain slash or NUL. Domains choose their own paths.

## Boundary

- {@link ServerIdentityModule} reads the physical server identity under {@link DataRoot}.
- {@link ScopeSchema} contributes tables to the shared database through {@link DbModule.schemas}.
- {@link ScopeNodes} addresses the namespace.

Modules register a root entry and its Directory during setup. The module keeps
the only writer; lookup returns an inode, not the writer. Root entries cannot be
unlinked. Child operations use the live parent's implementation. Nested directories
must be provided explicitly by `child`. Only the namespace is stored in SQLite.

Both the namespace and a registered directory satisfy the read-only `ScopeFs`
contract. On the same SQLite tree, `walk([])` returns the view root and other
paths start there. Modules keep their write operations on the original handle.

The SQL-backed `ScopeFs` uses SQLite today. A Project row and its binding are
written in the same savepoint; reads never reconcile them. Other SQL backends
such as PostgreSQL, a flat `WorkbenchesFs`, and mount lifecycle are deferred.

Unlinking a scope does not delete domain data. Each domain owns its deletion policy.

## Invariants

### Stable server identity

> A server's {@link ServerIdentity} is persisted once under {@link DataRoot} and remains immutable across restarts and hot swaps.

Regenerating identity on restart invalidates scope ownership, audit attribution, and multi-server hub membership.

### Direct WAL queries without stale cache

> {@link ScopeNodes} resolves inodes and dentries directly against SQLite WAL rather than an in-process directory cache.

An in-memory dcache drifts across hot swaps and concurrent transactions, risking path resolution to deleted or reparented scopes.

### Logical trash preserves detached subtrees

> Unlinking the last live entry moves only that entry into `scope_trash` (keyed by `target_id`), leaving descendant dentries and inodes intact while `deleted_at` stays on the trashed inode.

Live queries (`walk`, `path`, `subtreeIds`) and `unlink` verify live-root ancestry so detached subtrees are unreachable and immutable via stale IDs; `tombstonedIds` matches the former parent ID and exact name so deletions under different parents stay separate.
