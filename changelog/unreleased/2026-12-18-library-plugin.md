# Ship `@prismshadow/penguin-library-db` as an app-root library plugin

- **Date:** 2026-12-18
- **Type:** refactor
- **Scope:** `db`, `server`

[Chinese](2026-12-18-library-plugin.zh.md)

Exposed `@prismshadow/penguin-library-db` as a `./plugin` app-root library plugin serving `DbModule` over the host-managed `platform.db` SQLite connection without opening a second database or changing bootstrap ordering.

## Details

- Extracted `Db`, `DbSlots`, `DbModule`, and `PLATFORM_DB_RESOURCE_ID` into `library/db/src/module.ts` and re-exported them from `library/db/src/index.ts`.
- Updated `DbModule` to accept an optional `DatabaseSync` constructor argument and claim the host `platform.db` resource from `ClassCtx.resources` when booted as a plugin, while keeping `DbModule.schemas` contribution execution before publishing `Db`.
- Added `library/db/src/plugin.ts`, `library/db/tsconfig.plugin.json`, the `./plugin` export, `ifaces.json` packaging, and the `scripts/lib/app-plugins.mjs` build step in `library/db/package.json`.
- Updated `packages/server/src/platform.ts` to mount `ScopeSchema`, `DataRootModule`, and `ServerIdentityModule` under `RuntimeModule` while delegating `DbModule` (`Db`) provision to the `@prismshadow/penguin-library-db` app-root plugin.
- Extended `packages/server/test/app-settings-plugin.test.ts` to verify required `@prismshadow/penguin-library-db` loading, single-database `Db` resolution, `DbModule.schemas` slot contributions, and named `DbModule` replacement.
