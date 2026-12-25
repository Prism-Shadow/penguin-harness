# @prismshadow/penguin-library-log

## Overview

L1 process logging package declaring the injectable leveled {@link Log} contract (`debug`, `info`, `warn`, `error`), its default {@link ConsoleLog} component with automatic per-consumer binding and formatted lines, and {@link LogModule} for L1+.

## Boundary

Process logging is separated into a leaf L1 package with no domain dependencies so upper-layer services, plugins, and host assemblies share one {@link Log} contract without repeating per-domain log ports or importing host runtime adapters.

{@link Log} exposes four line-oriented severity methods (`debug`, `info`, `warn`, `error`) and intentionally omits manual child-logger or scope APIs. During kernel boot, {@link ConsoleLog} uses the kernel's consumer wiring hook to bind each `@Use()` recipient automatically to its owning plugin name (or component name when not loaded as a plugin), formats each emitted line with its aligned severity tag and target (`INFO  [target] message`), routes `debug`/`info` to stdout (`console.debug`/`console.log`) and `warn`/`error` to stderr (`console.warn`/`console.error`), and applies compact per-target level filters (`PENGUIN_LOG` or {@link ConsoleLogOptions}, including `"off"` to silence a plugin, module group, or component). {@link LogModule} packages {@link ConsoleLog} behind {@link Log} for standalone composition, while host assemblies may mount {@link ConsoleLog} directly and tests may replace it with {@link sinkLog}.

**Non-goals:** No manual `scope()` / child-logger hierarchy on {@link Log}, no structured error persistence or usage telemetry (owned by `@prismshadow/penguin-library-observability`), no wall-clock timestamps (owned by `@prismshadow/penguin-library-sys` and host log files), no log rotation or file sinks, and no process-global mutable logger registry.

## Invariants

### Dependency-injected, automatically attributed sink

> Domain services and plugins emit operational lines through an injected {@link Log} interface whose target attribution is bound by kernel boot rather than caller-supplied scope strings or a global logger singleton.

Centralizing attribution at `@Use()` wiring prevents external plugins from spoofing another plugin's target, eliminates repeated manual prefix plumbing, and keeps concurrent module trees and test doubles isolated.

### Zero upward dependencies

> `@prismshadow/penguin-library-log` depends solely on the kernel contract and imports no other library package or host runtime module.

Keeping logging at the bottom of the dependency DAG prevents circular imports across L1+ domains.
