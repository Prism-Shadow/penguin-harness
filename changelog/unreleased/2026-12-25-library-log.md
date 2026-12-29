# Extract leveled process logging into library/log with consumer-bound attribution

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/log`, `core`, `library/toolchain`, `library/plugin`, `server`
- **PR:** [#2507](https://github.com/Prism-Shadow/penguin-harness/pull/2507)
- **Breaking:** yes — `Log.line(text)` is replaced by `Log.debug(text)`, `Log.info(text)`, `Log.warn(text)`, and `Log.error(text)`.

[中文版](2026-12-25-library-log.zh.md)

Extracted the injectable process logging contract (`Log`), default console component (`ConsoleLog`), test sink helper (`sinkLog`), and module wrapper (`LogModule`) into a dedicated L1 package `@prismshadow/penguin-library-log`, expanded `Log` to four severities (`debug`, `info`, `warn`, `error`), and added consumer-bound attribution during kernel module wiring so emitted lines carry aligned severity tags and plugin or component targets with per-target filtering (`PENGUIN_LOG`).

## Details

- Added `library/log` depending only on `@prismshadow/penguin-core`, removing duplicate `*Log` ports (`Log` and `PluginLog` from `library/http`, `SnapshotLog` from `library/agent`, `IdSuggestLog` from `library/project`, `HarnessHistoryLog` from `library/trace`) and the duplicate `ConsoleLog` class in `packages/server/src/hmr/capabilities.ts`, re-exporting `Log` and `ConsoleLog` from `@prismshadow/penguin-library-log`.
- Added runtime subtree `plugin` tag inheritance and an optional per-consumer `resolveFor(alias, consumer)` lifecycle hook in `@prismshadow/penguin-core/kernel`, excluded `resolveFor` from static interface projection in `library/toolchain`, and attached `plugin` names to loaded plugin roots in `library/plugin/src/loader.ts`.
- Implemented formatted line output (`DEBUG`/`INFO `/`WARN `/`ERROR` + `[target]`) with stdout/stderr routing and `PENGUIN_LOG` target-level filtering (including `off` muting) in `ConsoleLog`, and migrated workspace `Log.line(...)` callers and test doubles across `library/`, `packages/server/`, and `plugins/` to `debug`/`info`/`warn`/`error` and `sinkLog`.

## Compatibility

External plugins compiled against the previous single-method `penguin#Log` (`line(text: string): void`) fail interface comparison until updated to call `debug`, `info`, `warn`, or `error` and rebuilt against the new `Log` contract.
