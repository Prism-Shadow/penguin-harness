# @prismshadow/penguin-library-log

## Overview

L1 process logging package declaring the injectable line-oriented {@link Log} contract, its default {@link ConsoleLog} component, and {@link LogModule} for L1+.

## Boundary

Line-oriented process logging is separated into a leaf L1 package with no domain dependencies so upper-layer services, plugins, and host assemblies share one {@link Log} contract without repeating per-domain log ports or importing host runtime adapters.

{@link Log} defines the single line-emission sink that DI consumers inject. {@link ConsoleLog} writes each line to standard console output, and {@link LogModule} packages {@link ConsoleLog} behind {@link Log} for standalone module composition while host assemblies may also mount {@link ConsoleLog} directly and swap it with an in-memory sink in tests.

**Non-goals:** No structured error persistence or usage telemetry (owned by `@prismshadow/penguin-library-observability`), no wall-clock primitives (owned by `@prismshadow/penguin-library-sys`), no log rotation or file sinks, and no process-global mutable logger registry.

## Invariants

### Dependency-injected log sink

> Domain services emit operational lines through an injected {@link Log} interface rather than a package-global mutable logger, so concurrent App trees and test doubles stay isolated.

Shared mutable logger singletons interleave output across concurrent module trees and undermine per-test capture.

### Zero upward dependencies

> `@prismshadow/penguin-library-log` depends solely on the kernel contract and imports no other library package or host runtime module.

Keeping logging at the bottom of the dependency DAG prevents circular imports across L1+ domains.
