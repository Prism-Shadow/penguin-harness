# Ship `@prismshadow/penguin-library-db` as an app-root library plugin

- **Date:** 2026-12-18
- **Type:** refactor
- **Scope:** `db`, `server`

[Chinese](2026-12-18-library-plugin.zh.md)

The server loads `DbModule` from the ESM default export of `@prismshadow/penguin-library-db`. Callers still import `Db` and `openDatabase` by name from the same package. No separate `./plugin` entry is needed.

## Details

- The host opens one SQLite connection. `DbModule` claims it as `platform.db`, runs the SQL contributed to `DbModule.schemas`, then provides `Db`.
- `RuntimeModule` still mounts `ScopeSchema`, `DataRootModule`, and `ServerIdentityModule`. Loading the Db plugin does not create a second database.
