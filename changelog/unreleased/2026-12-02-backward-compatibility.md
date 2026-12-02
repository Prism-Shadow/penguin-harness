# Backward compatibility in this batch

- **Date:** 2026-12-02
- **Type:** process
- **Scope:** `server`, `workbench`
- **PR:** [#2016](https://github.com/Prism-Shadow/penguin-harness/pull/2016)

[中文版](2026-12-02-backward-compatibility.zh.md)

The compatibility of [automatic UI primitive migration for legacy Workbench TSX pages](2026-12-02-workbench-ui-auto-migration.md) is recorded here once.

## Legacy `@prismshadow/penguin-ui` TSX pages in Agent Workbenches

Agent Workbenches created or exported before `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons` imported prop-based wrappers (`Modal`, `ConfirmModal`, `Dropdown`, `Menu*`, `Notice*`, `FieldLabel`, `GlyphIcon`) and `ICONS` paths from `@prismshadow/penguin-ui`. Unlike a Workbench's server handler (which checks against its own `.harness/plugin.d.ts` snapshot), TSX pages under `ui/` compile against the live page runtime carried by the running server.

When the running server's page runtime exposes `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons`, `migrateWorkbenchUi` (`library/workbench/src/migrate-ui.ts`) rewrites those `ui/*.tsx` and `ui/*.ts` sources onto compound primitives and named icons in a hidden staging copy, validates the batch with `compileWorkbenchUi`, commits the pre-migration source to `agent_state.git/` first, and replaces the files atomically. Rolling back to the pre-migration revision pins that source revision on disk via `.pinned-ui-revision` while still compiling a working migrated UI build into `.build/<revision>/ui/`.

## Scope

Every data root whose Agents hold Workbenches with TSX pages under `ui/` or import `.zip` Workbench archives written against legacy `@prismshadow/penguin-ui` exports.

## What you need to do

Nothing.

## Lifetime

Until 1.0. Whoever prepares 1.0 removes `library/workbench/src/migrate-ui.ts`, `library/workbench/src/migrate-ui-icons.ts`, their re-exports in `library/workbench/src/compile-ui.ts`, `PINNED_UI_REVISION_MARKER` in `library/workbench/src/store.ts`, and the `migrateWorkbenchUi` / `compilePinnedWorkbenchUi` calls in `packages/server/src/workbenches/service.ts`, together with their tests, once pre-1.0 Workbenches written against the retired `@prismshadow/penguin-ui` prop wrappers have upgraded.
