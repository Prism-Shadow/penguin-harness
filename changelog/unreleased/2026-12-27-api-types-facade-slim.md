# Slim server API type facade without export drift

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `server`
- **PR:** [#2547](https://github.com/Prism-Shadow/penguin-harness/pull/2547)

[中文版](2026-12-27-api-types-facade-slim.zh.md)

Slimmed `packages/server/src/api/types.ts` (`@prismshadow/penguin-server/api`) from 1,317 lines to 753 lines while preserving all 663 exported symbols (17 runtime exports and 646 type exports) unchanged.

## Details

- Removed unused imports and duplicate `import type` + `export type` forwarding pairs, keeping only the 18 local `import type` bindings referenced by `UiPrefs` and the `ServerEvent` / `MachineEvent` unions.
- Consolidated split re-export blocks by package and switched five pure wire-DTO subpaths (`@prismshadow/penguin-library-messaging/vocabulary`, `@prismshadow/penguin-library-organization/types`, `@prismshadow/penguin-library-plugin/types`, `@prismshadow/penguin-library-session/contract`, and `@prismshadow/penguin-library-workbench/api-types`) to `export type *`.
- Dropped six redundant `@prismshadow/penguin-library-trace` type forwards already supplied by `@prismshadow/penguin-library-session/contract`, and kept explicit `export type { ... }` lists for subpaths that still mix internal or Node-only types.
