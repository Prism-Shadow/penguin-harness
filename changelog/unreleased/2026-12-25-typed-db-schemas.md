# Typed `SqlStatement` schemas, forward-only migrations, and v0.2.x compat isolation

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `db`, `scope`, `server`

[中文版](2026-12-25-typed-db-schemas.zh.md)

Replaced raw SQL strings on `DbModule.schemas` with typed `SqlStatement` markers, migrated all domain table DDL out of `@prismshadow/penguin-library-db` into their owning library packages, simplified `library/db` migrations to a forward-only ledger (retiring destructive `down` / `rollbackTo`), unified all SQLite transactions onto `withSavepoint`, and isolated pre-v0.3.0 DB compatibility bridges into `packages/server/src/hmr/compat.ts` for deletion in v0.3.0.

## Details

- Added concrete base class `SqlStatement` (usable directly as untyped SQL for views/triggers) with typed subclasses `CreateTable`, `CreateIndex`, `AddColumn`, and `DropIndex`, alongside `ExpandStep`, and `applySchemas` in `@prismshadow/penguin-library-db`.
- Updated `DbModule.setup` to validate contributions upfront, run declarative DDL inside a single savepoint in `CreateTable` -> `AddColumn` -> `CreateIndex` -> `DropIndex` -> other `SqlStatement` order, and execute deduplicated synchronous `ExpandStep`s once through `schema_migrations` using the narrow `Db` handle (`prepare` / `exec` without `close()`).
- Simplified `library/db` migrations to a single forward-only `migrate` / `appliedMigrations` ledger (`library/db/src/migrations.ts`), retiring destructive `down` handlers, `rollbackTo`, and the 27 duplicated legacy DDL step files.
- Migrated all domain table, column, and index definitions out of `library/db/src/schema.ts` into typed `*Schema` components across `scope`, `auth`, `setting`, `project`, `model`, `observability`, `trace`, `session`, `agent-api`, `messaging`, `machine`, and `organization`, mounted on `DbModule.schemas` in `packages/server` and retired `library/db/src/schema.ts`.
- Consolidated all pre-v0.3.0 DB compatibility bridges (`sessions.last_active_at` pre-boot backfill and legacy `goal_state` / `org_chat_*` cleanup drops) into `packages/server/src/hmr/compat.ts`, marked for removal in v0.3.0.
- Replaced every remaining raw `BEGIN` / `COMMIT` / `ROLLBACK` transaction across `library/db`, domain repositories, and `packages/server` layout migration with `withSavepoint`.
