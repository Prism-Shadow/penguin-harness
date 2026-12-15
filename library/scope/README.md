# @prismshadow/penguin-library-scope

## Overview

Server storage identity and hierarchical virtual filesystem (VFS) scope addressing for L1+.

## Boundary

{@link DataRootModule} provides the persistent {@link DataRoot} path, {@link ServerIdentityModule} provides the stable 48-bit Base58 {@link ServerIdentity}, and {@link ScopeModule} wires {@link ScopeNodes}, {@link ScopeRegistry}, and {@link ScopeLifecycle}. Upper layers register domain scope layouts through {@link ScopeModule.providers} and participate in ordered deletion cascades through {@link ScopeModule.lifecycle}, while {@link ScopeSchema} contributes the VFS tables to {@link DbModule.migrations}.

**Non-goals:** This package knows nothing about Projects, Agents, Sessions, Organizations, or multi-server networking. Remote peer directories and cross-server routing live in L2+ packages.

## Invariants

### Stable server identity

> A server's {@link ServerIdentity} is persisted once under {@link DataRoot} and remains immutable across restarts and hot swaps.

Regenerating identity on restart invalidates scope ownership, audit attribution, and multi-server hub membership.

### Direct WAL queries without stale cache

> {@link ScopeNodes} resolves inodes and dentries directly against SQLite WAL rather than an in-process directory cache.

An in-memory dcache drifts across hot swaps and concurrent transactions, risking path resolution to deleted or reparented scopes.

### Ordered cascade deletion

> {@link ScopeLifecycle} runs pre-delete hooks in registration order, executes the core deletion, and runs post-delete cleanup hooks in reverse order.

Unordered teardown leaves dangling child records or breaks foreign dependencies when a higher-layer domain scope is removed.
