# @prismshadow/penguin-library-scope

## Overview

Server storage identity and hierarchical virtual filesystem (VFS) scope addressing for L1+.

## Boundary

- {@link ServerIdentityModule} reads the physical server identity under {@link DataRoot}.
- {@link ScopeSchema} contributes tables to the shared database through {@link DbModule.migrations}.
- {@link ScopeNodes} addresses the namespace. {@link ScopeRegistry} resolves layouts using providers registered through {@link ScopeModule.providers}.

Unlinking a scope does not delete a Project, Agent, or Session. Each domain owns its deletion policy.

## Invariants

### Stable server identity

> A server's {@link ServerIdentity} is persisted once under {@link DataRoot} and remains immutable across restarts and hot swaps.

Regenerating identity on restart invalidates scope ownership, audit attribution, and multi-server hub membership.

### Direct WAL queries without stale cache

> {@link ScopeNodes} resolves inodes and dentries directly against SQLite WAL rather than an in-process directory cache.

An in-memory dcache drifts across hot swaps and concurrent transactions, risking path resolution to deleted or reparented scopes.
