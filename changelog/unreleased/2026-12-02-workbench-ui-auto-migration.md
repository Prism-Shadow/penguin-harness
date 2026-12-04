# Automatic UI primitive migration for legacy Workbench TSX pages

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `server`, `workbench`
- **PR:** [#2016](https://github.com/Prism-Shadow/penguin-harness/pull/2016)

[中文版](2026-12-02-workbench-ui-auto-migration.zh.md)

Added automatic AST migration for legacy `@prismshadow/penguin-ui` TSX pages during Workbench load and `.zip` archive import, upgrading legacy prop-based components and icon lookups onto `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons`, requiring the pre-migration source to be recorded in `agent_state.git/` before modifying disk, and leaving user files untouched when pre-flight TypeScript compilation or history recording fails. See [backward compatibility](2026-12-02-backward-compatibility.md).

## Details

- Added `migrateWorkbenchUi` and `transformWorkbenchUiSource` in `@prismshadow/penguin-library-workbench/compile-ui` to rewrite `<Modal>`, `<ConfirmModal>`, `<Dropdown>`, `<Menu*>`, `<Notice*>`, `<FieldLabel>`, prop-mode `<CardHeader>` / `<Tabs>`, `<GlyphIcon>`, and root primitive imports onto `/primitives` and `/icons` while keeping root-owned exports (`Prose` and mark components) on `@prismshadow/penguin-ui`.
- Staged rewritten TSX sources outside the Workbench folder and validated them with `compileWorkbenchUi` before writing to disk, discarding the staged files without altering user source if any compiler diagnostic remained.
- Wired `migrateWorkbenchUi` into `packages/server/src/workbenches/service.ts` so on-disk Workbenches and imported `.zip` archives committed their pre-migration snapshot to `agent_state.git/` before applying verified upgrades.
