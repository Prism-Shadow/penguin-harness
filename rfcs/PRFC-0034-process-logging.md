# PRFC-0034 Process Logging

[中文版](PRFC-0034-process-logging.zh.md)

- Feature Name: `process-logging`
- Start Date: 2026-12-25
- Category: Harness / Observability

## Summary
[summary]: #summary

This RFC defines **process logging** across PenguinHarness as a leaf, dependency-injected text contract (`Log`) with four severities (`debug`, `info`, `warn`, `error`), **consumer-bound attribution** resolved during module wiring ([PRFC-0001](./PRFC-0001-module.md#guide-level-explanation)), aligned formatted output, and per-target filtering including complete silencing (`off`). Modules and plugins inject `Log` with no manual `scope()` or child-logger plumbing: the module kernel passes each consumer's runtime identity (component name, inherited owning plugin name, and ancestor module path) to the log provider at boot, keeping static manifests free of redundant plugin tags. Process logging stays strictly separated from structured error telemetry and rejects lazy hot-path closures because high-frequency loops must report through counters or sampling rather than line-by-line output.

## Motivation
[motivation]: #motivation

### A single stdout line sink cannot absorb warnings and errors

When process logging exposes only one ungraded line method mapped to stdout, domain libraries bypass it and call `console.warn` or `console.error` directly whenever they need stderr routing or failure emphasis. Operational output fragments across the injected log sink and raw console calls: host assemblies lose uniform formatting, tests cannot capture every diagnostic line through one replacement, and operators cannot filter or silence noisy domains.

### Manual prefixes and bare callbacks scatter ownership

Without framework-level attribution, modules either prepend hand-typed `[domain]` tags to every message or pass bare `(line: string) => void` callbacks into helpers. Hand-typed tags drift across files, can be spoofed by external plugins ([PRFC-0003](./PRFC-0003-plugin.md#guide-level-explanation)), and give the log sink no reliable way to mute a single plugin or module subtree.

### Logging frameworks collide with observability and hot paths

Two temptations pull a leaf log contract off course:

- **Structured telemetry creep.** Growing `Log` into a structured logger carrying domain sources, tenant IDs, and error objects duplicates the harness's structured error recording and usage telemetry, blurs the line between diagnostic stacks and actionable `expected`/`unexpected` error records, and tempts callers to skip structured recording once an error is logged.
- **Lazy hot-path logging.** Adding closure arguments (`debug(() => ...)`) to avoid formatting cost in tight loops solves the wrong problem: the moment an operator turns that level on, per-iteration logging floods stdout and degrades the process anyway. Hot paths belong to aggregation, counters, or sampling, not line-oriented process logs.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Four severities, one text contract

Every domain module and plugin injects `Log` through `@Use()` and emits plain text lines across four severities:

- `debug`: fine-grained diagnostic detail for troubleshooting; suppressed by default.
- `info`: lifecycle milestones and normal state transitions; routed to stdout.
- `warn`: degraded behavior, skipped items, fallbacks, or retriable faults; routed to stderr.
- `error`: unhandled exceptions, failed operations, or unrecoverable steps; routed to stderr.

Consumers write only the message. They do not format level tags, construct child loggers, or call a `scope()` method:

```ts
@Component()
export class BackupWorker {
  @Use() private readonly log!: Log;

  run(): void {
    this.log.info("packed archive");
    this.log.warn("skipped symlink");
  }
}
```

### Attribution at wiring time

When the module tree boots, the kernel knows which module is receiving `Log`, which ancestor modules enclose it, and which plugin owns its subtree. Instead of handing every consumer one undifferentiated singleton, the kernel lets the log provider tailor the injected `Log` handle for each consumer.

From the consumer's perspective, nothing changes in its declaration or calls. From the operator's perspective, every line carries an aligned severity tag and an automatically bound target:

```text
DEBUG [WorkbenchService] trace enabled for one component
INFO  [backup] packed archive
WARN  [backup] skipped symlink
ERROR [WorkbenchService] reload failed
INFO  ready
```

External plugins display their owning plugin name (`[backup]`), inherited automatically by every nested module inside the plugin. Non-plugin host or domain components display their manifest component name (`[WorkbenchService]`). Direct unattributed calls outside a wired tree omit the bracketed target (`INFO  ready`).

### Filtering and silencing by target

A compact filter rule controls the default minimum severity and per-target overrides:

```text
info,backup=off,WorkbenchesModule=off,WorkbenchService=debug
```

- `backup=off` silences every component inside plugin `backup`.
- `WorkbenchesModule=off` silences every component inside that enclosing module group.
- `WorkbenchService=debug` overrides its enclosing group and enables `debug` for that component alone.

Silenced targets resolve to a shared no-op handle so muted plugins perform no formatting or console I/O.

### Separation from structured error recording

Process logging and structured error recording serve different readers and complement each other:

- **Process logs** carry live operational narrative and full stack traces for human and host-log diagnosis.
- **Structured error records** carry classified (`expected` vs `unexpected`), deduplicated, tenant-attributed summaries for dashboards and incident triage.

An unhandled request failure can emit its full stack trace through `log.error(...)` and record a bounded summary through the error recorder without either subsystem depending on the other.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Leaf contract

The `Log` interface lives in a leaf L1 package that depends only on the module kernel. Its contract consists solely of four synchronous methods — `debug`, `info`, `warn`, and `error` — each accepting a single text string and returning `void`.

The contract intentionally omits:

- `scope()` / `child()` factory methods (attribution is owned by boot wiring, not consumers).
- Lazy thunk parameters (hot paths must not log per iteration).
- Structured context/attribute bags (structured error and usage telemetry live in observability).
- Wall-clock timestamps (host sinks such as desktop log files, container runtimes, or systemd own timestamping; keeping `Log` clock-free avoids coupling L1 logging to system clock primitives and keeps console tests deterministic).

### Consumer-aware resolution in the module kernel

To support automatic attribution without hardcoding `Log` inside the core kernel or bloating static manifests (`ifaces.json`), the module kernel ([PRFC-0001](./PRFC-0001-module.md#reference-level-explanation)) introduces two minimal runtime primitives:

1. **Runtime subtree ownership (`plugin` tag).** A module definition may carry an optional runtime `plugin` name attached by the plugin loader to each loaded plugin's root module definition. During boot flattening, descendants inherit the nearest `plugin` tag from their ancestors. This tag exists only in runtime module definitions and is never serialized into static manifests.
2. **Per-consumer provider hook (`resolveFor`).** A module or component instance may optionally implement a lifecycle hook `resolveFor(alias, consumer)` that the booter invokes when wiring each `@Use()` requirement. The `consumer` descriptor carries:
   - `name`: the consuming node's manifest name.
   - `plugin`: the inherited plugin name, when the consumer belongs to a loaded plugin subtree.
   - `path`: the root-to-consumer module path derived from the tree's ancestor chain.

Resolution semantics:

- Providers that do not implement `resolveFor`, or whose hook returns `undefined`, supply their normal shared API value unchanged.
- When a module exports a child's interface (such as `LogModule` exporting `ConsoleLog`'s `Log`), wiring resolves through exports to the underlying providing component so its `resolveFor` hook runs.
- Test doubles replacing the log component do not need to implement `resolveFor`; the booter falls back to the replacement directly.
- Static interface generation treats `resolveFor` as a kernel lifecycle hook (alongside `setup`, `park`, and `migrations`) and excludes it from projected interface contracts.

### Target selection, formatting, and stream routing

The default console provider derives each bound handle as follows:

- **Target label**: `consumer.plugin` when present; otherwise `consumer.name`. Direct calls on the un-wired provider omit the target bracket.
- **Line format**: aligned 5-character uppercase severity tag (`DEBUG`, `INFO `, `WARN `, `ERROR`), followed by `[target]` when bound, followed by the message text.
- **Stream routing**: `debug` writes via the debug console stream (stdout), `info` via stdout (`console.log`), and `warn` and `error` via stderr (`console.warn` and `console.error`).

### Filter rules and corner cases

A filter specification is a comma-separated list of tokens read from explicit provider options or the `PENGUIN_LOG` environment override (defaulting to `info`):

- A bare severity token (`debug`, `info`, `warn`, `error`, `off`) sets the default threshold.
- A `target=level` token sets the threshold for an exact target name.
- Matching precedence for a wired consumer runs from most specific to broadest:
  1. `consumer.name` (the component itself)
  2. `consumer.plugin` (the owning plugin, when present)
  3. Enclosing ancestors in `consumer.path`, from nearest parent up to the root
  4. Default threshold (`info` when unspecified)
- **Malformed input**: empty segments, unknown severities, or malformed pairs are ignored so a typo in an environment variable never prevents process startup.
- **Disabled levels**: when a target resolves to `off`, `resolveFor` returns a shared no-op handle; calls below an active threshold return immediately without formatting or writing to the console.
- **Non-DI helpers**: utility functions outside the module tree inherit attribution by accepting the calling component's injected `Log` handle rather than calling global `console.*` directly.

## Invariants
[invariants]: #invariants

### Attribution follows wiring, not caller strings

> Every line emitted by a wired module is attributed by the module tree's runtime ownership and path at boot rather than by caller-supplied scope strings or static manifest annotations.

Attribution belongs to the kernel's view of module identity, which already exists at boot. Keeping it out of consumer call sites prevents external plugins from spoofing another plugin's tag, avoids repeating `[domain]` prefixes in prose, and keeps static `ifaces.json` manifests free of redundant plugin fields. Breaking this invariant either reintroduces unfilterable free-form strings or bloats static interface tables with runtime ownership metadata.

### Text stream stays distinct from structured error telemetry

> Process logging carries plain text lines and full stack traces without persisting, deduplicating, or classifying structured error records, and structured error telemetry never replaces process logs for diagnostic stacks.

Operational text logs and structured error records serve different consumers: humans and host log files read streams and stacks, while dashboards and triage views query bounded, tenant-scoped `expected`/`unexpected` records. Merging the two creates duplicate context schemas, confuses error severity with human-intervention classification, and pulls upward observability dependencies into the L1 leaf.

### Zero upward dependencies in the logging leaf

> The process logging contract depends solely on the module kernel and imports no domain package, clock primitive, or host file sink.

Logging sits at the base of the dependency DAG so every L1+ library and plugin can inject `Log` without introducing cycles. Importing clocks, settings stores, or rotating file writers into the leaf contract breaks layer isolation and entangles tests with host runtime state.

### Hot paths are not logged line-by-line

> High-frequency execution loops report state through counters, sampling, or aggregated summaries rather than per-iteration process log lines, keeping the log contract eager and string-only.

Per-iteration logging in a hot loop saturates stdout/stderr the moment the level is enabled, regardless of whether formatting is deferred behind a closure. Keeping `Log` strictly string-only avoids a misleading lazy-logging escape hatch and forces hot-path diagnostics onto proper telemetry primitives.

## Drawbacks
[drawbacks]: #drawbacks

- **Coarser granularity inside a single component.** Without `log.scope(...)`, two distinct internal helpers inside the same `@Component` share that component's attribution unless they are split into separate components or phrase their messages distinctively.
- **Small expansion of kernel wiring.** Adding `resolveFor` to module boot moves the kernel slightly beyond pure shared-singleton provisions, introducing one additional lifecycle convention for kernel maintainers to understand and test.
- **Boot-time filter evaluation.** Evaluating the filter once during `resolveFor` keeps steady-state calls fast and simple, but changing filter rules without restarting or HMR-reassembling the tree requires a future dynamic lookup layer.
- **Explicit threading for non-DI utilities.** Pure helper functions outside the DI tree still need callers to pass `Log` explicitly if their output is to stay attributed and testable.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Keep a single `line(text)` method.** Rejected because it cannot preserve stdout vs stderr semantics or absorb `console.warn` and `console.error`, leaving warnings and errors split across raw console calls.
- **Add explicit `log.scope(name)` / child loggers.** Rejected because every consumer must remember to construct and hold a scoped child, external plugins could pass arbitrary misleading scope names, and the contract grows stateful child-logger machinery.
- **Stamp `plugin` into every module entry in `ifaces.json`.** Rejected because ownership is already known from the plugin loader and module tree at boot; repeating it on hundreds of manifest entries adds noise to static contract tables without adding contract information.
- **Add structured fields (`log.error(msg, ctx)`) or lazy thunks (`log.debug(() => ...)`).** Rejected because structured error attribution belongs to observability, and lazy thunks encourage hot-path logging that overwhelms stdout once enabled.
- **Do nothing.** Leaving `Log` as a one-method stdout handle preserves the status quo in which most domain libraries call `console.warn`/`console.error` directly, scatter ad-hoc `(line) => void` callbacks, and offer no way to silence a noisy plugin.

## Prior art
[prior-art]: #prior-art

- **VS Code (`ILogger` / `ILoggerService`)** gives every built-in subsystem and extension an isolated logger whose level can be adjusted independently down to `Off`, while keeping rotating file sinks in the host layer. This RFC adopts the same host-assigned isolation and `off` capability, wired through PenguinHarness's module tree rather than a separate logger-factory registry.
- **Rust `tracing` and `RUST_LOG`** separate a minimal frontend facade from pluggable host subscribers and popularized compact `default,target=level` filter directives (`info,module=off,other=debug`). This RFC adopts the same directive grammar while staying string-only at L1.
- **Go `log/slog`** cleanly splits caller-facing logging methods from pluggable backend handlers so libraries depend only on the thin front contract.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Display target for built-in domain groups.** Built-in server domain modules mounted statically under the platform tree currently display their component name (such as `[WorkbenchService]`), while dynamically loaded plugins display their plugin name (such as `[backup]`). Should statically mounted domain groups also display a group/plugin prefix before all libraries migrate to plugin loading, or keep component names?
- **Live runtime filter updates.** Should the default console provider support changing per-target levels at runtime without a tree reassembly (for example from admin settings or a CLI command), or keep filter changes scoped to boot and HMR reassembly?
- **Legacy manual prefixes.** Existing log calls across domain libraries still embed hand-written `[domain]` prefixes inside message text, producing double tags (`[WorkbenchService] [workbenches] ...`) until cleaned up. Should legacy prefixes simply be removed at call sites, or normalized during transition?
- **Explicit non-goals.** Rotating file sinks and disk persistence (owned by host shells such as desktop), structured JSON log serialization, distributed trace/span context propagation, and browser-side UI logging remain outside the scope of this RFC.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Runtime log-level control surface.** Admin settings or CLI commands can adjust per-plugin or per-component filter levels live using the same target vocabulary (`backup=debug`, `WorkbenchesModule=off`).
- **Pluggable host sinks.** Container deployments or local development hosts can replace the default console component behind `Log` with an NDJSON formatter, TTY colorizer, or direct desktop log-file writer without modifying any domain library or plugin.
- **Uniform built-in plugin attribution.** As remaining domain libraries transition to standalone plugin loading, built-in domains automatically receive plugin-level attribution through the same loader mechanism without extra configuration.

---

## Changes

### v1.0.0

- Initial version
