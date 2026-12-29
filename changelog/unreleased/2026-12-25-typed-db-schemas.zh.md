# 类型化 `SqlStatement` Schema、只前进迁移账本与 v0.2.x 兼容层收口

- **日期:** 2026-12-25
- **类型:** refactor
- **范围:** `db`, `scope`, `server`

[English](2026-12-25-typed-db-schemas.md)

将 `DbModule.schemas` 上的原始 SQL 字符串替换为类型化 `SqlStatement` 标记，把所有领域表 DDL 从 `@prismshadow/penguin-library-db` 迁回各自所属的领域库，将 `library/db` 迁移引擎简化为只前进（forward-only）账本（移除破坏性 `down` / `rollbackTo`），统一所有 SQLite 事务到 `withSavepoint`，并将全部 v0.2.x 数据库兼容桥收口至 `packages/server/src/hmr/compat.ts`（计划在 v0.3.0 删除）。

## 详情

- 在 `@prismshadow/penguin-library-db` 新增具体基类 `SqlStatement`（可直接作为非类型化 SQL 逃生舱用于 view/trigger）及其子类 `CreateTable`、`CreateIndex`、`AddColumn`、`DropIndex`，以及 `ExpandStep`、`applySchemas`。
- 更新 `DbModule.setup`：先全量校验 schema 贡献，在单个 savepoint 内按 `CreateTable` -> `AddColumn` -> `CreateIndex` -> `DropIndex` -> 其他 `SqlStatement` 顺序执行声明式 DDL，再通过 `schema_migrations` 账本以窄接口 `Db`（仅 `prepare` / `exec`，无 `close()`）一次性执行去重后的同步 `ExpandStep`。
- 将 `library/db` 迁移模块精简为单文件只前进引擎 `library/db/src/migrations.ts`（`migrate` / `appliedMigrations`），移除破坏性 `down`、`rollbackTo` 与 27 个重复声明领域表的历史迁移文件。
- 废弃 `library/db/src/schema.ts`，将 12 个领域库的表、列与索引定义迁回各自 `library/*/src/schema.ts` 的 `*Schema` 组件并在 `packages/server` 挂载至 `DbModule.schemas`。
- 将全部 v0.2.x 数据库兼容逻辑（`sessions.last_active_at` 启动前回填及旧版 `goal_state` / `org_chat_*` 清理）集中至 `packages/server/src/hmr/compat.ts`，并标注在 v0.3.0 移除。
- 将 `library/db`、各领域仓库及 `packages/server` 布局迁移中剩余的原始 `BEGIN` / `COMMIT` / `ROLLBACK` 事务统一替换为 `withSavepoint`。
