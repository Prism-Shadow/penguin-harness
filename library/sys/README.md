# @prismshadow/penguin-library-sys

## Overview

L1 system primitives package declaring the injectable wall-clock contract {@link Clock}, its default {@link SystemClock} implementation (and shared stateless {@link systemClock} instance), {@link SysModule} for L1+, and pure-Node TLS 1.3 bootstrap helpers (`@prismshadow/penguin-library-sys/bootstrap`).

## Boundary

Timekeeping is factored out into a leaf L1 package with no domain dependencies so authentication, scheduling, observability, messaging, trace history, machine sync, model flows, and plugin assemblies inject one shared {@link Clock} contract instead of declaring per-domain clock ports or ad-hoc `now` callbacks.

{@link Clock} is the single DI interface every domain node reads wall time through. {@link SystemClock} provides the live wall-clock implementation, {@link systemClock} offers a shared stateless default for non-DI helpers, and {@link SysModule} packages {@link SystemClock} behind {@link Clock} for module composition in host assemblies whose generated interface table (`gen-ifaces`) includes this package; hosts may also mount {@link SystemClock} directly and replace it with a frozen double in tests.

**Non-goals:** No HTTP framework or WebSocket server dependencies (keeps `library/sys` a pure Node + kernel leaf), no process logging or HTTP/host capability ports (owned by `@prismshadow/penguin-library-http`), no timer scheduling or cron persistence (owned by `@prismshadow/penguin-library-session` and `@prismshadow/penguin-library-platform`), and no process-global mutable clock overrides.

## Invariants

### Dependency-injected time source

> Domain services read wall time through an injected {@link Clock} interface rather than a package-global mutable hook, so multiple App trees and test harnesses in one process stay isolated.

Global clock monkey-patching leaks across concurrent module trees and breaks deterministic test isolation.

### Zero upward dependencies

> `@prismshadow/penguin-library-sys` depends solely on the kernel contract and imports no other library package or host runtime module.

Keeping system primitives at the bottom of the dependency DAG prevents circular imports across L1+ domains.
