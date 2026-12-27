# Slice workbench platform interfaces and cache verified compiler interface checks

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `library/workbench`, `server`
- **PR:** [#2553](https://github.com/Prism-Shadow/penguin-harness/pull/2553)

[中文版](2026-12-27-workbench-iface-slice-and-cache.zh.md)

`WorkbenchPlatformTableProvider` previously validated every interface declaration in the server's full `ifaces.json` during startup, and `WorkbenchService` rebuilt a TypeScript compiler program inside `checkIfaces` on every workbench load without reading back `.harness/harness.json`. `WorkbenchPlatformTableProvider` was changed to extract and validate lazily only the closed `$ref` and `iface` slice reachable from `penguin#WorkbenchHost`, `penguin#WorkbenchMain`, and `penguin.server#WebShell.slots.sessionTabs` (expanding on demand when a workbench manifest references additional platform interfaces), tagged with a slice-scoped SHA-256 hash. Once `checkIfaces` verified a rendered `[WorkbenchHost, WorkbenchMain]` declaration pair clean in the running process, `WorkbenchService` skipped repeated `ts.createProgram` runs when `.harness/harness.json` matched the slice hash and the rendered `.harness/ifaces.json` declarations matched; hash mismatches, declaration edits, legacy keys in `.harness/ifaces.json`, and extra manifest interface keys fell back to the full compiler check.
