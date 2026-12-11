# Data compatibility

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `library/project`, `server`
- **PR:** [#2132](https://github.com/Prism-Shadow/penguin-harness/pull/2132)
- **Issue:** [#2122](https://github.com/Prism-Shadow/penguin-harness/issues/2122)

[中文版](2026-12-11-backward-compatibility.zh.md)

## Model rows without the model's own output limit

Model rows gained `max_output_tokens`, the model's own output limit, which caps every request (see [the 128000 output ceiling](2026-12-10-max-output-128k.md)). A Project created before this release stores its built-in rows without it. Once per Project, as the App starts, each row that matches a built-in catalog row, lacks the field, and whose catalog row states a limit gets the catalog's value. A value already on a row and every row the catalog does not list (models you added) are left alone. The server's `project_data_migrations` ledger records the Project as done (`2026-12-11-max-output-tokens`), so the migration never runs on it again, and a value you remove afterwards stays removed. A failed write is retried at the next start. A Project created by this release is recorded done at creation. A file read only by the CLI or the SDK is migrated the next time a server starts on its data root.

Nothing to do.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 removes `library/project/src/max-output-tokens-migration.ts`, its call and the `dataMigrations` field in `ProjectConfigService.migrateStoredConfigs`, the `MAX_OUTPUT_TOKENS_MIGRATION` line in the server's `ProjectServiceProvider`, and `library/project/test/max-output-tokens-migration.test.ts`.
