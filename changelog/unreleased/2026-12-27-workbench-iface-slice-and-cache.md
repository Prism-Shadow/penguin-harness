# Slice workbench platform interfaces and cache verified compiler interface checks

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `library/workbench`, `server`
- **PR:** [#2553](https://github.com/Prism-Shadow/penguin-harness/pull/2553)

[中文版](2026-12-27-workbench-iface-slice-and-cache.zh.md)

`WorkbenchPlatformTableProvider` previously handed the server's full `ifaces.json` table (carrying a full-table hash that changed on any server interface edit) to `WorkbenchService`, and `WorkbenchService` created a fresh TypeScript `Program` inside `checkIfaces` on every workbench load without reading back `.harness/harness.json`. `WorkbenchPlatformTableProvider` was changed to extract lazily the closed `iface` and `$ref` slice reachable from `penguin#WorkbenchHost`, `penguin#WorkbenchMain`, and `penguin.server#WebShell.slots.sessionTabs` — including slot `$ref` and `slot.code` dependencies on retained interfaces, expanding on demand for extra manifest interface references, and falling back to the unhashed full table if an interface or slot contains an expression `renderDts` cannot resolve — tagged with a slice-scoped SHA-256 hash. Once `checkIfaces` verified a rendered declaration set and ordered question list clean for the active TypeScript version in the running process, `WorkbenchService` skipped repeated `ts.createProgram` calls when `.harness/harness.json` matched the slice hash and `.harness/ifaces.json` rendered identically for the queried interface roots; hash mismatches (including pre-slice `.harness/harness.json` files), rendered declaration changes, ordered question changes, legacy `@prismshadow/penguin-server#` keys, and extra manifest interface references fell back to `checkIfaces`.
