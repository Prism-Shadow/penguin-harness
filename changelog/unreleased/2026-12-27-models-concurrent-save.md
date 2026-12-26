# Scoped single-op model patches and locked core project-config mutators

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `core`, `library/model`, `library/project`, `server`, `web`
- **PR:** [#2543](https://github.com/Prism-Shadow/penguin-harness/pull/2543)

[中文版](2026-12-27-models-concurrent-save.zh.md)

Prevented concurrent CLI, SDK, and Web edits to `.project_config.toml` from clobbering unrelated model rows, fields, pointers, `[tools]` bindings, and unknown keys by unifying core mutators onto locked single-table updates and moving Web model edits onto a scoped single-operation `PATCH /api/projects/:projectId/models` endpoint while keeping legacy full-table `PUT /api/projects/:projectId/models` unchanged in 0.2.x.

## Details

- Unified `addModel`, `setProviderConnection`, `setDefaultModel`, `setVisionModel`, and `removeModel` in `@prismshadow/penguin-core` onto a locked single-table `mutateProjectConfig` helper over `TomlConfigFile.updateTable`, preserving `[tools]`, `account_note`, unknown keys, nested pricing buckets, and explicit credential clears, and updated `renderProjectConfigToml` to preserve extra fields on pointer and `[tools]` entries while omitting `null` values.
- Added `PATCH /api/projects/:projectId/models` (`ModelsPatchRequest` discriminated union over `setVisionModel`, `update`, `add`, `remove`, `removeGroup`, `createGroup`, backed by `ProjectConfigService.patchModels`) so each mutation touches only its addressed fields and provider sidecars under lock with `409 model_conflict` guards, keeping legacy full-table `PUT /api/projects/:projectId/models` untouched (`COMPAT(0.3.0)` / `COMPAT(0.4.0)`).
- Migrated `ModelsPage` and `putVisionModel` to single-op `PATCH /models` with explicit dirty-field tracking (`buildModelFieldPatch`) in `ModelDialog` so untouched rows, untouched fields, and concurrent server updates survive Web saves.
